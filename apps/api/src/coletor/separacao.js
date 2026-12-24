// Separação: o conferente tira a carga da prateleira e leva para uma posição da área de separação.
// "Separada" é a localização real: a unidade está numa posição de zona do tipo SEPARACAO.
import { inTransaction } from '../layout/service.js';
import {
  REGIMES_ALFANDEGADOS, auditar, guardarResultado, negado, permitido, posicaoOcupada, posicaoPorCodigo,
  resultadoGuardado, unidadePorLpn, zonaAlfandegada,
} from './service.js';
import { unidadeEmLotePendente } from '../desova/pendencias.js';

export async function estaNaSeparacao(client, slotId) {
  if (!slotId) return false;
  const { rows } = await client.query(
    'SELECT z.zone_type FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id WHERE s.id = $1',
    [slotId],
  );
  return rows[0]?.zone_type === 'SEPARACAO';
}

export function separarEtiqueta({ lpn, destino }, ator, chave, dispositivo) {
  return inTransaction(ator, async (client) => {
    const guardado = await resultadoGuardado(client, chave);
    if (guardado) return guardado;
    const resultado = await validarSeparacao(client, lpn, destino);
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
    }
    const { unidadeId, origemId, destinoId, ...publico } = resultado;
    await guardarResultado(client, chave, 'SEPARACAO', ator, dispositivo, publico);
    return publico;
  });
}

async function validarSeparacao(client, lpnBipado, destinoBipado) {
  const lpn = lpnBipado.trim().toUpperCase();
  const destino = destinoBipado.trim().toUpperCase();
  if (!lpn || !destino) return negado('CAMPOS_VAZIOS', null, 'Bipe a etiqueta e a posição da área de separação.');

  const unidade = await unidadePorLpn(client, lpn);
  if (!unidade) return negado('LPN_DESCONHECIDO', 'lpn', 'Etiqueta não encontrada no sistema.');
  if (Number(unidade.active_locks_count) > 0) return negado('UNIDADE_BLOQUEADA', 'lpn', 'Etiqueta bloqueada. Não pode ser separada.');
  if (await unidadeEmLotePendente(client, unidade.id)) return negado('LOTE_PENDENTE', 'lpn', 'Lote pendente de regularização (carga não identificada). Não pode sair.');
  if (!['DISPONIVEL', 'RESERVADA_CARGA'].includes(unidade.status)) {
    return negado('STATUS_INVALIDO', 'lpn', `Etiqueta com status ${unidade.status} não pode ser separada agora.`);
  }
  if (await estaNaSeparacao(client, unidade.current_slot_id)) {
    return negado('JA_SEPARADA', 'lpn', `Esta etiqueta já está na área de separação (${unidade.endereco}).`);
  }

  const posicao = await posicaoPorCodigo(client, destino);
  if (!posicao || !posicao.is_active) return negado('DESTINO_INVALIDO', 'destino', 'Posição de destino não existe.');
  if (!(await estaNaSeparacao(client, posicao.id))) {
    return negado('DESTINO_NAO_E_SEPARACAO', 'destino', 'O destino precisa ser uma posição da área de separação.');
  }
  if (await posicaoOcupada(client, posicao.id, unidade.lote)) return negado('DESTINO_OCUPADO', 'destino', 'Esta posição já tem carga de outro lote.');
  if (REGIMES_ALFANDEGADOS.includes(unidade.regime) && !(await zonaAlfandegada(client, posicao.id))) {
    return negado('REGIME_EXIGE_ZONA_ALFANDEGADA', 'destino', 'Carga alfandegada só pode ficar em área alfandegada.');
  }

  return {
    ...permitido(`Etiqueta ${lpn} separada em ${posicao.codigo_curto}.`),
    unidadeId: unidade.id,
    origemId: unidade.current_slot_id,
    destinoId: posicao.id,
  };
}
