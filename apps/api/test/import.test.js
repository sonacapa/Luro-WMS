// Importação do layout do editor para o banco (spec, seção 9.4). Usa zona própria do teste e limpa tudo no fim.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

const PASSWORD = 'Teste@Import2026';
const RUN_ID = Date.now().toString(36).toUpperCase();
const ZONE_CODE = `IMP${RUN_ID}`.slice(0, 20);
const createdLogins = [];
let server;
let baseUrl;

async function createUser(role) {
  const login = `imp${role.toLowerCase().replace('_', '')}${RUN_ID}${createdLogins.length}`.toLowerCase().slice(0, 40);
  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  await pool.query(
    `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
     VALUES ($1, 'Usuário de Importação', $2, $3, FALSE, NOW() + INTERVAL '90 days')`,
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

async function importar(token, body) {
  const response = await fetch(`${baseUrl}/api/v1/layout/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

function layoutDeTeste() {
  return {
    versao: 1,
    zonas: [{ zoneCode: ZONE_CODE, name: 'Zona de importação de teste', isBonded: true }],
    ruas: [
      { id: 'R1', nome: 'Corredor Teste 1', x1: 0, y1: 0, x2: 10.8, y2: 0, largura: 3, zona: ZONE_CODE },
      { id: 'R2', nome: 'Corredor Teste 2', x1: 0, y1: 10, x2: 10.8, y2: 10, largura: 3, zona: ZONE_CODE },
    ],
    prateleiras: [
      { id: 'P1', nome: 'A', x: 0, y: 1.5, rotacao: 0, posicoes: 4, niveis: 3, larguraPosicao: 2.7,
        profundidade: 1.2, alturaNivel: 1.8, ruaId: 'R1', lado: 'esquerda', deslocamento: 5.4 },
      { id: 'P2', nome: 'B', x: 10.8, y: -2.7, rotacao: 180, posicoes: 4, niveis: 3, larguraPosicao: 2.7,
        profundidade: 1.2, alturaNivel: 1.8, ruaId: 'R1', lado: 'direita', deslocamento: 5.4 },
    ],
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
    `DELETE FROM warehouse_slots WHERE zone_id IN (SELECT id FROM warehouse_zones WHERE zone_code = $1)`,
    [ZONE_CODE],
  );
  await pool.query(
    `DELETE FROM warehouse_racks WHERE street_id IN (
       SELECT st.id FROM warehouse_streets st JOIN warehouse_zones z ON z.id = st.zone_id WHERE z.zone_code = $1)`,
    [ZONE_CODE],
  );
  await pool.query(
    `DELETE FROM warehouse_streets WHERE zone_id IN (SELECT id FROM warehouse_zones WHERE zone_code = $1)`,
    [ZONE_CODE],
  );
  await pool.query('DELETE FROM warehouse_zones WHERE zone_code = $1', [ZONE_CODE]);
  // A importação grava uma versão do layout; a de teste não pode ficar como "último layout" do editor.
  await pool.query("DELETE FROM layout_versions WHERE snapshot->'ruas'->0->>'zona' = $1", [ZONE_CODE]);
  for (const loginName of createdLogins) {
    await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = $1)', [loginName]);
    await pool.query('DELETE FROM app_users WHERE login = $1', [loginName]);
  }
  await pool.end();
});

describe('POST /api/v1/layout/import', () => {
  test('operador não importa layout (403)', async () => {
    const token = await signIn(await createUser('OPERADOR'));
    const { status, body } = await importar(token, layoutDeTeste());

    assert.equal(status, 403);
    assert.equal(body.code, 'PERFIL_SEM_PERMISSAO');
  });

  test('coordenador importa ruas e prateleiras: cria racks e posições no banco', async () => {
    const token = await signIn(await createUser('ADMIN'));
    const { status, body } = await importar(token, layoutDeTeste());

    assert.equal(status, 201);
    assert.equal(body.racksCreated, 2);
    assert.equal(body.streetsCreated, 2);
    assert.equal(body.positionsGenerated, 2 * 4 * 3);
  });

  test('o rack importado guarda a geometria do editor', async () => {
    const { rows } = await pool.query(
      `SELECT r.rack_code, r.width_m, r.depth_m, r.rotation_deg, r.levels_count, r.positions_per_level
       FROM warehouse_racks r JOIN warehouse_streets st ON st.id = r.street_id
       WHERE st.street_code = 'CORREDORTESTE1' AND r.rack_code = 'A'`,
    );
    assert.equal(rows.length, 1);
    assert.equal(Number(rows[0].width_m), 10.8);
    assert.equal(Number(rows[0].rotation_deg), 0);
    assert.equal(rows[0].levels_count, 3);
    assert.equal(rows[0].positions_per_level, 4);
  });

  test('importar de novo não duplica: racks existentes são pulados', async () => {
    const token = await signIn(await createUser('ADMIN'));
    const { status, body } = await importar(token, layoutDeTeste());

    assert.equal(status, 201);
    assert.equal(body.racksCreated, 0);
    assert.equal(body.racksSkipped, 2);
    assert.equal(body.positionsGenerated, 0);
  });

  test('prateleira sem rua é recusada (400)', async () => {
    const token = await signIn(await createUser('ADMIN'));
    const data = layoutDeTeste();
    data.prateleiras[0].ruaId = null;
    const { status, body } = await importar(token, data);

    assert.equal(status, 400);
    assert.equal(body.code, 'PRATELEIRA_SEM_RUA');
  });

  test('arquivo fora do formato é recusado (400)', async () => {
    const token = await signIn(await createUser('ADMIN'));
    const { status, body } = await importar(token, { versao: 1, ruas: 'não é lista' });

    assert.equal(status, 400);
    assert.equal(body.code, 'DADOS_INVALIDOS');
  });
});
