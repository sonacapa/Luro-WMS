// Testes de autenticação (spec, seções 12.1 e 12.2). Rodam contra o banco local (npm run db:start).
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

const PASSWORD = 'Teste@Login2026';
const WRONG_PASSWORD = 'Senha@Errada2026';
const RUN_ID = Date.now().toString(36);

let server;
let baseUrl;
const createdLogins = [];

async function createUser({ suffix, expiresInDays = 90, role = 'OPERADOR' }) {
  const login = `t${suffix}${RUN_ID}`.toLowerCase().slice(0, 40);
  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  await pool.query(
    `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password,
                            password_expires_at)
     VALUES ($1, 'Usuário de Teste', $2, $3, FALSE, NOW() + make_interval(days => $4))`,
    [login, role, passwordHash, expiresInDays],
  );
  createdLogins.push(login);
  return login;
}

async function postJson(path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body ?? {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function getJson(path, token) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(`${baseUrl}${path}`, { headers });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function login(loginName, password = PASSWORD, extra = {}) {
  return postJson('/api/v1/auth/login', { login: loginName, password, ...extra });
}

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  for (const loginName of createdLogins) {
    await pool.query(
      `DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = $1)`,
      [loginName],
    );
    await pool.query('DELETE FROM app_users WHERE login = $1', [loginName]);
  }
  await pool.end();
});

describe('POST /api/v1/auth/login', () => {
  test('senha correta devolve token, nome e função do colaborador', async () => {
    const loginName = await createUser({ suffix: 'ok' });

    const { status, body } = await login(loginName);

    assert.equal(status, 200);
    assert.equal(typeof body.token, 'string');
    assert.ok(body.token.length >= 40);
    assert.equal(body.user.login, loginName);
    assert.equal(body.user.fullName, 'Usuário de Teste');
    assert.equal(body.user.role, 'OPERADOR');
    assert.equal(body.mustChangePassword, false);
    assert.equal(body.user.passwordHash, undefined);
  });

  test('o token nunca fica gravado em texto puro no banco', async () => {
    const loginName = await createUser({ suffix: 'hash' });
    const { body } = await login(loginName);

    const { rows } = await pool.query(
      `SELECT s.token_hash FROM app_sessions s JOIN app_users u ON u.id = s.user_id WHERE u.login = $1`,
      [loginName],
    );
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].token_hash, body.token);
    assert.equal(rows[0].token_hash.length, 64);
  });

  test('senha errada devolve 401 INVALID_CREDENTIALS', async () => {
    const loginName = await createUser({ suffix: 'err' });

    const { status, body } = await login(loginName, WRONG_PASSWORD);

    assert.equal(status, 401);
    assert.equal(body.code, 'INVALID_CREDENTIALS');
    assert.equal(body.token, undefined);
  });

  test('usuário inexistente devolve a mesma resposta da senha errada (sem revelar cadastro)', async () => {
    const loginName = await createUser({ suffix: 'mesma' });
    const wrongPassword = await login(loginName, WRONG_PASSWORD);
    const unknownUser = await login(`naoexiste${RUN_ID}`.toLowerCase(), WRONG_PASSWORD);

    assert.equal(unknownUser.status, wrongPassword.status);
    assert.equal(unknownUser.body.code, wrongPassword.body.code);
    assert.equal(unknownUser.body.title, wrongPassword.body.title);
  });

  test('após 5 senhas erradas a conta fica bloqueada, mesmo com a senha certa (423)', async () => {
    const loginName = await createUser({ suffix: 'lock' });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await login(loginName, WRONG_PASSWORD);
    }

    const { status, body } = await login(loginName);

    assert.equal(status, 423);
    assert.equal(body.code, 'ACCOUNT_LOCKED');
  });

  test('senha vencida bloqueia o login com 403 PASSWORD_EXPIRED', async () => {
    const loginName = await createUser({ suffix: 'venc', expiresInDays: -1 });

    const { status, body } = await login(loginName);

    assert.equal(status, 403);
    assert.equal(body.code, 'PASSWORD_EXPIRED');
  });

  test('senha vencida: troca sem sessão e já entra; senha errada ou ainda válida não troca', async () => {
    const vencido = await createUser({ suffix: 'vtroca', expiresInDays: -1 });
    const emDia = await createUser({ suffix: 'vvale' });
    const trocar = async (loginName, senhaAtual, novaSenha = 'Nova@Senha2027') => {
      const r = await fetch(`${baseUrl}/api/v1/auth/senha-vencida`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: loginName, senhaAtual, novaSenha }),
      });
      return { status: r.status, body: await r.json() };
    };
    assert.equal((await trocar(vencido, WRONG_PASSWORD)).status, 401);
    assert.equal((await trocar(vencido, PASSWORD, 'curta')).status, 400);
    assert.equal((await trocar(emDia, PASSWORD)).body.code, 'SENHA_NAO_VENCIDA');
    const ok = await trocar(vencido, PASSWORD);
    assert.equal(ok.status, 200);
    assert.ok(ok.body.token);
    assert.equal(ok.body.mustChangePassword, false);
    assert.equal((await login(vencido, 'Nova@Senha2027')).status, 200);
    assert.equal((await login(vencido)).status, 401);
  });

  test('dispositivo não cadastrado devolve 400 DEVICE_NOT_REGISTERED', async () => {
    const loginName = await createUser({ suffix: 'dev' });

    const { status, body } = await login(loginName, PASSWORD, { deviceId: 'NAO-EXISTE-99' });

    assert.equal(status, 400);
    assert.equal(body.code, 'DEVICE_NOT_REGISTERED');
  });

  test('corpo inválido devolve 400 com código de validação', async () => {
    const { status, body } = await postJson('/api/v1/auth/login', { login: 42 });

    assert.equal(status, 400);
    assert.equal(body.code, 'DADOS_INVALIDOS');
  });

  test('erro de login é gravado na auditoria, sem a senha', async () => {
    const loginName = await createUser({ suffix: 'aud' });
    await login(loginName, WRONG_PASSWORD);

    const { rows } = await pool.query(
      `SELECT action, details::text AS details FROM audit_logs
       WHERE entity = 'app_users' AND entity_id = $1 AND action = 'LOGIN_FAILED'`,
      [loginName],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].details.includes(WRONG_PASSWORD), false);
  });
});

describe('sessão (GET /api/v1/users/me e POST /api/v1/auth/logout)', () => {
  test('sem token devolve 401', async () => {
    const { status, body } = await getJson('/api/v1/users/me');

    assert.equal(status, 401);
    assert.equal(body.code, 'NAO_AUTENTICADO');
  });

  test('com token válido devolve nome e função', async () => {
    const loginName = await createUser({ suffix: 'me' });
    const { body: session } = await login(loginName);

    const { status, body } = await getJson('/api/v1/users/me', session.token);

    assert.equal(status, 200);
    assert.equal(body.login, loginName);
    assert.equal(body.fullName, 'Usuário de Teste');
    assert.equal(body.role, 'OPERADOR');
  });

  test('logout revoga o token', async () => {
    const loginName = await createUser({ suffix: 'out' });
    const { body: session } = await login(loginName);

    const logoutResponse = await postJson('/api/v1/auth/logout', {}, session.token);
    const afterLogout = await getJson('/api/v1/users/me', session.token);

    assert.equal(logoutResponse.status, 204);
    assert.equal(afterLogout.status, 401);
  });

  test('usuário desativado perde o acesso mesmo com token ainda não expirado', async () => {
    const loginName = await createUser({ suffix: 'off' });
    const { body: session } = await login(loginName);
    await pool.query('UPDATE app_users SET is_active = FALSE WHERE login = $1', [loginName]);

    const { status } = await getJson('/api/v1/users/me', session.token);

    assert.equal(status, 401);
  });
});
