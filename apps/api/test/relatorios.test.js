// Relatórios: toda coluna de todo assunto funciona, os números batem com o banco e nada fora do catálogo passa.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { ASSUNTOS } from '../src/relatorios/assuntos.js';

const SENHA = 'Teste@Relatorio2026';
const RUN = Date.now().toString(36);
const PERIODO = { de: '2020-01-01', ate: '2035-12-31' };
const logins = [];
let server; let base; let coord; let operador;

async function usuario(papel) {
  const login = `rel${papel.toLowerCase()}${RUN}`;
  await pool.query(`INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
    VALUES ($1, 'Teste relatório', $2, $3, FALSE, NOW() + INTERVAL '90 days')`, [login, papel, await argon2.hash(SENHA, { type: argon2.argon2id })]);
  logins.push(login);
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: SENHA }) });
  return (await r.json()).token;
}
async function gerar(corpo, token = coord) {
  const r = await fetch(`${base}/api/v1/relatorios`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  return { status: r.status, body: await r.json() };
}
const contar = async (sql) => Number((await pool.query(sql)).rows[0].n);

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  coord = await usuario('COORDENADOR'); operador = await usuario('OPERADOR');
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = ANY($1))', [logins]);
  await pool.query('DELETE FROM app_users WHERE login = ANY($1)', [logins]);
  await pool.end();
});

describe('relatórios', () => {
  test('todas as colunas de todos os assuntos saem na lista e no resumo, e servem de filtro', async () => {
    const regra = { texto: ['contem', 'a'], opcao: ['diferente', 'X'], numero: ['maior', '0'], sim: ['igual', true], quando: ['preenchido'], dia: ['vazio'] };
    for (const [assunto, a] of Object.entries(ASSUNTOS)) {
      const ids = Object.keys(a.colunas);
      const r = await gerar({ assunto, colunas: ids, ...PERIODO });
      assert.equal(r.status, 200, `${assunto}: ${JSON.stringify(r.body)}`);
      assert.ok(a.padrao.every((c) => ids.includes(c)) && ids.includes(a.periodo), assunto);
      for (const id of ids) {
        const { tipo } = a.colunas[id];
        const x = await gerar({ assunto, resumo: true, colunas: [id], somas: tipo === 'numero' ? [id] : [], ...PERIODO, filtros: [{ coluna: id, regra: regra[tipo][0], valor: regra[tipo][1] }], ordem: { coluna: id, desce: false } });
        assert.equal(x.status, 200, `${assunto}.${id}: ${JSON.stringify(x.body)}`);
      }
    }
  });

  test('nenhum assunto repete nem perde linha, e o resumo soma igual ao banco', async () => {
    const tabelas = { estoque: 'inventory_units', lotes: 'devanning_lots', desovas: 'devanning_sessions', travas: 'unit_locks', carregamentos: 'load_appointments', itens: 'appointment_items WHERE unit_id IS NOT NULL' };
    for (const [assunto, tabela] of Object.entries(tabelas)) {
      const { body } = await gerar({ assunto, colunas: ASSUNTOS[assunto].padrao });
      assert.equal(body.registros, await contar(`SELECT COUNT(*) AS n FROM ${tabela}`), assunto);
    }
    const { body } = await gerar({ assunto: 'estoque', resumo: true, colunas: ['situacaoCarga'], somas: ['volumes'] });
    assert.deepEqual(body.colunas, ['situacaoCarga', '_registros', 'soma:volumes']);
    const total = await contar('SELECT COALESCE(SUM(volumes), 0) AS n FROM inventory_units');
    assert.equal(body.somas[0], total);
    assert.equal(body.linhas.reduce((n, l) => n + l[2], 0), total);
    assert.equal(body.linhas.reduce((n, l) => n + l[1], 0), body.registros);
  });

  test('páginas não repetem etiqueta', async () => {
    const pagina = async (n) => (await gerar({ assunto: 'estoque', colunas: ['etiqueta'], pagina: n, ordem: { coluna: 'etiqueta', desce: false } })).body;
    const [a, b] = [await pagina(0), await pagina(1)];
    assert.equal(a.linhas.length, 500);
    assert.equal(new Set([...a.linhas, ...b.linhas].map(([l]) => l)).size, a.linhas.length + b.linhas.length);
  });

  test('recusa o que está fora do catálogo, período faltando e perfil sem acesso', async () => {
    for (const corpo of [{}, { assunto: 'constructor', colunas: ['x'] }, { assunto: 'estoque', colunas: ['password_hash'] }, { assunto: 'estoque', colunas: ["lpn'; DROP TABLE x"] }, { assunto: 'estoque', colunas: [] },
      { assunto: 'acoes', colunas: ['quando'] }, { assunto: 'estoque', colunas: ['lote'], de: '2026-02-31' }, { assunto: 'estoque', colunas: ['lote'], de: '2026-02-02', ate: '2026-02-01' },
      { assunto: 'estoque', colunas: ['lote'], filtros: [{ coluna: 'volumes', regra: 'maior', valor: 'abc' }] }, { assunto: 'estoque', colunas: ['lote'], filtros: [{ coluna: 'lote', regra: 'toString', valor: 'a' }] },
      { assunto: 'estoque', resumo: true, colunas: ['lote'], somas: ['lote'] }]) assert.equal((await gerar(corpo)).status, 400, JSON.stringify(corpo));
    assert.equal((await gerar({ assunto: 'estoque', colunas: ['lote'] }, operador)).status, 403);
    assert.equal((await gerar({ assunto: 'estoque', colunas: ['lote'], filtros: [{ coluna: 'lote', regra: 'contem', valor: "%' OR 1=1 --" }] })).body.registros, 0);
  });
});
