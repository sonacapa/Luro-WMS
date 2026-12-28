// Separação: o conferente tira a carga da prateleira e leva para uma posição da área de separação.
// "Separada" é a localização real: a unidade está numa posição de zona do tipo SEPARACAO.
import { pool } from '../db.js';
import { inTransaction } from '../layout/service.js';
import { AGENDA_ATIVA_SQL } from './agendaAtiva.js';
import {
  CODIGO_CURTO_SQL, REGIMES_ALFANDEGADOS, auditar, guardarResultado, negado, permitido, RESULTADO_CONFIRMAR, conferirPosicao, posicaoPorCodigo, registrarPosicaoDividida,
  resultadoGuardado, unidadePorLpn, zonaAlfandegada,
} from './service.js';
import { unidadeEmLotePendente } from '../desova/pendencias.js';
import { AVARIADA_SQL, TRAVADA_PARA_SAIR_SQL, impedimentoDeSaida } from '../estoque/saidaAvariada.js';
import { impedimentoAduaneiroDaEtiqueta } from '../aduana/service.js';

export async function estaNaSeparacao(client, slotId) {
  if (!slotId) return false;
  const { rows } = await client.query(
    'SELECT z.zone_type FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id WHERE s.id = $1',
    [slotId],
  );
  return rows[0]?.zone_type === 'SEPARACAO';
}

// O que falta tirar da prateleira, na ordem de saída dos veículos. Etiqueta travada aparece marcada: ela não pode ser separada.
const LIMITE_LISTA = 1000;
const A_SEPARAR_SQL = `FROM load_appointments la
     JOIN appointment_items ai ON ai.appointment_id = la.id AND ai.picked_qty < ai.expected_qty
     JOIN inventory_units u ON u.id = ai.unit_id AND u.status IN ('DISPONIVEL', 'RESERVADA_CARGA')
     LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
     LEFT JOIN warehouse_zones z ON z.id = s.zone_id
     LEFT JOIN warehouse_racks r ON r.id = s.rack_id
     WHERE la.status IN ('AGENDADO', 'NO_PATIO', 'EM_DOCA', 'CARREGANDO') AND z.zone_type IS DISTINCT FROM 'SEPARACAO'`;

export async function quantasASeparar() {
  const { rows } = await pool.query(`SELECT COUNT(*)::int AS n ${A_SEPARAR_SQL}`);
  return rows[0].n;
}

export async function listaDeSeparacao() {
  const { rows } = await pool.query(
    `SELECT la.appointment_code AS agendamento, la.plate AS placa, la.dock_code AS doca, la.status, la.scheduled_window_at AS "agendadoPara",
            u.lpn AS etiqueta, u.lote_codigo AS lote, u.volumes::float AS volumes, u.embalagem, ${TRAVADA_PARA_SAIR_SQL} AS travada, ${AVARIADA_SQL} AS avariada, ${CODIGO_CURTO_SQL} AS endereco, s.slot_code AS lugar,
            la.transportadora, (SELECT COUNT(*) FROM appointment_items x WHERE x.appointment_id = la.id)::int AS total
     ${A_SEPARAR_SQL}
     ORDER BY la.scheduled_window_at, la.appointment_code, s.street_code NULLS LAST, s.position_no, s.slot_code, u.lpn
     LIMIT $1`,
    [LIMITE_LISTA],
  );
  // Lotes com avaria de cada carregamento, mesmo que a etiqueta avariada já esteja separada: é quando se imprime o termo.
  const { rows: avarias } = await pool.query(
    `SELECT la.appointment_code AS agendamento, u.lote_codigo AS lote, COUNT(*)::int AS etiquetas
     FROM load_appointments la JOIN appointment_items ai ON ai.appointment_id = la.id JOIN inventory_units u ON u.id = ai.unit_id
     WHERE la.appointment_code = ANY($1) AND ${AVARIADA_SQL} GROUP BY 1, 2 ORDER BY 2`, [[...new Set(rows.map((x) => x.agendamento))]]);
  return rows.map((x) => ({ ...x, lotesAvariados: avarias.filter((a) => a.agendamento === x.agendamento).map(({ lote, etiquetas }) => ({ lote, etiquetas })) }));
}

// A pessoa foi ao endereço e a carga não estava lá. Fica registrado, com o veículo que esperava a carga, e sai em Relatórios > Cargas não encontradas.
export const MOTIVOS_NAO_ACHEI = ['POSICAO_VAZIA', 'OUTRA_CARGA'];
export function registrarNaoAchei({ lpn, motivo }, ator, dispositivo) {
  return inTransaction(ator, async (client) => {
    const unidade = await unidadePorLpn(client, lpn);
    const resultado = !unidade ? negado('LPN_DESCONHECIDO', 'lpn', 'Etiqueta não encontrada no sistema.')
      : !MOTIVOS_NAO_ACHEI.includes(motivo) ? negado('MOTIVO_INVALIDO', 'motivo', 'Escolha o que aconteceu.')
        : permitido('Anotado.');
    if (resultado.resultado === 'ALLOW') {
      const { rows: [saida] } = await client.query(
        `SELECT la.appointment_code AS agendamento, la.plate AS placa FROM appointment_items ai JOIN load_appointments la ON la.id = ai.appointment_id
         WHERE ai.unit_id = $1 AND ${AGENDA_ATIVA_SQL} ORDER BY la.scheduled_window_at LIMIT 1`, [unidade.id]);
      await auditar(client, 'inventory_units', unidade.lpn, 'CARGA_NAO_ENCONTRADA', ator, dispositivo, { posicao: unidade.endereco, motivo, ...saida });
    }
    return resultado;
  });
}

async function temAgendamentoAtivo(client, unidadeId) {
  const { rowCount } = await client.query(
    `SELECT 1 FROM appointment_items ai JOIN load_appointments la ON la.id = ai.appointment_id WHERE ai.unit_id = $1 AND ${AGENDA_ATIVA_SQL}`,
    [unidadeId],
  );
  return rowCount > 0;
}

export function separarEtiqueta({ lpn, destino, confirmado }, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const resultado = await validarSeparacao(client, lpn, destino, confirmado);
    if (resultado.resultado === RESULTADO_CONFIRMAR) return resultado;
    if (resultado.resultado === 'ALLOW') {
      await client.query(
        `UPDATE inventory_units SET current_slot_id = $2, status = 'RESERVADA_CARGA', last_movement_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [resultado.unidadeId, resultado.destinoId],
      );
      await client.query(
        `INSERT INTO unit_movements (unit_id, from_slot_id, to_slot_id, movement_type, actor_user, device_id)
         VALUES ($1, $2, $3, 'TRANSFERENCIA', $4, $5)`,
        [resultado.unidadeId, resultado.origemId, resultado.destinoId, ator.login, dispositivo],
      );
    }
    if (resultado.resultado === 'ALLOW') {
      await auditar(client, 'inventory_units', lpn, 'ETIQUETA_SEPARADA', ator, dispositivo, { destino: destino });
      await registrarPosicaoDividida(client, { lpn: lpn.trim().toUpperCase(), ...resultado.divisao }, ator, dispositivo);
    }
    const { unidadeId, origemId, destinoId, divisao, ...publico } = resultado;
    await guardarResultado(client, chave, 'SEPARACAO', ator, dispositivo, publico);
    return publico;
  });
}

async function validarSeparacao(client, lpnBipado, destinoBipado, confirmado) {
  const lpn = lpnBipado.trim().toUpperCase();
  const destino = destinoBipado.trim().toUpperCase();
  if (!lpn || !destino) return negado('CAMPOS_VAZIOS', null, 'Bipe a etiqueta e a posição da área de separação.');

  const unidade = await unidadePorLpn(client, lpn);
  if (!unidade) return negado('LPN_DESCONHECIDO', 'lpn', 'Etiqueta não encontrada no sistema.');
  const trava = await impedimentoDeSaida(client, unidade);
  if (trava) return negado(trava.motivo, 'lpn', trava.mensagem);
  if (await unidadeEmLotePendente(client, unidade.id)) return negado('LOTE_PENDENTE', 'lpn', 'Lote pendente de regularização (carga não identificada). Não pode sair.');
  const aduana = await impedimentoAduaneiroDaEtiqueta(client, unidade.id);
  if (aduana) return negado('SEM_LIBERACAO_ADUANEIRA', 'lpn', aduana);
  if (!['DISPONIVEL', 'RESERVADA_CARGA'].includes(unidade.status)) {
    return negado('STATUS_INVALIDO', 'lpn', `Etiqueta com status ${unidade.status} não pode ser separada agora.`);
  }
  if (await estaNaSeparacao(client, unidade.current_slot_id)) {
    return negado('JA_SEPARADA', 'lpn', `Esta etiqueta já está na área de separação (${unidade.endereco}).`);
  }
  // Sem agendamento, a etiqueta ficaria reservada sozinha e faltaria no caminhão depois.
  if (!(await temAgendamentoAtivo(client, unidade.id))) {
    return negado('SEM_AGENDAMENTO', 'lpn', 'Esta etiqueta não está em nenhum agendamento de saída. Peça à coordenação para agendar o lote antes de separar.');
  }

  const posicao = await posicaoPorCodigo(client, destino);
  if (!posicao || !posicao.is_active) return negado('DESTINO_INVALIDO', 'destino', 'Posição de destino não existe.');
  if (!(await estaNaSeparacao(client, posicao.id))) {
    return negado('DESTINO_NAO_E_SEPARACAO', 'destino', 'O destino precisa ser uma posição da área de separação.');
  }
  if (REGIMES_ALFANDEGADOS.includes(unidade.regime) && !(await zonaAlfandegada(client, posicao.id))) {
    return negado('REGIME_EXIGE_ZONA_ALFANDEGADA', 'destino', 'Carga alfandegada só pode ficar em área alfandegada.');
  }
  const { recusa, jaTem } = await conferirPosicao(client, posicao, unidade.lote, confirmado);
  if (recusa) return recusa;

  return {
    ...permitido(`Etiqueta ${lpn} separada em ${posicao.codigo_curto}.`),
    unidadeId: unidade.id,
    origemId: unidade.current_slot_id,
    destinoId: posicao.id,
    divisao: { lote: unidade.lote, posicao, jaTem },
  };
}
