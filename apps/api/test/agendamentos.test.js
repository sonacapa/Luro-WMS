// Agendamentos no painel: criar, chamar para doca, não comparecimento e fechamento pela R-04.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { etiquetaTeste } from './_etiquetas.js';

const SENHA = 'Teste@Agenda2026';
const RUN = Date.now().toString(36).toUpperCase();
const logins = [];
const lotes = [];
const codigos = [];
let server; let base; let coord; let operador;

async function usuario(papel) {
  const login = `agd${papel.toLowerCase()}${RUN.toLowerCase()}`.slice(0, 40);
  const hash = await argon2.hash(SENHA, { type: argon2.argon2id });
  await pool.query(`INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
    VALUES ($1, 'Teste agenda', $2, $3, FALSE, NOW() + INTERVAL '90 days')`, [login, papel, hash]);
  logins.push(login);
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: SENHA }) });
  return (await r.json()).token;
}

async function chamar(token, metodo, caminho, corpo, chave) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  if (chave) headers['Idempotency-Key'] = chave;
  const r = await fetch(`${base}/api/v1${caminho}`, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}

async function lote(nome, quantidade) {
  const codigo = `LT-${RUN}-${nome}`;
  lotes.push(codigo);
  for (let i = 0; i < quantidade; i += 1) {
    await pool.query("INSERT INTO inventory_units (lpn, customs_regime, status, lote_codigo, volumes) VALUES ($1, 'NACIONAL', 'DISPONIVEL', $2, 2)",
      [etiquetaTeste(`agd-${nome}${i}`), codigo]);
  }
  return codigo;
}

async function novo(loteCodigo) {
  const r = await chamar(coord, 'POST', '/appointments', { placa: 'ABC1D23', agendadoPara: new Date().toISOString(), transportadora: 'Teste', lotes: [loteCodigo] });
  if (r.body?.agendamento) codigos.push(r.body.agendamento);
  return r;
}

async function carregarTudo(codigo, loteCodigo, quantidade) {
  await chamar(operador, 'POST', '/collector/chegada', { agendamento: codigo }, randomUUID());
  await chamar(operador, 'POST', '/collector/iniciar', { agendamento: codigo }, randomUUID());
  for (let i = 0; i < quantidade; i += 1) {
    await chamar(operador, 'POST', '/collector/coleta', { agendamento: codigo, lpn: etiquetaTeste(`agd-${loteCodigo.split('-').pop()}${i}`) }, randomUUID());
  }
}

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  coord = await usuario('COORDENADOR');
  operador = await usuario('OPERADOR');
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  const { rows } = await pool.query('SELECT id FROM inventory_units WHERE lote_codigo = ANY($1)', [lotes]);
  const ids = rows.map((r) => r.id);
  await pool.query('DELETE FROM unit_locks WHERE unit_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM unit_movements WHERE unit_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM appointment_items WHERE unit_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM load_appointments WHERE appointment_code = ANY($1)', [codigos]);
  await pool.query('DELETE FROM inventory_units WHERE id = ANY($1)', [ids]);
  await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = ANY($1))', [logins]);
  await pool.query('DELETE FROM app_users WHERE login = ANY($1)', [logins]);
  await pool.end();
});

describe('criar agendamento', () => {
  test('coordenador cria com lote e as etiquetas ficam reservadas', async () => {
    const lt = await lote('A', 3);
    const r = await novo(lt);
    assert.equal(r.status, 201);
    assert.equal(r.body.etiquetas, 3);
    const { rows } = await pool.query("SELECT COUNT(*)::int n FROM inventory_units WHERE lote_codigo = $1 AND status = 'RESERVADA_CARGA'", [lt]);
    assert.equal(rows[0].n, 3);
  });

  test('placa inválida é 400 e operador não cria (403)', async () => {
    assert.equal((await chamar(coord, 'POST', '/appointments', { placa: 'X', agendadoPara: new Date().toISOString() })).status, 400);
    assert.equal((await chamar(operador, 'POST', '/appointments', { placa: 'ABC1D23', agendadoPara: new Date().toISOString() })).status, 403);
  });
});

describe('doca, não comparecimento e fechamento (R-04)', () => {
  test('não comparecimento libera as etiquetas reservadas', async () => {
    const lt = await lote('B', 2);
    const { body } = await novo(lt);
    const r = await chamar(coord, 'POST', `/appointments/${body.agendamento}/no-show`);
    assert.equal(r.body.status, 'NO_SHOW');
    const { rows } = await pool.query("SELECT COUNT(*)::int n FROM inventory_units WHERE lote_codigo = $1 AND status = 'DISPONIVEL'", [lt]);
    assert.equal(rows[0].n, 2);
  });

  test('chamar para doca só com veículo no terminal', async () => {
    const lt = await lote('C', 1);
    const { body } = await novo(lt);
    assert.equal((await chamar(coord, 'POST', `/appointments/${body.agendamento}/call-to-dock`, { doca: 'D9' })).status, 409);
    await chamar(operador, 'POST', '/collector/chegada', { agendamento: body.agendamento }, randomUUID());
    const ok = await chamar(coord, 'POST', `/appointments/${body.agendamento}/call-to-dock`, { doca: 'D9' });
    assert.equal(ok.body.status, 'EM_DOCA');
  });

  test('fechar com etiqueta pendente é recusado', async () => {
    const lt = await lote('D', 2);
    const { body } = await novo(lt);
    await chamar(operador, 'POST', '/collector/chegada', { agendamento: body.agendamento }, randomUUID());
    await chamar(operador, 'POST', '/collector/iniciar', { agendamento: body.agendamento }, randomUUID());
    const r = await chamar(coord, 'POST', `/appointments/${body.agendamento}/close`);
    assert.equal(r.body.motivo, 'ETIQUETAS_PENDENTES');
  });

  test('tudo carregado e sem trava: fecha e as etiquetas viram expedidas', async () => {
    const lt = await lote('E', 2);
    const { body } = await novo(lt);
    await carregarTudo(body.agendamento, lt, 2);
    const r = await chamar(coord, 'POST', `/appointments/${body.agendamento}/close`);
    assert.equal(r.body.resultado, 'ALLOW', r.body.mensagem);
    const { rows } = await pool.query("SELECT COUNT(*)::int n FROM inventory_units WHERE lote_codigo = $1 AND status = 'EXPEDIDA'", [lt]);
    assert.equal(rows[0].n, 2);
  });

  test('com trava ativa o agendamento fica retido', async () => {
    const lt = await lote('F', 1);
    const { body } = await novo(lt);
    await carregarTudo(body.agendamento, lt, 1);
    await pool.query("INSERT INTO unit_locks (unit_id, lock_type, reason, applied_by) SELECT id, 'BLOQ_RFB', 'retido', 'teste' FROM inventory_units WHERE lote_codigo = $1", [lt]);
    const r = await chamar(coord, 'POST', `/appointments/${body.agendamento}/close`);
    assert.equal(r.body.motivo, 'TRAVA_ATIVA');
    const { rows } = await pool.query('SELECT status FROM load_appointments WHERE appointment_code = $1', [body.agendamento]);
    assert.equal(rows[0].status, 'RETIDO_BLOQUEIO');
  });
});

describe('voltar status do agendamento (admin)', () => {
  test('finalizado volta etapa por etapa até agendado, desfazendo coleta e expedição', async () => {
    const admin = await usuario('ADMIN');
    const lt = await lote('RV', 1);
    const { body } = await novo(lt);
    await carregarTudo(body.agendamento, lt, 1);
    await chamar(coord, 'POST', `/appointments/${body.agendamento}/close`);
    assert.equal((await chamar(coord, 'POST', `/appointments/${body.agendamento}/revert`)).status, 403);
    const passos = [];
    for (let i = 0; i < 4; i += 1) passos.push((await chamar(admin, 'POST', `/appointments/${body.agendamento}/revert`)).body.status);
    assert.deepEqual(passos, ['CONFERIDO', 'CARREGANDO', 'NO_PATIO', 'AGENDADO']);
    const { rows } = await pool.query("SELECT status FROM inventory_units WHERE lote_codigo = $1", [lt]);
    assert.equal(rows[0].status, 'RESERVADA_CARGA');
  });
});
