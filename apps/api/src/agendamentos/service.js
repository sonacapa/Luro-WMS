// Agendamentos (painel): criar, listar, chamar para doca, marcar não comparecimento e fechar (spec, seções 7 e R-04).
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { OCUPA_POSICAO_SQL, REGIMES_ALFANDEGADOS, auditar } from '../coletor/service.js';
import { AGENDA_ATIVA_SQL } from '../coletor/agendaAtiva.js';
import { lotePendente } from '../desova/pendencias.js';
import { AVARIADA_SQL, SEM_TERMO_SQL, TRAVADA_PARA_SAIR_SQL, avariadasSemTermo } from '../estoque/saidaAvariada.js';
import { LIBERADO_PELA_ADUANA_SQL, impedimentoAduaneiro } from '../aduana/service.js';

const PLACA_PATTERN = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/;
const MAX_TEXTO = 80;
const MS_POR_MINUTO = 60_000;
// Folga para relógio atrasado e para registrar o veículo que acabou de chegar.
const TOLERANCIA_PASSADO_MIN = 10;
// Dois veículos na mesma doca precisam de pelo menos este intervalo entre os horários.
const INTERVALO_DOCA_MIN = 60;
const EM_AGENDA_ATIVA_SQL = `EXISTS (SELECT 1 FROM appointment_items ai JOIN load_appointments la ON la.id = ai.appointment_id WHERE ai.unit_id = u.id AND ${AGENDA_ATIVA_SQL})`;
// Livre para sair: disponível, ou separada sem agendamento (sobra de antes desta regra existir), sem trava que impeça a saída e fora de outra agenda. Avariada registrada pode ir: sai com o termo de avaria.
const LIVRE_PARA_SAIR_SQL = `u.status IN ('DISPONIVEL', 'RESERVADA_CARGA') AND NOT ${TRAVADA_PARA_SAIR_SQL} AND NOT ${EM_AGENDA_ATIVA_SQL}`;

const NO_ARMAZEM_SQL = "u.status NOT IN ('EXPEDIDA', 'CANCELADA')";
// Cada etiqueta entra num motivo só, para a soma bater com o lote.
const CONTAS_DO_LOTE_SQL = `COUNT(*)::int AS etiquetas, SUM(u.volumes)::float AS volumes, COUNT(*) FILTER (WHERE ${LIVRE_PARA_SAIR_SQL})::int AS livres,
  COUNT(*) FILTER (WHERE ${EM_AGENDA_ATIVA_SQL})::int AS "emOutro",
  COUNT(*) FILTER (WHERE ${AVARIADA_SQL})::int AS avariadas,
  COUNT(*) FILTER (WHERE ${TRAVADA_PARA_SAIR_SQL} AND NOT ${EM_AGENDA_ATIVA_SQL})::int AS travadas`;

export function porQueNaoVaiInteiro({ etiquetas, livres, emOutro, travadas }) {
  if (livres === etiquetas) return null;
  const resto = etiquetas - livres - emOutro - travadas;
  const partes = [travadas > 0 && `${travadas} ${travadas === 1 ? 'travada' : 'travadas'}`, emOutro > 0 && `${emOutro} em outro carregamento`, resto > 0 && `${resto} sem conferência`].filter(Boolean);
  return `De ${etiquetas} ${etiquetas === 1 ? 'etiqueta' : 'etiquetas'}: ${partes.join(', ')}.`;
}

function invalido(detail) {
  return new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail });
}
function naoEncontrado(codigo) {
  return new DomainError({ status: 404, code: 'AGENDAMENTO_NAO_ENCONTRADO', title: 'Agendamento não encontrado', detail: codigo });
}
function texto(v, max = MAX_TEXTO) {
  const t = typeof v === 'string' ? v.trim() : '';
  return t ? t.slice(0, max) : null;
}

function lerPlaca(valor) {
  const placa = (texto(valor, 10) ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!PLACA_PATTERN.test(placa)) throw invalido('Placa inválida (ex.: ABC1D23 ou ABC1234).');
  return placa;
}

function lerHorario(valor) {
  const quando = new Date(valor);
  if (!valor || Number.isNaN(quando.getTime())) throw invalido('Informe a data e a hora do agendamento.');
  return quando;
}

function recusarPassado(quando) {
  if (quando.getTime() < Date.now() - TOLERANCIA_PASSADO_MIN * MS_POR_MINUTO) throw invalido('A data e a hora já passaram. Escolha um horário a partir de agora.');
}

const horaDeBrasilia = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

// Trava a agenda das docas até o fim da transação: dois pedidos ao mesmo tempo não pegam o mesmo horário.
async function recusarDocaOcupada(client, { doca, quando, exceto = null }) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('agendamento-sequencia'))");
  if (!doca) return;
  const { rows } = await client.query(
    `SELECT la.plate AS placa, la.scheduled_window_at AS horario FROM load_appointments la
     WHERE la.dock_code = $1 AND la.status IN ('AGENDADO', 'NO_PATIO', 'EM_DOCA', 'CARREGANDO') AND ($3::uuid IS NULL OR la.id <> $3)
       AND la.scheduled_window_at > $2::timestamptz - make_interval(mins => $4) AND la.scheduled_window_at < $2::timestamptz + make_interval(mins => $4)
     ORDER BY la.scheduled_window_at LIMIT 1`,
    [doca, quando, exceto, INTERVALO_DOCA_MIN],
  );
  if (rows.length > 0) {
    throw new DomainError({ status: 409, code: 'DOCA_OCUPADA',
      title: `A ${doca} já tem o veículo ${rows[0].placa} às ${horaDeBrasilia(rows[0].horario)}. Deixe ${INTERVALO_DOCA_MIN} minutos entre um e outro, ou escolha outra doca.` });
  }
}

export function parseNovoAgendamento(body) {
  const placa = lerPlaca(body?.placa);
  const quando = lerHorario(body?.agendadoPara);
  recusarPassado(quando);
  const lotes = Array.isArray(body?.lotes) ? body.lotes.map((l) => texto(l, 40)).filter(Boolean) : [];
  return {
    placa, quando,
    transportadora: texto(body.transportadora), veiculo: texto(body.veiculo, 30), doca: texto(body.doca, 20)?.toUpperCase() ?? null,
    lotes,
  };
}

// Cria o agendamento e reserva os lotes informados. O cliente agenda o lote inteiro: ou vão todas as etiquetas que estão no armazém, ou nenhuma.
export function criarAgendamento(dados, ator) {
  return inTransaction(ator, async (client) => {
    // Próximo número do ano: maior já usado + 1 (não repete mesmo que algum agendamento seja apagado).
    const ano = new Date().getFullYear();
    await recusarDocaOcupada(client, dados);
    const { rows: seq } = await client.query(
      `SELECT COALESCE(MAX(substring(appointment_code FROM '^AGD-[0-9]{4}-([0-9]+)$')::int), 0) + 1 AS n
       FROM load_appointments WHERE appointment_code LIKE $1`,
      [`AGD-${ano}-%`],
    );
    const codigo = `AGD-${ano}-${String(seq[0].n).padStart(5, '0')}`;
    const { rows } = await client.query(
      `INSERT INTO load_appointments (appointment_code, plate, dock_code, status, scheduled_window_at, transportadora, veiculo)
       VALUES ($1, $2, $3, 'AGENDADO', $4, $5, $6) RETURNING id`,
      [codigo, dados.placa, dados.doca, dados.quando, dados.transportadora, dados.veiculo],
    );
    let etiquetas = 0;
    for (const lote of dados.lotes) {
      // Trava o lote inteiro, na mesma ordem sempre, para dois pedidos ao mesmo tempo não se cruzarem.
      const { rows: unidades } = await client.query(
        `SELECT id FROM inventory_units u WHERE u.lote_codigo = $1 AND ${NO_ARMAZEM_SQL} ORDER BY id FOR UPDATE`, [lote]);
      // Depois de travar as etiquetas: enxerga a desconsolidação que terminou enquanto este pedido esperava.
      const { rowCount: desconsolidado } = await client.query('SELECT 1 FROM devanning_lots WHERE lote_codigo = $1 AND deconsolidated_at IS NOT NULL', [lote]);
      if (desconsolidado > 0) throw invalido(`O lote ${lote} foi desconsolidado. Agende pelos lotes dos BLs house.`);
      if (await lotePendente(client, lote)) throw invalido(`O lote ${lote} está pendente de regularização e não pode sair.`);
      const aduana = await impedimentoAduaneiro(client, lote);
      if (aduana) throw invalido(aduana);
      if (unidades.length === 0) throw invalido(`Lote ${lote} não tem etiquetas disponíveis.`);
      const { rows: [conta] } = await client.query(`SELECT ${CONTAS_DO_LOTE_SQL} FROM inventory_units u WHERE u.lote_codigo = $1 AND ${NO_ARMAZEM_SQL}`, [lote]);
      const motivo = porQueNaoVaiInteiro(conta);
      if (motivo) throw invalido(`O lote ${lote} só pode ser agendado inteiro. ${motivo}`);
      for (const u of unidades) {
        await client.query("UPDATE inventory_units SET status = 'RESERVADA_CARGA', updated_at = NOW() WHERE id = $1", [u.id]);
        await client.query('INSERT INTO appointment_items (appointment_id, unit_id, expected_qty, picked_qty) VALUES ($1, $2, 1, 0)', [rows[0].id, u.id]);
        etiquetas += 1;
      }
    }
    await auditar(client, 'load_appointments', codigo, 'AGENDAMENTO_CRIADO', ator, null, { placa: dados.placa, lotes: dados.lotes, etiquetas });
    return { agendamento: codigo, etiquetas };
  });
}

// O que pode ser escolhido ao agendar: lotes que podem sair inteiros e docas já usadas.
// Lote com só uma parte livre também vem, com o motivo, para a pessoa saber o que resolver.
export async function opcoesDeAgendamento() {
  const [lotes, docas] = await Promise.all([
    pool.query(
      `SELECT u.lote_codigo AS lote, ${CONTAS_DO_LOTE_SQL}, (SELECT MIN(l.consignee_name) FROM devanning_lots l WHERE l.lote_codigo = u.lote_codigo) AS consignatario
       FROM inventory_units u
       WHERE u.lote_codigo IS NOT NULL AND ${NO_ARMAZEM_SQL} AND ${LIBERADO_PELA_ADUANA_SQL}
         AND NOT EXISTS (SELECT 1 FROM devanning_lots d WHERE d.lote_codigo = u.lote_codigo AND d.deconsolidated_at IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM devanning_requests p JOIN devanning_lots d ON d.id = p.lot_id WHERE d.lote_codigo = u.lote_codigo AND p.status = 'ABERTA')
       GROUP BY u.lote_codigo HAVING COUNT(*) FILTER (WHERE ${LIVRE_PARA_SAIR_SQL}) > 0 ORDER BY u.lote_codigo`,
    ),
    pool.query('SELECT DISTINCT dock_code AS doca FROM load_appointments WHERE dock_code IS NOT NULL ORDER BY 1'),
  ]);
  return { lotes: lotes.rows.map(({ livres, emOutro, travadas, ...l }) => ({ ...l, impedimento: porQueNaoVaiInteiro({ ...l, livres, emOutro, travadas }) })), docas: docas.rows.map((d) => d.doca) };
}

export async function listarAgendamentos() {
  const { rows } = await pool.query(
    `SELECT la.appointment_code AS agendamento, la.plate AS placa, la.transportadora, la.veiculo, la.dock_code AS doca,
            la.status, la.scheduled_window_at AS "agendadoPara", la.loading_started_by AS "iniciadoPor",
            la.arrived_at AS chegada, la.loading_started_at AS inicio, la.loading_finished_at AS fim,
            COUNT(ai.id)::int AS etiquetas, SUM(u.volumes)::float AS volumes, COUNT(DISTINCT u.lote_codigo)::int AS lotes,
            COUNT(ai.id) FILTER (WHERE ai.picked_qty >= ai.expected_qty)::int AS coletadas,
            COUNT(ai.id) FILTER (WHERE ${TRAVADA_PARA_SAIR_SQL})::int AS travadas, COUNT(ai.id) FILTER (WHERE ${AVARIADA_SQL})::int AS avariadas,
            COUNT(ai.id) FILTER (WHERE ${AVARIADA_SQL} AND ${SEM_TERMO_SQL})::int AS "semTermo"
     FROM load_appointments la
     LEFT JOIN appointment_items ai ON ai.appointment_id = la.id
     LEFT JOIN inventory_units u ON u.id = ai.unit_id
     WHERE la.status <> 'CANCELADO'
       AND (la.status <> 'FINALIZADO' OR (la.loading_finished_at AT TIME ZONE 'America/Sao_Paulo')::date = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date)
     GROUP BY la.id ORDER BY la.scheduled_window_at`,
  );
  return rows;
}

async function agenda(client, codigo) {
  const { rows } = await client.query('SELECT id, status, plate, dock_code FROM load_appointments WHERE appointment_code = $1 FOR UPDATE', [codigo]);
  if (rows.length === 0) throw naoEncontrado(codigo);
  return rows[0];
}

function statusErrado(atual, esperado) {
  return new DomainError({ status: 409, code: 'STATUS_INVALIDO', title: `O agendamento está ${atual}; esta ação exige ${esperado}.` });
}

export function chamarParaDoca(codigo, doca, ator) {
  return inTransaction(ator, async (client) => {
    const a = await agenda(client, codigo);
    if (a.status !== 'NO_PATIO') throw statusErrado(a.status, 'NO_PATIO');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('agendamento-sequencia'))");
    const { rows: naDoca } = await client.query(
      `SELECT plate AS placa FROM load_appointments
       WHERE dock_code = $1 AND id <> $2 AND status IN ('EM_DOCA', 'CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO') LIMIT 1`,
      [doca ?? a.dock_code, a.id],
    );
    if (naDoca.length > 0) {
      throw new DomainError({ status: 409, code: 'DOCA_OCUPADA', title: `O veículo ${naDoca[0].placa} ainda está na ${doca ?? a.dock_code}. Escolha outra doca ou espere ele sair.` });
    }
    await client.query(
      "UPDATE load_appointments SET status = 'EM_DOCA', called_to_dock_at = NOW(), dock_code = COALESCE($2, dock_code), updated_at = NOW() WHERE id = $1",
      [a.id, doca],
    );
    await auditar(client, 'load_appointments', codigo, 'CHAMADO_PARA_DOCA', ator, null, { doca });
    return { agendamento: codigo, status: 'EM_DOCA' };
  });
}

// Mudar data, doca, placa ou transportadora. Só antes de o veículo encostar na doca.
export function parseMudancas(body) {
  const m = {};
  if (body?.placa !== undefined) m.placa = lerPlaca(body.placa);
  if (body?.agendadoPara !== undefined) m.quando = lerHorario(body.agendadoPara);
  if (body?.transportadora !== undefined) m.transportadora = texto(body.transportadora);
  if (body?.veiculo !== undefined) m.veiculo = texto(body.veiculo, 30);
  if (body?.doca !== undefined) m.doca = texto(body.doca, 20)?.toUpperCase() ?? null;
  if (Object.keys(m).length === 0) throw invalido('Nenhuma mudança informada.');
  return m;
}

const PODE_MUDAR = ['AGENDADO', 'NO_PATIO'];
export function editarAgendamento(codigo, mudancas, ator) {
  return inTransaction(ator, async (client) => {
    const { rows } = await client.query(
      `SELECT id, status, plate AS placa, dock_code AS doca, scheduled_window_at AS quando, transportadora, veiculo
       FROM load_appointments WHERE appointment_code = $1 FOR UPDATE`, [codigo]);
    if (rows.length === 0) throw naoEncontrado(codigo);
    const { id, status, ...antes } = rows[0];
    if (!PODE_MUDAR.includes(status)) throw statusErrado(status, 'AGENDADO ou NO_PATIO');
    const depois = { ...antes, ...mudancas };
    const mudouHorario = depois.quando.getTime() !== antes.quando.getTime();
    if (mudouHorario) recusarPassado(depois.quando);
    if (mudouHorario || depois.doca !== antes.doca) await recusarDocaOcupada(client, { ...depois, exceto: id });
    await client.query(
      `UPDATE load_appointments SET plate = $2, dock_code = $3, scheduled_window_at = $4, transportadora = $5, veiculo = $6, updated_at = NOW() WHERE id = $1`,
      [id, depois.placa, depois.doca, depois.quando, depois.transportadora, depois.veiculo]);
    await auditar(client, 'load_appointments', codigo, 'AGENDAMENTO_ALTERADO', ator, null, { antes, depois });
    return { agendamento: codigo, mensagem: `Agendamento ${codigo} alterado.` };
  });
}

async function soltarEtiquetas(client, agendamentoId) {
  await client.query(
    `UPDATE inventory_units SET status = 'DISPONIVEL', updated_at = NOW()
     WHERE status = 'RESERVADA_CARGA' AND id IN (SELECT unit_id FROM appointment_items WHERE appointment_id = $1)`,
    [agendamentoId],
  );
}

export function cancelarAgendamento(codigo, motivo, ator) {
  return inTransaction(ator, async (client) => {
    const razao = texto(motivo, 200);
    if (!razao) throw invalido('Informe o motivo do cancelamento.');
    const a = await agenda(client, codigo);
    if (!PODE_MUDAR.includes(a.status)) throw statusErrado(a.status, 'AGENDADO ou NO_PATIO');
    await client.query("UPDATE load_appointments SET status = 'CANCELADO', updated_at = NOW() WHERE id = $1", [a.id]);
    await soltarEtiquetas(client, a.id);
    await auditar(client, 'load_appointments', codigo, 'AGENDAMENTO_CANCELADO', ator, null, { motivo: razao });
    return { agendamento: codigo, status: 'CANCELADO', mensagem: `Agendamento ${codigo} cancelado. A carga voltou a ficar disponível.` };
  });
}

export function marcarNoShow(codigo, ator) {
  return inTransaction(ator, async (client) => {
    const a = await agenda(client, codigo);
    if (a.status !== 'AGENDADO') throw statusErrado(a.status, 'AGENDADO');
    await client.query("UPDATE load_appointments SET status = 'NO_SHOW', updated_at = NOW() WHERE id = $1", [a.id]);
    // Libera as etiquetas reservadas: o lote pode ir para outro agendamento.
    await soltarEtiquetas(client, a.id);
    await auditar(client, 'load_appointments', codigo, 'NAO_COMPARECEU', ator, null, {});
    return { agendamento: codigo, status: 'NO_SHOW' };
  });
}

// R-04 (regra de ouro): só fecha com 0 etiquetas pendentes e 0 travas. Com trava, o agendamento fica RETIDO.
export function fecharAgendamento(codigo, ator) {
  return inTransaction(ator, async (client) => {
    const a = await agenda(client, codigo);
    if (!['CARREGANDO', 'CONFERIDO', 'RETIDO_BLOQUEIO'].includes(a.status)) throw statusErrado(a.status, 'carregamento iniciado');
    const { rows } = await client.query(
      `SELECT COUNT(*) FILTER (WHERE ai.picked_qty < ai.expected_qty)::int AS pendentes,
              COUNT(*) FILTER (WHERE ${TRAVADA_PARA_SAIR_SQL})::int AS travadas
       FROM appointment_items ai JOIN inventory_units u ON u.id = ai.unit_id WHERE ai.appointment_id = $1`,
      [a.id],
    );
    const { pendentes, travadas } = rows[0];
    const { rows: lotes } = await client.query('SELECT DISTINCT u.lote_codigo AS lote FROM appointment_items ai JOIN inventory_units u ON u.id = ai.unit_id WHERE ai.appointment_id = $1 ORDER BY 1', [a.id]);
    for (const { lote } of lotes) {
      const aduana = await impedimentoAduaneiro(client, lote);
      if (aduana) return { agendamento: codigo, resultado: 'DENY', motivo: 'SEM_LIBERACAO_ADUANEIRA', mensagem: aduana };
    }
    if (travadas > 0) {
      await client.query("UPDATE load_appointments SET status = 'RETIDO_BLOQUEIO', updated_at = NOW() WHERE id = $1", [a.id]);
      await auditar(client, 'load_appointments', codigo, 'RETIDO_POR_TRAVA', ator, null, { travadas });
      return { agendamento: codigo, resultado: 'DENY', motivo: 'TRAVA_ATIVA', mensagem: `${travadas} etiqueta(s) com trava ativa. Agendamento retido.` };
    }
    if (pendentes > 0) {
      return { agendamento: codigo, resultado: 'DENY', motivo: 'ETIQUETAS_PENDENTES', mensagem: `Faltam ${pendentes} etiqueta(s) para carregar.` };
    }
    const semTermo = await avariadasSemTermo(client, a.id);
    if (semTermo.length > 0) {
      return { agendamento: codigo, resultado: 'DENY', motivo: 'TERMO_DE_AVARIA_PENDENTE', mensagem: `Falta entregar o termo de avaria ao motorista. Carga avariada: ${semTermo.join(', ')}.` };
    }
    await client.query(
      "UPDATE load_appointments SET status = 'FINALIZADO', loading_finished_at = COALESCE(loading_finished_at, NOW()), updated_at = NOW() WHERE id = $1",
      [a.id],
    );
    const { rowCount } = await client.query(
      `UPDATE inventory_units SET status = 'EXPEDIDA', current_slot_id = NULL, last_movement_at = NOW(), updated_at = NOW()
       WHERE status = 'CARREGADA' AND id IN (SELECT unit_id FROM appointment_items WHERE appointment_id = $1)`,
      [a.id],
    );
    await auditar(client, 'load_appointments', codigo, 'AGENDAMENTO_FECHADO', ator, null, { expedidas: rowCount });
    return { agendamento: codigo, resultado: 'ALLOW', mensagem: `Agendamento fechado. ${rowCount} etiqueta(s) expedida(s).` };
  });
}

// Voltar ao status anterior (teste e correção; só administrador). Uma etapa por vez, tudo registrado na auditoria.
// Etiqueta trocada ou de BL desconsolidado não volta a ser reservada: o agendamento ficaria preso.
async function recusarItensDesconsolidados(client, agendamentoId) {
  await client.query('SELECT id FROM inventory_units WHERE id IN (SELECT unit_id FROM appointment_items WHERE appointment_id = $1) ORDER BY id FOR UPDATE', [agendamentoId]);
  const { rowCount } = await client.query(
    `SELECT 1 FROM appointment_items ai JOIN inventory_units u ON u.id = ai.unit_id LEFT JOIN devanning_lots l ON l.id = u.devanning_lot_id
     WHERE ai.appointment_id = $1 AND (u.status = 'CANCELADA' OR l.deconsolidated_at IS NOT NULL)`,
    [agendamentoId],
  );
  if (rowCount > 0) throw new DomainError({ status: 409, code: 'CARGA_DESCONSOLIDADA', title: 'A carga deste agendamento foi desconsolidada depois. Crie outro agendamento com os lotes dos BLs house.' });
}

// Depois do não comparecimento a carga pode ter ido para outro veículo. Nesse caso este agendamento não volta.
async function recusarItensEmOutraAgenda(client, agendamentoId) {
  const { rows } = await client.query(
    `SELECT la.appointment_code AS codigo FROM appointment_items meu
     JOIN appointment_items outro ON outro.unit_id = meu.unit_id AND outro.appointment_id <> meu.appointment_id
     JOIN load_appointments la ON la.id = outro.appointment_id
     WHERE meu.appointment_id = $1 AND ${AGENDA_ATIVA_SQL} LIMIT 1`,
    [agendamentoId],
  );
  if (rows.length > 0) throw new DomainError({ status: 409, code: 'CARGA_EM_OUTRO_AGENDAMENTO', title: `A carga já foi para o agendamento ${rows[0].codigo}. Este não pode voltar.` });
}

export function reverterAgendamento(codigo, ator) {
  return inTransaction(ator, async (client) => {
    const { rows } = await client.query(
      'SELECT id, status, called_to_dock_at FROM load_appointments WHERE appointment_code = $1 FOR UPDATE', [codigo]);
    if (rows.length === 0) throw naoEncontrado(codigo);
    const a = rows[0];
    const itens = 'SELECT unit_id FROM appointment_items WHERE appointment_id = $1';
    let para;
    switch (a.status) {
      case 'FINALIZADO':
        para = 'CONFERIDO';
        // Trava as posições antes, para o layout não tirar uma delas nesse meio-tempo.
        await client.query(
          `SELECT 1 FROM warehouse_slots WHERE id IN (SELECT m.from_slot_id FROM unit_movements m WHERE m.movement_type = 'CARGA' AND m.unit_id IN (${itens})) ORDER BY id FOR NO KEY UPDATE`, [a.id]);
        // Volta para a posição de onde saiu no carregamento, se ela ainda existe no layout e aceita esta carga. Senão volta sem posição.
        await client.query(
          `UPDATE inventory_units u SET status = 'CARREGADA', updated_at = NOW(),
                  current_slot_id = (SELECT s.id FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id
                    WHERE s.is_active AND (z.is_bonded OR NOT (u.customs_regime::text = ANY($2::text[])))
                      AND s.id = (SELECT m.from_slot_id FROM unit_movements m WHERE m.unit_id = u.id AND m.movement_type = 'CARGA' ORDER BY m.id DESC LIMIT 1))
           WHERE u.status = 'EXPEDIDA' AND u.id IN (${itens})`, [a.id, REGIMES_ALFANDEGADOS]);
        break;
      case 'CONFERIDO':
        para = 'CARREGANDO';
        await client.query('UPDATE load_appointments SET loading_finished_at = NULL WHERE id = $1', [a.id]);
        break;
      case 'CARREGANDO':
        para = a.called_to_dock_at ? 'EM_DOCA' : 'NO_PATIO';
        await client.query('UPDATE appointment_items SET picked_qty = 0, picked_by = NULL, picked_at = NULL WHERE appointment_id = $1', [a.id]);
        // Se outro lote já ocupou a posição, ou ela saiu do layout, a etiqueta volta sem endereço e precisa ser separada de novo.
        await client.query(
          `UPDATE inventory_units c SET current_slot_id = NULL
           FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id
           WHERE s.id = c.current_slot_id AND NOT z.sem_limite_posicao AND c.status = 'CARREGADA' AND c.id IN (${itens})
             AND (NOT s.is_active OR EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = c.current_slot_id AND u.id <> c.id AND ${OCUPA_POSICAO_SQL} AND u.lote_codigo IS DISTINCT FROM c.lote_codigo))`, [a.id]);
        await client.query(`UPDATE inventory_units SET status = 'RESERVADA_CARGA', updated_at = NOW() WHERE status = 'CARREGADA' AND id IN (${itens})`, [a.id]);
        await client.query('UPDATE load_appointments SET loading_started_at = NULL, loading_started_by = NULL, loading_finished_at = NULL WHERE id = $1', [a.id]);
        break;
      case 'EM_DOCA':
        para = 'NO_PATIO';
        await client.query('UPDATE load_appointments SET called_to_dock_at = NULL WHERE id = $1', [a.id]);
        break;
      case 'NO_PATIO':
        para = 'AGENDADO';
        await client.query('UPDATE load_appointments SET arrived_at = NULL WHERE id = $1', [a.id]);
        break;
      case 'NO_SHOW':
        para = 'AGENDADO';
        await recusarItensDesconsolidados(client, a.id);
        await recusarItensEmOutraAgenda(client, a.id);
        await client.query(`UPDATE inventory_units SET status = 'RESERVADA_CARGA', updated_at = NOW() WHERE status = 'DISPONIVEL' AND id IN (${itens})`, [a.id]);
        break;
      case 'RETIDO_BLOQUEIO': {
        const { rows: p } = await client.query('SELECT COUNT(*) FILTER (WHERE picked_qty < expected_qty)::int AS n FROM appointment_items WHERE appointment_id = $1', [a.id]);
        para = p[0].n > 0 ? 'CARREGANDO' : 'CONFERIDO';
        break;
      }
      default:
        throw new DomainError({ status: 409, code: 'SEM_STATUS_ANTERIOR', title: `O agendamento está ${a.status} e não tem status anterior.` });
    }
    await client.query('UPDATE load_appointments SET status = $2, updated_at = NOW() WHERE id = $1', [a.id, para]);
    await auditar(client, 'load_appointments', codigo, 'AGENDAMENTO_STATUS_REVERTIDO', ator, null, { de: a.status, para });
    return { agendamento: codigo, status: para, mensagem: `Agendamento voltou de ${a.status} para ${para}.` };
  });
}
