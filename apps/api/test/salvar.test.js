// Salvar layout no banco (ADM). Prateleira com carga não muda de tamanho nem some.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { codeFromName } from '../src/layout/importar.js';
import { adicionarCorredor, mudarCorredor, removerCorredor } from '../../map-dashboard/src/layout/plano.js';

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

  test('corredor: cria, encolhe, troca de zona, sai do armazém e volta', async () => {
    const token = await signIn(await createUser('ADMIN'));
    const base = (await ultimoSnapshot()) ?? { versao: 1, zonas: [], ruas: [], prateleiras: [] };
    const nome = `Teste ${RUN_ID}`;
    const nomes = [`TA${RUN_ID}`, `TB${RUN_ID}`];
    const com = adicionarCorredor(base, { nome, nomes, alfandegado: true, lados: 2, vaos: 3, niveis: 2 });
    const id = com.ruas.at(-1).id;
    const doBanco = async () => (await pool.query(
      `SELECT s.slot_code, s.is_active, z.is_bonded FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id
       WHERE s.street_code = $1 ORDER BY 1`, [codeFromName(nome)])).rows;
    const ativas = async () => (await doBanco()).filter((s) => s.is_active);

    assert.equal((await salvar(token, com)).status, 201);
    assert.equal((await ativas()).length, 24);

    // Uma posição do fundo já teve movimento: ela não pode ser apagada, só desativada.
    const fundo = `${codeFromName(nome)}-${codeFromName(nomes[0])}-N02-P06`;
    const { rows: [mov] } = await pool.query(
      `INSERT INTO unit_movements (unit_id, to_slot_id, movement_type, actor_user)
       SELECT (SELECT id FROM inventory_units LIMIT 1), id, 'PUTAWAY', 'teste' FROM warehouse_slots WHERE slot_code = $1 RETURNING id`, [fundo]);
    const menor = mudarCorredor(com, id, { vaos: 2, alfandegado: false });
    assert.equal((await salvar(token, menor)).status, 201);
    assert.equal((await ativas()).length, 16);
    assert.ok((await ativas()).every((s) => !s.is_bonded));
    assert.equal((await doBanco()).find((s) => s.slot_code === fundo).is_active, false);

    assert.equal((await salvar(token, com)).status, 201);
    assert.equal((await ativas()).length, 24, 'a posição com histórico volta');
    assert.ok((await ativas()).every((s) => s.is_bonded));

    assert.equal((await salvar(token, removerCorredor(com, id))).status, 201);
    assert.equal((await ativas()).length, 0);
    assert.equal((await doBanco()).length, 1);

    await pool.query('ALTER TABLE unit_movements DISABLE TRIGGER USER').catch(() => {});
    await pool.query('DELETE FROM unit_movements WHERE id = $1', [mov.id]);
    await pool.query('ALTER TABLE unit_movements ENABLE TRIGGER USER').catch(() => {});
    await pool.query('DELETE FROM warehouse_slots WHERE street_code = $1', [codeFromName(nome)]);
    await pool.query('DELETE FROM warehouse_racks WHERE rack_code = ANY($1)', [nomes.map(codeFromName)]);
    await pool.query('DELETE FROM warehouse_streets WHERE street_code = $1', [codeFromName(nome)]);
  });

  test('nome de corredor ou de prateleira repetido não salva (400)', async () => {
    const token = await signIn(await createUser('ADMIN'));
    const um = adicionarCorredor(null, { nome: 'Corredor X', nomes: ['X'], alfandegado: true, lados: 1, vaos: 1, niveis: 1 });
    const corredor = adicionarCorredor(um, { nome: 'corredor x', nomes: ['Y'], alfandegado: true, lados: 1, vaos: 1, niveis: 1 });
    const prateleira = adicionarCorredor(um, { nome: 'Corredor Y', nomes: ['x'], alfandegado: true, lados: 1, vaos: 1, niveis: 1 });
    for (const [layout, texto] of [[corredor, /repetido em corredor/], [prateleira, /repetido em prateleira/]]) {
      const { status, body } = await salvar(token, layout);
      assert.equal(status, 400);
      assert.match(body.detail, texto);
    }
  });

  test('corredor com carga não sai nem troca de zona (409)', async () => {
    const token = await signIn(await createUser('ADMIN'));
    const snapshot = await ultimoSnapshot();
    const { rows } = await pool.query(`SELECT DISTINCT s.street_code FROM warehouse_slots s JOIN inventory_units u ON u.current_slot_id = s.id WHERE s.slot_type = 'RACK'`);
    const rua = snapshot?.ruas.find((r) => rows.some((x) => x.street_code === codeFromName(r.nome)));
    if (!rua) return;
    const alfandegado = snapshot.zonas.find((z) => z.zoneCode === rua.zona)?.isBonded === true;
    for (const layout of [removerCorredor(snapshot, rua.id), mudarCorredor(snapshot, rua.id, { alfandegado: !alfandegado }), mudarCorredor(snapshot, rua.id, { nome: `Outro ${RUN_ID}` })]) {
      const { status, body } = await salvar(token, layout);
      assert.equal(status, 409);
      assert.equal(body.code, 'RACK_COM_UNIDADE');
    }
  });
});
