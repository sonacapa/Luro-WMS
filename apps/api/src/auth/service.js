// Regras de login, senha e sessão (spec, seções 12.1 e 12.2).
// Senha e token nunca vão para log nem para resposta; o banco guarda só hashes.
import argon2 from 'argon2';
import { createHash, randomBytes } from 'node:crypto';
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;
export const SESSION_HOURS = 12;

// Gerado uma vez: usado para gastar o mesmo tempo quando o usuário não existe.
// Assim, o tempo de resposta não revela se a conta existe.
const DUMMY_HASH = await argon2.hash('dummy-password-for-timing', { type: argon2.argon2id });

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function invalidCredentials() {
  return new DomainError({
    status: 401,
    code: 'INVALID_CREDENTIALS',
    title: 'Usuário ou senha inválidos',
  });
}

async function audit({ action, login, actorName = null, deviceId = null, details = {} }) {
  await pool.query(
    `INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, device_id, details)
     VALUES ('app_users', $1, $2, $3, $4, $5, $6)`,
    [login, action, login, actorName, deviceId, JSON.stringify(details)],
  );
}

async function findUserByLogin(login) {
  const { rows } = await pool.query(
    `SELECT id, login, full_name, role, password_hash, is_active, anonymized_at,
            locked_until, password_expires_at, must_change_password
     FROM app_users WHERE login = $1`,
    [login],
  );
  return rows[0] ?? null;
}

async function recordFailedAttempt(login) {
  await pool.query(
    `UPDATE app_users
     SET failed_login_count = failed_login_count + 1,
         locked_until = CASE WHEN failed_login_count + 1 >= $2
                             THEN NOW() + make_interval(mins => $3)
                             ELSE locked_until END,
         updated_at = NOW()
     WHERE login = $1`,
    [login, MAX_FAILED_ATTEMPTS, LOCK_MINUTES],
  );
}

async function resetFailedAttempts(userId) {
  await pool.query(
    `UPDATE app_users
     SET failed_login_count = 0, locked_until = NULL, last_login_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [userId],
  );
}

async function createSession(userId, deviceId) {
  const token = randomBytes(32).toString('base64url');
  await pool.query(
    `INSERT INTO app_sessions (user_id, device_id, token_hash, expires_at)
     VALUES ($1, $2, $3, NOW() + make_interval(hours => $4))`,
    [userId, deviceId, hashToken(token), SESSION_HOURS],
  );
  return token;
}

export async function deviceIsRegistered(deviceId) {
  const { rowCount } = await pool.query(
    'SELECT 1 FROM devices WHERE device_id = $1 AND is_active',
    [deviceId],
  );
  return rowCount > 0;
}

function publicUser(user) {
  return { login: user.login, fullName: user.full_name, role: user.role };
}

function isLocked(user) {
  return user.locked_until !== null && new Date(user.locked_until) > new Date();
}

async function failLogin(login, deviceId, reason) {
  await recordFailedAttempt(login);
  await audit({ action: 'LOGIN_FAILED', login, deviceId, details: { reason } });
  throw invalidCredentials();
}

// Confere usuário e senha, com o mesmo bloqueio por tentativas para quem entra e para quem troca a senha vencida.
async function conferirCredenciais({ login: loginName, password, deviceId }) {
  const user = await findUserByLogin(loginName);

  if (!user || user.anonymized_at || !user.is_active) {
    await argon2.verify(DUMMY_HASH, password);
    await audit({ action: 'LOGIN_FAILED', login: loginName, deviceId, details: { reason: 'CONTA_INDISPONIVEL' } });
    throw invalidCredentials();
  }

  if (isLocked(user)) {
    await audit({ action: 'LOGIN_BLOQUEADO', login: loginName, deviceId });
    throw new DomainError({
      status: 423,
      code: 'ACCOUNT_LOCKED',
      title: 'Conta bloqueada temporariamente. Tente novamente em alguns minutos.',
    });
  }

  if (!(await argon2.verify(user.password_hash, password))) {
    return failLogin(loginName, deviceId, 'SENHA_INCORRETA');
  }
  return user;
}

const senhaVencida = (user) => new Date(user.password_expires_at) <= new Date();

async function entrar(user, deviceId) {
  await resetFailedAttempts(user.id);
  const token = await createSession(user.id, deviceId);
  await audit({ action: 'LOGIN_OK', login: user.login, actorName: user.full_name, deviceId });
  return { token, user: publicUser(user), mustChangePassword: user.must_change_password };
}

export async function login({ login: loginName, password, deviceId = null }) {
  const user = await conferirCredenciais({ login: loginName, password, deviceId });
  if (senhaVencida(user)) {
    await audit({ action: 'LOGIN_SENHA_VENCIDA', login: loginName, deviceId });
    throw new DomainError({
      status: 403,
      code: 'PASSWORD_EXPIRED',
      title: 'Senha vencida. Troque a senha antes de entrar.',
    });
  }
  return entrar(user, deviceId);
}

// Senha vencida: a pessoa prova que sabe a senha antiga, cria a nova e já entra. Não serve para senha que ainda vale.
export async function trocarSenhaVencida({ login: loginName, password, deviceId = null }, trocar) {
  const user = await conferirCredenciais({ login: loginName, password, deviceId });
  if (!senhaVencida(user)) {
    throw new DomainError({ status: 409, code: 'SENHA_NAO_VENCIDA', title: 'Esta senha ainda vale. Entre normalmente.' });
  }
  await trocar(user);
  return entrar({ ...user, must_change_password: false }, deviceId);
}

// Devolve o usuário dono do token, ou null se o token for inválido, expirado, revogado ou o usuário estiver inativo.
export async function findSessionUser(token) {
  const { rows } = await pool.query(
    `SELECT u.id AS user_id, u.login, u.full_name, u.role, s.id AS session_id
     FROM app_sessions s
     JOIN app_users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > NOW()
       AND u.is_active
       AND u.anonymized_at IS NULL`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

export async function revokeSession(sessionId, ator) {
  await pool.query(
    'UPDATE app_sessions SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL',
    [sessionId],
  );
  await audit({ action: 'LOGOUT', login: ator.login, actorName: ator.name });
}

export { publicUser };
