// Salvar layout no banco (ADM). Prateleira com carga não muda de tamanho nem some.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { codeFromName } from '../src/layout/importar.js';

const PASSWORD = 'Teste@Salvar2026';
const RUN_ID = Date.now().toString(36);
const createdLogins = [];
let server;
let baseUrl;

let contadorUsuarios = 0;

async function createUser(role) {
  contadorUsuarios += 1;
  const login = `salv${role.toLowerCase().replace('_', '')}${RUN_ID}${contadorUsuarios}`.slice(0, 40);
  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  await pool.query(
    `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
     VALUES ($1, 'Usuário de teste', $2, $3, FALSE, NOW() + INTERVAL '90 days')`,
    [login, role, passwordHash],
  );
  createdLogins.push(login);
  return login;
}

async function signIn(login) {
  const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login, password: PASSWORD }),
  });
  return (await response.json()).token;
}

async function salvar(token, body) {
  const response = await fetch(`${baseUrl}/api/v1/layout/salvar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function ultimoSnapshot() {
  const { rows } = await pool.query("SELECT snapshot FROM layout_versions WHERE snapshot ? 'versao' ORDER BY version_no DESC LIMIT 1");
  return rows[0]?.snapshot ?? null;
}

before(async () => {
  await new Promise((resolve) => {
    server = createApp().listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.query('DELETE FROM layout_versions WHERE published_by LIKE $1', [`salv%${RUN_ID}%`]);
  for (const login of createdLogins) {
    await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = $1)', [login]);
    await pool.query('DELETE FROM app_users WHERE login = $1', [login]);
  }
  await pool.end();
});

describe('POST /api/v1/layout/salvar', () => {
  test('operador não pode salvar o layout (403)', async () => {
    const login = await createUser('OPERADOR');
    const { status, body } = await salvar(await signIn(login), { ruas: [], prateleiras: [] });
    assert.equal(status, 403);
    assert.equal(body.code, 'PERFIL_SEM_PERMISSAO');
  });

  test('ADM salva o layout atual sem criar nem alterar prateleiras', async () => {
    const login = await createUser('ADMIN');
    const snapshot = await ultimoSnapshot();
    if (!snapshot) return;
    const { status, body } = await salvar(await signIn(login), snapshot);
    assert.equal(status, 201);
    assert.equal(body.racksCreated, 0);
    assert.equal(body.racksUpdated, 0);
    assert.equal(body.racksRemoved, 0);
  });

  test('prateleira com carga não muda de tamanho (409)', async () => {
    const login = await createUser('ADMIN');
    const snapshot = await ultimoSnapshot();
    const { rows } = await pool.query(
      `SELECT DISTINCT r.rack_code FROM warehouse_racks r
       JOIN warehouse_slots s ON s.rack_id = r.id
       JOIN inventory_units u ON u.current_slot_id = s.id
       LIMIT 1`,
    );
    if (!snapshot || rows.length === 0) return;

    const alvo = snapshot.prateleiras.find((shelf) => codeFromName(shelf.nome) === rows[0].rack_code);
    if (!alvo) return;
    const alterado = {
      ...snapshot,
      prateleiras: snapshot.prateleiras.map((shelf) =>
        shelf === alvo ? { ...shelf, posicoes: shelf.posicoes + 1 } : shelf),
    };
    const { status, body } = await salvar(await signIn(login), alterado);
    assert.equal(status, 409);
    assert.equal(body.code, 'RACK_COM_UNIDADE');
  });
});
