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
  const r = await chamar(coord, 'POST', '/appointments', { placa: 'ABC1D23', motoristaCelular: '13999990000', agendadoPara: new Date().toISOString(), transportadora: 'Teste', lotes: [loteCodigo].filter(Boolean), ...extra });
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
    assert.equal((await chamar(coord, 'POST', '/appointments', { placa: 'X', motoristaCelular: '13999990000', agendadoPara: new Date().toISOString() })).status, 400);
    assert.equal((await chamar(operador, 'POST', '/appointments', { placa: 'ABC1D23', motoristaCelular: '13999990000', agendadoPara: new Date().toISOString() })).status, 403);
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
    assert.equal((await chamar(coord, 'POST', `/appointments/${body.agendamento}/call-to-dock`, { modo: 'SEM_DOCA' })).status, 409);
    await chamar(operador, 'POST', '/collector/chegada', { agendamento: body.agendamento }, randomUUID());
    const ok = await chamar(coord, 'POST', `/appointments/${body.agendamento}/call-to-dock`, { modo: 'SEM_DOCA' });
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

  const chegar = async (x) => { await chamar(operador, 'POST', '/collector/chegada', { agendamento: x.body.agendamento }, randomUUID()); return x.body.agendamento; };
  const liberar = (codigo, corpo) => chamar(coord, 'POST', `/appointments/${codigo}/call-to-dock`, corpo);
  const naLista = async (codigo) => (await chamar(coord, 'GET', '/appointments')).body.find((x) => x.agendamento === codigo);

  test('agendar e mudar não prendem doca, e dois veículos podem ter o mesmo horário', async () => {
    const [a, b] = [await novo(null, { doca: 'D1', agendadoPara: daqui(300) }), await novo(null, { doca: 'D1', agendadoPara: daqui(300) })];
    assert.deepEqual([a.status, b.status], [201, 201]);
    assert.equal((await chamar(coord, 'PATCH', `/appointments/${b.body.agendamento}`, { doca: 'D1', agendadoPara: daqui(320), placa: 'xyz-9k88' })).status, 200);
    const mudado = await naLista(b.body.agendamento);
    assert.deepEqual([mudado.doca, mudado.placa], [null, 'XYZ9K88']);
  });

  test('liberação usa só doca de carregamento ou mista, pula a ocupada e avisa quando acaba', async () => {
    const [v, c, l, d] = ['V', 'C', 'L', 'D'].map((x) => `${x}-${RUN}`);
    const { rows: antes } = await pool.query('DELETE FROM terminal_docks RETURNING nome, uso, updated_by');
    const { rows: [sessao] } = await pool.query("INSERT INTO devanning_sessions (container_no, master_bl, dock_code, opened_by, status) VALUES ($1, 'MBLTESTE', $2, 'teste', 'EM_ANDAMENTO') RETURNING id", [`TSTU${Date.now() % 1e7}`, c]);
    const mexer = (metodo, caminho, corpo, token = admin) => chamar(token, metodo, `/docks${caminho}`, corpo);
    const docas = async () => (await mexer('GET', '')).body.docas;
    const id = async (nome) => (await docas()).find((x) => x.doca === nome)?.id;
    try {
      // Cadastro
      assert.equal((await mexer('POST', '', { nomes: [v], uso: 'MISTA' }, coord)).status, 403);
      for (const corpo of [{ nomes: [], uso: 'MISTA' }, { nomes: [v] }, { nomes: ['x'.repeat(21)], uso: 'MISTA' }]) assert.equal((await mexer('POST', '', corpo)).status, 400);
      assert.deepEqual((await mexer('POST', '', { nomes: [` ${v.toLowerCase()} `, l, v], uso: 'CARREGAMENTO' })).body.criadas, [v, l]);
      assert.equal((await mexer('POST', '', { nomes: ['NOVA', v], uso: 'MISTA' })).body.code, 'DOCA_JA_EXISTE');
      assert.equal(await id('NOVA'), undefined, 'ou entram todas, ou nenhuma');
      await mexer('POST', '', { nomes: [c], uso: 'MISTA' });
      await mexer('POST', '', { nomes: [d], uso: 'DESOVA' });
      // Liberação
      const [x, y, z] = [await chegar(await novo()), await chegar(await novo()), await chegar(await novo())];
      assert.equal((await liberar(x, { modo: 'ESCOLHIDA', doca: v })).body.doca, v);
      assert.equal((await liberar(y, { modo: 'ESCOLHIDA', doca: v })).body.code, 'DOCA_OCUPADA');
      assert.equal((await liberar(y, { modo: 'ESCOLHIDA', doca: d })).status, 400, 'doca só de desova');
      const juntos = await Promise.all([liberar(y, { modo: 'AUTOMATICA' }), liberar(z, { modo: 'AUTOMATICA' })]);
      assert.deepEqual(juntos.map((r) => r.status).sort(), [200, 409], 'só um pega a última doca');
      assert.equal(juntos.find((r) => r.status === 200).body.doca, l);
      const sobrou = juntos[0].status === 200 ? z : y;
      assert.equal((await liberar(sobrou, { modo: 'SEM_DOCA' })).body.doca, null);
      assert.equal((await naLista(sobrou)).status, 'EM_DOCA');
      assert.equal((await liberar(sobrou, { modo: 'ESCOLHIDA', doca: c })).body.doca, c, 'troca depois de liberado; com contêiner só avisa na tela');
      assert.equal((await chamar(coord, 'PATCH', `/appointments/${x}`, { placa: 'ABC1D23' })).status, 409, 'já foi liberado');
      // Editar e excluir com gente na doca
      assert.equal((await mexer('PATCH', `/${await id(v)}`, { nome: v, uso: 'DESOVA' })).body.code, 'DOCA_EM_USO');
      assert.equal((await mexer('PATCH', `/${await id(c)}`, { nome: c, uso: 'CARREGAMENTO' })).body.code, 'DOCA_EM_USO');
      assert.equal((await mexer('PATCH', `/${await id(v)}`, { nome: l, uso: 'MISTA' })).body.code, 'DOCA_JA_EXISTE');
      assert.equal((await mexer('PATCH', `/${await id(v)}`, { nome: `${v}2`, uso: 'MISTA' })).status, 200);
      assert.equal((await naLista(x)).doca, `${v}2`, 'quem está na doca acompanha o nome novo');
      for (const n of [`${v}2`, c]) assert.equal((await mexer('DELETE', `/${await id(n)}`)).body.code, 'DOCA_EM_USO');
      await chamar(admin, 'POST', `/appointments/${x}/revert`);
      assert.deepEqual([(await naLista(x)).status, (await naLista(x)).doca], ['NO_PATIO', null], 'voltar solta a doca');
      assert.equal((await mexer('DELETE', `/${await id(`${v}2`)}`)).status, 200);
      assert.equal((await mexer('DELETE', '/nada')).status, 404);
    } finally {
      await pool.query('DELETE FROM devanning_sessions WHERE id = $1', [sessao.id]);
      await pool.query('DELETE FROM terminal_docks');
      for (const a of antes) await pool.query('INSERT INTO terminal_docks (nome, uso, updated_by) VALUES ($1, $2, $3)', [a.nome, a.uso, a.updated_by]);
    }
  });

  test('liberar sem dizer como é recusado', async () => {
    const a = await chegar(await novo());
    for (const corpo of [{}, { modo: 'ESCOLHIDA' }, { modo: 'X' }]) assert.equal((await liberar(a, corpo)).status, 400);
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
