// Lote pendente: o conferente não identificou a carga e pediu o despachante ou o packing list/BL.
// Regularizar pode levar dias. Até lá o lote pode ser armazenado, mas não pode ser agendado, separado nem carregado.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';
import { auditar } from '../coletor/service.js';
import { invalido, txt } from './comum.js';

export const TIPOS_PEDIDO = ['DESPACHANTE', 'PACKING_LIST_BL'];

// Repetir o mesmo pedido para o mesmo lote não cria outro.
export async function abrirPedido(client, s, { loteId, unidadeId, tipo, observacao }, ator, dispositivo) {
  const { rowCount } = await client.query(
    `INSERT INTO devanning_requests (session_id, lot_id, unit_id, kind, notes, requested_by) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (lot_id, kind) WHERE status = 'ABERTA' DO NOTHING`,
    [s.id, loteId, unidadeId, tipo, observacao, ator.login],
  );
  if (rowCount > 0) await auditar(client, 'devanning_sessions', s.container_no, 'LOTE_PENDENTE', ator, dispositivo, { loteId, tipo, observacao });
}

export async function lotePendente(executor, loteCodigo) {
  const { rowCount } = await executor.query(
    `SELECT 1 FROM devanning_requests p JOIN devanning_lots l ON l.id = p.lot_id WHERE l.lote_codigo = $1 AND p.status = 'ABERTA' LIMIT 1`, [loteCodigo]);
  return rowCount > 0;
}

export async function unidadeEmLotePendente(executor, unidadeId) {
  const { rowCount } = await executor.query(
    `SELECT 1 FROM devanning_requests p JOIN inventory_units u ON u.devanning_lot_id = p.lot_id WHERE u.id = $1 AND p.status = 'ABERTA' LIMIT 1`, [unidadeId]);
  return rowCount > 0;
}

// Pedidos em aberto, do mais antigo para o mais novo, inclusive de contêiner já fechado.
export async function listarPendencias() {
  const { rows } = await pool.query(
    `SELECT p.id, p.kind AS tipo, p.notes AS observacao, p.requested_by AS "pedidoPor", p.requested_at AS "pedidoEm",
            s.id AS "desovaId", s.container_no AS conteiner, l.lote_codigo AS lote, l.house_bl AS "houseBl", l.consignee_name AS consignatario, u.lpn AS etiqueta,
            COALESCE((SELECT json_agg(json_build_object('id', f.id, 'tiradaPor', f.taken_by, 'tiradaEm', f.taken_at) ORDER BY f.taken_at) FROM devanning_photos f
                      WHERE f.session_id = p.session_id AND f.kind = 'IDENTIFICACAO' AND NOT f.cancelada AND (f.unit_id = p.unit_id OR f.lot_id = p.lot_id)), '[]') AS fotos
     FROM devanning_requests p JOIN devanning_sessions s ON s.id = p.session_id JOIN devanning_lots l ON l.id = p.lot_id JOIN inventory_units u ON u.id = p.unit_id
     WHERE p.status = 'ABERTA' ORDER BY p.requested_at LIMIT 500`,
  );
  return rows;
}

export function regularizarPendencia(id, { resposta }, ator) {
  const texto = txt(resposta, 1000);
  if (!texto) throw invalido('Informe como o lote foi regularizado (documento recebido ou quem identificou).');
  return inTransaction(ator, async (client) => {
    const { rows } = await client.query(
      `UPDATE devanning_requests p SET status = 'RESOLVIDA', answer = $2, answered_by = $3, answered_at = NOW()
       FROM devanning_lots l, devanning_sessions s
       WHERE p.id = $1 AND p.status = 'ABERTA' AND l.id = p.lot_id AND s.id = p.session_id
       RETURNING p.kind AS tipo, l.id AS "loteId", l.lote_codigo AS lote, s.container_no AS conteiner`,
      [id, texto, ator.login],
    );
    if (rows.length === 0) throw new DomainError({ status: 409, code: 'PENDENCIA_ENCERRADA', title: 'Pendência não encontrada ou já regularizada' });
    const { conteiner, lote, tipo } = rows[0];
    await auditar(client, 'devanning_sessions', conteiner, 'LOTE_REGULARIZADO', ator, null, { lote, tipo, resposta: texto });
    const aindaPendente = await lotePendente(client, lote);
    return { lote, aindaPendente, mensagem: aindaPendente ? `Pedido encerrado. O lote ${lote} ainda tem outro pedido em aberto.` : `Lote ${lote} regularizado e liberado para saída.` };
  });
}
