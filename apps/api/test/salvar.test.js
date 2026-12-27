// Salvar layout no banco (ADM). Prateleira com carga não muda de tamanho nem some.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { codeFromName } from '../src/layout/importar.js';
import { conferirPosicao, posicaoPorCodigo } from '../src/coletor/service.js';
import { layoutAtual } from '../src/layout/service.js';
import { adicionarCorredor, mudarCorredor, mudarPrateleira, removerCorredor } from '../../map-dashboard/src/layout/plano.js';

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

// Tira do banco o que o teste criou, com o movimento que prendia a posição.
async function limpar(corredores, prateleiras, movimento) {
  await pool.query('ALTER TABLE unit_movements DISABLE TRIGGER USER').catch(() => {});
  await pool.query('DELETE FROM unit_movements WHERE id = $1', [movimento]);
  await pool.query('ALTER TABLE unit_movements ENABLE TRIGGER USER').catch(() => {});
  await pool.query('DELETE FROM warehouse_slots WHERE street_code = ANY($1)', [corredores.map(codeFromName)]);
  await pool.query('DELETE FROM warehouse_racks WHERE rack_code = ANY($1)', [prateleiras.map(codeFromName)]);
  await pool.query('DELETE FROM warehouse_streets WHERE street_code = ANY($1)', [corredores.map(codeFromName)]);
}

const mover = async (endereco) => (await pool.query(
  `INSERT INTO unit_movements (unit_id, to_slot_id, movement_type, actor_user)
   SELECT (SELECT id FROM inventory_units LIMIT 1), id, 'PUTAWAY', 'teste' FROM warehouse_slots WHERE slot_code = $1 RETURNING id`, [endereco])).rows[0].id;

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

  test('corredor com carga cresce; diminuir só tira posição vazia (409 se a carga ficaria de fora)', async () => {
    const token = await signIn(await createUser('ADMIN'));
    const base = (await ultimoSnapshot()) ?? { versao: 1, zonas: [], ruas: [], prateleiras: [] };
    const nome = `Cresce ${RUN_ID}`;
    const nomes = [`CR${RUN_ID}`];
    const com = adicionarCorredor(base, { nome, nomes, alfandegado: true, lados: 1, vaos: 2, niveis: 2 });
    const id = com.ruas.at(-1).id;
    assert.equal((await salvar(token, com)).status, 201);
    const { rows: [unidade] } = await pool.query("SELECT id, current_slot_id FROM inventory_units WHERE status = 'DISPONIVEL' AND current_slot_id IS NOT NULL LIMIT 1");
    const cheia = await posicaoPorCodigo(pool, `${codeFromName(nomes[0])}-0301`);
    await pool.query('UPDATE inventory_units SET current_slot_id = $2 WHERE id = $1', [unidade.id, cheia.id]);
    try {
      assert.equal((await salvar(token, mudarCorredor(com, id, { vaos: 5, niveis: 4 }))).status, 201);
      const { rows: [{ total }] } = await pool.query('SELECT COUNT(*)::int AS total FROM warehouse_slots WHERE street_code = $1 AND is_active', [codeFromName(nome)]);
      assert.equal(total, 40);
      assert.equal((await posicaoPorCodigo(pool, `${codeFromName(nomes[0])}-0301`)).id, cheia.id, 'a carga continua na mesma posição');
      assert.equal((await salvar(token, mudarCorredor(com, id, { vaos: 2, niveis: 1 }))).status, 201);
      const { status, body } = await salvar(token, mudarCorredor(com, id, { vaos: 1, niveis: 1 }));
      assert.equal(status, 409);
      assert.equal(body.code, 'RACK_COM_UNIDADE');
      assert.match(body.detail, /posições que sairiam/);
    } finally {
      await pool.query('UPDATE inventory_units SET current_slot_id = $2 WHERE id = $1', [unidade.id, unidade.current_slot_id]);
    }
    assert.equal((await salvar(token, base)).status, 201);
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

    await limpar([nome], nomes, mov.id);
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

  test('corredor usado que troca de nome, sai e volta em outra zona: código curto vale e nenhuma posição falta', async () => {
    const token = await signIn(await createUser('ADMIN'));
    const base = (await ultimoSnapshot()) ?? { versao: 1, zonas: [], ruas: [], prateleiras: [] };
    const [nome, outro] = [`Volta ${RUN_ID}`, `Novo ${RUN_ID}`];
    const nomes = [`VA${RUN_ID}`, `VB${RUN_ID}`];
    const dados = { nome, nomes, lados: 2, vaos: 2, niveis: 2 };
    const com = adicionarCorredor(base, { ...dados, alfandegado: false });
    const id = com.ruas.at(-1).id;
    assert.equal((await salvar(token, com)).status, 201);
    const curto = `${codeFromName(nomes[0])}-0101`;
    const mov = await mover((await posicaoPorCodigo(pool, curto)).slot_code);
    const antiga = await posicaoPorCodigo(pool, curto);

    assert.equal((await salvar(token, mudarCorredor(com, id, { nome: outro }))).status, 201);
    const agora = await posicaoPorCodigo(pool, curto);
    assert.equal(agora.slot_code, `${codeFromName(outro)}-${codeFromName(nomes[0])}-N01-P01`);
    assert.equal(agora.is_active, true);
    assert.equal((await conferirPosicao(pool, antiga, 'X')).recusa.motivo, 'DESTINO_INVALIDO');
    assert.equal((await conferirPosicao(pool, agora, 'X')).recusa, undefined);

    // Mesmo nome de antes, agora alfandegado: a posição com histórico volta junto.
    assert.equal((await salvar(token, adicionarCorredor(base, { ...dados, alfandegado: true }))).status, 201);
    const { rows: [conta] } = await pool.query(
      `SELECT COUNT(*)::int AS total, bool_and(z.is_bonded) AS alfandegado FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id
       WHERE s.is_active AND s.street_code = $1`, [codeFromName(nome)]);
    assert.deepEqual(conta, { total: 16, alfandegado: true });
    assert.equal((await posicaoPorCodigo(pool, curto)).id, antiga.id);

    assert.equal((await salvar(token, base)).status, 201);
    await limpar([nome, outro], nomes, mov);
  });

  test('duas prateleiras trocam de nome entre si', async () => {
    const token = await signIn(await createUser('ADMIN'));
    const base = (await ultimoSnapshot()) ?? { versao: 1, zonas: [], ruas: [], prateleiras: [] };
    const nomes = [`TX${RUN_ID}`, `TY${RUN_ID}`];
    const com = adicionarCorredor(base, { nome: `Troca ${RUN_ID}`, nomes, alfandegado: true, lados: 2, vaos: 1, niveis: 1 });
    assert.equal((await salvar(token, com)).status, 201);
    const [a, b] = com.prateleiras.slice(-2);
    const { status, body } = await salvar(token, mudarPrateleira(mudarPrateleira(com, a.id, b.nome), b.id, a.nome));
    assert.equal(status, 201, JSON.stringify(body));
    assert.equal((await salvar(token, base)).status, 201);
  });

  test('quem abriu uma versão antiga não apaga o que outra pessoa salvou (409)', async () => {
    const token = await signIn(await createUser('ADMIN'));
    const aberto = await layoutAtual();
    if (!aberto) return;
    assert.equal((await salvar(token, aberto)).status, 201);
    const { status, body } = await salvar(token, aberto);
    assert.equal(status, 409);
    assert.equal(body.code, 'LAYOUT_MUDOU');
    assert.equal((await ultimoSnapshot()).numero, undefined);
  });

  test('dado fora do limite é recusado com explicação, sem erro interno (400)', async () => {
    const token = await signIn(await createUser('ADMIN'));
    const bom = adicionarCorredor(null, { nome: 'Corredor X', nomes: ['X'], alfandegado: true, lados: 1, vaos: 1, niveis: 1 });
    const p = (parte) => ({ ...bom, prateleiras: [{ ...bom.prateleiras[0], ...parte }] });
    const casos = [p({ alturaNivel: undefined }), p({ posicoes: 2.5 }), p({ niveis: '3' }), p({ x: 1e12 }), p({ larguraPosicao: 1e6 }), p({ nome: 'P'.repeat(25) }),
      { ...bom, prateleiras: [null] }, { ...bom, ruas: [{ ...bom.ruas[0], nome: 'Corredor de produtos quimicos A1' }] }, { ...bom, ruas: [{ ...bom.ruas[0], x1: undefined }] }, { ...bom, zonas: [null] }];
    for (const caso of casos) {
      const { status, body } = await salvar(token, caso);
      assert.equal(status, 400, JSON.stringify(body));
    }
  });
});
