// Situação aduaneira do lote, prazo de abandono e travas do terminal (só o administrador tira).
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { parseSituacao } from '../src/aduana/service.js';
import { prazoDeAbandono } from '../src/aduana/prazo.js';
import { pendenciaDoPrazo } from '../src/tv/pendencias.js';
import { pool } from '../src/db.js';
import { etiquetaTeste } from './_etiquetas.js';

const SENHA = 'Teste@Aduana2026';
const RUN = Date.now().toString(36).toUpperCase();
const logins = []; const lpns = []; const lotes = []; const agendas = [];
let server; let base; const t = {};

async function usuario(papel) {
  const login = `adu${papel.toLowerCase()}${RUN}`.toLowerCase().slice(0, 40);
  await pool.query(`INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at) VALUES ($1, 'Teste aduana', $2, $3, FALSE, NOW() + INTERVAL '90 days')`,
    [login, papel, await argon2.hash(SENHA, { type: argon2.argon2id })]);
  logins.push(login);
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: SENHA }) });
  return (await r.json()).token;
}
async function chamar(papel, metodo, caminho, corpo) {
  const r = await fetch(`${base}/api/v1${caminho}`, { method: metodo, headers: { Authorization: `Bearer ${t[papel]}`, 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() }, body: corpo ? JSON.stringify(corpo) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function etiqueta(lote, nome, regime = 'IMPORTACAO') {
  const lpn = etiquetaTeste(`adu-${lote}-${nome}`);
  lpns.push(lpn);
  await pool.query("INSERT INTO inventory_units (lpn, customs_regime, status, lote_codigo) VALUES ($1, $2, 'DISPONIVEL', $3)", [lpn, regime, lote]);
  return lpn;
}
async function novoLote(nome, n = 2, regime) {
  const lote = `ADU${RUN}${nome}`; lotes.push(lote);
  for (let i = 0; i < n; i += 1) await etiqueta(lote, i, regime);
  return lote;
}
const travas = async (lote) => (await pool.query('SELECT active_locks_count AS n FROM inventory_units WHERE lote_codigo = $1 ORDER BY lpn', [lote])).rows.map((r) => r.n);
const doLote = async (lote) => (await chamar('ADMIN', 'GET', '/situacao-aduaneira')).body.find((l) => l.lote === lote);
let dias = 40;
async function agendar(lote) {
  dias += 1;
  const r = await chamar('ADMIN', 'POST', '/appointments', { placa: 'ADU1A23', motoristaCelular: '13999990000', agendadoPara: new Date(Date.now() + dias * 86400000).toISOString(), lotes: [lote] });
  if (r.body?.agendamento) agendas.push(r.body.agendamento);
  return r;
}

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  for (const p of ['ADMIN', 'COORDENADOR', 'OPERADOR', 'DOCUMENTACAO', 'COLETOR']) t[p] = await usuario(p);
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.query('DELETE FROM appointment_items WHERE appointment_id IN (SELECT id FROM load_appointments WHERE appointment_code = ANY($1))', [agendas]);
  await pool.query('DELETE FROM load_appointments WHERE appointment_code = ANY($1)', [agendas]);
  await pool.query('DELETE FROM unit_locks WHERE unit_id IN (SELECT id FROM inventory_units WHERE lpn = ANY($1))', [lpns]);
  await pool.query('DELETE FROM inventory_units WHERE lpn = ANY($1)', [lpns]);
  await pool.query('DELETE FROM lot_customs WHERE lote_codigo = ANY($1)', [lotes]);
  await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = ANY($1))', [logins]);
  await pool.query('DELETE FROM app_users WHERE login = ANY($1)', [logins]);
  await pool.end();
});

describe('prazo de abandono', () => {
  const agora = new Date('2026-12-27T15:00:00Z');
  const p = (d) => prazoDeAbandono(d, agora);
  test('90 dias na zona primária, 120 na secundária, 60 com exigência', () => {
    assert.deepEqual(p({ situacao: 'AGUARDANDO_DESPACHO', zona: 'PRIMARIA', contagemDesde: '2026-10-01' }), { limite: '2026-12-30', dias: 3, regime: false, nivel: 'urgente' });
    assert.equal(p({ situacao: 'AGUARDANDO_DESPACHO', zona: 'SECUNDARIA', contagemDesde: '2026-10-01' }).limite, '2027-01-29');
    assert.equal(p({ situacao: 'EXIGENCIA', contagemDesde: '2026-10-01' }).nivel, 'vencido');
  });
  test('entreposto conta a validade do regime e, depois dela, mais 45 dias', () => {
    assert.deepEqual(p({ situacao: 'ENTREPOSTADA', entrepostoAte: '2026-12-27' }), { limite: '2026-12-27', dias: 0, regime: true, nivel: 'urgente' });
    assert.deepEqual(p({ situacao: 'ENTREPOSTADA', entrepostoAte: '2026-12-26' }), { limite: '2027-02-09', dias: 44, regime: false, nivel: 'normal' });
  });
  test('sem zona ou data avisa o que falta; depois do despacho não há prazo', () => {
    assert.deepEqual(p({ situacao: 'AGUARDANDO_DESPACHO' }), { falta: 'Informe a zona' });
    assert.equal(p({ situacao: 'DESEMBARACADA' }), null);
    assert.equal(p({}), null);
  });
  test('usa o dia de Brasília, não o do servidor', () => {
    assert.equal(prazoDeAbandono({ situacao: 'ENTREPOSTADA', entrepostoAte: '2026-12-27' }, new Date('2026-12-28T01:00:00Z')).dias, 0);
  });
  test('texto do aviso', () => {
    const l = { lote: 'X', etiquetas: 1, consignatario: 'ACME' };
    assert.equal(pendenciaDoPrazo({ ...l, prazo: { dias: 1, nivel: 'urgente' } }).titulo, 'Prazo de abandono do lote X vence em 1 dia');
    assert.equal(pendenciaDoPrazo({ ...l, prazo: { dias: -2, nivel: 'vencido' } }).titulo, 'Prazo de abandono do lote X venceu há 2 dias');
  });
});

describe('dados da situação', () => {
  test('recusa liberação sem documento, documento trocado, data impossível e data futura', () => {
    for (const d of [{}, { situacao: 'LIBERADA' }, { situacao: 'DESEMBARACADA' }, { situacao: 'DESEMBARACADA', documento: 'DTA', numero: '1' }, { situacao: 'TRANSITO_AUTORIZADO', documento: 'DI', numero: '1' },
      { situacao: 'EM_DESPACHO' }, { situacao: 'DESEMBARACADA', documento: 'DI' }, { situacao: 'AGUARDANDO_DESPACHO', contagemDesde: '2026-02-30' }, { situacao: 'AGUARDANDO_DESPACHO', contagemDesde: '2099-01-01' }, { situacao: 'constructor' }]) {
      assert.throws(() => parseSituacao(d), (e) => e.status === 400, JSON.stringify(d));
    }
  });
  test('aceita DTAS e DUI, como no sistema do terminal', () => {
    assert.equal(parseSituacao({ situacao: 'TRANSITO_AUTORIZADO', documento: 'DTAS', numero: ' 26/1 ' }).numero, '26/1');
    assert.equal(parseSituacao({ situacao: 'DESEMBARACADA', documento: 'DUI', numero: '9', canal: 'VERDE' }).canal, 'VERDE');
  });
});

describe('situação e saída da carga', () => {
  test('só documentação e administrador informam; nacional não entra na lista', async () => {
    const lote = await novoLote('A');
    const nacional = await novoLote('N', 1, 'NACIONAL');
    const d = { situacao: 'AGUARDANDO_DESPACHO' };
    for (const p of ['COORDENADOR', 'OPERADOR', 'COLETOR']) assert.equal((await chamar(p, 'PUT', `/situacao-aduaneira/${lote}`, d)).status, 403);
    assert.equal((await chamar('DOCUMENTACAO', 'PUT', `/situacao-aduaneira/${lote}`, d)).status, 200);
    assert.equal((await chamar('ADMIN', 'PUT', '/situacao-aduaneira/NAOEXISTE', d)).status, 404);
    assert.equal((await chamar('COLETOR', 'GET', '/situacao-aduaneira')).status, 403);
    assert.equal(await doLote(nacional), undefined);
  });
  test('lote com regimes misturados conta todas as etiquetas', async () => {
    const lote = await novoLote('X', 2, 'NACIONAL');
    await etiqueta(lote, 'dta', 'DTA');
    const l = await doLote(lote);
    assert.deepEqual([l.regime, l.etiquetas], ['DTA', 3]);
  });
  test('sem informação segue como antes; em despacho não agenda; desembaraçada agenda e vira agendada', async () => {
    const lote = await novoLote('B');
    assert.equal((await doLote(lote)).vale, 'NAO_INFORMADA');
    await chamar('DOCUMENTACAO', 'PUT', `/situacao-aduaneira/${lote}`, { situacao: 'EM_DESPACHO', documento: 'DUIMP', numero: '26BR1' });
    const r = await agendar(lote);
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body), /em despacho e ainda não pode sair/);
    const livre = await chamar('DOCUMENTACAO', 'PUT', `/situacao-aduaneira/${lote}`, { situacao: 'DESEMBARACADA', documento: 'DUIMP', numero: '26BR1', canal: 'VERDE' });
    assert.equal(livre.body.vale, 'LIBERADA');
    assert.equal((await agendar(lote)).status, 201);
    assert.equal((await doLote(lote)).vale, 'AGENDADA');
    // Exigência depois de agendada: não separa.
    await chamar('DOCUMENTACAO', 'PUT', `/situacao-aduaneira/${lote}`, { situacao: 'EXIGENCIA', documento: 'DUIMP', numero: '26BR1' });
    const { impedimentoAduaneiroDaEtiqueta } = await import('../src/aduana/service.js');
    const { rows } = await pool.query('SELECT id FROM inventory_units WHERE lote_codigo = $1 LIMIT 1', [lote]);
    assert.match(await impedimentoAduaneiroDaEtiqueta(pool, rows[0].id), /exigência/);
  });
  test('desembaraçada com trava de pagamento continua bloqueada', async () => {
    const lote = await novoLote('C');
    await chamar('ADMIN', 'PUT', `/situacao-aduaneira/${lote}`, { situacao: 'DESEMBARACADA', documento: 'DI', numero: '1' });
    await chamar('DOCUMENTACAO', 'POST', `/lotes/${lote}/locks`, { tipo: 'BLOQ_PAGAMENTO', motivo: 'Armazenagem em aberto' });
    const l = await doLote(lote);
    assert.equal(l.vale, 'BLOQUEADA');
    assert.equal(l.travas[0].tipo, 'BLOQ_PAGAMENTO');
    assert.equal((await agendar(lote)).status, 400);
  });
});

describe('travas do terminal', () => {
  test('trava o lote inteiro, inclusive pela etiqueta, e só o administrador tira com evidência', async () => {
    for (const tipo of ['BLOQ_PAGAMENTO', 'BLOQ_FRETE', 'BLOQ_ICMS', 'BLOQ_AFRMM', 'BLOQ_FMA']) {
      const lote = await novoLote(tipo.slice(5, 9), 3);
      const { rows: [u] } = await pool.query('SELECT lpn FROM inventory_units WHERE lote_codigo = $1 LIMIT 1', [lote]);
      assert.equal((await chamar('OPERADOR', 'POST', `/units/${u.lpn}/locks`, { tipo, motivo: 'x' })).status, 201);
      assert.deepEqual(await travas(lote), [1, 1, 1]);
      assert.equal((await chamar('OPERADOR', 'POST', `/lotes/${lote}/locks`, { tipo, motivo: 'x' })).status, 409);
      const baixa = { motivo: 'pago', evidencia: 'REC-1' };
      for (const p of ['OPERADOR', 'COORDENADOR', 'DOCUMENTACAO']) assert.equal((await chamar(p, 'POST', `/lotes/${lote}/locks/${tipo}/release`, baixa)).status, 403);
      const { rows: [k] } = await pool.query('SELECT k.id FROM unit_locks k JOIN inventory_units x ON x.id = k.unit_id WHERE x.lote_codigo = $1 AND k.is_active LIMIT 1', [lote]);
      assert.equal((await chamar('COORDENADOR', 'POST', `/locks/${k.id}/release`, baixa)).status, 403);
      assert.equal((await chamar('ADMIN', 'POST', `/locks/${k.id}/release`, { motivo: 'pago' })).status, 400);
      assert.equal((await chamar('ADMIN', 'POST', `/locks/${k.id}/release`, baixa)).status, 200);
      assert.deepEqual(await travas(lote), [0, 0, 0]);
    }
  });
  test('etiqueta nova do lote nasce com a trava do lote, e só com as do terminal', async () => {
    const lote = await novoLote('H');
    await chamar('ADMIN', 'POST', `/lotes/${lote}/locks`, { tipo: 'BLOQ_PAGAMENTO', motivo: 'x' });
    await chamar('ADMIN', 'POST', `/lotes/${lote}/locks`, { tipo: 'BLOQ_LACRE', motivo: 'x' });
    const nova = await etiqueta(lote, 'nova');
    const { rows } = await pool.query('SELECT k.lock_type FROM unit_locks k JOIN inventory_units u ON u.id = k.unit_id WHERE u.lpn = $1', [nova]);
    assert.deepEqual(rows.map((r) => r.lock_type), ['BLOQ_PAGAMENTO']);
  });
  test('falta de pagamento não impede guardar a carga; trava da Receita impede', async () => {
    const { impedimentoDaTrava } = await import('../src/coletor/avariada.js');
    const lote = await novoLote('M', 1);
    const u = async () => (await pool.query('SELECT id, active_locks_count FROM inventory_units WHERE lote_codigo = $1', [lote])).rows[0];
    await chamar('ADMIN', 'POST', `/lotes/${lote}/locks`, { tipo: 'BLOQ_PAGAMENTO', motivo: 'x' });
    assert.equal(await impedimentoDaTrava(pool, await u()), null);
    await chamar('ADMIN', 'POST', `/lotes/${lote}/locks`, { tipo: 'BLOQ_RFB', motivo: 'x' });
    assert.equal((await impedimentoDaTrava(pool, await u())).motivo, 'UNIDADE_BLOQUEADA');
  });
  test('avaria não é travada nem baixada pelo lote', async () => {
    const lote = await novoLote('V', 1);
    assert.equal((await chamar('ADMIN', 'POST', `/lotes/${lote}/locks`, { tipo: 'BLOQ_AVARIA', motivo: 'x' })).status, 400);
    assert.equal((await chamar('ADMIN', 'POST', `/lotes/${lote}/locks/BLOQ_AVARIA/release`, { motivo: 'x', evidencia: 'y' })).status, 400);
  });
});

describe('ficha da posição no mapa', () => {
  test('mostra situação, trava, avaria e onde está o resto do lote', async () => {
    const lote = await novoLote('P', 3);
    const { rows: livres } = await pool.query(`SELECT s.id, s.slot_code AS c FROM warehouse_slots s WHERE s.slot_type = 'RACK' AND s.is_active AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id) ORDER BY 2 LIMIT 2`);
    assert.equal(livres.length, 2);
    const { rows: u } = await pool.query('SELECT id, lpn FROM inventory_units WHERE lote_codigo = $1 ORDER BY lpn', [lote]);
    await pool.query('UPDATE inventory_units SET current_slot_id = $2 WHERE id = $1', [u[0].id, livres[0].id]);
    await pool.query('UPDATE inventory_units SET current_slot_id = $2 WHERE id = $1', [u[1].id, livres[1].id]);
    await pool.query("INSERT INTO unit_damages (unit_id, slot_id, damage_type, qty, notes, weight_kg, length_cm, width_cm, height_cm, photo_jpeg, reported_by) VALUES ($1, $2, 'MOLHADA', 1, 'Caixa molhada', 10, 1, 2, 3, '\\xffd8', 'x')", [u[0].id, livres[0].id]);
    await pool.query("INSERT INTO unit_locks (unit_id, lock_type, reason, applied_by) VALUES ($1, 'BLOQ_AVARIA', 'x', 'x')", [u[0].id]);
    await chamar('DOCUMENTACAO', 'PUT', `/situacao-aduaneira/${lote}`, { situacao: 'EM_DESPACHO', documento: 'DI', numero: '7' });
    const r = await chamar('OPERADOR', 'GET', `/warehouse/map/${encodeURIComponent(livres[0].c)}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.cargas[0].avarias[0].tipo, 'MOLHADA');
    assert.equal(r.body.lotes[0].situacao.situacao, 'EM_DESPACHO');
    assert.deepEqual(r.body.lotes[0].partes.map((p) => [p.endereco, p.aqui, p.onde]), [[livres[0].c, true, 'GUARDADA'], [livres[1].c, false, 'GUARDADA'], [null, false, 'SEM_POSICAO']]);
    const mapa = (await chamar('OPERADOR', 'GET', '/warehouse/map')).body.slots;
    assert.equal(mapa.find((s) => s.endereco === livres[0].c).avariada, true);
    assert.equal(mapa.find((s) => s.endereco === livres[1].c).avariada, undefined);
    assert.equal((await chamar('OPERADOR', 'GET', '/warehouse/map/NAO-EXISTE')).status, 404);
    assert.equal((await chamar('DOCUMENTACAO', 'GET', `/warehouse/map/${encodeURIComponent(livres[0].c)}`)).status, 403);
    await pool.query('DELETE FROM unit_damages WHERE unit_id = $1', [u[0].id]);
  });
});
