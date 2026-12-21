// Desova por lote: criação, lacre, etiquetas, divergências e fechamento.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { conteinerValido } from '../src/desova/service.js';

const SENHA = 'Teste@Desova2026';
const RUN = Date.now().toString(36);
const logins = [];
const sessoes = [];
const agendamentos = [];
let server; let base; let coord; let conferente; let seq = Math.floor(Math.random() * 800000) + 100000;

function novoConteiner() {
  for (;;) {
    seq += 1;
    for (let d = 0; d < 10; d += 1) { const c = `TSTU${seq}${d}`; if (conteinerValido(c)) return c; }
  }
}

async function usuario(papel) {
  const login = `dsv${papel.toLowerCase()}${RUN}`.slice(0, 40);
  const hash = await argon2.hash(SENHA, { type: argon2.argon2id });
  await pool.query(`INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
    VALUES ($1, 'Teste desova', $2, $3, FALSE, NOW() + INTERVAL '90 days')`, [login, papel, hash]);
  logins.push(login);
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: SENHA }) });
  return (await r.json()).token;
}

async function chamar(token, metodo, caminho, corpo, comChave = false) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  if (comChave) headers['Idempotency-Key'] = randomUUID();
  const r = await fetch(`${base}/api/v1${caminho}`, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}

async function novaDesova(lotes = [{ houseBl: 'HBL1', ceHouse: 'CEH1', consignatario: 'Cliente A', regime: 'DTA', quantidade: 3 }]) {
  const r = await chamar(coord, 'POST', '/devanning', {
    conteiner: novoConteiner(), masterBl: 'MBL-1', ceMaster: 'CEM-1', lacreOrigem: 'LACRE123', lotes,
  });
  if (r.body?.id) sessoes.push(r.body.id);
  return r;
}

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  coord = await usuario('COORDENADOR');
  conferente = await usuario('OPERADOR');
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  const { rows } = await pool.query('SELECT id FROM inventory_units WHERE devanning_session_id = ANY($1)', [sessoes]);
  const ids = rows.map((r) => r.id);
  await pool.query('DELETE FROM unit_locks WHERE unit_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM unit_movements WHERE unit_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM appointment_items WHERE unit_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM load_appointments WHERE appointment_code = ANY($1)', [agendamentos]);
  await pool.query('DELETE FROM devanning_scans WHERE session_id = ANY($1)', [sessoes]);
  await pool.query('DELETE FROM inventory_units WHERE id = ANY($1)', [ids]);
  await pool.query('DELETE FROM seal_events WHERE session_id = ANY($1)', [sessoes]);
  await pool.query('DELETE FROM devanning_sessions WHERE id = ANY($1)', [sessoes]);
  await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = ANY($1))', [logins]);
  await pool.query('DELETE FROM app_users WHERE login = ANY($1)', [logins]);
  await pool.end();
});

describe('criar desova', () => {
  test('contêiner com dígito verificador errado é recusado', async () => {
    const r = await chamar(coord, 'POST', '/devanning', { conteiner: 'TSTU1234560', masterBl: 'M', ceMaster: 'C', lacreOrigem: 'L', lotes: [{ houseBl: 'H', ceHouse: 'C', consignatario: 'X', regime: 'DTA', quantidade: 1 }] });
    assert.equal(r.status, 400);
  });

  test('coordenador cria desova com vários lotes e regimes diferentes; operador não cria', async () => {
    const r = await novaDesova([
      { houseBl: 'HBL-A', ceHouse: 'CEH-A', consignatario: 'Cliente A', regime: 'DTA', quantidade: 2 },
      { houseBl: 'HBL-B', ceHouse: 'CEH-B', consignatario: 'Cliente B', regime: 'NACIONAL', quantidade: 1 },
    ]);
    assert.equal(r.status, 201);
    const d = await chamar(coord, 'GET', `/devanning/${r.body.id}`);
    assert.equal(d.body.lotes.length, 2);
    assert.deepEqual(d.body.lotes.map((l) => l.regime).sort(), ['DTA', 'NACIONAL']);
    assert.equal(d.body.status, 'AGUARDANDO_LACRE');
    assert.equal((await chamar(conferente, 'POST', '/devanning', { conteiner: novoConteiner() })).status, 403);
  });
});

describe('lacre', () => {
  test('lacre igual libera; contar antes de conferir é recusado', async () => {
    const { body } = await novaDesova();
    const d = await chamar(coord, 'GET', `/devanning/${body.id}`);
    const antes = await chamar(conferente, 'POST', `/collector/desovas/${body.id}/etiquetas`, { loteId: d.body.lotes[0].id, volumes: 1 }, true);
    assert.equal(antes.body.motivo, 'DESOVA_NAO_LIBERADA');
    const ok = await chamar(conferente, 'POST', `/collector/desovas/${body.id}/lacre`, { lacre: 'lacre123' }, true);
    assert.equal(ok.body.resultado, 'ALLOW');
  });

  test('lacre divergente trava; coordenador libera com fiscal e as etiquetas nascem com trava de lacre', async () => {
    const { body } = await novaDesova();
    const r = await chamar(conferente, 'POST', `/collector/desovas/${body.id}/lacre`, { lacre: 'OUTRO999' }, true);
    assert.equal(r.body.motivo, 'LACRE_DIVERGENTE');
    const d = await chamar(coord, 'GET', `/devanning/${body.id}`);
    assert.equal(d.body.status, 'LACRE_DIVERGENTE');
    assert.equal((await chamar(coord, 'POST', `/devanning/${body.id}/release-seal`, { fiscal: '' })).status, 400);
    await chamar(coord, 'POST', `/devanning/${body.id}/release-seal`, { fiscal: 'Auditor Fiscal João', motivo: 'vistoria realizada' });
    const et = await chamar(conferente, 'POST', `/collector/desovas/${body.id}/etiquetas`, { loteId: d.body.lotes[0].id, volumes: 1 }, true);
    assert.equal(et.body.resultado, 'ALLOW');
    const { rows } = await pool.query('SELECT active_locks_count FROM inventory_units WHERE lpn = $1', [et.body.etiqueta]);
    assert.equal(rows[0].active_locks_count, 1);
  });
});

describe('contagem e fechamento', () => {
  async function liberada(lotes) {
    const { body } = await novaDesova(lotes);
    await chamar(conferente, 'POST', `/collector/desovas/${body.id}/lacre`, { lacre: 'LACRE123' }, true);
    const d = await chamar(coord, 'GET', `/devanning/${body.id}`);
    return { id: body.id, lote: d.body.lotes[0] };
  }

  test('etiqueta herda regime, BL house e lote; soma os volumes no contado', async () => {
    const { id, lote } = await liberada();
    const a = await chamar(conferente, 'POST', `/collector/desovas/${id}/etiquetas`, { loteId: lote.id, volumes: 2 }, true);
    assert.match(a.body.etiqueta, /^L[0-9]{9}$/);
    assert.equal(a.body.contado, 2);
    const { rows } = await pool.query('SELECT customs_regime, bl_number, lote_codigo, status FROM inventory_units WHERE lpn = $1', [a.body.etiqueta]);
    assert.deepEqual(rows[0], { customs_regime: 'DTA', bl_number: 'HBL1', lote_codigo: 'HBL1', status: 'DESOVA_PENDENTE' });
  });

  test('não fecha com diferença; fecha quando a falta cobre a diferença (com justificativa)', async () => {
    const { id, lote } = await liberada();
    await chamar(conferente, 'POST', `/collector/desovas/${id}/etiquetas`, { loteId: lote.id, volumes: 2 }, true);
    const r1 = await chamar(coord, 'POST', `/devanning/${id}/close`, {});
    assert.equal(r1.body.motivo, 'LOTES_NAO_CONFERIDOS');
    await chamar(conferente, 'POST', `/collector/desovas/${id}/divergencias`, { loteId: lote.id, tipo: 'FALTA', quantidade: 1, observacao: 'não veio' }, true);
    const r2 = await chamar(coord, 'POST', `/devanning/${id}/close`, {});
    assert.equal(r2.body.motivo, 'JUSTIFICATIVA_OBRIGATORIA');
    const r3 = await chamar(coord, 'POST', `/devanning/${id}/close`, { justificativa: 'falta comunicada ao armador' });
    assert.equal(r3.body.resultado, 'ALLOW');
  });

  test('avaria exige descrição e trava a etiqueta', async () => {
    const { id, lote } = await liberada();
    const et = await chamar(conferente, 'POST', `/collector/desovas/${id}/etiquetas`, { loteId: lote.id, volumes: 1 }, true);
    const sem = await chamar(conferente, 'POST', `/collector/desovas/${id}/divergencias`, { loteId: lote.id, tipo: 'AVARIA', quantidade: 1 }, true);
    assert.equal(sem.body.motivo, 'OBSERVACAO_OBRIGATORIA');
    await chamar(conferente, 'POST', `/collector/desovas/${id}/divergencias`, { loteId: lote.id, tipo: 'AVARIA', quantidade: 1, observacao: 'caixa molhada', etiqueta: et.body.etiqueta }, true);
    const { rows } = await pool.query('SELECT active_locks_count FROM inventory_units WHERE lpn = $1', [et.body.etiqueta]);
    assert.equal(rows[0].active_locks_count, 1);
  });

  test('cancelar etiqueta gerada por engano tira do contado', async () => {
    const { id, lote } = await liberada();
    const et = await chamar(conferente, 'POST', `/collector/desovas/${id}/etiquetas`, { loteId: lote.id, volumes: 3 }, true);
    const c = await chamar(conferente, 'POST', `/collector/desovas/${id}/etiquetas/${et.body.etiqueta}/cancelar`);
    assert.equal(c.body.cancelada, true);
    const d = await chamar(coord, 'GET', `/devanning/${id}`);
    assert.equal(d.body.lotes[0].contado, 0);
    const { rows } = await pool.query('SELECT status FROM inventory_units WHERE lpn = $1', [et.body.etiqueta]);
    assert.equal(rows[0].status, 'CANCELADA', 'a etiqueta cancelada continua registrada');
  });

  test('desova exata fecha sem justificativa e as etiquetas seguem para endereçamento', async () => {
    const { id, lote } = await liberada();
    await chamar(conferente, 'POST', `/collector/desovas/${id}/etiquetas`, { loteId: lote.id, volumes: 3 }, true);
    const r = await chamar(coord, 'POST', `/devanning/${id}/close`, {});
    assert.equal(r.body.resultado, 'ALLOW');
    const d = await chamar(coord, 'GET', `/devanning/${id}`);
    assert.equal(d.body.status, 'FECHADA');
  });
});

describe('cadeia completa com o mesmo código de etiqueta', () => {
  test('desova → endereçamento → agendamento → carregamento → expedição, e a trilha amarra tudo', async () => {
    const houseBl = `HBL-${RUN}`.toUpperCase();
    const { body } = await novaDesova([{ houseBl, ceHouse: 'CEH-X', consignatario: 'Cliente X', regime: 'DTA', quantidade: 2 }]);
    await chamar(conferente, 'POST', `/collector/desovas/${body.id}/lacre`, { lacre: 'LACRE123' }, true);
    const d = await chamar(coord, 'GET', `/devanning/${body.id}`);
    const lote = d.body.lotes[0];
    const e1 = (await chamar(conferente, 'POST', `/collector/desovas/${body.id}/etiquetas`, { loteId: lote.id, volumes: 1 }, true)).body.etiqueta;
    const e2 = (await chamar(conferente, 'POST', `/collector/desovas/${body.id}/etiquetas`, { loteId: lote.id, volumes: 1 }, true)).body.etiqueta;
    assert.equal((await chamar(coord, 'POST', `/devanning/${body.id}/close`, {})).body.resultado, 'ALLOW');

    // Endereçamento em posição alfandegada livre (carga DTA), com o mesmo código da desova.
    for (const lpn of [e1, e2]) {
      const { rows } = await pool.query(`SELECT s.slot_code FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id
        WHERE z.is_bonded AND s.slot_type = 'RACK' AND s.is_active AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id)
        ORDER BY s.slot_code LIMIT 1`);
      const r = await chamar(conferente, 'POST', '/collector/enderecamento', { lpn, destino: rows[0].slot_code }, true);
      assert.equal(r.body.resultado, 'ALLOW', r.body.mensagem);
    }

    // Agendamento pelo lote: reserva exatamente as etiquetas da desova.
    const ag = await chamar(coord, 'POST', '/appointments', { placa: 'XYZ1A23', agendadoPara: new Date().toISOString(), lotes: [houseBl] });
    agendamentos.push(ag.body.agendamento);
    assert.equal(ag.body.etiquetas, 2);

    // Carregamento: o coletor bipa os mesmos códigos.
    await chamar(conferente, 'POST', '/collector/chegada', { agendamento: ag.body.agendamento }, true);
    await chamar(conferente, 'POST', '/collector/iniciar', { agendamento: ag.body.agendamento }, true);
    for (const lpn of [e1, e2]) {
      const r = await chamar(conferente, 'POST', '/collector/coleta', { agendamento: ag.body.agendamento, lpn }, true);
      assert.equal(r.body.resultado, 'ALLOW', r.body.mensagem);
    }
    const fechado = await chamar(coord, 'POST', `/appointments/${ag.body.agendamento}/close`);
    assert.equal(fechado.body.resultado, 'ALLOW', fechado.body.mensagem);

    // Trilha: origem (contêiner, BL) e destino (agendamento) amarrados, e cada etapa registrada.
    const trilha = await chamar(coord, 'GET', `/audit/units/${e1}`);
    assert.equal(trilha.body.status, 'EXPEDIDA');
    assert.equal(trilha.body.origem.houseBl, houseBl);
    assert.equal(trilha.body.origem.masterBl, 'MBL-1');
    assert.equal(trilha.body.carregamentos[0].agendamento, ag.body.agendamento);
    const acoes = trilha.body.eventos.map((e) => e.acao);
    for (const acao of ['ETIQUETA_GERADA_DESOVA', 'ENDERECADA', 'ETIQUETA_COLETADA']) assert.ok(acoes.includes(acao), acao);
  });
});

describe('voltar status da desova (admin)', () => {
  test('fechada volta para em andamento e depois para aguardando lacre, cancelando etiquetas sem apagar', async () => {
    const admin = await usuario('ADMIN');
    const { body } = await novaDesova([{ houseBl: 'HBL-RV', ceHouse: 'C', consignatario: 'X', regime: 'NACIONAL', quantidade: 1 }]);
    await chamar(conferente, 'POST', `/collector/desovas/${body.id}/lacre`, { lacre: 'LACRE123' }, true);
    const d = await chamar(coord, 'GET', `/devanning/${body.id}`);
    const et = await chamar(conferente, 'POST', `/collector/desovas/${body.id}/etiquetas`, { loteId: d.body.lotes[0].id, volumes: 1 }, true);
    await chamar(coord, 'POST', `/devanning/${body.id}/close`, {});
    assert.equal((await chamar(coord, 'POST', `/devanning/${body.id}/revert`)).status, 403, 'só admin volta status');
    const r1 = await chamar(admin, 'POST', `/devanning/${body.id}/revert`);
    assert.equal(r1.body.status, 'EM_ANDAMENTO');
    const r2 = await chamar(admin, 'POST', `/devanning/${body.id}/revert`);
    assert.equal(r2.body.status, 'AGUARDANDO_LACRE');
    const { rows } = await pool.query('SELECT status FROM inventory_units WHERE lpn = $1', [et.body.etiqueta]);
    assert.equal(rows[0].status, 'CANCELADA');
    assert.equal((await chamar(admin, 'POST', `/devanning/${body.id}/revert`)).status, 409, 'não há status antes de aguardando lacre');
  });

  test('lista filtra pendentes', async () => {
    const lista = await chamar(coord, 'GET', '/devanning?filtro=pendentes');
    assert.ok(lista.body.every((s) => s.status !== 'FECHADA'));
  });
});
