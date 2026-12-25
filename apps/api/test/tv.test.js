// Endpoint de indicadores do modo TV (spec, seções 8.1 e 9.5 e 12). Somente leitura.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

const PASSWORD = 'Teste@Tv2026';
const RUN_ID = Date.now().toString(36);
const createdLogins = [];

let server;
let baseUrl;

let userCounter = 0;

async function createUser(role) {
  userCounter += 1;
  const login = `tv${role.toLowerCase().replace('_', '')}${RUN_ID}${userCounter}`.slice(0, 40);
  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  await pool.query(
    `INSERT INTO app_users (login, full_name, role, password_hash, must_change_password,
                            password_expires_at)
     VALUES ($1, 'Usuário de TV', $2, $3, FALSE, NOW() + INTERVAL '90 days')`,
    [login, role, passwordHash],
  );
  createdLogins.push(login);
  return login;
}

async function signIn(loginName) {
  const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: loginName, password: PASSWORD }),
  });
  return (await response.json()).token;
}

async function getKpis(token) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(`${baseUrl}/api/v1/tv/kpis/today`, { headers });
  return { status: response.status, body: await response.json().catch(() => null) };
}

before(async () => {
  await new Promise((resolve) => {
    server = createApp().listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  for (const loginName of createdLogins) {
    await pool.query(
      'DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = $1)',
      [loginName],
    );
    await pool.query('DELETE FROM app_users WHERE login = $1', [loginName]);
  }
  await pool.end();
});

describe('GET /api/v1/tv/kpis/today: quem pode ler', () => {
  test('sem login devolve 401', async () => {
    const { status, body } = await getKpis(null);

    assert.equal(status, 401);
    assert.equal(body.code, 'NAO_AUTENTICADO');
  });

  test('operador não lê os indicadores do TV (403)', async () => {
    const login = await createUser('OPERADOR');
    const { status, body } = await getKpis(await signIn(login));

    assert.equal(status, 403);
    assert.equal(body.code, 'PERFIL_SEM_PERMISSAO');
  });

  test('coletor não lê os indicadores do TV (403)', async () => {
    const login = await createUser('COLETOR');
    const { status } = await getKpis(await signIn(login));

    assert.equal(status, 403);
  });

  test('gestor lê os indicadores', async () => {
    const login = await createUser('GESTOR');
    const { status } = await getKpis(await signIn(login));

    assert.equal(status, 200);
  });

  test('conta GESTOR_TV lê os indicadores', async () => {
    const login = await createUser('GESTOR_TV');
    const { status } = await getKpis(await signIn(login));

    assert.equal(status, 200);
  });
});

describe('GET /api/v1/tv/kpis/today: conteúdo', () => {
  test('devolve os blocos da seção 9.5 em camelCase', async () => {
    const login = await createUser('GESTOR');
    const { body } = await getKpis(await signIn(login));

    assert.match(body.businessDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(typeof body.vehicles.total, 'number');
    for (const key of ['total', 'concluded', 'inProgress', 'pending', 'withProblem']) {
      assert.equal(typeof body.vehicles[key], 'number', `vehicles.${key}`);
    }
    for (const key of ['scheduled', 'loaded']) {
      assert.equal(typeof body.lots[key], 'number', `lots.${key}`);
    }
    for (const key of ["scheduled", "loaded", "loadedPercent"]) {
      assert.equal(typeof body.quantity[key], "number", `quantity.${key}`);
    }
    for (const key of ['averageSeconds', 'totalSeconds']) {
      assert.equal(typeof body.loadingTime[key], 'number', `loadingTime.${key}`);
    }
  });

  test('os números são os da view v_tv_daily_kpis, sem recálculo', async () => {
    const login = await createUser('GESTOR');
    const { body } = await getKpis(await signIn(login));
    const { rows } = await pool.query('SELECT * FROM v_tv_daily_kpis');

    const view = rows[0];
    assert.equal(body.vehicles.total, Number(view.carregamentos_total));
    assert.equal(body.vehicles.concluded, Number(view.carregamentos_concluidos));
    assert.equal(body.vehicles.inProgress, Number(view.carregamentos_em_andamento));
    assert.equal(body.vehicles.pending, Number(view.carregamentos_pendentes));
    assert.equal(body.vehicles.withProblem, Number(view.carregamentos_com_problema));
    assert.equal(body.lots.scheduled, Number(view.lotes_agendados));
    assert.equal(body.lots.loaded, Number(view.lotes_carregados));
    assert.equal(body.quantity.scheduled, Number(view.quantidade_agendada));
    assert.equal(body.quantity.loaded, Number(view.quantidade_carregada));
    assert.equal(body.loadingTime.totalSeconds, Number(view.tempo_total_carregamento_seg));
  });

  test('percentual de quantidade carregada é calculado a partir das duas quantidades', async () => {
    const login = await createUser('GESTOR');
    const { body } = await getKpis(await signIn(login));

    const expected = body.quantity.scheduled === 0
      ? 0
      : Math.round((body.quantity.loaded / body.quantity.scheduled) * 100);
    assert.equal(body.quantity.loadedPercent, expected);
  });
});

describe('GET /api/v1/tv/carregamentos/today', () => {
  test('gestor recebe a lista de carregamentos do dia com etiquetas, lotes e volumes', async () => {
    const login = await createUser('GESTOR');
    const token = await signIn(login);
    const response = await fetch(`${baseUrl}/api/v1/tv/carregamentos/today`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200);
    const lista = await response.json();
    assert.ok(Array.isArray(lista));
    for (const item of lista) {
      for (const campo of ['agendamento', 'status', 'etiquetas', 'coletadas', 'lotes', 'volumes']) assert.ok(campo in item, campo);
    }
  });

  test('indicadores trazem o tempo em andamento', async () => {
    const login = await createUser('GESTOR');
    const { body } = await getKpis(await signIn(login));
    assert.equal(typeof body.loadingTime.inProgressSeconds, 'number');
  });
});

describe('GET /api/v1/tv/desovas/today', () => {
  test('gestor recebe o resumo e a lista de desovas, sem as desovas fictícias de origem', async () => {
    const login = await createUser('GESTOR');
    const token = await signIn(login);
    const r = await fetch(`${baseUrl}/api/v1/tv/desovas/today`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(r.status, 200);
    const body = await r.json();
    for (const k of ['aguardandoLacre', 'emAndamento', 'lacreDivergente', 'fechadasHoje', 'volumesDeclarados', 'volumesContados']) {
      assert.equal(typeof body.resumo[k], 'number', k);
    }
    assert.ok(body.desovas.every((d) => !d.masterBl.startsWith('MBL-EX-')));
  });
});

describe('GET /api/v1/inicio/resumo', () => {
  const ler = async (papel, rota) => {
    const token = await signIn(await createUser(papel));
    return fetch(`${baseUrl}/api/v1${rota}`, { headers: { Authorization: `Bearer ${token}` } });
  };

  test('os totais batem com o Modo TV e a conta da TV não acessa', async () => {
    const r = await ler('OPERADOR', '/inicio/resumo');
    assert.equal(r.status, 200);
    const resumo = await r.json();
    const kpis = await (await ler('GESTOR', '/tv/kpis/today')).json();
    const { desovas } = await (await ler('GESTOR', '/tv/desovas/today')).json();
    assert.equal(resumo.carregamentos, kpis.vehicles.total);
    assert.equal(resumo.carregamentosConcluidos, kpis.vehicles.concluded);
    assert.equal(resumo.desovas, desovas.filter((d) => d.status !== 'FECHADA').length);
    assert.ok(resumo.ocupadas <= resumo.posicoes);
    assert.equal((await ler('GESTOR_TV', '/inicio/resumo')).status, 403);
  });
});
