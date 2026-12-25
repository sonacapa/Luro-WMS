// Dossiê do sistema: só o ADM lê. Outros perfis recebem 403 e sem token recebe 401.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

const SENHA = 'Teste@Dossie2026';
const RUN_ID = Date.now().toString(36);
const criados = [];
let server;
let base;

async function criarUsuarioBanco(role) {
  const login = `dss${RUN_ID}${criados.length}`.slice(0, 40);
  const hash = await argon2.hash(SENHA, { type: argon2.argon2id });
  await pool.query(
    `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
     VALUES ($1, 'Usuário de teste', $2, $3, FALSE, NOW() + INTERVAL '90 days')`,
    [login, role, hash],
  );
  criados.push(login);
  return login;
}

async function tokenDe(login) {
  const r = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login, password: SENHA }),
  });
  return (await r.json()).token;
}

async function lerDossie(token, caminho = '/dossie') {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const r = await fetch(`${base}/api/v1${caminho}`, { headers });
  return { status: r.status, body: await r.json().catch(() => null) };
}

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  for (const login of criados) {
    await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = $1)', [login]);
    await pool.query('DELETE FROM app_users WHERE login = $1', [login]);
  }
  await pool.end();
});

describe('Dossiê do sistema', () => {
  test('sem token recebe 401', async () => {
    const { status } = await lerDossie(null);
    assert.equal(status, 401);
    assert.equal((await lerDossie(null, '/dossie/apresentacao')).status, 401);
  });

  for (const role of ['OPERADOR', 'GESTOR', 'COORDENADOR', 'COLETOR', 'AUDITOR']) {
    test(`${role} recebe 403`, async () => {
      const token = await tokenDe(await criarUsuarioBanco(role));
      const { status, body } = await lerDossie(token);
      assert.equal(status, 403);
      assert.equal(body.code, 'PERFIL_SEM_PERMISSAO');
      assert.equal((await lerDossie(token, '/dossie/apresentacao')).status, 403);
    });
  }

  test('ADM recebe a apresentação, com imagem existente e sem dado interno', async () => {
    const token = await tokenDe(await criarUsuarioBanco('ADMIN'));
    const { status, body } = await lerDossie(token, '/dossie/apresentacao');
    assert.equal(status, 200);
    assert.ok(body.slides.length > 0);
    assert.equal(new Set(body.slides.map((s) => s.id)).size, body.slides.length);
    for (const slide of body.slides) {
      assert.ok(slide.titulo && slide.nota, slide.id);
      if (!slide.imagem) continue;
      assert.ok(slide.alt, slide.id);
      assert.ok(existsSync(new URL(`../../map-dashboard/public${slide.imagem}`, import.meta.url)), slide.imagem);
    }
    assert.doesNotMatch(JSON.stringify(body), /microled|m³|\.dev\b|Luro@/i);
  });

  test('ADM recebe o conteúdo com seções e indicadores', async () => {
    const token = await tokenDe(await criarUsuarioBanco('ADMIN'));
    const { status, body } = await lerDossie(token);
    assert.equal(status, 200);
    assert.ok(body.atualizadoEm);
    assert.ok(Array.isArray(body.indicadores) && body.indicadores.length > 0);
    assert.ok(body.secoes.some((s) => s.id === 'pendencias'));
  });
});
