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
let server; let base; let coord; let operador; let admin;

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

async function novo(loteCodigo, extra = {}) {
  const r = await chamar(coord, 'POST', '/appointments', { placa: 'ABC1D23', agendadoPara: new Date().toISOString(), transportadora: 'Teste', lotes: [loteCodigo].filter(Boolean), ...extra });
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
  admin = await usuario('ADMIN');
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

describe('lote depois de não comparecer ou cancelar', () => {
  test('o lote vai para outro agendamento e o antigo não volta por cima dele', async () => {
    const lt = await lote('NS', 2);
    const { body: velho } = await novo(lt);
    await chamar(coord, 'POST', `/appointments/${velho.agendamento}/no-show`);
    const opcoes = await chamar(coord, 'GET', '/appointments/opcoes');
    assert.equal(opcoes.body.lotes.find((l) => l.lote === lt)?.etiquetas, 2, 'o lote volta para a lista');
    const outro = await novo(lt);
    assert.equal(outro.status, 201, outro.body?.detail);
    assert.equal(outro.body.etiquetas, 2);
    const volta = await chamar(admin, 'POST', `/appointments/${velho.agendamento}/revert`);
    assert.equal(volta.body.code, 'CARGA_EM_OUTRO_AGENDAMENTO');
  });

  test('cancelar exige motivo, solta a carga e só vale antes da doca', async () => {
    const lt = await lote('CN', 1);
    const { body } = await novo(lt);
    assert.equal((await chamar(coord, 'POST', `/appointments/${body.agendamento}/cancel`, {})).status, 400);
    assert.equal((await chamar(operador, 'POST', `/appointments/${body.agendamento}/cancel`, { motivo: 'x' })).status, 403);
    assert.equal((await chamar(coord, 'POST', `/appointments/${body.agendamento}/cancel`, { motivo: 'cliente pediu' })).body.status, 'CANCELADO');
    assert.equal((await chamar(coord, 'POST', `/appointments/${body.agendamento}/cancel`, { motivo: 'de novo' })).status, 409);
    assert.equal((await novo(lt)).body.etiquetas, 1);
  });

  test('o lote vai inteiro ou não vai: uma etiqueta travada impede, e a lista diz o motivo', async () => {
    const lt = await lote('SO', 3);
    const { rows } = await pool.query('SELECT id FROM inventory_units WHERE lote_codigo = $1 ORDER BY lpn', [lt]);
    // Reservada sem agendamento é sobra antiga e pode ir.
    await pool.query("UPDATE inventory_units SET status = 'RESERVADA_CARGA' WHERE id = $1", [rows[0].id]);
    await pool.query("INSERT INTO unit_locks (unit_id, lock_type, reason, applied_by) VALUES ($1, 'BLOQ_RFB', 'retido', 'teste')", [rows[1].id]);
    const r = await novo(lt);
    assert.equal(r.status, 400);
    assert.match(r.body.detail, /só pode ser agendado inteiro\. De 3 etiquetas: 1 travada\./);
    const { rows: [n] } = await pool.query('SELECT COUNT(*)::int AS n FROM appointment_items WHERE unit_id = ANY($1)', [rows.map((x) => x.id)]);
    assert.equal(n.n, 0, 'nada fica reservado');
    const naLista = async () => (await chamar(coord, 'GET', '/appointments/opcoes')).body.lotes.find((l) => l.lote === lt);
    assert.equal((await naLista()).impedimento, 'De 3 etiquetas: 1 travada.');
    await pool.query("UPDATE unit_locks SET is_active = FALSE, released_by = 'teste', released_at = NOW(), unlock_reason = 'ok' WHERE unit_id = $1", [rows[1].id]);
    assert.equal((await naLista()).impedimento, null);
    assert.equal((await novo(lt)).body.etiquetas, 3);
    assert.equal(await naLista(), undefined);
  });
});

describe('horário e doca', () => {
  const daqui = (min) => new Date(Date.now() + min * 60_000).toISOString();
  test('não aceita data que já passou', async () => {
    assert.equal((await novo(null, { agendadoPara: daqui(-120) })).status, 400);
  });

  test('dois veículos na mesma doca precisam de 60 minutos entre eles', async () => {
    const doca = `D-${RUN}`;
    const a = await novo(null, { doca, agendadoPara: daqui(300) });
    assert.equal(a.status, 201);
    assert.equal((await novo(null, { doca, agendadoPara: daqui(330) })).body.code, 'DOCA_OCUPADA');
    const b = await novo(null, { doca, agendadoPara: daqui(361) });
    assert.equal(b.status, 201);
    assert.equal((await chamar(coord, 'PATCH', `/appointments/${b.body.agendamento}`, { agendadoPara: daqui(320) })).body.code, 'DOCA_OCUPADA');
    assert.equal((await chamar(coord, 'PATCH', `/appointments/${b.body.agendamento}`, { doca: `E-${RUN}`, agendadoPara: daqui(320), placa: 'xyz-9k88' })).status, 200);
    const { body: lista } = await chamar(coord, 'GET', '/appointments');
    const mudado = lista.find((x) => x.agendamento === b.body.agendamento);
    assert.deepEqual([mudado.doca, mudado.placa], [`E-${RUN}`, 'XYZ9K88']);
  });

  test('não chama para uma doca que ainda tem veículo', async () => {
    const doca = `F-${RUN}`;
    const [a, b] = [await novo(null, { doca, agendadoPara: daqui(0) }), await novo(null, { doca, agendadoPara: daqui(70) })];
    for (const x of [a, b]) await chamar(operador, 'POST', '/collector/chegada', { agendamento: x.body.agendamento }, randomUUID());
    assert.equal((await chamar(coord, 'POST', `/appointments/${a.body.agendamento}/call-to-dock`, {})).status, 200);
    assert.equal((await chamar(coord, 'POST', `/appointments/${b.body.agendamento}/call-to-dock`, {})).body.code, 'DOCA_OCUPADA');
    assert.equal((await chamar(coord, 'PATCH', `/appointments/${a.body.agendamento}`, { doca: 'X' })).status, 409, 'já está na doca');
  });
});

describe('voltar status do agendamento (admin)', () => {
  test('finalizado volta etapa por etapa até agendado, desfazendo coleta e expedição', async () => {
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
