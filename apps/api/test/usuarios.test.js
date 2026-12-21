// CRUD de usuários (ADM) e troca de senha própria.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

const SENHA = 'Teste@Usuarios2026';
const RUN_ID = Date.now().toString(36);
let contador = 0;
const criados = [];
let server;
let base;

function loginDe() {
  contador += 1;
  return `usr${RUN_ID}${contador}`.slice(0, 40);
}

async function criarUsuarioBanco(role) {
  const login = loginDe();
  const hash = await argon2.hash(SENHA, { type: argon2.argon2id });
  await pool.query(
    `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
     VALUES ($1, 'Usuário de teste', $2, $3, FALSE, NOW() + INTERVAL '90 days')`,
    [login, role, hash],
  );
  criados.push(login);
  return login;
}

async function entrar(login, senha = SENHA) {
  const r = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login, password: senha }),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

async function chamar(token, metodo, caminho, corpo) {
  const r = await fetch(`${base}/api/v1${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${token}`, ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const texto = r.status === 204 ? null : await r.json().catch(() => null);
  return { status: r.status, body: texto };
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

describe('permissões do CRUD de usuários', () => {
  test('operador não lista usuários (403)', async () => {
    const token = (await entrar(await criarUsuarioBanco('OPERADOR'))).body.token;
    const { status, body } = await chamar(token, 'GET', '/usuarios');
    assert.equal(status, 403);
    assert.equal(body.code, 'PERFIL_SEM_PERMISSAO');
  });

  test('gestor não cria usuário (403)', async () => {
    const token = (await entrar(await criarUsuarioBanco('GESTOR'))).body.token;
    const { status } = await chamar(token, 'POST', '/usuarios', {
      login: loginDe(), fullName: 'Novo', role: 'OPERADOR', senhaInicial: 'Senha@Inicial1',
    });
    assert.equal(status, 403);
  });
});

describe('CRUD de usuários (ADM)', () => {
  let admin;
  before(async () => {
    admin = (await entrar(await criarUsuarioBanco('ADMIN'))).body.token;
  });

  test('cria usuário com senha temporária e troca obrigatória', async () => {
    const login = loginDe();
    const { status, body } = await chamar(admin, 'POST', '/usuarios', {
      login, fullName: 'Maria Silva', role: 'OPERADOR', senhaInicial: 'Senha@Inicial1',
    });
    criados.push(login);
    assert.equal(status, 201);
    assert.equal(body.login, login);
    assert.equal(body.mustChangePassword, true);
    assert.equal(body.isActive, true);
  });

  test('login repetido responde 409', async () => {
    const login = loginDe();
    await chamar(admin, 'POST', '/usuarios', { login, fullName: 'Dup', role: 'OPERADOR', senhaInicial: 'Senha@Inicial1' });
    criados.push(login);
    const { status, body } = await chamar(admin, 'POST', '/usuarios', {
      login, fullName: 'Dup 2', role: 'OPERADOR', senhaInicial: 'Senha@Inicial1',
    });
    assert.equal(status, 409);
    assert.equal(body.code, 'LOGIN_EXISTENTE');
  });

  test('papel inexistente e senha curta são recusados (400)', async () => {
    const papel = await chamar(admin, 'POST', '/usuarios', {
      login: loginDe(), fullName: 'X', role: 'CHEFE', senhaInicial: 'Senha@Inicial1',
    });
    const senha = await chamar(admin, 'POST', '/usuarios', {
      login: loginDe(), fullName: 'X', role: 'OPERADOR', senhaInicial: 'curta',
    });
    assert.equal(papel.status, 400);
    assert.equal(senha.status, 400);
  });

  test('lista e busca por id', async () => {
    const lista = await chamar(admin, 'GET', '/usuarios');
    assert.equal(lista.status, 200);
    assert.ok(Array.isArray(lista.body) && lista.body.length > 0);
    assert.equal(lista.body.some((u) => u.passwordHash || u.password_hash), false, 'nunca expor hash');

    const primeiro = lista.body[0];
    const unico = await chamar(admin, 'GET', `/usuarios/${primeiro.id}`);
    assert.equal(unico.status, 200);
    assert.equal(unico.body.login, primeiro.login);
  });

  test('id inválido responde 404 sem erro do banco', async () => {
    const { status } = await chamar(admin, 'GET', '/usuarios/nao-e-uuid');
    assert.equal(status, 404);
  });

  test('atualiza nome e papel', async () => {
    const login = await criarUsuarioBanco('OPERADOR');
    const alvo = (await chamar(admin, 'GET', '/usuarios')).body.find((u) => u.login === login);
    const { status, body } = await chamar(admin, 'PATCH', `/usuarios/${alvo.id}`, { fullName: 'Nome Novo', role: 'COORDENADOR' });
    assert.equal(status, 200);
    assert.equal(body.fullName, 'Nome Novo');
    assert.equal(body.role, 'COORDENADOR');
  });

  test('o ADM não desativa a própria conta (400)', async () => {
    const meu = await chamar(admin, 'GET', '/users/me');
    const lista = (await chamar(admin, 'GET', '/usuarios')).body;
    const proprio = lista.find((u) => u.login === meu.body.login);
    const { status, body } = await chamar(admin, 'PATCH', `/usuarios/${proprio.id}`, { isActive: false });
    assert.equal(status, 400);
    assert.equal(body.code, 'AUTO_DESATIVACAO');
  });

  test('desativar (excluir) encerra as sessões e impede o login', async () => {
    const login = await criarUsuarioBanco('OPERADOR');
    const token = (await entrar(login)).body.token;
    const alvo = (await chamar(admin, 'GET', '/usuarios')).body.find((u) => u.login === login);

    const excluir = await chamar(admin, 'DELETE', `/usuarios/${alvo.id}`);
    assert.equal(excluir.status, 204);

    assert.equal((await chamar(token, 'GET', '/users/me')).status, 401, 'sessão antiga deve cair');
    assert.equal((await entrar(login)).status, 401, 'login desativado não entra');
  });

  test('redefinir senha troca a senha e exige nova troca', async () => {
    const login = await criarUsuarioBanco('OPERADOR');
    const alvo = (await chamar(admin, 'GET', '/usuarios')).body.find((u) => u.login === login);
    const { status, body } = await chamar(admin, 'POST', `/usuarios/${alvo.id}/redefinir-senha`, { senhaInicial: 'Nova@Temp2026' });
    assert.equal(status, 200);
    assert.equal(body.mustChangePassword, true);
    assert.equal((await entrar(login, SENHA)).status, 401, 'senha antiga não serve mais');
    assert.equal((await entrar(login, 'Nova@Temp2026')).status, 200);
  });
});

describe('troca de senha pelo próprio usuário', () => {
  test('senha atual errada é recusada (400)', async () => {
    const login = await criarUsuarioBanco('OPERADOR');
    const token = (await entrar(login)).body.token;
    const { status, body } = await chamar(token, 'POST', '/auth/trocar-senha', {
      senhaAtual: 'errada-errada', novaSenha: 'Nova@Senha2026',
    });
    assert.equal(status, 400);
    assert.equal(body.code, 'SENHA_ATUAL_INCORRETA');
  });

  test('nova senha igual à atual é recusada (400)', async () => {
    const login = await criarUsuarioBanco('OPERADOR');
    const token = (await entrar(login)).body.token;
    const { status } = await chamar(token, 'POST', '/auth/trocar-senha', { senhaAtual: SENHA, novaSenha: SENHA });
    assert.equal(status, 400);
  });

  test('troca com sucesso: a nova senha entra e a obrigação de troca some', async () => {
    const login = await criarUsuarioBanco('OPERADOR');
    const token = (await entrar(login)).body.token;
    const { status } = await chamar(token, 'POST', '/auth/trocar-senha', {
      senhaAtual: SENHA, novaSenha: 'Nova@Senha2026',
    });
    assert.equal(status, 204);
    const entrou = await entrar(login, 'Nova@Senha2026');
    assert.equal(entrou.status, 200);
    assert.equal(entrou.body.mustChangePassword, false);
  });
});
