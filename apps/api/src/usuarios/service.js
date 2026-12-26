// CRUD de usuários (ADM). Excluir é desativar: a auditoria guarda o login, então a linha não some.
import argon2 from 'argon2';
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';

const PASSWORD_VALIDITY_DAYS = 90;
const COLUNAS = `id, login, full_name AS "fullName", role, is_active AS "isActive",
  must_change_password AS "mustChangePassword", last_login_at AS "lastLoginAt", created_at AS "createdAt",
  COALESCE(password_expires_at < NOW(), FALSE) AS "senhaVencida"`;

function naoEncontrado() {
  return new DomainError({ status: 404, code: 'USUARIO_NAO_ENCONTRADO', title: 'Usuário não encontrado' });
}

async function hashSenha(senha) {
  return argon2.hash(senha, { type: argon2.argon2id });
}

async function auditar(client, usuarioId, acao, ator, detalhes) {
  await client.query(
    `INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, details)
     VALUES ('app_users', $1, $2, $3, $4, $5)`,
    [usuarioId, acao, ator.login, ator.name, JSON.stringify(detalhes)],
  );
}

async function encerrarSessoes(client, usuarioId) {
  await client.query(
    'UPDATE app_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
    [usuarioId],
  );
}

export async function listarUsuarios() {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS} FROM app_users WHERE anonymized_at IS NULL ORDER BY login`,
  );
  return rows;
}

export async function buscarUsuario(id) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS} FROM app_users WHERE id = $1 AND anonymized_at IS NULL`,
    [id],
  );
  if (rows.length === 0) throw naoEncontrado();
  return rows[0];
}

export async function criarUsuario(dados, ator) {
  const hash = await hashSenha(dados.senhaInicial);
  return inTransaction(ator, async (client) => {
    try {
      const { rows } = await client.query(
        `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
         VALUES ($1, $2, $3, $4, TRUE, NOW() + make_interval(days => $5))
         RETURNING id`,
        [dados.login, dados.fullName, dados.role, hash, PASSWORD_VALIDITY_DAYS],
      );
      await auditar(client, rows[0].id, 'USUARIO_CRIADO', ator, { login: dados.login, role: dados.role });
      return buscarNoCliente(client, rows[0].id);
    } catch (error) {
      if (error.code === '23505') {
        throw new DomainError({ status: 409, code: 'LOGIN_EXISTENTE', title: 'Já existe um usuário com este login' });
      }
      throw error;
    }
  });
}

async function buscarNoCliente(client, id) {
  const { rows } = await client.query(`SELECT ${COLUNAS} FROM app_users WHERE id = $1`, [id]);
  return rows[0];
}

export async function atualizarUsuario(id, mudancas, ator) {
  if (id === ator.id && mudancas.isActive === false) {
    throw new DomainError({
      status: 400, code: 'AUTO_DESATIVACAO', title: 'Você não pode desativar a sua própria conta',
    });
  }
  await buscarUsuario(id);
  return inTransaction(ator, async (client) => {
    const campos = [];
    const valores = [id];
    const mapa = { fullName: 'full_name', role: 'role', isActive: 'is_active' };
    for (const [chave, valor] of Object.entries(mudancas)) {
      valores.push(valor);
      campos.push(`${mapa[chave]} = $${valores.length}`);
    }
    campos.push('updated_at = NOW()');
    await client.query(`UPDATE app_users SET ${campos.join(', ')} WHERE id = $1`, valores);
    if (mudancas.isActive === false) await encerrarSessoes(client, id);
    await auditar(client, id, 'USUARIO_ATUALIZADO', ator, mudancas);
    return buscarNoCliente(client, id);
  });
}

export async function redefinirSenhaDoUsuario(id, senhaInicial, ator) {
  await buscarUsuario(id);
  const hash = await hashSenha(senhaInicial);
  return inTransaction(ator, async (client) => {
    await client.query(
      `UPDATE app_users
       SET password_hash = $2, must_change_password = TRUE, password_changed_at = NOW(),
           password_expires_at = NOW() + make_interval(days => $3), failed_login_count = 0, locked_until = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [id, hash, PASSWORD_VALIDITY_DAYS],
    );
    await encerrarSessoes(client, id);
    await auditar(client, id, 'SENHA_REDEFINIDA', ator, {});
    return buscarNoCliente(client, id);
  });
}

export async function desativarUsuario(id, ator) {
  return atualizarUsuario(id, { isActive: false }, ator);
}

export async function trocarSenhaPropria(usuarioId, { senhaAtual, novaSenha }, ator) {
  const { rows } = await pool.query(
    'SELECT password_hash FROM app_users WHERE id = $1 AND is_active',
    [usuarioId],
  );
  if (rows.length === 0) throw naoEncontrado();
  const confere = await argon2.verify(rows[0].password_hash, senhaAtual);
  if (!confere) {
    throw new DomainError({ status: 400, code: 'SENHA_ATUAL_INCORRETA', title: 'A senha atual está incorreta' });
  }
  const hash = await hashSenha(novaSenha);
  await inTransaction(ator, async (client) => {
    await client.query(
      `UPDATE app_users
       SET password_hash = $2, must_change_password = FALSE, password_changed_at = NOW(),
           password_expires_at = NOW() + make_interval(days => $3), updated_at = NOW()
       WHERE id = $1`,
      [usuarioId, hash, PASSWORD_VALIDITY_DAYS],
    );
    await auditar(client, usuarioId, 'SENHA_TROCADA', ator, {});
  });
}
