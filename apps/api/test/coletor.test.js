// Coletor: carregamento 3-way, endereçamento, transferência, busca e replay por Idempotency-Key.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { gerarRelatorio } from '../src/relatorios/service.js';
import { etiquetaTeste } from './_etiquetas.js';

const SENHA = 'Teste@Coletor2026';
let login;
const RUN = Date.now().toString(36).toUpperCase();
const lpnsCriados = [];
const docasCriadas = [];
let server;
let base;
let token;
const ZONA_SEP = `SEP-${RUN}`;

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
  const codigo = etiquetaTeste(`col-${nome}`);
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

// Posição da área de separação de teste, vazia agora.
async function slotSeparacaoLivre() {
  const { rows } = await pool.query(
    `SELECT s.id FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id
     WHERE z.zone_code = $1 AND s.is_active
       AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id)
     ORDER BY s.slot_code LIMIT 1`,
    [ZONA_SEP],
  );
  return rows[0].id;
}

async function codigoDoSlot(id) {
  const { rows } = await pool.query('SELECT slot_code FROM warehouse_slots WHERE id = $1', [id]);
  return rows[0].slot_code;
}

// Agendamento de saída com as unidades informadas: só carga agendada pode ser separada.
async function agendar(unidades, status = 'AGENDADO') {
  const doca = `DS${RUN}${docasCriadas.length}`.slice(0, 20);
  docasCriadas.push(doca);
  const { rows } = await pool.query(
    "INSERT INTO load_appointments (appointment_code, plate, dock_code, status, scheduled_window_at) VALUES ($1, 'SEP1A23', $1, $2, NOW()) RETURNING id, appointment_code AS codigo",
    [doca, status],
  );
  for (const u of unidades) await pool.query('INSERT INTO appointment_items (appointment_id, unit_id, expected_qty, picked_qty) VALUES ($1, $2, 1, 0)', [rows[0].id, u]);
  return rows[0].codigo;
}

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  login = await criarUsuario();
  token = await entrar(login);
  await pool.query(
    "INSERT INTO warehouse_zones (zone_code, name, zone_type, is_bonded) VALUES ($1, 'Separação de teste', 'SEPARACAO', TRUE)",
    [ZONA_SEP],
  );
  for (let i = 1; i <= 40; i += 1) {
    await pool.query(
      "INSERT INTO warehouse_slots (slot_code, zone_code, street_code, zone_id, slot_type) SELECT $1::text, $2::text, 'SEP', id, 'SEPARACAO'::slot_type FROM warehouse_zones WHERE zone_code = $2::text",
      [`${ZONA_SEP}-${String(i).padStart(2, '0')}`, ZONA_SEP],
    );
  }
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
  await pool.query('DELETE FROM warehouse_slots WHERE zone_code = $1', [ZONA_SEP]);
  await pool.query('DELETE FROM warehouse_zones WHERE zone_code = $1', [ZONA_SEP]);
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
    const r = await fetch(`${base}/api/v1/collector/terminal`);
    assert.equal(r.status, 401);
  });
});

describe('separação (conferente)', () => {
  test('tira a etiqueta da prateleira e leva para a área de separação', async () => {
    const unidade = await criarUnidade(lpn('SP1'), { slot: null, status: 'DISPONIVEL' });
    await agendar([unidade]);
    const destino = await slotSeparacaoLivre();
    const r = await post('/collector/separacao', { lpn: lpn('SP1'), destino: await codigoDoSlot(destino) });
    assert.equal(r.body.resultado, 'ALLOW');
    const { rows } = await pool.query('SELECT status, current_slot_id FROM inventory_units WHERE id = $1', [unidade]);
    assert.equal(rows[0].current_slot_id, destino);
    assert.equal(rows[0].status, 'RESERVADA_CARGA');
  });

  test('etiqueta sem agendamento, ou de agendamento que não compareceu, não é separada', async () => {
    const unidade = await criarUnidade(lpn('SA1'), { slot: null, status: 'DISPONIVEL' });
    const destino = await codigoDoSlot(await slotSeparacaoLivre());
    assert.equal((await post('/collector/separacao', { lpn: lpn('SA1'), destino })).body.motivo, 'SEM_AGENDAMENTO');
    await agendar([unidade], 'NO_SHOW');
    assert.equal((await post('/collector/separacao', { lpn: lpn('SA1'), destino })).body.motivo, 'SEM_AGENDAMENTO');
    const { rows } = await pool.query('SELECT status FROM inventory_units WHERE id = $1', [unidade]);
    assert.equal(rows[0].status, 'DISPONIVEL', 'recusada não reserva a carga');
  });

  test('a lista mostra o que falta separar e tira o que já foi separado', async () => {
    const [a, b] = [await criarUnidade(lpn('LS1'), { slot: null, status: 'RESERVADA_CARGA' }), await criarUnidade(lpn('LS2'), { slot: null, status: 'RESERVADA_CARGA' })];
    const codigo = await agendar([a, b]);
    const daAgenda = async () => (await get('/collector/separacao')).body.filter((e) => e.agendamento === codigo).map((e) => e.etiqueta);
    assert.deepEqual((await daAgenda()).sort(), [lpn('LS1'), lpn('LS2')].sort());
    await post('/collector/separacao', { lpn: lpn('LS1'), destino: await codigoDoSlot(await slotSeparacaoLivre()) });
    assert.deepEqual(await daAgenda(), [lpn('LS2')]);
  });

  test('separar para posição de prateleira é DENY', async () => {
    await agendar([await criarUnidade(lpn('SP2'), { slot: null, status: 'DISPONIVEL' })]);
    const r = await post('/collector/separacao', { lpn: lpn('SP2'), destino: await codigoDoSlot(await slotLivre()) });
    assert.equal(r.body.motivo, 'DESTINO_NAO_E_SEPARACAO');
  });

  test('etiqueta já separada não separa de novo', async () => {
    await criarUnidade(lpn('SP3'), { slot: await slotSeparacaoLivre(), status: 'RESERVADA_CARGA' });
    const r = await post('/collector/separacao', { lpn: lpn('SP3'), destino: await codigoDoSlot(await slotSeparacaoLivre()) });
    assert.equal(r.body.motivo, 'JA_SEPARADA');
  });

  test('posição de separação com limite também pergunta antes', async () => {
    const ocupada = await slotSeparacaoLivre();
    await criarUnidade(lpn('SP4a'), { slot: ocupada, status: 'RESERVADA_CARGA' });
    await agendar([await criarUnidade(lpn('SP4'), { slot: null, status: 'DISPONIVEL' })]);
    const r = await post('/collector/separacao', { lpn: lpn('SP4'), destino: await codigoDoSlot(ocupada) });
    assert.equal(r.body.motivo, 'POSICAO_COM_CARGA');
    assert.equal((await post('/collector/separacao', { lpn: lpn('SP4'), destino: await codigoDoSlot(ocupada), confirmado: r.body.etiquetas })).body.resultado, 'ALLOW');
  });

  test('Heap aceita quantas etiquetas forem preciso (sem limite no local)', async () => {
    await agendar([await criarUnidade(lpn('HP1'), { slot: null, status: 'DISPONIVEL' })]);
    await agendar([await criarUnidade(lpn('HP2'), { slot: null, status: 'DISPONIVEL' })]);
    const a1 = await post('/collector/separacao', { lpn: lpn('HP1'), destino: 'HEAP' });
    const a2 = await post('/collector/separacao', { lpn: lpn('HP2'), destino: 'HEAP' });
    assert.equal(a1.body.resultado, 'ALLOW', a1.body.mensagem);
    assert.equal(a2.body.resultado, 'ALLOW', a2.body.mensagem);
  });

  test('sugestão para separação traz a Heap (sem limite) e posições livres da área', async () => {
    const r = await get('/collector/sugestao?area=SEPARACAO');
    assert.equal(r.status, 200);
    assert.ok(r.body.enderecos.includes('HEAP'));
    assert.ok(r.body.enderecos.length <= 5);
  });

  test('consulta de posição diz se existe e em que tipo de área está', async () => {
    const heap = await get('/collector/posicao?codigo=HEAP');
    assert.equal(heap.body.existe, true);
    assert.equal(heap.body.tipo, 'SEPARACAO');
    assert.equal(heap.body.semLimite, true);
    const nada = await get('/collector/posicao?codigo=NAO-EXISTE-XYZ');
    assert.equal(nada.body.existe, false);
  });
});

describe('carregamento por etiqueta (conferente)', () => {
  // Agenda de hoje com etiquetas separadas (RESERVADA_CARGA), no status pedido.
  async function agendaComEtiquetas(nome, quantidade, status = 'NO_PATIO') {
    const doca = `AGD-${nome}-${RUN}`;
    const unidades = [];
    for (let i = 0; i < quantidade; i += 1) {
      unidades.push(await criarUnidade(lpn(`${nome}${i}`), { slot: await slotSeparacaoLivre(), status: 'RESERVADA_CARGA' }));
    }
    await criarAgendamento(doca, status, unidades);
    return `AGD-${doca}`;
  }

  test('chegada registra o veículo no terminal e não repete', async () => {
    const doca = await agendaComEtiquetas('CH', 1, 'AGENDADO');
    const primeira = await post('/collector/chegada', { agendamento: doca });
    assert.equal(primeira.body.resultado, 'ALLOW');
    const segunda = await post('/collector/chegada', { agendamento: doca });
    assert.equal(segunda.body.motivo, 'STATUS_INVALIDO');
    const terminal = await get('/collector/terminal');
    assert.ok(terminal.body.some((v) => v.agendamento === doca));
  });

  test('inicia mesmo com etiquetas ainda não separadas (o conferente pode carregar sem separar tudo)', async () => {
    const doca = await agendaComEtiquetas('IN', 2);
    const pendente = await criarUnidade(lpn('INX'), { slot: null, status: 'DISPONIVEL' });
    await pool.query(
      'INSERT INTO appointment_items (appointment_id, unit_id, expected_qty, picked_qty) SELECT id, $1, 1, 0 FROM load_appointments WHERE appointment_code = $2',
      [pendente, doca],
    );
    const ok = await post('/collector/iniciar', { agendamento: doca });
    assert.equal(ok.body.resultado, 'ALLOW');
    const { rows } = await pool.query('SELECT status, loading_started_by FROM load_appointments WHERE appointment_code = $1', [doca]);
    assert.equal(rows[0].status, 'CARREGANDO');
    assert.equal(rows[0].loading_started_by, login);
  });

  test('coletar antes de iniciar é DENY', async () => {
    const doca = await agendaComEtiquetas('PR', 1);
    const r = await post('/collector/coleta', { agendamento: doca, lpn: lpn('PR0') });
    assert.equal(r.body.motivo, 'CARREGAMENTO_NAO_INICIADO');
  });

  test('coleta uma a uma, soma, registra quem coletou e fecha exatamente no total', async () => {
    const doca = await agendaComEtiquetas('CO', 3);
    await post('/collector/iniciar', { agendamento: doca });
    const a = await post('/collector/coleta', { agendamento: doca, lpn: lpn('CO0') });
    assert.equal(a.body.resultado, 'ALLOW');
    assert.equal(a.body.coletado, 1);
    assert.equal(a.body.total, 3);
    await post('/collector/coleta', { agendamento: doca, lpn: lpn('CO1') });
    const c = await post('/collector/coleta', { agendamento: doca, lpn: lpn('CO2') });
    assert.equal(c.body.concluido, true);
    const { rows } = await pool.query(
      `SELECT la.status, la.loading_finished_at IS NOT NULL AS fechou,
              (SELECT COUNT(*)::int FROM appointment_items ai WHERE ai.appointment_id = la.id AND ai.picked_by = $2) AS pelo_usuario
       FROM load_appointments la WHERE la.appointment_code = $1`,
      [doca, login],
    );
    assert.equal(rows[0].status, 'CONFERIDO');
    assert.equal(rows[0].fechou, true);
    assert.equal(rows[0].pelo_usuario, 3);
  });

  test('não duplica: a mesma etiqueta duas vezes é DENY', async () => {
    const doca = await agendaComEtiquetas('DU', 2);
    await post('/collector/iniciar', { agendamento: doca });
    await post('/collector/coleta', { agendamento: doca, lpn: lpn('DU0') });
    const repetida = await post('/collector/coleta', { agendamento: doca, lpn: lpn('DU0') });
    assert.equal(repetida.body.motivo, 'ETIQUETA_JA_COLETADA');
  });

  test('etiqueta de outro agendamento é DENY', async () => {
    const doca = await agendaComEtiquetas('FO', 1);
    await agendaComEtiquetas('FP', 1);
    await post('/collector/iniciar', { agendamento: doca });
    const r = await post('/collector/coleta', { agendamento: doca, lpn: lpn('FP0') });
    assert.equal(r.body.motivo, 'LPN_FORA_DO_AGENDAMENTO');
  });

  test('coleta etiqueta mesmo fora da área de separação (não exige separação)', async () => {
    const doca = await agendaComEtiquetas('NS', 2);
    await post('/collector/iniciar', { agendamento: doca });
    await pool.query('UPDATE inventory_units SET current_slot_id = NULL WHERE lpn = $1', [lpn('NS0')]);
    const r = await post('/collector/coleta', { agendamento: doca, lpn: lpn('NS0') });
    assert.equal(r.body.resultado, 'ALLOW');
  });

  test('registro guarda data e hora, quem iniciou e quem coletou', async () => {
    const doca = await agendaComEtiquetas('RG', 2);
    await post('/collector/iniciar', { agendamento: doca });
    await post('/collector/coleta', { agendamento: doca, lpn: lpn('RG0') });
    const r = await get(`/collector/agendamentos/${doca}/registro`);
    assert.equal(r.status, 200);
    const acoes = r.body.map((e) => e.acao);
    assert.ok(acoes.includes('CARREGAMENTO_INICIADO'));
    assert.ok(acoes.includes('ETIQUETA_COLETADA'));
    assert.ok(r.body.every((e) => e.quando && e.quem));
  });

  test('etiqueta bloqueada não é coletada', async () => {
    const doca = await agendaComEtiquetas('BL', 2);
    await post('/collector/iniciar', { agendamento: doca });
    const { rows } = await pool.query('SELECT id FROM inventory_units WHERE lpn = $1', [lpn('BL0')]);
    await pool.query(
      "INSERT INTO unit_locks (unit_id, lock_type, reason, applied_by) VALUES ($1, 'BLOQ_MAPA', 'teste', 'teste')",
      [rows[0].id],
    );
    const r = await post('/collector/coleta', { agendamento: doca, lpn: lpn('BL0') });
    assert.equal(r.body.motivo, 'UNIDADE_BLOQUEADA');
  });

  test('detalhe mostra cada etiqueta, se está separada e se foi coletada, e quem iniciou', async () => {
    const doca = await agendaComEtiquetas('DE', 2);
    await post('/collector/iniciar', { agendamento: doca });
    await post('/collector/coleta', { agendamento: doca, lpn: lpn('DE0') });
    const r = await get(`/collector/agendamentos/${doca}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.resumo.total, 2);
    assert.equal(r.body.resumo.separadas, 2);
    assert.equal(r.body.resumo.coletadas, 1);
    assert.equal(r.body.iniciadoPor, login);
    const coletada = r.body.etiquetas.find((e) => e.etiqueta === lpn('DE0'));
    assert.equal(coletada.coletada, true);
    assert.equal(coletada.coletadaPor, login);
  });

  test('replay da mesma coleta devolve o mesmo resultado', async () => {
    const doca = await agendaComEtiquetas('RP', 2);
    await post('/collector/iniciar', { agendamento: doca });
    const chave = randomUUID();
    const corpo = { agendamento: doca, lpn: lpn('RP0') };
    const primeira = await post('/collector/coleta', corpo, chave);
    const segunda = await post('/collector/coleta', corpo, chave);
    assert.deepEqual(segunda.body, primeira.body);
  });
});

describe('endereçamento e transferência (operador)', () => {
  test('sugestão devolve pelo menos 5 posições livres de prateleira, quando há', async () => {
    const r = await get('/collector/sugestao');
    assert.equal(r.status, 200);
    assert.equal(r.body.enderecos.length, 5);
    assert.ok(r.body.enderecos.every((e) => typeof e === 'string'));
  });

  test('sugestão para a etiqueta fica perto do resto do lote e respeita a zona alfandegada', async () => {
    const vizinho = await criarUnidade(lpn('S1'), { slot: await slotLivre(), status: 'DISPONIVEL', regime: 'DTA' });
    await criarUnidade(lpn('S2'), { slot: null, status: 'DESOVA_PENDENTE', regime: 'DTA' });
    await pool.query('UPDATE inventory_units SET lote_codigo = $2 WHERE lpn = ANY($1)', [[lpn('S1'), lpn('S2')], `LS${RUN}`]);
    const { sugestao } = (await get(`/collector/sugestao/${lpn('S2')}`)).body;
    const { rows } = await pool.query(
      `SELECT z.is_bonded AS alfandegada, s.rack_id = (SELECT v.rack_id FROM inventory_units u JOIN warehouse_slots v ON v.id = u.current_slot_id WHERE u.id = $2) AS mesma,
              NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id) AS vazia
       FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id WHERE s.slot_code = $1`, [sugestao.lugar, vizinho]);
    assert.equal(rows[0].alfandegada, true);
    assert.equal(rows[0].vazia, true);
    assert.equal(sugestao.pertoDoLote, rows[0].mesma);
    assert.equal((await get('/collector/consulta-que-nao-existe')).status, 404);
    assert.equal((await get('/collector/sugestao/L999999998')).body.sugestao, null);
  });

  test('sem posição lista só carga conferida, sem trava e fora do mapa', async () => {
    const antes = (await get('/collector/sem-posicao')).body.map((e) => e.etiqueta);
    assert.equal(antes.includes(lpn('S1')), false);
    if (antes.length < 30) assert.ok(antes.includes(lpn('S2')));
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

  test('a HEAP só recebe carga pela separação: armazenar e transferir são recusados', async () => {
    await criarUnidade(lpn('EH1'), { slot: null, status: 'DESOVA_PENDENTE' });
    assert.equal((await post('/collector/enderecamento', { lpn: lpn('EH1'), destino: 'HEAP' })).body.motivo, 'SO_PARA_SEPARAR');
    const slot = await slotLivre();
    await criarUnidade(lpn('EH2'), { slot, status: 'DISPONIVEL' });
    assert.equal((await post('/collector/transferencia', { lpn: lpn('EH2'), origem: await codigoDoSlot(slot), destino: 'HEAP' })).body.motivo, 'SO_PARA_SEPARAR');
  });

  test('posição com carga pergunta antes, mostra lote e quantidade, e registra quem confirmou', async () => {
    const ocupada = await slotLivre();
    const destino = await codigoDoSlot(ocupada);
    await pool.query("UPDATE inventory_units SET lote_codigo = 'L-A', volumes = 3 WHERE id = $1", [await criarUnidade(lpn('E2a'), { slot: ocupada, status: 'DISPONIVEL' })]);
    await pool.query("UPDATE inventory_units SET lote_codigo = 'L-B' WHERE id = $1", [await criarUnidade(lpn('E2'), { slot: null, status: 'DESOVA_PENDENTE' })]);
    const onde = async () => (await pool.query('SELECT current_slot_id FROM inventory_units WHERE lpn = $1', [lpn('E2')])).rows[0].current_slot_id;
    const guardar = (confirmado) => post('/collector/enderecamento', { lpn: lpn('E2'), destino, confirmado });

    const { body: pergunta } = await guardar();
    assert.equal(pergunta.resultado, 'CONFIRMAR');
    assert.deepEqual(pergunta.jaTem, [{ lote: 'L-A', etiquetas: 1, volumes: 3 }]);
    assert.match(pergunta.mensagem, /já tem 1 etiqueta do lote L-A \(3 volumes\)\..*esta carga é do lote L-B/);
    assert.equal(await onde(), null, 'sem confirmar, nada muda');
    // Entre a pergunta e a resposta entrou outra etiqueta: pergunta de novo.
    assert.equal((await guardar(5)).body.resultado, 'CONFIRMAR');
    assert.equal((await guardar(true)).body.resultado, 'CONFIRMAR');

    assert.equal((await guardar(pergunta.etiquetas)).body.resultado, 'ALLOW');
    assert.equal(await onde(), ocupada);
    const { rows } = await pool.query("SELECT actor_user, details FROM audit_logs WHERE action = 'POSICAO_COM_MAIS_DE_UMA_ETIQUETA' AND entity_id = $1", [lpn('E2')]);
    assert.equal(rows.length, 1);
    assert.ok(rows[0].actor_user);
    const { posicao, ...registro } = rows[0].details;
    assert.ok(posicao);
    assert.deepEqual(registro, { lote: 'L-B', jaTinha: '1 etiqueta do lote L-A (3 volumes)', outroLote: 'sim' });

    const { listarOcupacao } = await import('../src/mapa/ocupacao.js');
    const slot = (await listarOcupacao()).slots.find((s) => s.cargas?.some((c) => c.lpn === lpn('E2')));
    assert.deepEqual([slot?.etiquetas, slot?.cargas.map((c) => c.lote).sort()], [2, ['L-A', 'L-B']]);
    const { listarAcoes } = await import('../src/auditoria/service.js');
    assert.ok((await listarAcoes({ acao: 'posicoes', antes: null })).acoes.some((x) => x.item === lpn('E2')));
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

describe('código curto da posição (como no mapa)', () => {
  async function codigoCurtoDoSlot(id) {
    const { rows } = await pool.query(
      `SELECT CASE WHEN r.id IS NULL OR (SELECT COUNT(*) FROM warehouse_racks r2 WHERE r2.rack_code = r.rack_code) > 1 THEN s.slot_code ELSE r.rack_code || '-' || (CASE WHEN s.position_no < 10 THEN '0' || s.position_no ELSE s.position_no::text END) || LPAD(s.level_no::text, 2, '0') END AS curto
       FROM warehouse_slots s LEFT JOIN warehouse_racks r ON r.id = s.rack_id WHERE s.id = $1`,
      [id],
    );
    return rows[0].curto;
  }

  test('busca mostra o código curto, não o endereço completo', async () => {
    const posicao = await slotLivre();
    await criarUnidade(lpn('CC1'), { slot: posicao, status: 'DISPONIVEL' });
    const r = await get(`/collector/busca?q=${lpn('CC1')}`);
    assert.equal(r.body.itens[0].endereco, await codigoCurtoDoSlot(posicao));
  });

  test('prateleira com nome único mostra o código curto (ex.: A-0101)', async () => {
    const { rows } = await pool.query(`SELECT s.id FROM warehouse_slots s JOIN warehouse_racks r ON r.id = s.rack_id WHERE r.rack_code = 'A' AND s.position_no = 1 AND s.level_no = 1`);
    assert.equal(await codigoCurtoDoSlot(rows[0].id), 'A-0101');
  });

  test('transferência aceita o código curto na origem e no destino', async () => {
    const origem = await slotLivre();
    await criarUnidade(lpn('CC2'), { slot: origem, status: 'DISPONIVEL' });
    const destino = await slotLivre();
    const r = await post('/collector/transferencia', {
      lpn: lpn('CC2'), origem: await codigoCurtoDoSlot(origem), destino: await codigoCurtoDoSlot(destino),
    });
    assert.equal(r.body.resultado, 'ALLOW', r.body.mensagem);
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
    const r = await get('/collector/agendamentos');
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body));
  });
});

describe('lotes do agendamento (início do coletor)', () => {
  test('lista os lotes com volumes e etiquetas separadas, e o pendente lista só o que falta', async () => {
    const doca = `LOT-${RUN}`;
    const a = await criarUnidade(lpn('LTA'), { slot: await slotSeparacaoLivre(), status: 'RESERVADA_CARGA' });
    const b = await criarUnidade(lpn('LTB'), { slot: null, status: 'DISPONIVEL' });
    await pool.query("UPDATE inventory_units SET lote_codigo = 'LT-1', volumes = 2 WHERE id = $1", [a]);
    await pool.query("UPDATE inventory_units SET lote_codigo = 'LT-1', volumes = 3 WHERE id = $1", [b]);
    await criarAgendamento(doca, 'NO_PATIO', [a, b]);
    const codigo = `AGD-${doca}`;

    const lotes = await get(`/collector/agendamentos/${codigo}/lotes`);
    assert.equal(lotes.status, 200);
    const lt1 = lotes.body.find((l) => l.lote === 'LT-1');
    assert.equal(lt1.etiquetas, 2);
    assert.equal(lt1.etiquetasSeparadas, 1);
    assert.equal(lt1.volumes, 5);
    assert.equal(lt1.volumesSeparados, 2);

    const pendentes = await get(`/collector/agendamentos/${codigo}/lotes/LT-1/pendentes`);
    assert.equal(pendentes.body.length, 1);
    assert.equal(pendentes.body[0].etiqueta, lpn('LTB'));
  });
});

describe('lote junto e carga não encontrada', () => {
  test('guardar seguindo a sugestão mantém o lote junto, e a sugestão nunca tem carga', async () => {
    const etiquetas = Array.from({ length: 6 }, (_, i) => lpn(`J${i}`));
    for (const e of etiquetas) await criarUnidade(e, { slot: null, status: 'DESOVA_PENDENTE', regime: 'IMPORTACAO' });
    await pool.query('UPDATE inventory_units SET lote_codigo = $2 WHERE lpn = ANY($1)', [etiquetas, `LJ${RUN}`]);
    const todas = await Promise.all(etiquetas.map((e) => get(`/collector/sugestao/${e}`)));
    assert.equal(new Set(todas.map((r) => r.body.sugestao.lugar)).size, etiquetas.length, 'cada etiqueta tem a sua posição');
    for (const [i, e] of etiquetas.entries()) {
      const { sugestao } = (await get(`/collector/sugestao/${e}`)).body;
      assert.equal(sugestao.lote.guardadas, i);
      assert.equal(sugestao.lote.faltam, etiquetas.length - i);
      const r = await post('/collector/enderecamento', { lpn: e, destino: sugestao.endereco });
      assert.equal(r.body.resultado, 'ALLOW', r.body.mensagem);
    }
    const { rows } = await pool.query('SELECT COUNT(DISTINCT s.street_code)::int AS ruas, COUNT(DISTINCT s.id)::int AS posicoes FROM inventory_units u JOIN warehouse_slots s ON s.id = u.current_slot_id WHERE u.lpn = ANY($1)', [etiquetas]);
    assert.deepEqual(rows[0], { ruas: 1, posicoes: etiquetas.length });
    const mudar = (await get(`/collector/sugestao/${etiquetas[0]}`)).body.sugestao;
    assert.equal(mudar.mesmaRua, true);
    const outra = (await get(`/collector/sugestao/${etiquetas[0]}?fora=${mudar.endereco}`)).body.sugestao;
    assert.notEqual(outra.endereco, mudar.endereco);
    const { prateleira } = (await get(`/collector/prateleira?codigo=${mudar.endereco}&lote=LJ${RUN}`)).body;
    assert.equal(prateleira.celulas.find((c) => c.nivel === prateleira.nivel && c.posicao === prateleira.posicao).ocupada, false);
    assert.equal((await get('/collector/prateleira?codigo=HEAP')).body.prateleira, null);
    const { rows: [{ antes }] } = await pool.query('SELECT s.slot_code AS antes FROM inventory_units u JOIN warehouse_slots s ON s.id = u.current_slot_id WHERE u.lpn = $1', [etiquetas[1]]);
    const nova = (await get(`/collector/sugestao/${etiquetas[1]}`)).body.sugestao;
    assert.equal((await post('/collector/transferencia', { lpn: etiquetas[1], origem: antes, destino: nova.endereco, semBipe: true })).body.resultado, 'ALLOW');
    const { rows: [{ details }] } = await pool.query("SELECT details FROM audit_logs WHERE entity_id = $1 AND action = 'TRANSFERIDA'", [etiquetas[1]]);
    assert.match(details.posicao, /sem bipe/);
  });

  test('não achei sai no relatório, com o motivo, e conta como encontrada quando a carga é movida', async () => {
    const e = lpn('NA1');
    await criarUnidade(e, { slot: await slotLivre(), status: 'DISPONIVEL' });
    assert.equal((await post('/collector/nao-achei', { lpn: e, motivo: 'X' })).body.resultado, 'DENY');
    assert.equal((await post('/collector/nao-achei', { lpn: e, motivo: 'POSICAO_VAZIA' })).body.resultado, 'ALLOW');
    const relatorio = async () => (await gerarRelatorio({ assunto: 'naoEncontradas', colunas: ['posicao', 'motivo', 'encontrada', 'encontradaPara'], filtros: [{ coluna: 'etiqueta', regra: 'igual', valor: e }] })).linhas;
    const { rows: [{ endereco }] } = await pool.query('SELECT s.slot_code AS endereco FROM inventory_units u JOIN warehouse_slots s ON s.id = u.current_slot_id WHERE u.lpn = $1', [e]);
    const [[posicao, motivo, achada]] = await relatorio();
    assert.ok(posicao);
    assert.deepEqual([motivo, achada], ['POSICAO_VAZIA', false]);
    const { sugestao } = (await get(`/collector/sugestao/${e}`)).body;
    assert.equal((await post('/collector/transferencia', { lpn: e, origem: endereco, destino: sugestao.endereco })).body.resultado, 'ALLOW');
    assert.deepEqual(await relatorio(), [[posicao, 'POSICAO_VAZIA', true, sugestao.endereco]]);
    assert.equal((await get('/inicio/pendencias')).body.some((p) => p.titulo.includes(e)), false, 'não vai para o Início');
  });
});

describe('sugestão por quadra', () => {
  test('sugere posições livres só da quadra escolhida', async () => {
    const quadras = await get('/collector/quadras');
    assert.equal(quadras.status, 200);
    const q = quadras.body.find((x) => x.quadra === 'A' && x.livres > 0);
    if (!q) return;
    const r = await get('/collector/sugestao?quadra=A');
    assert.ok(r.body.enderecos.length > 0);
    assert.ok(r.body.enderecos.every((e) => e.startsWith('A-')), r.body.enderecos.join(','));
  });
});

describe('início: hoje e futuros', () => {
  test('agendamento de outro dia aparece em futuros e não em hoje; hoje aparece em hoje', async () => {
    const futuro = `AGD-FUT-${RUN}`;
    const hoje = `AGD-HOJ-${RUN}`;
    docasCriadas.push(futuro, hoje);
    await pool.query(
      `INSERT INTO load_appointments (appointment_code, plate, dock_code, status, scheduled_window_at)
       VALUES ($1, 'FUT0001', $1, 'AGENDADO', NOW() + INTERVAL '2 days'),
              ($2, 'HOJ0001', $2, 'AGENDADO', date_trunc('day', NOW() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo' + INTERVAL '12 hours')`,
      [futuro, hoje],
    );
    const listaHoje = (await get('/collector/agendamentos?periodo=hoje')).body.map((a) => a.agendamento);
    const listaFutura = (await get('/collector/agendamentos?periodo=futuros')).body;
    assert.ok(listaHoje.includes(hoje));
    assert.ok(!listaHoje.includes(futuro));
    assert.ok(listaFutura.some((a) => a.agendamento === futuro));
    const datas = listaFutura.map((a) => new Date(a.agendadoPara).getTime());
    assert.deepEqual(datas, [...datas].sort((x, y) => x - y), 'futuros em ordem de data e hora');
  });
});

describe('R-07 e R-09', () => {
  test('busca traz o que impede mover a carga, e o resumo conta a carga sem posição', async () => {
    const antes = (await get('/collector/resumo')).body;
    const codigo = lpn('IMP');
    const id = await criarUnidade(codigo, { status: 'DISPONIVEL' });
    assert.equal((await get('/collector/resumo')).body.semPosicao, antes.semPosicao + 1);
    const livre = (await get(`/collector/busca?q=${codigo}`)).body.itens[0];
    assert.deepEqual([livre.impedimento, livre.volumes, livre.aguarda, livre.id], [null, 1, false, undefined]);
    await pool.query("INSERT INTO unit_locks (unit_id, lock_type, reason, applied_by) VALUES ($1, 'BLOQ_RFB', 'teste', 'teste')", [id]);
    assert.match((await get(`/collector/busca?q=${codigo}`)).body.itens[0].impedimento, /bloqueado/);
  });

  test('busca avisa DTA vencida (modo alerta)', async () => {
    const codigo = lpn('DTV');
    const { rows } = await pool.query(
      `INSERT INTO devanning_sessions (container_no, customs_regime, dta_number, dta_expires_at, opened_by)
       VALUES ('CONT-TST', 'DTA', 'DTA-VENCIDA', CURRENT_DATE - 2, 'teste') RETURNING id`);
    await pool.query("INSERT INTO inventory_units (lpn, customs_regime, status, devanning_session_id) VALUES ($1, 'DTA', 'DISPONIVEL', $2)", [codigo, rows[0].id]);
    const r = await get(`/collector/busca?q=${codigo}`);
    assert.equal(r.body.itens[0].dtaVencida, true);
    await pool.query('DELETE FROM inventory_units WHERE lpn = $1', [codigo]);
    await pool.query('DELETE FROM devanning_sessions WHERE id = $1', [rows[0].id]);
  });

  test('posição inativa não recebe carga (R-09)', async () => {
    const posicao = await slotLivre();
    await pool.query('UPDATE warehouse_slots SET is_active = FALSE WHERE id = $1', [posicao]);
    try {
      await criarUnidade(lpn('INA'), { slot: null, status: 'DESOVA_PENDENTE' });
      const r = await post('/collector/enderecamento', { lpn: lpn('INA'), destino: await codigoDoSlot(posicao) });
      assert.equal(r.body.motivo, 'DESTINO_INVALIDO');
    } finally {
      await pool.query('UPDATE warehouse_slots SET is_active = TRUE WHERE id = $1', [posicao]);
    }
  });
});
