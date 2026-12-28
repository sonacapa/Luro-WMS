// Travas: aplicar, listar e baixar, com a regra R-05 para travas de órgão.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { etiquetaTeste } from './_etiquetas.js';

const SENHA = 'Teste@Travas2026';
const RUN = Date.now().toString(36);
const logins = [];
const lpns = [];
let server;
let base;

async function usuario(papel) {
  const login = `trv${papel.toLowerCase()}${RUN}`.slice(0, 40);
  const hash = await argon2.hash(SENHA, { type: argon2.argon2id });
  await pool.query(
    `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
     VALUES ($1, 'Teste de travas', $2, $3, FALSE, NOW() + INTERVAL '90 days')`, [login, papel, hash]);
  logins.push(login);
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: SENHA }) });
  return (await r.json()).token;
}

async function unidade(nome) {
  const lpn = etiquetaTeste(`trv-${nome}`);
  await pool.query("INSERT INTO inventory_units (lpn, customs_regime, status) VALUES ($1, 'NACIONAL', 'DISPONIVEL')", [lpn]);
  lpns.push(lpn);
  return lpn;
}

async function chamar(token, metodo, caminho, corpo) {
  const r = await fetch(`${base}/api/v1${caminho}`, {
    method: metodo, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

async function contador(lpn) {
  const { rows } = await pool.query('SELECT active_locks_count FROM inventory_units WHERE lpn = $1', [lpn]);
  return rows[0].active_locks_count;
}

let operador; let coordenador; let coletor;
before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  operador = await usuario('OPERADOR');
  coordenador = await usuario('COORDENADOR');
  coletor = await usuario('COLETOR');
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.query('DELETE FROM unit_locks WHERE unit_id IN (SELECT id FROM inventory_units WHERE lpn = ANY($1))', [lpns]);
  await pool.query('DELETE FROM inventory_units WHERE lpn = ANY($1)', [lpns]);
  await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = ANY($1))', [logins]);
  await pool.query('DELETE FROM app_users WHERE login = ANY($1)', [logins]);
  await pool.end();
});

describe('registro de ações', () => {
  test('filtra por grupo e por período, e ignora filtro desconhecido', async () => {
    const lpn = await unidade('REG');
    await chamar(coordenador, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_DTA', motivo: 'registro' });
    const ver = async (q) => (await chamar(coordenador, 'GET', `/auditoria?${q}`)).body.acoes;
    assert.ok((await ver(`busca=${lpn}&acao=operacoes`)).length > 0);
    assert.equal((await ver(`busca=${lpn}&acao=acessos`)).length, 0);
    assert.ok((await ver('acao=acessos')).every((a) => /^LOG|^SENHA/.test(a.acao)));
    assert.equal((await ver(`busca=${lpn}&de=2001-01-01&ate=2001-12-31`)).length, 0);
    const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    assert.ok((await ver(`busca=${lpn}&de=${hoje}&ate=${hoje}`)).length > 0, 'o dia do término entra inteiro');
    assert.ok((await ver(`busca=${lpn}&de=2026-99-99&acao=constructor`)).length > 0);
  });
});

describe('aplicar trava', () => {
  test('coordenação aplica trava e o contador sobe', async () => {
    const lpn = await unidade('A');
    const r = await chamar(coordenador, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_DTA', motivo: 'aguardando' });
    assert.equal(r.status, 201);
    assert.equal(await contador(lpn), 1);
  });

  test('mesmo tipo e mesma referência é recusado; referência diferente é aceita', async () => {
    const lpn = await unidade('B');
    await chamar(coordenador, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_DTA', referencia: 'DTA-1', motivo: 'aguardando' });
    const dup = await chamar(coordenador, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_DTA', referencia: 'DTA-1', motivo: 'de novo' });
    const outra = await chamar(coordenador, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_DTA', referencia: 'DTA-2', motivo: 'outra DTA' });
    assert.equal(dup.status, 409);
    assert.equal(outra.status, 201);
    assert.equal(await contador(lpn), 2);
  });

  test('quem trabalha no galpão não bloqueia nem tira; a documentação bloqueia, mas não tira', async () => {
    const lpn = await unidade('P');
    const documentacao = await usuario('DOCUMENTACAO');
    for (const quem of [operador, coletor]) assert.equal((await chamar(quem, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_DTA', motivo: 'x' })).status, 403);
    const { status, body } = await chamar(documentacao, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_COMERCIAL', motivo: 'acerto' });
    assert.equal(status, 201);
    for (const quem of [operador, documentacao]) assert.equal((await chamar(quem, 'POST', `/locks/${body.id}/release`, { motivo: 'ok' })).status, 403);
    assert.equal((await chamar(coordenador, 'POST', `/locks/${body.id}/release`, { motivo: 'ok' })).status, 200);
  });

  test('coletor não aplica trava (403) e motivo é obrigatório (400)', async () => {
    const lpn = await unidade('C');
    assert.equal((await chamar(coletor, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_DTA', motivo: 'x' })).status, 403);
    assert.equal((await chamar(coordenador, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_DTA' })).status, 400);
    assert.equal((await chamar(coordenador, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_AVARIA', motivo: 'x' })).body.code, 'USE_REGISTRO_DE_AVARIA');
  });
});

describe('baixar trava (R-05)', () => {
  test('coordenação baixa trava comum e o contador desce', async () => {
    const lpn = await unidade('D');
    const { body } = await chamar(coordenador, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_COMERCIAL', motivo: 'pagamento' });
    const r = await chamar(coordenador, 'POST', `/locks/${body.id}/release`, { motivo: 'pago' });
    assert.equal(r.status, 200);
    assert.equal(await contador(lpn), 0);
  });

  test('avaria e lacre: operador não baixa; coordenador precisa de evidência', async () => {
    const lpn = await unidade('H');
    for (const tipo of ['BLOQ_AVARIA', 'BLOQ_LACRE']) {
      // A trava de avaria nasce do registro de avaria (avaria.test.js); aqui só a baixa é testada.
      const { rows: [body] } = await pool.query("INSERT INTO unit_locks (unit_id, lock_type, reason, applied_by) SELECT id, $2, 'teste', 'teste' FROM inventory_units WHERE lpn = $1 RETURNING id", [lpn, tipo]);
      assert.equal((await chamar(operador, 'POST', `/locks/${body.id}/release`, { motivo: 'ok', evidencia: 'x' })).status, 403);
      assert.equal((await chamar(coordenador, 'POST', `/locks/${body.id}/release`, { motivo: 'ok' })).status, 400);
      assert.equal((await chamar(coordenador, 'POST', `/locks/${body.id}/release`, { motivo: 'ok', evidencia: 'Laudo 5' })).status, 200);
    }
    assert.equal(await contador(lpn), 0);
  });

  test('trava de órgão: operador não baixa; coordenador precisa de evidência', async () => {
    const lpn = await unidade('E');
    const { body } = await chamar(coordenador, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_RFB', referencia: 'RFB-9', motivo: 'retenção' });
    assert.equal((await chamar(operador, 'POST', `/locks/${body.id}/release`, { motivo: 'liberado' })).status, 403);
    assert.equal((await chamar(coordenador, 'POST', `/locks/${body.id}/release`, { motivo: 'liberado' })).status, 400);
    const ok = await chamar(coordenador, 'POST', `/locks/${body.id}/release`, { motivo: 'liberado', evidencia: 'Ofício RFB 123/2026' });
    assert.equal(ok.status, 200);
    assert.equal(await contador(lpn), 0);
  });

  test('lista mostra só travas ativas', async () => {
    const lpn = await unidade('F');
    await chamar(coordenador, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_COMERCIAL', motivo: 'inadimplência' });
    const lista = await chamar(operador, 'GET', '/locks');
    assert.ok(lista.body.some((t) => t.lpn === lpn && t.tipo === 'BLOQ_COMERCIAL'));
  });
});

describe('rastreio da etiqueta', () => {
  test('trilha mostra a trava aplicada e baixada, em ordem de data', async () => {
    const lpn = await unidade('G');
    const { body } = await chamar(coordenador, 'POST', `/units/${lpn}/locks`, { tipo: 'BLOQ_LACRE', motivo: 'violado' });
    await chamar(coordenador, 'POST', `/locks/${body.id}/release`, { motivo: 'ok', evidencia: 'Laudo 5' });
    const r = await chamar(operador, 'GET', `/audit/units/${lpn}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.lpn, lpn);
    assert.ok(r.body.eventos.length >= 2);
    const datas = r.body.eventos.map((e) => new Date(e.quando).getTime());
    assert.deepEqual(datas, [...datas].sort((a, b) => b - a));
  });

  test('coletor não consulta a trilha (403) e etiqueta inexistente é 404', async () => {
    assert.equal((await chamar(coletor, 'GET', '/audit/units/QUALQUER')).status, 403);
    assert.equal((await chamar(operador, 'GET', '/audit/units/NAO-EXISTE-XYZ')).status, 404);
  });
});
