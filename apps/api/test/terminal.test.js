// Dados do terminal: só o ADM, validação de CNPJ e logo, e o que chega ao termo.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { cnpjValido, dadosDoTerminal } from '../src/terminal/service.js';

const SENHA = 'Teste@Terminal2026';
const RUN = Date.now().toString(36);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]).toString('base64');
const logins = [];
let server; let base; let admin; let coord; let antes;

async function usuario(papel) {
  const login = `ter${papel.toLowerCase()}${RUN}`;
  await pool.query(`INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
    VALUES ($1, 'Teste terminal', $2, $3, FALSE, NOW() + INTERVAL '90 days')`, [login, papel, await argon2.hash(SENHA, { type: argon2.argon2id })]);
  logins.push(login);
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: SENHA }) });
  return (await r.json()).token;
}
async function chamar(token, metodo, corpo) {
  const r = await fetch(`${base}/api/v1/terminal`, { method: metodo, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: corpo && JSON.stringify(corpo) });
  return { status: r.status, body: await r.json() };
}

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  antes = (await pool.query('DELETE FROM terminal_profile RETURNING *')).rows;
  admin = await usuario('ADMIN'); coord = await usuario('COORDENADOR');
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.query('DELETE FROM terminal_profile');
  for (const t of antes) await pool.query('INSERT INTO terminal_profile (nome, cnpj, endereco, logo, updated_by, docas) VALUES ($1, $2, $3, $4, $5, $6)', [t.nome, t.cnpj, t.endereco, t.logo, t.updated_by, t.docas]);
  await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = ANY($1))', [logins]);
  await pool.query('DELETE FROM app_users WHERE login = ANY($1)', [logins]);
  await pool.end();
});

describe('dados do terminal', () => {
  test('CNPJ: aceita o numérico e o com letras, recusa dígito errado e repetido', () => {
    for (const c of ['11222333000181', '12ABC34501DE35']) assert.equal(cnpjValido(c), true, c);
    for (const c of ['11222333000182', '00000000000000', '12ABC34501DE36', '1122233300018']) assert.equal(cnpjValido(c), false, c);
  });

  test('começa vazio, só o ADM altera, e o logo fica até ser removido', async () => {
    assert.deepEqual((await chamar(admin, 'GET')).body, { terminal: null, docas: (await chamar(admin, 'GET')).body.docas });
    assert.equal((await chamar(coord, 'GET')).status, 403);
    assert.equal((await chamar(coord, 'PUT', { nome: 'X' })).status, 403);
    const r = await chamar(admin, 'PUT', { nome: '  Terminal   Exemplo ', cnpj: '11.222.333/0001-81', endereco: '', logo: PNG });
    assert.deepEqual(r.body.terminal, { nome: 'Terminal Exemplo', cnpj: '11222333000181', endereco: null, logo: `data:image/png;base64,${PNG}` });
    assert.ok((await chamar(admin, 'PUT', { nome: 'Outro' })).body.terminal.logo);
    assert.equal((await dadosDoTerminal()).nome, 'Outro');
    assert.equal((await chamar(admin, 'PUT', { nome: '', logo: null })).body.terminal, null);
  });

  test('docas: guarda a lista sem repetir, aceita terminal sem docas e não muda se não vier', async () => {
    assert.deepEqual((await chamar(admin, 'PUT', { docas: [' doca-1', 'DOCA-1', 'Box 2', ''] })).body.docas, ['DOCA-1', 'BOX 2']);
    assert.deepEqual((await chamar(admin, 'PUT', { nome: 'A' })).body.docas, ['DOCA-1', 'BOX 2']);
    assert.deepEqual((await chamar(admin, 'PUT', { docas: [] })).body.docas, []);
    assert.equal((await chamar(admin, 'PUT', { docas: ['x'.repeat(21)] })).status, 400);
  });

  test('recusa CNPJ errado, texto longo e arquivo que não é imagem', async () => {
    for (const corpo of [{ cnpj: '11222333000182' }, { nome: 'x'.repeat(121) }, { nome: 5 }, { logo: Buffer.from('<svg/>').toString('base64') }]) assert.equal((await chamar(admin, 'PUT', corpo)).status, 400);
  });
});
