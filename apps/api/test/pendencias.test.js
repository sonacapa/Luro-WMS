// "Resolver agora" da tela inicial: o número bate com "Pedem atenção" e cada perfil recebe só o que pode ver.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { pendenciaDaDesova, pendenciaDaNaoEncontrada, pendenciaDoCarregamento, pendenciaDoLotePelaMetade } from '../src/tv/pendencias.js';

const SENHA = 'Teste@Pendencia2026';
const RUN = Date.now().toString(36);
const logins = [];
let server; let base;

async function ler(papel, rota) {
  const login = `pen${papel.toLowerCase()}${RUN}`.slice(0, 40);
  if (!logins.includes(login)) {
    await pool.query(`INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
      VALUES ($1, 'Teste pendência', $2, $3, FALSE, NOW() + INTERVAL '90 days')`, [login, papel, await argon2.hash(SENHA, { type: argon2.argon2id })]);
    logins.push(login);
  }
  const r = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: SENHA }) });
  const { token } = await r.json();
  const x = await fetch(`${base}${rota}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: x.status, body: await x.json() };
}

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = ANY($1))', [logins]);
  await pool.query('DELETE FROM app_users WHERE login = ANY($1)', [logins]);
  await pool.end();
});

describe('GET /api/v1/inicio/pendencias', () => {
  test('a lista tem o mesmo tamanho do número da tela inicial', async () => {
    const [lista, resumo] = [await ler('COORDENADOR', '/inicio/pendencias'), await ler('COORDENADOR', '/inicio/resumo')];
    assert.equal(lista.status, 200);
    assert.equal(lista.body.filter((p) => !/^(prazo|nao-achei|metade)-/.test(p.id)).length, resumo.body.carregamentosAtencao + resumo.body.desovasAtencao);
    assert.equal(typeof resumo.body.semPosicao, 'number');
    for (const p of lista.body) assert.ok(p.titulo && p.texto && p.tela && p.acao, JSON.stringify(p));
  });

  test('documentação só recebe o que é dela; coletor e conta da TV não acessam', async () => {
    const { body } = await ler('DOCUMENTACAO', '/inicio/pendencias');
    assert.ok(body.every((p) => p.tela === 'documentacao'));
    assert.equal((await ler('COLETOR', '/inicio/pendencias')).status, 403);
    assert.equal((await ler('GESTOR_TV', '/inicio/pendencias')).status, 403);
  });
});

test('no horário não é pendência; retido leva às travas; sem documento leva à documentação', () => {
  const agora = new Date('2026-12-26T15:00:00Z');
  const carga = { agendamento: 'A', placa: 'ABC1D23', doca: null, status: 'NO_PATIO', agendadoPara: '2026-12-26T14:00:00Z', inicio: null };
  assert.equal(pendenciaDoCarregamento({ ...carga, agendadoPara: '2026-12-26T15:00:00Z' }, agora), null);
  assert.equal(pendenciaDoCarregamento({ ...carga, status: 'CARREGANDO' }, agora), null);
  assert.equal(pendenciaDoCarregamento(carga, agora).titulo, 'ABC1D23 atrasado há 1 h');
  assert.equal(pendenciaDoCarregamento({ ...carga, status: 'RETIDO_BLOQUEIO' }, agora).tela, 'travas');
  const desova = { id: 'd', conteiner: 'TSTU1', doca: 'D1', status: 'AGUARDANDO_LACRE', previsto: '2026-12-26T14:30:00Z', lotes: 1, declarado: 2, semDocumento: true };
  assert.equal(pendenciaDaDesova(desova, agora).tela, 'documentacao');
  assert.equal(pendenciaDaDesova({ ...desova, semDocumento: false }, agora).tela, 'desovas');
  assert.equal(pendenciaDaDesova({ ...desova, previsto: null }, agora), null);
});

test('carga não encontrada e lote pela metade dizem o que falta e há quanto tempo', () => {
  const agora = new Date('2026-12-26T15:00:00Z');
  const sumida = pendenciaDaNaoEncontrada({ etiqueta: 'L1', posicao: 'A-0101', motivo: 'POSICAO_VAZIA', quando: '2026-12-26T14:50:00Z', quem: 'Ana' }, agora);
  assert.equal(sumida.titulo, 'L1 não estava em A-0101');
  assert.equal(sumida.texto, 'A posição estava vazia. Ana avisou há 10 min.');
  assert.equal(pendenciaDoLotePelaMetade({ lote: '10', faltam: 6, total: 10, ultimo: '2026-12-26T13:00:00Z' }, agora).texto, '6 de 10 etiquetas sem posição. A última foi guardada há 2 h.');
});
