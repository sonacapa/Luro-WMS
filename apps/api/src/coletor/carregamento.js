// Carregamento por etiqueta (coletor). Fluxo: veículo chega (NO_PATIO) → alguém inicia (CARREGANDO)
// → o coletor bipa cada etiqueta (LPN) até chegar à quantidade agendada, exata, sem repetir.
// Quem iniciou e quem coletou cada etiqueta ficam registrados. Tudo numa transação com trava na agenda.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { AGENDA_ATIVA_SQL } from './agendaAtiva.js';
import { unidadeEmLotePendente } from '../desova/pendencias.js';
import { AVARIADA_SQL, TRAVADA_PARA_SAIR_SQL, impedimentoDeSaida } from '../estoque/saidaAvariada.js';
import { impedimentoAduaneiroDaEtiqueta } from '../aduana/service.js';
import {
  CODIGO_CURTO_SQL, auditar, guardarResultado, negado, permitido, resultadoGuardado, unidadePorLpn,
} from './service.js';

const STATUS_NO_TERMINAL = ['NO_PATIO', 'EM_DOCA', 'CARREGANDO'];
const STATUS_CARREGANDO = 'CARREGANDO';

function naoEncontrado(codigo) {
  return new DomainError({ status: 404, code: 'AGENDAMENTO_NAO_ENCONTRADO', title: 'Agendamento não encontrado', detail: codigo });
}

async function agendaTravada(client, codigo) {
  const { rows } = await client.query(
    `SELECT id, appointment_code AS agendamento, status, plate AS placa, transportadora, veiculo, dock_code AS doca,
            loading_started_by, loading_started_at, loading_finished_at
     FROM load_appointments WHERE appointment_code = $1 FOR UPDATE`,
    [codigo],
  );
  if (rows.length === 0) throw naoEncontrado(codigo);
  return rows[0];
}

// Veículos que já deram entrada no terminal (ou estão carregando), para o coletor escolher.
export async function veiculosNoTerminal() {
  const { rows } = await pool.query(
    `SELECT appointment_code AS agendamento, plate AS placa, transportadora, veiculo, status, dock_code AS doca,
            arrived_at AS chegada, loading_started_by AS "iniciadoPor",
            (SELECT COUNT(*) FROM appointment_items ai WHERE ai.appointment_id = la.id)::int AS etiquetas,
            (SELECT COUNT(*) FROM appointment_items ai WHERE ai.appointment_id = la.id AND ai.picked_qty >= ai.expected_qty)::int AS coletadas
     FROM load_appointments la
     WHERE status = ANY($1)
     ORDER BY scheduled_window_at, appointment_code`,
    [STATUS_NO_TERMINAL],
  );
  return rows;
}

// Agendamentos em aberto (início do coletor), do mais cedo ao mais tarde, com o progresso de separação.
// periodo: 'hoje' (data de hoje em Brasília) ou 'futuros' (depois de hoje). Ordem: data e hora do agendamento.
export async function agendamentosDoDia(periodo = 'hoje') {
  const comparacao = periodo === 'futuros' ? '>' : '=';
  const { rows } = await pool.query(
    `SELECT la.appointment_code AS agendamento, la.plate AS placa, la.transportadora, la.veiculo,
            la.dock_code AS doca, la.status, la.scheduled_window_at AS "agendadoPara",
            COUNT(ai.id)::int AS "etiquetasTotal",
            COUNT(ai.id) FILTER (WHERE z.zone_type = 'SEPARACAO')::int AS "etiquetasSeparadas",
            COALESCE(SUM(ai.picked_qty), 0) AS "quantidadeColetada",
            COALESCE(SUM(u.volumes), 0) AS volumes
     FROM load_appointments la
     LEFT JOIN appointment_items ai ON ai.appointment_id = la.id
     LEFT JOIN inventory_units u ON u.id = ai.unit_id
     LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     LEFT JOIN warehouse_zones z ON z.id = s.zone_id
     WHERE la.status = 'AGENDADO'
       AND (la.scheduled_window_at AT TIME ZONE 'America/Sao_Paulo')::date ${comparacao} (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
     GROUP BY la.id
     ORDER BY la.scheduled_window_at, la.appointment_code`,
  );
  return rows;
}

// Tudo o que vai ser carregado: cada etiqueta, se está separada e se já foi coletada, e por quem.
export async function detalheAgendamento(codigo) {
  const { rows: cabecalho } = await pool.query(
    `SELECT appointment_code AS agendamento, plate AS placa, transportadora, veiculo, dock_code AS doca,
            status, arrived_at AS chegada, loading_started_by AS "iniciadoPor",
            loading_started_at AS "iniciadoEm", loading_finished_at AS "finalizadoEm", scheduled_window_at AS "agendadoPara"
     FROM load_appointments WHERE appointment_code = $1`,
    [codigo],
  );
  if (cabecalho.length === 0) throw naoEncontrado(codigo);
  const { rows: etiquetas } = await pool.query(
    `SELECT u.lpn AS etiqueta, u.lote_codigo AS lote, u.volumes, u.embalagem, ${CODIGO_CURTO_SQL} AS endereco, s.slot_code AS lugar, ${TRAVADA_PARA_SAIR_SQL} AS travada, ${AVARIADA_SQL} AS avariada,
            u.status AS "statusUnidade",
            (z.zone_type = 'SEPARACAO' OR u.status = 'EXPEDIDA') AS separada,
            (ai.picked_qty >= ai.expected_qty) AS coletada,
            ai.picked_by AS "coletadaPor", ai.picked_at AS "coletadaEm"
     FROM appointment_items ai
     JOIN load_appointments la ON la.id = ai.appointment_id
     JOIN inventory_units u ON u.id = ai.unit_id
     LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     LEFT JOIN warehouse_zones z ON z.id = s.zone_id
     LEFT JOIN warehouse_racks r ON r.id = s.rack_id
     WHERE la.appointment_code = $1
     ORDER BY u.lote_codigo NULLS LAST, u.lpn`,
    [codigo],
  );
  const total = etiquetas.length;
  return {
    ...cabecalho[0],
    etiquetas,
    resumo: {
      total,
      separadas: etiquetas.filter((e) => e.separada).length,
      coletadas: etiquetas.filter((e) => e.coletada).length,
    },
  };
}

export function registrarChegada(codigo, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const agenda = await agendaTravada(client, codigo);
    let resultado;
    if (agenda.status === 'AGENDADO') {
      await client.query(
        "UPDATE load_appointments SET status = 'NO_PATIO', arrived_at = NOW(), updated_at = NOW() WHERE id = $1",
        [agenda.id],
      );
      resultado = permitido(`Veículo ${agenda.placa} no terminal.`);
    } else {
      resultado = negado('STATUS_INVALIDO', null, `O veículo já está em ${agenda.status}. Não dá para registrar a chegada.`);
    }
    if (resultado.resultado === 'ALLOW') {
      await auditar(client, 'load_appointments', codigo, 'VEICULO_CHEGOU', ator, dispositivo, { placa: agenda.placa });
    }
    await guardarResultado(client, chave, 'CHEGADA', ator, dispositivo, resultado);
    return resultado;
  });
}

export function iniciarCarregamento(codigo, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const agenda = await agendaTravada(client, codigo);
    const resultado = await validarInicio(client, agenda, ator);
    if (resultado.resultado === 'ALLOW') {
      await client.query(
        `UPDATE load_appointments
         SET status = 'CARREGANDO', loading_started_at = NOW(), loading_started_by = $2, updated_at = NOW()
         WHERE id = $1`,
        [agenda.id, ator.login],
      );
    }
    if (resultado.resultado === 'ALLOW') {
      await auditar(client, 'load_appointments', codigo, 'CARREGAMENTO_INICIADO', ator, dispositivo, { total: resultado.total });
    }
    await guardarResultado(client, chave, 'INICIO_CARREGAMENTO', ator, dispositivo, resultado);
    return resultado;
  });
}

async function validarInicio(client, agenda, ator) {
  if (agenda.status === STATUS_CARREGANDO) {
    return negado('JA_INICIADO', null, `Carregamento já iniciado por ${agenda.loading_started_by}.`);
  }
  if (!['NO_PATIO', 'EM_DOCA'].includes(agenda.status)) {
    return negado('STATUS_INVALIDO', null, `O veículo está em ${agenda.status}. Só inicia quem já está no terminal ou na doca.`);
  }
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE z.zone_type = 'SEPARACAO')::int AS separadas
     FROM appointment_items ai
     JOIN inventory_units u ON u.id = ai.unit_id
     LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     LEFT JOIN warehouse_zones z ON z.id = s.zone_id
     WHERE ai.appointment_id = $1`,
    [agenda.id],
  );
  if (rows[0].total === 0) return negado('SEM_ETIQUETAS', null, 'Este agendamento não tem etiquetas.');
  return permitido(`Carregamento iniciado por ${ator.login}. Bipe as ${rows[0].total} etiquetas.`, { total: rows[0].total });
}

export function coletarEtiqueta(codigo, lpn, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const agenda = await agendaTravada(client, codigo);
    const resultado = await validarColeta(client, agenda, lpn, ator);
    if (resultado.resultado === 'ALLOW') {
      await registrarColeta(client, agenda, resultado.unidadeId, ator, resultado.concluido);
      await auditar(client, 'inventory_units', lpn, 'ETIQUETA_COLETADA', ator, dispositivo, {
        agendamento: codigo, coletado: resultado.coletado, total: resultado.total,
      });
      if (resultado.concluido) {
        await auditar(client, 'load_appointments', codigo, 'CARREGAMENTO_CONCLUIDO', ator, dispositivo, { total: resultado.total });
      }
    }
    const { unidadeId, ...publico } = resultado;
    await guardarResultado(client, chave, 'COLETA_ETIQUETA', ator, dispositivo, publico);
    return publico;
  });
}

async function validarColeta(client, agenda, lpn, ator) {
  if (!lpn) return negado('CAMPOS_VAZIOS', 'lpn', 'Bipe a etiqueta.');
  if (agenda.status !== STATUS_CARREGANDO) {
    return negado('CARREGAMENTO_NAO_INICIADO', null, `O carregamento está em ${agenda.status}. Inicie antes de coletar.`);
  }
  const unidade = await unidadePorLpn(client, lpn);
  if (!unidade) return negado('LPN_DESCONHECIDO', 'lpn', 'Etiqueta não encontrada no sistema.');

  const { rows: itens } = await client.query(
    'SELECT expected_qty, picked_qty, picked_by FROM appointment_items WHERE appointment_id = $1 AND unit_id = $2',
    [agenda.id, unidade.id],
  );
  if (itens.length === 0) {
    const { rows: [saida] } = await client.query(
      `SELECT la.plate AS placa, la.dock_code AS doca FROM appointment_items ai JOIN load_appointments la ON la.id = ai.appointment_id
       WHERE ai.unit_id = $1 AND ${AGENDA_ATIVA_SQL} ORDER BY la.scheduled_window_at LIMIT 1`, [unidade.id]);
    return { ...negado('LPN_FORA_DO_AGENDAMENTO', 'lpn', 'Esta etiqueta não pertence a este carregamento.'), saida: saida ?? null };
  }
  if (Number(itens[0].picked_qty) >= Number(itens[0].expected_qty)) {
    return negado('ETIQUETA_JA_COLETADA', 'lpn', `Esta etiqueta já foi coletada${itens[0].picked_by ? ` por ${itens[0].picked_by}` : ''}.`);
  }
  const trava = await impedimentoDeSaida(client, unidade);
  if (trava) return negado(trava.motivo, 'lpn', trava.mensagem);
  if (await unidadeEmLotePendente(client, unidade.id)) return negado('LOTE_PENDENTE', 'lpn', 'Lote pendente de regularização (carga não identificada). Não pode sair.');
  const aduana = await impedimentoAduaneiroDaEtiqueta(client, unidade.id);
  if (aduana) return negado('SEM_LIBERACAO_ADUANEIRA', 'lpn', aduana);

  const { rows } = await client.query(
    `SELECT COALESCE(SUM(expected_qty), 0) AS total, COALESCE(SUM(picked_qty), 0) AS coletado
     FROM appointment_items WHERE appointment_id = $1`,
    [agenda.id],
  );
  const total = Number(rows[0].total);
  const coletado = Number(rows[0].coletado);
  if (coletado >= total) return negado('CARREGAMENTO_COMPLETO', null, 'Todas as etiquetas deste carregamento já foram coletadas.');

  const novoColetado = coletado + 1;
  const concluido = novoColetado === total;
  return {
    ...permitido(`Etiqueta ${lpn} coletada por ${ator.login}. ${novoColetado} de ${total}.`),
    unidadeId: unidade.id,
    coletado: novoColetado,
    total,
    concluido,
  };
}

async function registrarColeta(client, agenda, unidadeId, ator, concluido) {
  await client.query(
    `UPDATE appointment_items SET picked_qty = expected_qty, picked_by = $3, picked_at = NOW()
     WHERE appointment_id = $1 AND unit_id = $2`,
    [agenda.id, unidadeId, ator.login],
  );
  await client.query(
    "UPDATE inventory_units SET status = 'CARREGADA', last_movement_at = NOW(), updated_at = NOW() WHERE id = $1",
    [unidadeId],
  );
  await client.query(
    `INSERT INTO unit_movements (unit_id, from_slot_id, to_slot_id, movement_type, actor_user)
     SELECT id, current_slot_id, current_slot_id, 'CARGA', $2 FROM inventory_units WHERE id = $1`,
    [unidadeId, ator.login],
  );
  if (concluido) {
    await client.query(
      `UPDATE load_appointments SET status = 'CONFERIDO', loading_finished_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [agenda.id],
    );
  }
}

// Lotes do agendamento: número do lote, volumes, e quantas etiquetas (e volumes) já estão na área de separação.
export async function lotesDoAgendamento(codigo) {
  const { rows: existe } = await pool.query('SELECT 1 FROM load_appointments WHERE appointment_code = $1', [codigo]);
  if (existe.length === 0) throw naoEncontrado(codigo);
  const { rows } = await pool.query(
    `SELECT COALESCE(u.lote_codigo, 'SEM LOTE') AS lote,
            COALESCE(SUM(u.volumes), 0) AS volumes,
            COUNT(*)::int AS etiquetas,
            COUNT(*) FILTER (WHERE z.zone_type = 'SEPARACAO' OR u.status = 'EXPEDIDA')::int AS "etiquetasSeparadas",
            COALESCE(SUM(u.volumes) FILTER (WHERE z.zone_type = 'SEPARACAO' OR u.status = 'EXPEDIDA'), 0) AS "volumesSeparados"
     FROM appointment_items ai
     JOIN load_appointments la ON la.id = ai.appointment_id
     JOIN inventory_units u ON u.id = ai.unit_id
     LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     LEFT JOIN warehouse_zones z ON z.id = s.zone_id
     WHERE la.appointment_code = $1
     GROUP BY COALESCE(u.lote_codigo, 'SEM LOTE')
     ORDER BY 1`,
    [codigo],
  );
  return rows.map((r) => ({
    ...r,
    volumes: Number(r.volumes),
    volumesSeparados: Number(r.volumesSeparados),
  }));
}

// Etiquetas de um lote que ainda não estão na área de separação.
export async function etiquetasPendentesDoLote(codigo, lote) {
  const semLote = lote === 'SEM LOTE';
  const { rows } = await pool.query(
    `SELECT u.lpn AS etiqueta, u.lote_codigo AS lote, u.volumes, u.embalagem,
            ${CODIGO_CURTO_SQL} AS endereco
     FROM appointment_items ai
     JOIN load_appointments la ON la.id = ai.appointment_id
     JOIN inventory_units u ON u.id = ai.unit_id
     LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     LEFT JOIN warehouse_zones z ON z.id = s.zone_id
     LEFT JOIN warehouse_racks r ON r.id = s.rack_id
     WHERE la.appointment_code = $1
       AND (CASE WHEN $3 THEN u.lote_codigo IS NULL ELSE u.lote_codigo = $2 END)
       AND (z.zone_type IS NULL OR z.zone_type <> 'SEPARACAO') AND u.status <> 'EXPEDIDA'
     ORDER BY u.lpn`,
    [codigo, lote, semLote],
  );
  return rows.map((r) => ({ ...r, volumes: r.volumes === null ? null : Number(r.volumes) }));
}

// Registro do agendamento: cada ação (chegada, início, coleta, separação, endereçamento) com data, hora e quem fez.
export async function registroDoAgendamento(codigo) {
  const { rows: existe } = await pool.query('SELECT 1 FROM load_appointments WHERE appointment_code = $1', [codigo]);
  if (existe.length === 0) throw naoEncontrado(codigo);
  const { rows } = await pool.query(
    `SELECT a.occurred_at AS quando, a.actor_user AS quem, a.action AS acao, a.entity AS entidade,
            a.entity_id AS alvo, a.device_id AS dispositivo, a.details
     FROM audit_logs a
     WHERE (a.entity = 'load_appointments' AND a.entity_id = $1)
        OR (a.entity = 'inventory_units' AND a.entity_id IN (
              SELECT u.lpn FROM appointment_items ai
              JOIN load_appointments la ON la.id = ai.appointment_id
              JOIN inventory_units u ON u.id = ai.unit_id
              WHERE la.appointment_code = $1))
     ORDER BY a.occurred_at DESC, a.id DESC
     LIMIT 300`,
    [codigo],
  );
  return rows;
}
