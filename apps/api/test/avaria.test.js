// Avaria no armazém: registro sempre completo, trava de saída, separação da parte avariada e consulta pela coordenação.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { etiquetaTeste } from './_etiquetas.js';

const SENHA = 'Teste@Avaria2026';
const RUN = Date.now().toString(36);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9]);
const logins = []; const lpns = []; const agendas = [];
let server; let base; let coletor; let coord; let auditor;

async function usuario(papel) {
  const login = `ava${papel.toLowerCase()}${RUN}`.slice(0, 40);
  await pool.query(`INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
    VALUES ($1, 'Teste avaria', $2, $3, FALSE, NOW() + INTERVAL '90 days')`, [login, papel, await argon2.hash(SENHA, { type: argon2.argon2id })]);
  logins.push(login);
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: SENHA }) });
  return (await r.json()).token;
}
async function chamar(token, metodo, caminho, corpo, chave = randomUUID()) {
  const r = await fetch(`${base}/api/v1${caminho}`, {
    method: metodo, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Idempotency-Key': chave }, body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function posicoesLivres(n) {
  const { rows } = await pool.query(`SELECT s.id, s.slot_code FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id WHERE z.is_bonded AND s.slot_type = 'RACK' AND s.is_active
    AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id) ORDER BY s.slot_code LIMIT $1`, [n]);
  return rows;
}
async function unidade(nome, { status = 'DISPONIVEL', slot = null, volumes = 5 } = {}) {
  const lpn = etiquetaTeste(`ava-${nome}`);
  await pool.query("INSERT INTO inventory_units (lpn, customs_regime, status, current_slot_id, volumes, lote_codigo) VALUES ($1, 'NACIONAL', $2, $3, $4, $5)", [lpn, status, slot, volumes, `T${RUN}${nome}`.slice(0, 20)]);
  lpns.push(lpn);
  return lpn;
}
const ler = async (lpn) => (await pool.query('SELECT status, volumes::int AS volumes, active_locks_count AS travas, current_slot_id AS slot FROM inventory_units WHERE lpn = $1', [lpn])).rows[0];
const ficha = (etiqueta, extra = {}) => ({ etiqueta, quantidade: 5, tipoAvaria: 'AMASSADA', observacao: 'bateu na empilhadeira', peso: 12.5, comprimento: 60, largura: 40, altura: 30, foto: JPEG.toString('base64'), ...extra });
const registrar = async (corpo, token = coletor, chave) => {
  const r = await chamar(token, 'POST', '/collector/avaria', corpo, chave);
  if (r.body?.etiquetaNova && !lpns.includes(r.body.etiquetaAvariada)) lpns.push(r.body.etiquetaAvariada);
  return r;
};

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  coletor = await usuario('COLETOR'); coord = await usuario('COORDENADOR'); auditor = await usuario('AUDITOR');
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  const ids = (await pool.query('SELECT id FROM inventory_units WHERE lpn = ANY($1)', [lpns])).rows.map((r) => r.id);
  for (const tabela of ['unit_damages', 'unit_locks', 'unit_movements', 'appointment_items']) await pool.query(`DELETE FROM ${tabela} WHERE unit_id = ANY($1)`, [ids]);
  await pool.query('DELETE FROM damage_terms WHERE appointment_id = ANY($1)', [agendas]);
  await pool.query('DELETE FROM load_appointments WHERE id = ANY($1)', [agendas]);
  await pool.query('DELETE FROM inventory_units WHERE id = ANY($1)', [ids]);
  await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = ANY($1))', [logins]);
  await pool.query('DELETE FROM app_users WHERE login = ANY($1)', [logins]);
  await pool.end();
});

describe('avaria no armazém', () => {
  test('recusa sem foto, motivo, tipo, peso ou medidas, e não grava nada', async () => {
    const lpn = await unidade('A');
    const casos = [[{ foto: '' }, 'FOTO_OBRIGATORIA'], [{ foto: 'PGh0bWw+' }, 'FOTO_OBRIGATORIA'], [{ observacao: ' ' }, 'OBSERVACAO_OBRIGATORIA'], [{ tipoAvaria: '' }, 'TIPO_AVARIA_INVALIDO'],
      [{ peso: '' }, 'MEDIDAS_OBRIGATORIAS'], [{ altura: null }, 'MEDIDAS_OBRIGATORIAS'], [{ peso: -1 }, 'MEDIDA_INVALIDA'], [{ quantidade: 6 }, 'AVARIA_ACIMA_DA_ETIQUETA'], [{ quantidade: 0 }, 'QUANTIDADE_INVALIDA']];
    for (const [extra, motivo] of casos) assert.equal((await registrar(ficha(lpn, extra))).body.motivo, motivo);
    assert.equal((await ler(lpn)).travas, 0);
    assert.equal((await registrar(ficha(lpn), auditor)).status, 403);
  });

  test('etiqueta inteira fica marcada, muda de posição e só é separada se estiver agendada', async () => {
    const [p1, p2] = await posicoesLivres(2);
    const lpn = await unidade('B', { slot: p1.id });
    const chave = randomUUID();
    const r = await registrar(ficha(lpn), coletor, chave);
    assert.deepEqual([r.body.resultado, r.body.etiquetaNova], ['ALLOW', false], r.body.mensagem);
    assert.deepEqual((await registrar(ficha(lpn), coletor, chave)).body, r.body, 'reenvio não registra de novo');
    assert.equal((await ler(lpn)).travas, 1);
    assert.equal((await chamar(coletor, 'POST', '/collector/transferencia', { lpn, origem: p1.slot_code, destino: p2.slot_code })).body.resultado, 'ALLOW');
    assert.equal((await chamar(coletor, 'POST', '/collector/separacao', { lpn, destino: 'X' })).body.motivo, 'SEM_AGENDAMENTO');

    const { body: [a, ...outras] } = await chamar(coord, 'GET', `/units/${lpn}/avarias`);
    assert.equal(outras.length, 0);
    assert.deepEqual([a.origem, a.quantidade, a.peso, a.altura, a.motivo], ['ARMAZEM', 5, 12.5, 30, 'bateu na empilhadeira']);
    const foto = await fetch(`${base}/api/v1${a.fotos[0]}`, { headers: { Authorization: `Bearer ${coord}` } });
    assert.deepEqual(Buffer.from(await foto.arrayBuffer()), JPEG);
    assert.equal((await fetch(`${base}/api/v1${a.fotos[0]}`)).status, 401);
  });

  test('parte avariada ganha outra etiqueta na mesma posição e as duas continuam no agendamento', async () => {
    const [p] = await posicoesLivres(1);
    const lpn = await unidade('C', { slot: p.id, status: 'RESERVADA_CARGA' });
    const { rows: [ag] } = await pool.query("INSERT INTO load_appointments (appointment_code, plate, status, scheduled_window_at) VALUES ($1, 'XYZ1A23', 'AGENDADO', NOW()) RETURNING id", [`TSA-${RUN}`.toUpperCase()]);
    agendas.push(ag.id);
    await pool.query('INSERT INTO appointment_items (appointment_id, unit_id, expected_qty, picked_qty) SELECT $1, id, 1, 0 FROM inventory_units WHERE lpn = $2', [ag.id, lpn]);
    assert.equal((await chamar(coletor, 'GET', `/collector/avaria/${lpn}`)).body.agendada, true);
    const { body: r } = await registrar(ficha(lpn, { quantidade: 2 }));
    assert.equal(r.etiquetaNova, true, r.mensagem);
    assert.equal(r.nova.volumes, 2);
    assert.deepEqual(await ler(lpn), { status: 'RESERVADA_CARGA', volumes: 3, travas: 0, slot: p.id });
    assert.equal((await pool.query('SELECT 1 FROM appointment_items WHERE appointment_id = $1', [ag.id])).rowCount, 2, 'o lote sai inteiro');
    assert.deepEqual(await ler(r.etiquetaAvariada), { status: 'RESERVADA_CARGA', volumes: 2, travas: 1, slot: p.id });
    assert.equal((await registrar(ficha(r.etiquetaAvariada, { quantidade: 1 }))).body.motivo, 'ETIQUETA_TRAVADA');
  });

  test('trava de avaria antiga, sem registro, passa a poder ser movida depois de registrada', async () => {
    const [p1, p2] = await posicoesLivres(2);
    const lpn = await unidade('D', { slot: p1.id });
    await pool.query("INSERT INTO unit_locks (unit_id, lock_type, reason, applied_by) SELECT id, 'BLOQ_AVARIA', 'antiga', 'teste' FROM inventory_units WHERE lpn = $1", [lpn]);
    const mover = () => chamar(coletor, 'POST', '/collector/transferencia', { lpn, origem: p1.slot_code, destino: p2.slot_code });
    assert.equal((await mover()).body.motivo, 'AVARIA_SEM_REGISTRO');
    assert.equal((await registrar(ficha(lpn))).body.resultado, 'ALLOW');
    assert.equal((await ler(lpn)).travas, 1, 'não duplica a trava');
    assert.equal((await mover()).body.resultado, 'ALLOW');
  });

  test('avariada sai com o lote, e o carregamento só fecha depois de o terminal entregar o termo ao motorista', async () => {
    const lote = `T${RUN}T`.slice(0, 20);
    const lpn = await unidade('T');
    const boa = await unidade('T2');
    await pool.query('UPDATE inventory_units SET lote_codigo = $1 WHERE lpn = ANY($2)', [lote, [lpn, boa]]);
    // Trava de avaria sem registro ainda impede: não há o que escrever no termo.
    await pool.query("INSERT INTO unit_locks (unit_id, lock_type, reason, applied_by) SELECT id, 'BLOQ_AVARIA', 'antiga', 'teste' FROM inventory_units WHERE lpn = $1", [lpn]);
    const agendar = () => chamar(coord, 'POST', '/appointments', { placa: 'XYZ1A23', agendadoPara: new Date(Date.now() + 6e5).toISOString(), lotes: [lote] });
    assert.match((await agendar()).body.detail, /1 travada/);
    await registrar(ficha(lpn));
    const { body: a, status } = await agendar();
    assert.equal(status, 201);
    assert.equal(a.etiquetas, 2);
    agendas.push((await pool.query('SELECT id FROM load_appointments WHERE appointment_code = $1', [a.agendamento])).rows[0].id);
    const caminho = `/appointments/${a.agendamento}`;
    const termo = async () => (await chamar(auditor, 'GET', `${caminho}/termo-avaria`)).body;
    const t = await termo();
    assert.deepEqual([t.itens.length, t.itens[0].etiqueta, t.itens[0].avarias[0].motivo, t.itens[0].semTermo], [1, lpn, 'bateu na empilhadeira', true]);
    const entregar = (corpo, quem = coletor) => chamar(quem, 'POST', `${caminho}/termo-avaria`, corpo);
    assert.equal((await entregar({ motorista: 'João Lima', etiquetas: [lpn] })).status, 409, 'só com o veículo no terminal');
    await pool.query("UPDATE load_appointments SET status = 'CARREGANDO' WHERE appointment_code = $1", [a.agendamento]);
    for (const e of [lpn, boa]) assert.equal((await chamar(coletor, 'POST', '/collector/coleta', { agendamento: a.agendamento, lpn: e })).body.resultado, 'ALLOW');
    const fechar = async () => (await chamar(coord, 'POST', `${caminho}/close`)).body;
    assert.equal((await fechar()).motivo, 'TERMO_DE_AVARIA_PENDENTE');
    assert.equal((await entregar({ motorista: ' ', etiquetas: [lpn] })).status, 400);
    assert.equal((await entregar({ motorista: 'João Lima', etiquetas: [] })).body.code, 'TERMO_DESATUALIZADO');
    assert.equal((await entregar({ motorista: 'João Lima', etiquetas: [lpn] }, auditor)).status, 403);
    assert.equal((await entregar({ motorista: 'João Lima', etiquetas: [lpn] })).status, 201);
    assert.equal((await termo()).entregas[0].motorista, 'João Lima');
    assert.equal((await fechar()).resultado, 'ALLOW');
    assert.equal((await ler(lpn)).status, 'EXPEDIDA');
  });

  test('carga que já saiu, cancelada ou desconhecida é recusada', async () => {
    assert.equal((await registrar(ficha(await unidade('E', { status: 'EXPEDIDA' })))).body.motivo, 'CARGA_JA_SAIU');
    assert.equal((await registrar(ficha(await unidade('F', { status: 'CANCELADA' })))).body.motivo, 'ETIQUETA_CANCELADA');
    assert.equal((await chamar(coletor, 'GET', '/collector/avaria/NAOEXISTE')).status, 409);
  });
});
