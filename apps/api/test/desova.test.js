// Desova por lote: criação, lacre, etiquetas, divergências e fechamento.
import argon2 from 'argon2';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { conteinerValido } from '../src/desova/manifesto.js';

const SENHA = 'Teste@Desova2026';
const RUN = Date.now().toString(36);
const logins = [];
const sessoes = [];
const agendamentos = [];
let server; let base; let coord; let conferente; let admin; let seq = Math.floor(Math.random() * 800000) + 100000;

function novoConteiner() {
  for (;;) {
    seq += 1;
    for (let d = 0; d < 10; d += 1) { const c = `TSTU${seq}${d}`; if (conteinerValido(c)) return c; }
  }
}

async function usuario(papel) {
  const login = `dsv${papel.toLowerCase()}${RUN}`.slice(0, 40);
  const hash = await argon2.hash(SENHA, { type: argon2.argon2id });
  await pool.query(`INSERT INTO app_users (login, full_name, role, password_hash, must_change_password, password_expires_at)
    VALUES ($1, 'Teste desova', $2, $3, FALSE, NOW() + INTERVAL '90 days')`, [login, papel, hash]);
  logins.push(login);
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password: SENHA }) });
  return (await r.json()).token;
}

async function chamar(token, metodo, caminho, corpo, comChave = false) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  if (comChave) headers['Idempotency-Key'] = randomUUID();
  const r = await fetch(`${base}/api/v1${caminho}`, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}

async function novaDesova(lotes = [{ houseBl: 'HBL1', ceHouse: 'CEH1', consignatario: 'Cliente A', regime: 'DTA', quantidade: 3 }]) {
  const r = await chamar(coord, 'POST', '/devanning', {
    conteiner: novoConteiner(), masterBl: 'MBL-1', ceMaster: 'CEM-1', lacreOrigem: 'LACRE123', lotes,
  });
  if (r.body?.id) sessoes.push(r.body.id);
  return r;
}

// JPEG mínimo: a API confere só a assinatura do arquivo.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9]);
const coletor = (id, acao, corpo, token = conferente) => chamar(token, 'POST', `/collector/desovas/${id}/${acao}`, corpo ?? {}, true);

async function enviarFoto(id, tipo, corpo = JPEG, contentType = 'image/jpeg') {
  const r = await fetch(`${base}/api/v1/collector/desovas/${id}/fotos?tipo=${tipo}`, {
    method: 'POST', headers: { Authorization: `Bearer ${conferente}`, 'Content-Type': contentType }, body: corpo,
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function etiquetarTudo(id, volumesPorEtiqueta = 1) {
  const d = await chamar(coord, 'GET', `/devanning/${id}`);
  return coletor(id, 'etiquetas/lote', { lotes: d.body.lotes.map((l) => ({ loteId: l.id, volumesPorEtiqueta })) });
}
async function vistoriar(id) {
  for (let ponto = 1; ponto <= 7; ponto += 1) {
    const r = await coletor(id, 'vistoria', { ponto, ok: true });
    assert.equal(r.status, 200, r.body?.title);
    assert.equal((await enviarFoto(id, `PONTO_${ponto}`)).status, 201);
  }
}
// Desova com etiquetas geradas, lacre conferido e rompido: pronta para bipar.
async function aberta(lotes, volumesPorEtiqueta = 1) {
  const { body } = await novaDesova(lotes);
  const etiquetas = (await etiquetarTudo(body.id, volumesPorEtiqueta)).body.etiquetas;
  await coletor(body.id, 'lacre', { lacre: 'LACRE123' });
  assert.equal((await coletor(body.id, 'romper-lacre')).body.resultado, 'ALLOW');
  const d = await chamar(coord, 'GET', `/devanning/${body.id}`);
  return { id: body.id, lote: d.body.lotes[0], etiquetas };
}

before(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  coord = await usuario('COORDENADOR');
  conferente = await usuario('OPERADOR');
  admin = await usuario('ADMIN');
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  const { rows } = await pool.query('SELECT id FROM inventory_units WHERE devanning_session_id = ANY($1)', [sessoes]);
  const ids = rows.map((r) => r.id);
  await pool.query('DELETE FROM unit_locks WHERE unit_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM unit_movements WHERE unit_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM appointment_items WHERE unit_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM load_appointments WHERE appointment_code = ANY($1)', [agendamentos]);
  await pool.query('DELETE FROM devanning_scans WHERE session_id = ANY($1)', [sessoes]);
  await pool.query('DELETE FROM inventory_units WHERE id = ANY($1)', [ids]);
  await pool.query('DELETE FROM seal_events WHERE session_id = ANY($1)', [sessoes]);
  await pool.query('DELETE FROM devanning_sessions WHERE id = ANY($1)', [sessoes]);
  await pool.query('DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE login = ANY($1))', [logins]);
  await pool.query('DELETE FROM app_users WHERE login = ANY($1)', [logins]);
  await pool.end();
});

describe('criar desova', () => {
  test('contêiner com dígito verificador errado é recusado', async () => {
    const r = await chamar(coord, 'POST', '/devanning', { conteiner: 'TSTU1234560', masterBl: 'M', ceMaster: 'C', lacreOrigem: 'L', lotes: [{ houseBl: 'H', ceHouse: 'C', consignatario: 'X', regime: 'DTA', quantidade: 1 }] });
    assert.equal(r.status, 400);
  });

  test('coordenador cria desova com vários lotes e regimes diferentes; operador não cria', async () => {
    const r = await novaDesova([
      { houseBl: 'HBL-A', ceHouse: 'CEH-A', consignatario: 'Cliente A', regime: 'DTA', quantidade: 2 },
      { houseBl: 'HBL-B', ceHouse: 'CEH-B', consignatario: 'Cliente B', regime: 'NACIONAL', quantidade: 1 },
    ]);
    assert.equal(r.status, 201);
    const d = await chamar(coord, 'GET', `/devanning/${r.body.id}`);
    assert.equal(d.body.lotes.length, 2);
    assert.deepEqual(d.body.lotes.map((l) => l.regime).sort(), ['DTA', 'NACIONAL']);
    assert.equal(d.body.status, 'AGUARDANDO_LACRE');
    assert.equal((await chamar(conferente, 'POST', '/devanning', { conteiner: novoConteiner() })).status, 403);
  });
});

describe('manifesto', () => {
  const lote = (extra) => ({ houseBl: `M-${RUN}`, ceHouse: 'C', consignatario: 'X', regime: 'DTA', quantidade: 1, ...extra });

  test('guarda os lacres manifestados, os dados do contêiner e o lote de cada BL', async () => {
    const r = await chamar(coord, 'POST', '/devanning', {
      conteiner: novoConteiner(), masterBl: 'MBL-1', ceMaster: 'C', lacreOrigem: 'ORI1', lacreAduaneiro: 'rfb9', navio: 'Navio X', pesoBruto: 18000,
      lotes: [lote({ mercadoria: 'Peças', pesoBruto: 500.5, embalagemMadeira: true })],
    });
    sessoes.push(r.body.id);
    const { body: d } = await chamar(conferente, 'GET', `/devanning/${r.body.id}`);
    assert.deepEqual([d.lacreOrigem, d.lacreAduaneiro, d.navio, d.pesoBruto], ['ORI1', 'RFB9', 'Navio X', 18000]);
    assert.deepEqual([d.lotes[0].lote, d.lotes[0].mercadoria, d.lotes[0].pesoBruto, d.lotes[0].embalagemMadeira], [d.lotes[0].lote, 'Peças', 500.5, true]);
  });

  test('o lote é gerado pelo sistema, um por BL, e ignora o que vier no pedido', async () => {
    const { body } = await novaDesova([lote({ houseBl: 'G1', lote: 'DIGITADO' }), lote({ houseBl: 'G2' })]);
    const codigos = (await chamar(coord, 'GET', `/devanning/${body.id}`)).body.lotes.map((l) => l.lote);
    for (const codigo of codigos) assert.match(codigo, /^[0-9]{7}$/);
    assert.notEqual(codigos[0], codigos[1]);
  });

  test('recusa peso inválido e BL repetido no mesmo contêiner', async () => {
    assert.equal((await novaDesova([null])).status, 400);
    assert.equal((await novaDesova([lote({ pesoBruto: -1 })])).status, 400);
    assert.equal((await novaDesova([lote({ houseBl: 'a' }), lote({ houseBl: 'A' })])).status, 400);
  });
});

describe('desconsolidação', () => {
  const house = (houseBl, quantidade) => ({ houseBl, ceHouse: `CE-${houseBl}`, consignatario: `Cliente ${houseBl}`, regime: 'IMPORTACAO', quantidade });
  async function direta() {
    const r = await chamar(coord, 'POST', '/devanning', {
      conteiner: novoConteiner(), masterBl: 'MBL-D', ceMaster: 'CEM-D', lacreOrigem: 'LACRE123', desconsolidada: false,
      lotes: [{ consignatario: 'Agente', regime: 'IMPORTACAO', quantidade: 5 }],
    });
    sessoes.push(r.body.id);
    const { body: d } = await chamar(coord, 'GET', `/devanning/${r.body.id}`);
    return { id: r.body.id, master: d.lotes[0], caminho: `/devanning/${r.body.id}/lotes/${d.lotes[0].id}/desconsolidar` };
  }

  test('master vira BLs house com lotes novos; etiquetas antigas são canceladas e o histórico fica', async () => {
    const { id, master, caminho } = await direta();
    assert.deepEqual([master.houseBl, master.ceHouse], ['MBL-D', 'CEM-D']);
    const { etiquetas } = (await etiquetarTudo(id)).body;
    assert.equal((await chamar(conferente, 'POST', caminho, { lotes: [house('H1', 5)] })).status, 403);
    assert.equal((await chamar(coord, 'POST', caminho, { lotes: [house('H1', 2), house('H2', 2)] })).status, 400, 'a soma precisa bater');
    assert.equal((await chamar(coord, 'POST', caminho, { lotes: [house('H1', 2), house('H2', 3)] })).status, 200);
    const { body: d } = await chamar(coord, 'GET', `/devanning/${id}`);
    assert.deepEqual(d.lotes.map((l) => [l.houseBl, l.declarado, l.etiquetas, l.desconsolidadoDe]), [['H1', 2, 0, 'MBL-D'], ['H2', 3, 0, 'MBL-D']]);
    assert.equal(new Set([master.lote, ...d.lotes.map((l) => l.lote)]).size, 3, 'cada BL tem outro lote');
    const { rows } = await pool.query('SELECT DISTINCT status FROM inventory_units WHERE lpn = ANY($1)', [etiquetas]);
    assert.deepEqual(rows, [{ status: 'CANCELADA' }]);
    const naLista = (await chamar(coord, 'GET', '/devanning?filtro=pendentes')).body.find((x) => x.id === id);
    assert.deepEqual([naLista.lotes, naLista.declarado], [2, 5]);
    assert.equal((await chamar(coord, 'POST', caminho, { lotes: [house('H9', 5)] })).status, 404, 'o original saiu de uso');
  });

  const trocar = (corpo) => chamar(conferente, 'POST', '/collector/troca-etiqueta', corpo, true);
  const detalhe = async (id) => (await chamar(coord, 'GET', `/devanning/${id}`)).body;
  const unidade = async (lpn) => (await pool.query('SELECT * FROM inventory_units WHERE lpn = $1', [lpn])).rows[0];
  // Posições livres: alfandegadas (padrão) ou não.
  const posicoes = async (n, alfandegada = true) => (await pool.query(`SELECT s.id, s.slot_code FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id
    WHERE z.is_bonded = $2 AND s.slot_type = 'RACK' AND s.is_active AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id)
    ORDER BY s.slot_code DESC LIMIT $1`, [n, alfandegada])).rows;
  const enderecar = async (lpn, destino) => assert.equal((await chamar(conferente, 'POST', '/collector/enderecamento', { lpn, destino }, true)).body.resultado, 'ALLOW');
  // Carga só com master, contêiner aberto e um volume por item de `volumes` registrado.
  async function registrada(volumes) {
    const d = await direta();
    const { etiquetas } = (await etiquetarTudo(d.id)).body;
    await coletor(d.id, 'lacre', { lacre: 'LACRE123' });
    await coletor(d.id, 'romper-lacre');
    for (const [i, v] of volumes.entries()) assert.equal((await coletor(d.id, 'conferencia', { etiqueta: etiquetas[i], volumes: v })).body.resultado, 'ALLOW');
    return { ...d, etiquetas };
  }
  async function fechar(id, justificativa) {
    await vistoriar(id);
    const r = await chamar(coord, 'POST', `/devanning/${id}/close`, { justificativa });
    assert.equal(r.body.resultado, 'ALLOW', r.body.mensagem);
  }

  test('carga armazenada: a troca gera outro código no lote do house, na mesma posição, e cancela a antiga', async () => {
    const { id, master, caminho, etiquetas: [e1, e2] } = await registrada([2, 3]);
    await fechar(id);
    const [p1, p2] = await posicoes(2);
    await enderecar(e1, p1.slot_code); await enderecar(e2, p2.slot_code);
    const r = await chamar(coord, 'POST', caminho, { lotes: [house('H1', 3), house('H2', 2)] });
    assert.deepEqual([r.status, r.body.etiquetasParaTrocar], [200, 2]);
    const ag = await chamar(coord, 'POST', '/appointments', { placa: 'XYZ1A23', agendadoPara: new Date().toISOString(), lotes: [master.lote] });
    assert.equal(ag.status, 400, 'o lote antigo não pode mais ser agendado');

    const tela = await chamar(conferente, 'GET', `/collector/troca-etiqueta/${e1}`);
    assert.deepEqual([tela.body.volumes, tela.body.lotes.map((l) => l.houseBl)], [2, ['H1', 'H2']]);
    const [h1, h2] = tela.body.lotes;
    const neto = await chamar(coord, 'POST', `/devanning/${id}/lotes/${h1.id}/desconsolidar`, { lotes: [house('N1', 3)] });
    assert.equal(neto.body.code, 'TROCA_PENDENTE');

    const inteira = await trocar({ etiqueta: e1, loteId: h2.id });
    assert.equal(inteira.body.resultado, 'ALLOW', inteira.body.mensagem);
    assert.equal(inteira.body.pendentes, 1);
    const nova = await unidade(inteira.body.nova.etiqueta);
    assert.notEqual(nova.lpn, e1);
    assert.deepEqual([nova.lote_codigo, nova.bl_number, nova.current_slot_id, nova.status, Number(nova.volumes)], [h2.lote, 'H2', p1.id, 'DISPONIVEL', 2]);
    const antiga = await unidade(e1);
    assert.deepEqual([antiga.status, antiga.current_slot_id], ['CANCELADA', null]);
    const repetida = await trocar({ etiqueta: e1, loteId: h2.id });
    assert.equal(repetida.body.motivo, 'ETIQUETA_CANCELADA');
    assert.match(repetida.body.mensagem, new RegExp(nova.lpn), 'diz qual é a etiqueta nova');
    const trava = await chamar(coord, 'POST', `/units/${e1}/locks`, { tipo: 'BLOQ_RFB', motivo: 'teste' });
    assert.deepEqual([trava.status, trava.body.code], [409, 'ETIQUETA_CANCELADA']);
    assert.equal((await trocar({ etiqueta: nova.lpn, loteId: h2.id })).body.motivo, 'SEM_TROCA_PENDENTE');
    assert.equal((await trocar({ etiqueta: e2, loteId: h2.id })).body.motivo, 'ACIMA_DO_MANIFESTADO', 'H2 já está completo');
    assert.equal((await trocar({ etiqueta: e2, loteId: master.id })).body.motivo, 'LOTE_INVALIDO');
    assert.equal((await trocar({ etiqueta: e2, loteId: h1.id })).body.pendentes, 0);
    const d = await detalhe(id);
    assert.deepEqual(d.lotes.map((l) => [l.contado, l.conferido]), [[3, true], [2, true]]);
    const { body: trilha } = await chamar(coord, 'GET', `/audit/units/${nova.lpn}`);
    assert.ok(trilha.eventos.some((e) => e.acao === 'ETIQUETA_CONFERIDA_DESOVA'), 'a trilha da nova mostra a história da antiga');
  });

  test('uma etiqueta com volumes de dois BLs é dividida: a parte separada segue para o endereçamento', async () => {
    const { id, caminho, etiquetas: [e1] } = await registrada([5]);
    await fechar(id);
    const [p1, p2] = await posicoes(2);
    await enderecar(e1, p1.slot_code);
    await chamar(coord, 'POST', caminho, { lotes: [house('H1', 3), house('H2', 2)] });
    const [h1, h2] = (await detalhe(id)).lotes;
    for (const volumes of [0, 6, 1.5]) assert.equal((await trocar({ etiqueta: e1, loteId: h1.id, volumes })).body.motivo, 'VOLUMES_INVALIDOS');
    const parte = await trocar({ etiqueta: e1, loteId: h1.id, volumes: 3 });
    assert.deepEqual([parte.body.restam, parte.body.pendentes], [2, 1]);
    const reenvio = await trocar({ etiqueta: e1, loteId: h1.id, volumes: 1, volumesNaEtiqueta: 5 });
    assert.equal(reenvio.body.motivo, 'ETIQUETA_MUDOU', 'reenvio não divide duas vezes');
    const separada = await unidade(parte.body.nova.etiqueta);
    assert.deepEqual([separada.current_slot_id, separada.status, Number(separada.volumes)], [null, 'DESOVA_PENDENTE', 3]);
    await enderecar(separada.lpn, p2.slot_code);
    const resto = await trocar({ etiqueta: e1, loteId: h2.id });
    assert.equal((await unidade(resto.body.nova.etiqueta)).current_slot_id, p1.id);
    assert.deepEqual((await detalhe(id)).lotes.map((l) => l.contado), [3, 2]);
  });

  test('desova aberta: não fecha com troca pendente; avaria e trava acompanham a etiqueta nova', async () => {
    const { id, master, caminho, etiquetas: [e1, e2, e3] } = await registrada([1, 1]);
    const avaria = (etiqueta) => coletor(id, 'divergencias', { loteId: master.id, tipo: 'AVARIA', quantidade: 1, observacao: 'molhada', tipoAvaria: 'MOLHADA', etiqueta });
    await avaria(e1);
    await avaria(e3);
    assert.equal((await chamar(coord, 'POST', caminho, { lotes: [house('H1', 5)] })).body.code, 'AVARIA_SEM_REGISTRO');
    await coletor(id, 'conferencia', { etiqueta: e3, volumes: 3 });
    await chamar(coord, 'POST', caminho, { lotes: [house('H1', 4), house('H2', 1)] });
    const d = await detalhe(id);
    const [h1, h2] = d.lotes;
    assert.equal(d.etiquetas.filter((e) => e.trocaPendente).length, 3);
    assert.equal((await chamar(coord, 'POST', `/devanning/${id}/close`, {})).body.motivo, 'TROCA_PENDENTE');
    assert.equal((await coletor(id, 'etiquetas', { loteId: h1.id, volumes: 1 })).body.motivo, 'TROCA_PENDENTE');
    assert.equal((await etiquetarTudo(id)).body.motivo, 'TROCA_PENDENTE');
    assert.equal((await trocar({ etiqueta: e3, loteId: h1.id, volumes: 1 })).body.motivo, 'ETIQUETA_TRAVADA');
    const nova = (await trocar({ etiqueta: e1, loteId: h1.id })).body.nova.etiqueta;
    assert.equal((await unidade(nova)).active_locks_count, 1);
    assert.equal((await unidade(e1)).active_locks_count, 0);
    await trocar({ etiqueta: e3, loteId: h1.id });
    await trocar({ etiqueta: e2, loteId: h2.id });
    assert.deepEqual((await detalhe(id)).lotes.map((l) => [l.houseBl, l.contado, l.avarias, l.conferido]), [['H1', 4, 2, true], ['H2', 1, 0, true]]);
    await fechar(id, 'avaria registrada');
  });

  test('falta do BL original passa para o BL house onde faltou', async () => {
    const { id, master, caminho, etiquetas: [e1, e2] } = await registrada([2, 2]);
    await coletor(id, 'divergencias', { loteId: master.id, tipo: 'FALTA', quantidade: 1 });
    await fechar(id, 'falta comunicada');
    await chamar(coord, 'POST', caminho, { lotes: [house('H1', 2), house('H2', 3)] });
    const [h1, h2] = (await detalhe(id)).lotes;
    await trocar({ etiqueta: e1, loteId: h1.id });
    await trocar({ etiqueta: e2, loteId: h2.id });
    const d = await detalhe(id);
    assert.deepEqual(d.lotes.map((l) => [l.faltas, l.conferido]), [[0, true], [1, true]]);
    assert.deepEqual(d.divergencias.map((x) => [x.houseBl, x.tipo, x.quantidade]), [['H2', 'FALTA', 1]]);
  });

  test('house alfandegado não fica fora da zona alfandegada; carga agendada não é desconsolidada', async () => {
    const { id, master, caminho, etiquetas: [e1] } = await registrada([5]);
    await fechar(id);
    const [bonded] = await posicoes(1);
    await enderecar(e1, bonded.slot_code);
    await pool.query("UPDATE inventory_units SET status = 'RESERVADA_CARGA' WHERE lpn = $1", [e1]);
    assert.equal((await chamar(coord, 'POST', caminho, { lotes: [house('H1', 5)] })).body.code, 'CARGA_COMPROMETIDA');
    await pool.query("UPDATE inventory_units SET status = 'DISPONIVEL' WHERE lpn = $1", [e1]);
    const [comum] = await posicoes(1, false);
    if (comum) {
      await pool.query("UPDATE inventory_units SET customs_regime = 'NACIONAL', current_slot_id = $2 WHERE lpn = $1", [e1, comum.id]);
      await chamar(coord, 'POST', caminho, { lotes: [house('H1', 5)] });
      const [h1] = (await detalhe(id)).lotes;
      assert.equal((await trocar({ etiqueta: e1, loteId: h1.id })).body.motivo, 'REGIME_EXIGE_ZONA_ALFANDEGADA');
    }
    assert.ok(master.lote);
  });

  test('agendamento simultâneo não reserva o lote antigo; não comparecimento não volta a reservar', async () => {
    const { id, master, caminho, etiquetas: [e1] } = await registrada([5]);
    await fechar(id);
    const [p1] = await posicoes(1);
    await enderecar(e1, p1.slot_code);
    const agendar = () => chamar(coord, 'POST', '/appointments', { placa: 'XYZ1A23', agendadoPara: new Date().toISOString(), lotes: [master.lote] });
    // Desconsolidação em curso, ainda sem commit, com as etiquetas travadas.
    const cliente = await pool.connect();
    await cliente.query('BEGIN');
    await cliente.query('SELECT 1 FROM inventory_units WHERE lpn = $1 FOR UPDATE', [e1]);
    await cliente.query('UPDATE devanning_lots SET deconsolidated_at = NOW() WHERE id = $1', [master.id]);
    const pedido = agendar();
    await new Promise((r) => setTimeout(r, 400));
    await cliente.query('COMMIT');
    cliente.release();
    assert.equal((await pedido).status, 400);
    assert.equal((await unidade(e1)).status, 'DISPONIVEL');
    await pool.query('UPDATE devanning_lots SET deconsolidated_at = NULL WHERE id = $1', [master.id]);

    const ag = (await agendar()).body.agendamento;
    agendamentos.push(ag);
    assert.equal((await chamar(coord, 'POST', caminho, { lotes: [house('H1', 5)] })).body.code, 'CARGA_COMPROMETIDA');
    await pool.query("UPDATE load_appointments SET status = 'NO_SHOW' WHERE appointment_code = $1", [ag]);
    await pool.query("UPDATE inventory_units SET status = 'DISPONIVEL' WHERE lpn = $1", [e1]);
    assert.equal((await chamar(coord, 'POST', caminho, { lotes: [house('H1', 5)] })).status, 200);
    const volta = await chamar(admin, 'POST', `/appointments/${ag}/revert`);
    assert.equal(volta.body.code, 'CARGA_DESCONSOLIDADA');
  });

  test('o mesmo lote nunca entra em dois BLs, nem gravando direto no banco', async () => {
    const { id, master } = await direta();
    await assert.rejects(pool.query(`INSERT INTO devanning_lots (session_id, house_bl, ce_house, consignee_name, customs_regime, qty_declared, lote_codigo)
      VALUES ($1, 'REPETIDO', 'C', 'X', 'DTA', 1, $2)`, [id, master.lote]), /uq_lote_7_digitos/);
  });

  test('todas as etiquetas de um BL têm o mesmo lote e cada uma o seu código', async () => {
    const { id, master } = await direta();
    const { etiquetas } = (await etiquetarTudo(id)).body;
    assert.equal(new Set(etiquetas).size, 5);
    assert.deepEqual([...new Set((await detalhe(id)).etiquetas.map((e) => e.lote))], [master.lote]);
  });
});

describe('etiquetas antes da desova', () => {
  test('gera todas de uma vez, a última com o resto, sem contar como desovado; repetir não duplica', async () => {
    const { body } = await novaDesova([{ houseBl: 'HBL-ET', ceHouse: 'C', consignatario: 'X', regime: 'DTA', quantidade: 7 }]);
    const r = await etiquetarTudo(body.id, 3);
    assert.equal(r.body.etiquetas.length, 3);
    const { body: d } = await chamar(coord, 'GET', `/devanning/${body.id}`);
    assert.deepEqual(d.etiquetas.map((e) => e.volumes), [3, 3, 1]);
    assert.deepEqual([d.lotes[0].contado, d.lotes[0].etiquetado], [0, 7]);
    assert.equal((await etiquetarTudo(body.id, 3)).body.motivo, 'SEM_ETIQUETAS_A_GERAR');
    const extra = await coletor(body.id, 'etiquetas', { loteId: d.lotes[0].id, volumes: 1 });
    assert.equal(extra.body.motivo, 'ACIMA_DO_MANIFESTADO');
    const { rows } = await pool.query("SELECT COUNT(*)::int AS n FROM audit_logs WHERE action = 'ETIQUETA_GERADA_DESOVA' AND entity_id = ANY($1)", [r.body.etiquetas]);
    assert.equal(rows[0].n, 3, 'cada etiqueta tem o seu registro de auditoria');
  });

  test('a mesma chave de idempotência devolve a resposta guardada', async () => {
    const { body } = await novaDesova();
    const { body: d } = await chamar(coord, 'GET', `/devanning/${body.id}`);
    const pedir = async (chave) => (await fetch(`${base}/api/v1/collector/desovas/${body.id}/etiquetas/lote`, {
      method: 'POST', headers: { Authorization: `Bearer ${conferente}`, 'Content-Type': 'application/json', 'Idempotency-Key': chave },
      body: JSON.stringify({ lotes: [{ loteId: d.lotes[0].id, volumesPorEtiqueta: 1 }] }),
    })).json();
    const chave = randomUUID();
    assert.deepEqual(await pedir(chave), await pedir(chave));
  });

  test('não rompe o lacre sem todas as etiquetas', async () => {
    const { body } = await novaDesova();
    await coletor(body.id, 'lacre', { lacre: 'LACRE123' });
    assert.equal((await coletor(body.id, 'romper-lacre')).body.motivo, 'ETIQUETAS_PENDENTES');
    await etiquetarTudo(body.id);
    assert.equal((await coletor(body.id, 'romper-lacre')).body.resultado, 'ALLOW');
  });
});

describe('lacre', () => {
  test('lacre igual libera; bipar antes de conferir e antes de romper é recusado', async () => {
    const { body } = await novaDesova();
    const [etiqueta] = (await etiquetarTudo(body.id)).body.etiquetas;
    assert.equal((await coletor(body.id, 'conferencia', { etiqueta })).body.motivo, 'DESOVA_NAO_LIBERADA');
    assert.equal((await coletor(body.id, 'romper-lacre')).body.motivo, 'DESOVA_NAO_LIBERADA');
    assert.equal((await coletor(body.id, 'lacre', { lacre: 'lacre123' })).body.resultado, 'ALLOW');
    assert.equal((await coletor(body.id, 'conferencia', { etiqueta })).body.motivo, 'LACRE_NAO_ROMPIDO');
  });

  test('lacre aduaneiro manifestado também precisa conferir', async () => {
    const criar = async () => {
      const r = await chamar(coord, 'POST', '/devanning', { conteiner: novoConteiner(), masterBl: 'M', ceMaster: 'C', lacreOrigem: 'A1', lacreAduaneiro: 'B2', lotes: [{ houseBl: 'H', ceHouse: 'C', consignatario: 'X', regime: 'DTA', quantidade: 1 }] });
      sessoes.push(r.body.id);
      return r.body.id;
    };
    assert.equal((await coletor(await criar(), 'lacre', { lacre: 'A1' })).body.motivo, 'LACRE_AUSENTE');
    assert.equal((await coletor(await criar(), 'lacre', { lacre: 'A1', lacreAduaneiro: 'B3' })).body.motivo, 'LACRE_DIVERGENTE');
    assert.equal((await coletor(await criar(), 'lacre', { lacre: 'A1', lacreAduaneiro: 'b2' })).body.resultado, 'ALLOW');
  });

  test('lacre divergente trava; coordenador libera com fiscal e a etiqueta conferida ganha trava de lacre', async () => {
    const { body } = await novaDesova();
    const [etiqueta] = (await etiquetarTudo(body.id)).body.etiquetas;
    assert.equal((await coletor(body.id, 'lacre', { lacre: 'OUTRO999' })).body.motivo, 'LACRE_DIVERGENTE');
    assert.equal((await coletor(body.id, 'romper-lacre')).body.motivo, 'DESOVA_NAO_LIBERADA');
    assert.equal((await chamar(coord, 'POST', `/devanning/${body.id}/release-seal`, { fiscal: '' })).status, 400);
    await chamar(coord, 'POST', `/devanning/${body.id}/release-seal`, { fiscal: 'Auditor Fiscal João', motivo: 'vistoria realizada' });
    await coletor(body.id, 'romper-lacre');
    assert.equal((await coletor(body.id, 'conferencia', { etiqueta })).body.resultado, 'ALLOW');
    const { rows } = await pool.query('SELECT active_locks_count FROM inventory_units WHERE lpn = $1', [etiqueta]);
    assert.equal(rows[0].active_locks_count, 1);
  });
});

describe('conferência e fechamento', () => {
  test('etiqueta herda regime, BL house e lote; bipar soma no contado uma vez só', async () => {
    const { id, lote, etiquetas } = await aberta(undefined, 2);
    const a = await coletor(id, 'conferencia', { etiqueta: etiquetas[0] });
    assert.match(etiquetas[0], /^L[0-9]{9}$/);
    assert.equal(a.body.contado, 2);
    assert.equal((await coletor(id, 'conferencia', { etiqueta: etiquetas[0] })).body.motivo, 'ETIQUETA_JA_CONFERIDA');
    const { rows } = await pool.query('SELECT customs_regime, bl_number, lote_codigo, status FROM inventory_units WHERE lpn = $1', [etiquetas[0]]);
    assert.deepEqual(rows[0], { customs_regime: 'DTA', bl_number: 'HBL1', lote_codigo: lote.lote, status: 'DESOVA_PENDENTE' });
  });

  test('etiqueta de outro contêiner, inexistente ou cancelada é recusada', async () => {
    const a = await aberta(); const b = await aberta();
    assert.equal((await coletor(a.id, 'conferencia', { etiqueta: b.etiquetas[0] })).body.motivo, 'ETIQUETA_DE_OUTRO_CONTEINER');
    assert.equal((await coletor(a.id, 'conferencia', { etiqueta: 'L999999999' })).body.motivo, 'LPN_DESCONHECIDO');
    await chamar(conferente, 'POST', `/collector/desovas/${a.id}/etiquetas/${a.etiquetas[0]}/cancelar`);
    assert.equal((await coletor(a.id, 'conferencia', { etiqueta: a.etiquetas[0] })).body.motivo, 'ETIQUETA_CANCELADA');
  });

  test('etiqueta não conferida não pode ser endereçada', async () => {
    const { etiquetas } = await aberta();
    const r = await chamar(conferente, 'POST', '/collector/enderecamento', { lpn: etiquetas[0], destino: 'QUALQUER' }, true);
    assert.equal(r.body.motivo, 'DESOVA_NAO_CONFERIDA');
  });

  test('a quantidade amarrada é definida na coleta: padrão 1, pode ser mais, até o manifestado', async () => {
    const { id, etiquetas } = await aberta();
    assert.equal((await coletor(id, 'conferencia', { etiqueta: etiquetas[0] })).body.contado, 1);
    assert.equal((await coletor(id, 'conferencia', { etiqueta: etiquetas[1], volumes: 0 })).body.motivo, 'VOLUMES_INVALIDOS');
    assert.equal((await coletor(id, 'conferencia', { etiqueta: etiquetas[1], volumes: 3 })).body.motivo, 'ACIMA_DO_MANIFESTADO');
    assert.equal((await coletor(id, 'conferencia', { etiqueta: etiquetas[1], volumes: 2 })).body.contado, 3);
    await vistoriar(id);
    assert.equal((await chamar(coord, 'POST', `/devanning/${id}/close`, {})).body.resultado, 'ALLOW');
    const { rows } = await pool.query('SELECT status, volumes::int AS volumes FROM inventory_units WHERE lpn = ANY($1) ORDER BY lpn', [etiquetas]);
    assert.deepEqual(rows.map((r) => [r.status, r.volumes]), [['DESOVA_PENDENTE', 1], ['DESOVA_PENDENTE', 2], ['CANCELADA', 1]]);
  });

  test('falta: só fecha registrada, com vistoria e justificativa; a etiqueta sem volume é cancelada', async () => {
    const { id, lote, etiquetas } = await aberta();
    await coletor(id, 'conferencia', { etiqueta: etiquetas[0] });
    await coletor(id, 'conferencia', { etiqueta: etiquetas[1] });
    const fechar = (corpo = {}) => chamar(coord, 'POST', `/devanning/${id}/close`, corpo);
    assert.equal((await fechar()).body.motivo, 'LOTES_NAO_CONFERIDOS');
    assert.equal((await coletor(id, 'vistoria', { ponto: 1, ok: true })).status, 409, 'vistoria só com todos os BLs conferidos');
    await coletor(id, 'divergencias', { loteId: lote.id, tipo: 'FALTA', quantidade: 1, observacao: 'não veio' });
    assert.equal((await fechar()).body.motivo, 'VISTORIA_PENDENTE');
    assert.equal((await enviarFoto(id, 'PONTO_1')).status, 201);
    await vistoriar(id);
    assert.equal((await fechar()).body.motivo, 'JUSTIFICATIVA_OBRIGATORIA');
    assert.equal((await fechar({ justificativa: 'falta comunicada ao armador' })).body.resultado, 'ALLOW');
    const { rows } = await pool.query('SELECT status FROM inventory_units WHERE lpn = $1', [etiquetas[2]]);
    assert.equal(rows[0].status, 'CANCELADA');
  });

  test('sobra: etiqueta extra com o contêiner aberto e registro de sobra', async () => {
    const { id, lote, etiquetas } = await aberta();
    for (const etiqueta of etiquetas) await coletor(id, 'conferencia', { etiqueta });
    const extra = await coletor(id, 'etiquetas', { loteId: lote.id, volumes: 1 });
    assert.equal((await coletor(id, 'conferencia', { etiqueta: extra.body.etiqueta })).body.motivo, 'ACIMA_DO_MANIFESTADO');
    await coletor(id, 'conferencia', { etiqueta: extra.body.etiqueta, volumes: 2, sobra: true });
    const { body: d } = await chamar(coord, 'GET', `/devanning/${id}`);
    assert.deepEqual([d.lotes[0].sobras, d.lotes[0].conferido], [2, true]);
  });

  test('falta e sobra não passam da diferença contada, nem se anulam', async () => {
    const { id, lote, etiquetas } = await aberta();
    const registrar = (tipo, quantidade) => coletor(id, 'divergencias', { loteId: lote.id, tipo, quantidade });
    assert.equal((await registrar('FALTA', 4)).body.motivo, 'QUANTIDADE_ACIMA_DA_DIFERENCA');
    assert.equal((await enviarFoto(id, 'PONTO_1')).status, 409, 'foto da vistoria só com o contêiner vazio');
    for (const etiqueta of etiquetas) await coletor(id, 'conferencia', { etiqueta });
    for (const tipo of ['FALTA', 'SOBRA']) assert.equal((await registrar(tipo, 1)).body.motivo, 'QUANTIDADE_ACIMA_DA_DIFERENCA');
  });

  test('problema na vistoria exige justificativa para fechar', async () => {
    const { id, etiquetas } = await aberta();
    for (const etiqueta of etiquetas) await coletor(id, 'conferencia', { etiqueta });
    await vistoriar(id);
    await coletor(id, 'vistoria', { ponto: 4, ok: false, observacao: 'piso furado' });
    assert.equal((await chamar(coord, 'POST', `/devanning/${id}/close`, {})).body.motivo, 'JUSTIFICATIVA_OBRIGATORIA');
  });

  test('divergência lançada por engano pode ser desfeita', async () => {
    const { id, lote } = await aberta();
    await coletor(id, 'divergencias', { loteId: lote.id, tipo: 'FALTA', quantidade: 2 });
    const antes = await chamar(coord, 'GET', `/devanning/${id}`);
    const caminho = `/collector/desovas/${id}/divergencias/${antes.body.divergencias[0].id}/cancelar`;
    assert.equal((await chamar(conferente, 'POST', caminho)).status, 200);
    assert.equal((await chamar(conferente, 'POST', caminho)).status, 404);
    assert.equal((await chamar(coord, 'GET', `/devanning/${id}`)).body.lotes[0].faltas, 0);
  });

  test('avaria exige descrição, trava a etiqueta e recusa etiqueta de outro BL', async () => {
    const { id, lote, etiquetas } = await aberta();
    const avaria = (extra) => coletor(id, 'divergencias', { loteId: lote.id, tipo: 'AVARIA', quantidade: 1, ...extra });
    assert.equal((await avaria()).body.motivo, 'OBSERVACAO_OBRIGATORIA');
    assert.equal((await avaria({ observacao: 'x' })).body.motivo, 'ETIQUETA_OBRIGATORIA');
    assert.equal((await avaria({ observacao: 'x', etiqueta: 'L999999999' })).body.motivo, 'ETIQUETA_INVALIDA');
    assert.equal((await avaria({ observacao: 'x', tipoAvaria: 'NADA' })).body.motivo, 'TIPO_AVARIA_INVALIDO');
    await avaria({ observacao: 'caixa molhada', tipoAvaria: 'MOLHADA', etiqueta: etiquetas[0] });
    const { rows } = await pool.query('SELECT active_locks_count FROM inventory_units WHERE lpn = $1', [etiquetas[0]]);
    assert.equal(rows[0].active_locks_count, 1);
    assert.equal((await chamar(coord, 'GET', `/devanning/${id}`)).body.divergencias[0].tipoAvaria, 'MOLHADA');
  });

  test('cancelar etiqueta conferida por engano tira do contado', async () => {
    const { id, etiquetas } = await aberta(undefined, 3);
    await coletor(id, 'conferencia', { etiqueta: etiquetas[0] });
    const cancelar = (token) => chamar(token, 'POST', `/collector/desovas/${id}/etiquetas/${etiquetas[0]}/cancelar`);
    assert.equal((await cancelar(conferente)).status, 403, 'conferida: só a coordenação cancela');
    const c = await cancelar(coord);
    assert.equal(c.body.cancelada, true);
    assert.equal((await chamar(coord, 'GET', `/devanning/${id}`)).body.lotes[0].contado, 0);
    const { rows } = await pool.query('SELECT status FROM inventory_units WHERE lpn = $1', [etiquetas[0]]);
    assert.equal(rows[0].status, 'CANCELADA', 'a etiqueta cancelada continua registrada');
  });
});

describe('vistoria e fotos', () => {
  test('ponto com problema exige descrição; foto precisa ser JPEG e pode ser lida de volta', async () => {
    const { id, etiquetas } = await aberta();
    for (const etiqueta of etiquetas) await coletor(id, 'conferencia', { etiqueta });
    assert.equal((await coletor(id, 'vistoria', { ponto: 4, ok: false })).status, 400);
    assert.equal((await coletor(id, 'vistoria', { ponto: 8, ok: true })).status, 400);
    await coletor(id, 'vistoria', { ponto: 4, ok: true });
    await coletor(id, 'vistoria', { ponto: 4, ok: false, observacao: 'piso furado' });
    const foto = await enviarFoto(id, 'PONTO_4');
    assert.equal(foto.status, 201);
    assert.equal((await enviarFoto(id, 'PONTO_4', Buffer.from('<html>'))).status, 400);
    assert.equal((await enviarFoto(id, 'PONTO_4', Buffer.alloc(3 * 1024 * 1024))).status, 413);
    const { body: d } = await chamar(coord, 'GET', `/devanning/${id}`);
    assert.deepEqual(d.pontos.map((p) => [p.ponto, p.ok, p.observacao]), [[4, false, 'piso furado']]);
    const lida = await fetch(`${base}/api/v1/devanning/${id}/fotos/${foto.body.id}`, { headers: { Authorization: `Bearer ${coord}` } });
    assert.deepEqual(Buffer.from(await lida.arrayBuffer()), JPEG);
    assert.equal((await fetch(`${base}/api/v1/devanning/${id}/fotos/${foto.body.id}`)).status, 401);
  });
});

describe('cadeia completa com o mesmo código de etiqueta', () => {
  test('desova → endereçamento → agendamento → carregamento → expedição, e a trilha amarra tudo', async () => {
    const houseBl = `HBL-${RUN}`.toUpperCase();
    const { id, lote, etiquetas: [e1, e2] } = await aberta([{ houseBl, ceHouse: 'CEH-X', consignatario: 'Cliente X', regime: 'DTA', quantidade: 2 }]);
    for (const etiqueta of [e1, e2]) await coletor(id, 'conferencia', { etiqueta });
    await vistoriar(id);
    assert.equal((await chamar(coord, 'POST', `/devanning/${id}/close`, {})).body.resultado, 'ALLOW', 'desova exata fecha sem justificativa');

    // Endereçamento em posição alfandegada livre (carga DTA), com o mesmo código da desova.
    for (const lpn of [e1, e2]) {
      const { rows } = await pool.query(`SELECT s.slot_code FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id
        WHERE z.is_bonded AND s.slot_type = 'RACK' AND s.is_active AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id)
        ORDER BY s.slot_code LIMIT 1`);
      const r = await chamar(conferente, 'POST', '/collector/enderecamento', { lpn, destino: rows[0].slot_code }, true);
      assert.equal(r.body.resultado, 'ALLOW', r.body.mensagem);
    }

    // Agendamento pelo lote: reserva exatamente as etiquetas da desova.
    const ag = await chamar(coord, 'POST', '/appointments', { placa: 'XYZ1A23', agendadoPara: new Date().toISOString(), lotes: [lote.lote] });
    agendamentos.push(ag.body.agendamento);
    assert.equal(ag.body.etiquetas, 2);

    // Carregamento: o coletor bipa os mesmos códigos.
    await chamar(conferente, 'POST', '/collector/chegada', { agendamento: ag.body.agendamento }, true);
    await chamar(conferente, 'POST', '/collector/iniciar', { agendamento: ag.body.agendamento }, true);
    for (const lpn of [e1, e2]) {
      const r = await chamar(conferente, 'POST', '/collector/coleta', { agendamento: ag.body.agendamento, lpn }, true);
      assert.equal(r.body.resultado, 'ALLOW', r.body.mensagem);
    }
    const fechado = await chamar(coord, 'POST', `/appointments/${ag.body.agendamento}/close`);
    assert.equal(fechado.body.resultado, 'ALLOW', fechado.body.mensagem);

    // Trilha: origem (contêiner, BL) e destino (agendamento) amarrados, e cada etapa registrada.
    const trilha = await chamar(coord, 'GET', `/audit/units/${e1}`);
    assert.equal(trilha.body.status, 'EXPEDIDA');
    assert.equal(trilha.body.origem.houseBl, houseBl);
    assert.equal(trilha.body.origem.masterBl, 'MBL-1');
    assert.equal(trilha.body.carregamentos[0].agendamento, ag.body.agendamento);
    const acoes = trilha.body.eventos.map((e) => e.acao);
    for (const acao of ['ETIQUETA_GERADA_DESOVA', 'ETIQUETA_CONFERIDA_DESOVA', 'ENDERECADA', 'ETIQUETA_COLETADA']) assert.ok(acoes.includes(acao), acao);
  });
});

describe('voltar status da desova (admin)', () => {
  test('fechada volta para em andamento e depois para aguardando lacre, cancelando etiquetas sem apagar', async () => {
    const { id, etiquetas: [etiqueta] } = await aberta([{ houseBl: 'HBL-RV', ceHouse: 'C', consignatario: 'X', regime: 'NACIONAL', quantidade: 1 }]);
    const body = { id };
    await coletor(id, 'conferencia', { etiqueta });
    await vistoriar(id);
    assert.equal((await chamar(coord, 'POST', `/devanning/${id}/close`, {})).body.resultado, 'ALLOW');
    assert.equal((await chamar(coord, 'POST', `/devanning/${body.id}/revert`)).status, 403, 'só admin volta status');
    const r1 = await chamar(admin, 'POST', `/devanning/${body.id}/revert`);
    assert.equal(r1.body.status, 'EM_ANDAMENTO');
    const r2 = await chamar(admin, 'POST', `/devanning/${body.id}/revert`);
    assert.equal(r2.body.status, 'AGUARDANDO_LACRE');
    const { rows } = await pool.query('SELECT status FROM inventory_units WHERE lpn = $1', [etiqueta]);
    assert.equal(rows[0].status, 'CANCELADA');
    const { body: d } = await chamar(coord, 'GET', `/devanning/${id}`);
    assert.deepEqual([d.lacreRompidoEm, d.pontos.length, d.fotos.length], [null, 0, 0]);
    assert.equal((await chamar(admin, 'POST', `/devanning/${body.id}/revert`)).status, 409, 'não há status antes de aguardando lacre');
  });

  test('lista filtra pendentes', async () => {
    const lista = await chamar(coord, 'GET', '/devanning?filtro=pendentes');
    assert.ok(lista.body.every((s) => s.status !== 'FECHADA'));
  });
});
