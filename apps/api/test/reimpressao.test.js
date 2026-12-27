// Reimpressão: acha o lote, imprime o que foi escolhido com o mesmo código, conta a via e deixa registro.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { etiquetaTeste } from './_etiquetas.js';

const SENHA = 'Teste@Reimprime2026';
const RUN = Date.now().toString(36);
const LOTE = `rp-${RUN}`; // Minúscula de propósito: o código do lote não pode ser trocado no caminho.
const lpns = [0, 1, 2, 3].map((i) => etiquetaTeste(`rei-${i}`));
const logins = [];
let server; let base; let operador; let auditor;

async function usuario(papel) {
  const login = `rei${papel.toLowerCase()}${RUN}`;
  await pool.query(`INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
    VALUES ($1, 'Teste reimpressão', $2, $3, FALSE, NOW() + INTERVAL '90 days')`, [login, papel, await argon2.hash(SENHA, { type: argon2.argon2id })]);
  logins.push(login);
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: SENHA }) });
  return (await r.json()).token;
}
async function chamar(token, caminho, corpo) {
  const r = await fetch(`${base}/api/v1${caminho}`, { method: corpo ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: corpo && JSON.stringify(corpo) });
  return { status: r.status, body: await r.json() };
}
before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  operador = await usuario('OPERADOR'); auditor = await usuario('AUDITOR');
  for (const [i, lpn] of lpns.entries()) await pool.query("INSERT INTO inventory_units (lpn, customs_regime, status, lote_codigo, volumes) VALUES ($1, 'NACIONAL', $2, $3, 2)", [lpn, i === 3 ? 'EXPEDIDA' : 'DISPONIVEL', LOTE]);
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.query('DELETE FROM inventory_units WHERE lote_codigo = $1', [LOTE]);
  await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = ANY($1))', [logins]);
  await pool.query('DELETE FROM app_users WHERE login = ANY($1)', [logins]);
  await pool.end();
});

describe('reimpressão de etiquetas', () => {
  test('acha o lote pelo número ou por uma etiqueta, sem o que já saiu', async () => {
    for (const busca of [LOTE, LOTE.toUpperCase(), lpns[1].toLowerCase()]) {
      const { body } = await chamar(operador, `/labels/lots?busca=${busca}`);
      assert.deepEqual(body.lotes.map((l) => [l.lote, l.etiquetas]), [[LOTE, 3]], busca);
    }
    assert.equal((await chamar(operador, '/labels/lots?busca=%25%25%25')).body.lotes.length, 0);
    assert.equal((await chamar(operador, '/labels/lots?busca=a')).status, 400);
    assert.equal((await chamar(operador, `/labels?lote=${LOTE}`)).body.etiquetas.length, 3);
  });

  test('reimprime só as escolhidas, conta a via e grava quem e por quê', async () => {
    const r = await chamar(operador, '/labels/reprint', { etiquetas: [lpns[0], lpns[1], lpns[0]], motivo: 'PERDIDA' });
    assert.deepEqual(r.body.etiquetas.map((e) => e.via), [2, 2]);
    assert.equal((await chamar(operador, '/labels/reprint', { etiquetas: [lpns[0]], motivo: 'OUTRO', observacao: 'Molhou' })).body.etiquetas[0].via, 3);
    const { rows } = await pool.query("SELECT actor_user, details FROM audit_logs WHERE entity_id = $1 AND action = 'ETIQUETA_REIMPRESSA' ORDER BY id", [lpns[0]]);
    assert.deepEqual(rows.map((x) => [x.actor_user, x.details.via, x.details.motivo]), [[logins[0], 2, 'PERDIDA'], [logins[0], 3, 'OUTRO']]);
    assert.deepEqual((await chamar(operador, `/labels?lote=${LOTE}`)).body.etiquetas.map((e) => e.vias).sort(), [1, 2, 3]);
  });

  test('recusa sem motivo, etiqueta que já saiu e perfil só de consulta', async () => {
    for (const corpo of [{ etiquetas: [lpns[0]] }, { etiquetas: [], motivo: 'PERDIDA' }, { etiquetas: [lpns[0]], motivo: 'OUTRO' }]) assert.equal((await chamar(operador, '/labels/reprint', corpo)).status, 400);
    assert.equal((await chamar(operador, '/labels/reprint', { etiquetas: [lpns[2], lpns[3]], motivo: 'PERDIDA' })).status, 409);
    assert.equal((await chamar(auditor, '/labels/reprint', { etiquetas: [lpns[0]], motivo: 'PERDIDA' })).status, 403);
  });
});
