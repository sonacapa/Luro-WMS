// Mapa de ocupação: cada posição do layout com a carga que está nela (spec, seção 8.1 "Mapa").
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

const PASSWORD = 'Teste@Mapa2026';
const RUN_ID = Date.now().toString(36);
const createdLogins = [];
let server;
let baseUrl;

async function createUser(role) {
  const login = `mapa${role.toLowerCase().replace('_', '')}${RUN_ID}${createdLogins.length}`.toLowerCase().slice(0, 40);
  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  await pool.query(
    `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
     VALUES ($1, 'Usuário de Mapa', $2, $3, FALSE, NOW() + INTERVAL '90 days')`,
    [login, role, passwordHash],
  );
  createdLogins.push(login);
  return login;
}

async function signIn(loginName) {
  const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: loginName, password: PASSWORD }),
  });
  return (await response.json()).token;
}

async function getMapa(token) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(`${baseUrl}/api/v1/warehouse/map`, { headers });
  return { status: response.status, body: await response.json().catch(() => null) };
}

before(async () => {
  await new Promise((resolve) => {
    server = createApp().listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  for (const loginName of createdLogins) {
    await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = $1)', [loginName]);
    await pool.query('DELETE FROM app_users WHERE login = $1', [loginName]);
  }
  await pool.end();
});

describe('GET /api/v1/warehouse/map', () => {
  test('sem login devolve 401', async () => {
    const { status } = await getMapa(null);
    assert.equal(status, 401);
  });

  test('coletor vê e pesquisa o mapa de ocupação', async () => {
    const { status } = await getMapa(await signIn(await createUser('COLETOR')));
    assert.equal(status, 200);
  });

  test('conta da TV não vê o mapa de ocupação (403)', async () => {
    const { status } = await getMapa(await signIn(await createUser('GESTOR_TV')));
    assert.equal(status, 403);
  });

  test('operador vê todas as posições com a carga de cada uma', async () => {
    const { status, body } = await getMapa(await signIn(await createUser('OPERADOR')));

    assert.equal(status, 200);
    assert.ok(body.slots.length >= 4980, `posições: ${body.slots.length}`);
    const ocupadas = body.slots.filter((s) => s.lpn !== null);
    assert.ok(ocupadas.length > 0);
    assert.ok(ocupadas.every((s) => typeof s.regime === 'string' && typeof s.status === 'string'));
  });

  test('cada posição vem com rua, rack, nível e posição do endereço', async () => {
    const { body } = await getMapa(await signIn(await createUser('AUDITOR')));
    const posicao = body.slots.find((s) => s.rua === 'CORREDOR01' && s.rack === 'A' && s.nivel === 1 && s.posicao === 1);

    assert.ok(posicao, 'posição CORREDOR01-A-N01-P01 deve existir');
    assert.equal(posicao.zona, 'CORR_ALF');
  });
});

describe('embalagem da carga', () => {
  test('cada posição ocupada traz a embalagem da carga', async () => {
    const { body } = await getMapa(await signIn(await createUser('OPERADOR')));
    const ocupada = body.slots.find((s) => s.lpn !== null);
    assert.ok('embalagem' in ocupada);
  });
});

describe('agendamento e layout atual', () => {
  test('carga reservada informa o agendamento a que pertence', async () => {
    const { body } = await getMapa(await signIn(await createUser('OPERADOR')));
    const reservada = body.slots.find((s) => s.agendamento);
    assert.ok(reservada, 'deve haver carga com agendamento');
    assert.match(reservada.agendamento, /^AGD-/);
  });

  test('GET /layout/atual devolve o layout importado do editor', async () => {
    const token = await signIn(await createUser('COORDENADOR'));
    const response = await fetch(`${baseUrl}/api/v1/layout/atual`, { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.versao, 1);
    assert.ok(Array.isArray(body.prateleiras));
  });
});

describe('bloqueio da carga', () => {
  test('cada posição informa se a carga está bloqueada (retida)', async () => {
    const { body } = await getMapa(await signIn(await createUser('OPERADOR')));
    const ocupada = body.slots.find((s) => s.lpn !== null);
    assert.equal(typeof ocupada.bloqueada, 'boolean');
  });
});

describe('código curto da posição', () => {
  test('cada posição tem código no formato P-2002 (prateleira, posição, nível)', async () => {
    const { body } = await getMapa(await signIn(await createUser('OPERADOR')));
    const posicao = body.slots.find((s) => s.rack === 'A' && s.nivel === 2 && s.posicao === 20);
    assert.ok(posicao, 'posição 20 do nível 2 da prateleira A deve existir');
    assert.equal(posicao.codigoCurto, 'A-2002');
  });
});
