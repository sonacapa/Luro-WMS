// Coletor: carregamento 3-way, endereçamento, transferência, busca e replay por Idempotency-Key.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

const SENHA = 'Teste@Coletor2026';
const RUN = Date.now().toString(36).toUpperCase();
const lpnsCriados = [];
const docasCriadas = [];
let server;
let base;
let token;

async function criarUsuario() {
  const login = `col${RUN.toLowerCase()}`.slice(0, 40);
  const hash = await argon2.hash(SENHA, { type: argon2.argon2id });
  await pool.query(
    `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
     VALUES ($1, 'Conferente de teste', 'OPERADOR', $2, FALSE, NOW() + INTERVAL '90 days')
     ON CONFLICT (login) DO NOTHING`,
    [login, hash],
  );
  return login;
}

async function entrar(login) {
  const r = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login, password: SENHA }),
  });
  return (await r.json()).token;
}

async function post(caminho, corpo, chave = randomUUID()) {
  const r = await fetch(`${base}/api/v1${caminho}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Idempotency-Key': chave },
    body: JSON.stringify(corpo),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

async function get(caminho) {
  const r = await fetch(`${base}/api/v1${caminho}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: r.status, body: await r.json().catch(() => null) };
}

function lpn(nome) {
  const codigo = `LPN-TST-${RUN}-${nome}`;
  lpnsCriados.push(codigo);
  return codigo;
}

async function criarUnidade(codigo, { slot = null, status = 'RESERVADA_CARGA', regime = 'NACIONAL' } = {}) {
  await pool.query(
    `INSERT INTO inventory_units (lpn, customs_regime, status, current_slot_id, volumes)
     VALUES ($1, $2, $3, $4, 1)`,
    [codigo, regime, status, slot],
  );
  const { rows } = await pool.query('SELECT id FROM inventory_units WHERE lpn = $1', [codigo]);
  return rows[0].id;
}

async function criarAgendamento(doca, status, unidades) {
  docasCriadas.push(doca);
  const { rows } = await pool.query(
    `INSERT INTO load_appointments (appointment_code, plate, dock_code, status, scheduled_window_at)
     VALUES ($1, 'TST0001', $2, $3, NOW()) RETURNING id`,
    [`AGD-${doca}`, doca, status],
  );
  for (const unitId of unidades) {
    await pool.query(
      'INSERT INTO appointment_items (appointment_id, unit_id, expected_qty, picked_qty) VALUES ($1, $2, 1, 0)',
      [rows[0].id, unitId],
    );
  }
  return rows[0].id;
}

// Posição ativa, vazia agora, dentro ou fora de zona alfandegada. Cada teste pega a sua.
async function slotLivre(alfandegada = true) {
  const { rows } = await pool.query(
    `SELECT s.id FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id
     WHERE s.is_active AND s.slot_type = 'RACK' AND z.is_bonded = $1
       AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id)
     ORDER BY s.slot_code LIMIT 1`,
    [alfandegada],
  );
  return rows[0].id;
}

async function codigoDoSlot(id) {
  const { rows } = await pool.query('SELECT slot_code FROM warehouse_slots WHERE id = $1', [id]);
  return rows[0].slot_code;
}

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  token = await entrar(await criarUsuario());
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  const { rows } = await pool.query('SELECT id FROM inventory_units WHERE lpn = ANY($1)', [lpnsCriados]);
  const ids = rows.map((r) => r.id);
  await pool.query('DELETE FROM unit_locks WHERE unit_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM unit_movements WHERE unit_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM appointment_items WHERE unit_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM load_appointments WHERE dock_code = ANY($1)', [docasCriadas]);
  await pool.query('DELETE FROM inventory_units WHERE id = ANY($1)', [ids]);
  await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login LIKE $1)', [`col${RUN.toLowerCase()}%`]);
  await pool.query('DELETE FROM app_users WHERE login LIKE $1', [`col${RUN.toLowerCase()}%`]);
  await pool.end();
});

describe('acesso e cabeçalhos', () => {
  test('mutação sem Idempotency-Key responde 400', async () => {
    const r = await fetch(`${base}/api/v1/collector/enderecamento`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ lpn: 'X', destino: 'Y' }),
    });
    assert.equal(r.status, 400);
    assert.equal((await r.json()).code, 'IDEMPOTENCY_KEY_INVALIDA');
  });

  test('sem login responde 401', async () => {
    const r = await fetch(`${base}/api/v1/collector/inicio`);
    assert.equal(r.status, 401);
  });
});

describe('carregamento 3-way (conferente)', () => {
  test('bipagem correta nas três etapas é ALLOW e fecha o carregamento', async () => {
    const doca = `DOC-A-${RUN}`;
    const posicao = await codigoDoSlot((await slotLivre()));
    const unidade = await criarUnidade(lpn('C1'), { slot: (await slotLivre()) });
    await criarAgendamento(doca, 'EM_DOCA', [unidade]);

    const r = await post('/collector/carregamento', { doca, lpn: lpn('C1'), endereco: posicao });
    assert.equal(r.status, 200);
    assert.equal(r.body.resultado, 'ALLOW');

    const { rows } = await pool.query(
      `SELECT u.status AS unidade, la.status AS agenda, la.loading_finished_at IS NOT NULL AS fechou
       FROM inventory_units u JOIN appointment_items ai ON ai.unit_id = u.id
       JOIN load_appointments la ON la.id = ai.appointment_id WHERE u.id = $1`, [unidade]);
    assert.equal(rows[0].unidade, 'CARREGADA');
    assert.equal(rows[0].agenda, 'CONFERIDO');
    assert.equal(rows[0].fechou, true);
  });

  test('endereço diferente do real é DENY com o endereço correto na mensagem', async () => {
    const doca = `DOC-B-${RUN}`;
    const unidade = await criarUnidade(lpn('C2'), { slot: (await slotLivre()) });
    await criarAgendamento(doca, 'EM_DOCA', [unidade]);
    const errado = await codigoDoSlot((await slotLivre()));
    const r = await post('/collector/carregamento', { doca, lpn: lpn('C2'), endereco: errado });
    assert.equal(r.body.resultado, 'DENY');
    assert.equal(r.body.motivo, 'ENDERECO_DIVERGENTE');
    assert.equal(r.body.campo, 'endereco');
  });

  test('doca sem carregamento em andamento é DENY', async () => {
    const r = await post('/collector/carregamento', { doca: `DOC-NADA-${RUN}`, lpn: lpn('C3'), endereco: 'X' });
    assert.equal(r.body.motivo, 'SEM_AGENDAMENTO_NA_DOCA');
  });

  test('LPN de outro agendamento é DENY', async () => {
    const doca = `DOC-C-${RUN}`;
    await criarAgendamento(doca, 'EM_DOCA', []);
    const unidade = await criarUnidade(lpn('C4'), { slot: (await slotLivre()) });
    const r = await post('/collector/carregamento', { doca, lpn: lpn('C4'), endereco: await codigoDoSlot((await slotLivre())) });
    assert.equal(typeof unidade, 'string');
    assert.equal(r.body.motivo, 'LPN_FORA_DO_AGENDAMENTO');
  });

  test('LPN bloqueado não é carregado', async () => {
    const doca = `DOC-D-${RUN}`;
    const unidade = await criarUnidade(lpn('C5'), { slot: (await slotLivre()) });
    await criarAgendamento(doca, 'EM_DOCA', [unidade]);
    await pool.query(
      `INSERT INTO unit_locks (unit_id, lock_type, reason, applied_by) VALUES ($1, 'BLOQ_MAPA', 'teste de bloqueio', 'teste')`,
      [unidade],
    );
    const r = await post('/collector/carregamento', { doca, lpn: lpn('C5'), endereco: await codigoDoSlot((await slotLivre())) });
    assert.equal(r.body.motivo, 'UNIDADE_BLOQUEADA');
  });

  test('replay com a mesma chave devolve o mesmo resultado sem gravar de novo', async () => {
    const chave = randomUUID();
    const doca = `DOC-E-${RUN}`;
    const unidade = await criarUnidade(lpn('C6'), { slot: (await slotLivre()) });
    await criarAgendamento(doca, 'EM_DOCA', [unidade]);
    const corpo = { doca, lpn: lpn('C6'), endereco: await codigoDoSlot((await slotLivre())) };
    const primeiro = await post('/collector/carregamento', corpo, chave);
    const segundo = await post('/collector/carregamento', corpo, chave);
    assert.deepEqual(segundo.body, primeiro.body);
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM collector_operations WHERE idempotency_key = $1', [chave]);
    assert.equal(rows[0].n, 1);
  });
});

describe('endereçamento e transferência (operador)', () => {
  test('sugestão devolve uma posição vazia', async () => {
    const r = await get('/collector/sugestao');
    assert.equal(r.status, 200);
    assert.equal(typeof r.body.endereco, 'string');
  });

  test('endereçar unidade sem posição para posição vazia é ALLOW', async () => {
    const unidade = await criarUnidade(lpn('E1'), { slot: null, status: 'DESOVA_PENDENTE' });
    const destino = await codigoDoSlot((await slotLivre()));
    const r = await post('/collector/enderecamento', { lpn: lpn('E1'), destino });
    assert.equal(r.body.resultado, 'ALLOW');
    const { rows } = await pool.query('SELECT status, current_slot_id IS NOT NULL AS tem FROM inventory_units WHERE id = $1', [unidade]);
    assert.equal(rows[0].status, 'DISPONIVEL');
    assert.equal(rows[0].tem, true);
  });

  test('endereçar para posição ocupada é DENY', async () => {
    const ocupada = await slotLivre();
    await criarUnidade(lpn('E2a'), { slot: ocupada, status: 'DISPONIVEL' });
    await criarUnidade(lpn('E2'), { slot: null, status: 'DESOVA_PENDENTE' });
    const r = await post('/collector/enderecamento', { lpn: lpn('E2'), destino: await codigoDoSlot(ocupada) });
    assert.equal(r.body.motivo, 'DESTINO_OCUPADO');
  });

  test('carga DTA para zona não alfandegada é DENY (R-03)', async () => {
    await criarUnidade(lpn('E3'), { slot: null, status: 'DESOVA_PENDENTE', regime: 'DTA' });
    const r = await post('/collector/enderecamento', { lpn: lpn('E3'), destino: await codigoDoSlot(await slotLivre(false)) });
    assert.equal(r.body.motivo, 'REGIME_EXIGE_ZONA_ALFANDEGADA');
  });

  test('transferência com origem errada é DENY', async () => {
    await criarUnidade(lpn('T1'), { slot: (await slotLivre()), status: 'DISPONIVEL' });
    const r = await post('/collector/transferencia', {
      lpn: lpn('T1'), origem: await codigoDoSlot((await slotLivre())), destino: await codigoDoSlot((await slotLivre())),
    });
    assert.equal(r.body.motivo, 'ORIGEM_DIVERGENTE');
  });

  test('transferência correta muda a posição e mantém o status', async () => {
    const origem = await slotLivre();
    const unidade = await criarUnidade(lpn('T2'), { slot: origem, status: 'RESERVADA_CARGA' });
    const destino = await slotLivre();
    const r = await post('/collector/transferencia', {
      lpn: lpn('T2'), origem: await codigoDoSlot(origem), destino: await codigoDoSlot(destino),
    });
    assert.equal(r.body.resultado, 'ALLOW');
    const { rows } = await pool.query('SELECT status, current_slot_id FROM inventory_units WHERE id = $1', [unidade]);
    assert.equal(rows[0].status, 'RESERVADA_CARGA');
    assert.equal(rows[0].current_slot_id, destino);
  });
});

describe('busca e início', () => {
  test('busca por LPN e por endereço', async () => {
    const posicao = await slotLivre();
    const unidade = await criarUnidade(lpn('B1'), { slot: posicao });
    const porLpn = await get(`/collector/busca?q=${lpn('B1')}`);
    assert.equal(porLpn.body.tipo, 'LPN');
    assert.equal(porLpn.body.itens[0].lpn, lpn('B1'));
    const porEndereco = await get(`/collector/busca?q=${await codigoDoSlot(posicao)}`);
    assert.equal(porEndereco.body.tipo, 'ENDERECO');
    assert.ok(porEndereco.body.itens.some((i) => i.lpn === lpn('B1')));
    assert.equal(typeof unidade, 'string');
  });

  test('início lista os carregamentos de hoje', async () => {
    const r = await get('/collector/inicio');
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body));
  });
});
