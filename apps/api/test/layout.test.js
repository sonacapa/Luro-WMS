// Layout do armazém pela API (spec, seções 8.1, 9.4 e 12). Usa a zona NAO_ALF do cenário e coordenadas longe das existentes.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

const PASSWORD = 'Teste@Layout2026';
const RUN_ID = Date.now().toString(36);
const STREET_CODE = `T${RUN_ID}`.toUpperCase().slice(0, 24);
const ZONE_CODE = 'NAO_ALF';
const createdLogins = [];
let userCounter = 0;

let server;
let baseUrl;

async function createUser(role) {
  userCounter += 1;
  const login = `lay${role.toLowerCase().replace('_', '')}${RUN_ID}${userCounter}`.slice(0, 40);
  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  await pool.query(
    `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password,
                            password_expires_at)
     VALUES ($1, 'Usuário de Layout', $2, $3, FALSE, NOW() + INTERVAL '90 days')`,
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

async function call(method, path, token, body) {
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${baseUrl}/api/v1${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

function rackBody(overrides = {}) {
  return {
    zoneCode: ZONE_CODE,
    streetCode: STREET_CODE,
    rackCode: 'RK1',
    rackType: 'PRATELEIRA',
    levelsCount: 2,
    positionsPerLevel: 3,
    posX: 500,
    posY: 500,
    rotationDeg: 0,
    widthM: 6,
    depthM: 1.2,
    heightM: 4,
    capacityKgPos: 800,
    ...overrides,
  };
}

before(async () => {
  await new Promise((resolve) => {
    server = createApp().listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.query(
    `DELETE FROM warehouse_slots WHERE rack_id IN (
       SELECT r.id FROM warehouse_racks r JOIN warehouse_streets st ON st.id = r.street_id
       WHERE st.street_code = $1)`,
    [STREET_CODE],
  );
  await pool.query(
    `DELETE FROM warehouse_racks WHERE street_id IN (SELECT id FROM warehouse_streets WHERE street_code = $1)`,
    [STREET_CODE],
  );
  await pool.query('DELETE FROM warehouse_streets WHERE street_code = $1', [STREET_CODE]);
  for (const loginName of createdLogins) {
    await pool.query(
      'DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = $1)',
      [loginName],
    );
    await pool.query('DELETE FROM app_users WHERE login = $1', [loginName]);
  }
  await pool.end();
});

describe('quem pode mexer no layout', () => {
  test('operador não cria rua (403)', async () => {
    const token = await signIn(await createUser('OPERADOR'));
    const { status, body } = await call('POST', '/layout/streets', token, {
      zoneCode: ZONE_CODE, streetCode: `X${RUN_ID}`,
    });

    assert.equal(status, 403);
    assert.equal(body.code, 'PERFIL_SEM_PERMISSAO');
  });

  test('coletor vê o layout, mas não edita (403)', async () => {
    const token = await signIn(await createUser('COLETOR'));
    const leitura = await call('GET', '/layout/zones', token);
    const edicao = await call('POST', '/layout/streets', token, { zoneCode: ZONE_CODE, streetCode: `X${RUN_ID}` });

    assert.equal(leitura.status, 200);
    assert.equal(edicao.status, 403);
  });

  test('coordenador vê o layout, mas não edita: só o ADM edita (403)', async () => {
    const token = await signIn(await createUser('COORDENADOR'));
    const { status, body } = await call('POST', '/layout/streets', token, { zoneCode: ZONE_CODE, streetCode: `Y${RUN_ID}` });

    assert.equal(status, 403);
    assert.equal(body.code, 'PERFIL_SEM_PERMISSAO');
  });

  test('gestor da TV não lê o layout (403)', async () => {
    const token = await signIn(await createUser('GESTOR_TV'));
    const { status } = await call('GET', '/layout/zones', token);

    assert.equal(status, 403);
  });
});

describe('coordenador monta o layout', () => {
  let token;

  before(async () => {
    token = await signIn(await createUser('ADMIN'));
  });

  test('cria rua e rack, e o rack gera as posições', async () => {
    const street = await call('POST', '/layout/streets', token, {
      zoneCode: ZONE_CODE, streetCode: STREET_CODE, posX: 500, posY: 490, rotationDeg: 0,
    });
    assert.equal(street.status, 201);

    const rack = await call('POST', '/layout/racks', token, rackBody());

    assert.equal(rack.status, 201);
    assert.equal(rack.body.rack.rackCode, 'RK1');
    assert.equal(rack.body.positionsGenerated, 6);
  });

  test('o layout lido mostra o rack com as posições geradas', async () => {
    const { status, body } = await call('GET', '/layout/zones', token);
    const zone = body.find((z) => z.zoneCode === ZONE_CODE);
    const street = zone.streets.find((s) => s.streetCode === STREET_CODE);
    const rack = street.racks.find((r) => r.rackCode === 'RK1');

    assert.equal(status, 200);
    assert.equal(rack.positionsTotal, 6);
    assert.equal(rack.levelsCount, 2);
    assert.equal(rack.positionsPerLevel, 3);
  });

  test('rack sobreposto é recusado com 409 RACK_SOBREPOSTO', async () => {
    const { status, body } = await call('POST', '/layout/racks', token,
      rackBody({ rackCode: 'RK2', posX: 503 }));

    assert.equal(status, 409);
    assert.equal(body.code, 'RACK_SOBREPOSTO');
  });

  test('rack encostado é aceito', async () => {
    const { status } = await call('POST', '/layout/racks', token,
      rackBody({ rackCode: 'RK3', posX: 506, widthM: 2 }));

    assert.equal(status, 201);
  });

  test('posição fora da grade de 0,5 m é recusada (400)', async () => {
    const { status, body } = await call('POST', '/layout/racks', token,
      rackBody({ rackCode: 'RK4', posX: 520.3 }));

    assert.equal(status, 400);
    assert.equal(body.code, 'GEOMETRIA_INVALIDA');
  });

  test('zero níveis é recusado com 400 DADOS_INVALIDOS', async () => {
    const { status, body } = await call('POST', '/layout/racks', token,
      rackBody({ rackCode: 'RK5', levelsCount: 0 }));

    assert.equal(status, 400);
    assert.equal(body.code, 'DADOS_INVALIDOS');
  });

  test('publicar layout devolve o número da versão e grava a auditoria', async () => {
    const { status, body } = await call('POST', '/layout/publish', token);

    assert.equal(status, 200);
    assert.equal(typeof body.version, 'number');

    const { rows } = await pool.query(
      `SELECT actor_user FROM audit_logs WHERE entity = 'layout_versions' AND entity_id = $1`,
      [String(body.version)],
    );
    assert.equal(rows.length, 1);
  });
});
