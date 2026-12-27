// Reimpressão de etiqueta perdida ou danificada. O código não muda; quem reimprimiu, quando e por quê fica na trilha da etiqueta.
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';
import { inTransaction } from '../layout/service.js';

export const MOTIVOS = ['PERDIDA', 'DANIFICADA', 'FALHA_IMPRESSAO', 'OUTRO'];
const MAX_LOTES = 20;
const MAX_ETIQUETAS = 2000;
// O que já saiu ou foi cancelado não volta a ter etiqueta.
const NO_TERMINAL_SQL = "u.status NOT IN ('EXPEDIDA', 'CANCELADA')";
const VIAS_SQL = "(SELECT COUNT(*) FROM audit_logs a WHERE a.entity = 'inventory_units' AND a.entity_id = u.lpn AND a.action = 'ETIQUETA_REIMPRESSA')::int + 1";
const invalido = (detail) => new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: 'Dados inválidos', detail });

const lerEtiquetas = (client, onde, valor) => client.query(
  `SELECT u.lpn AS etiqueta, u.lote_codigo AS lote, u.volumes::float AS volumes, u.status, COALESCE(u.aguarda_conferencia, FALSE) AS "aguardaConferencia",
          u.customs_regime AS regime, u.created_at AS "geradaEm", s.slot_code AS endereco, COALESCE(l.house_bl, u.bl_number, d.master_bl) AS "houseBl",
          l.consignee_name AS consignatario, d.container_no AS conteiner, ${VIAS_SQL} AS vias
   FROM inventory_units u LEFT JOIN devanning_lots l ON l.id = u.devanning_lot_id LEFT JOIN devanning_sessions d ON d.id = u.devanning_session_id
   LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
   WHERE ${NO_TERMINAL_SQL} AND ${onde} ORDER BY u.lpn LIMIT ${MAX_ETIQUETAS}`, [valor]).then((r) => r.rows);

// Acha o lote pelo próprio número, por uma etiqueta dele, pelo BL ou pelo contêiner.
export async function buscarLotes(termo) {
  const busca = String(termo ?? '').trim().slice(0, 40);
  if (busca.length < 3) throw invalido('Digite pelo menos 3 caracteres.');
  const { rows } = await pool.query(
    `SELECT u.lote_codigo AS lote, COUNT(*)::int AS etiquetas, MIN(l.consignee_name) AS consignatario, MIN(d.container_no) AS conteiner, MIN(l.house_bl) AS "houseBl"
     FROM inventory_units u LEFT JOIN devanning_lots l ON l.id = u.devanning_lot_id LEFT JOIN devanning_sessions d ON d.id = u.devanning_session_id
     WHERE ${NO_TERMINAL_SQL} AND u.lote_codigo IS NOT NULL AND u.lote_codigo IN (
       SELECT x.lote_codigo FROM inventory_units x LEFT JOIN devanning_lots xl ON xl.id = x.devanning_lot_id LEFT JOIN devanning_sessions xd ON xd.id = x.devanning_session_id
       WHERE x.lpn = UPPER($1) OR x.lote_codigo ILIKE $2 OR xl.house_bl ILIKE $2 OR xd.master_bl ILIKE $2 OR xd.container_no ILIKE $2)
     GROUP BY u.lote_codigo ORDER BY (UPPER(u.lote_codigo) = UPPER($1)) DESC, u.lote_codigo LIMIT ${MAX_LOTES + 1}`,
    [busca, `${busca.replace(/[\\%_]/g, '\\$&')}%`]);
  return { lotes: rows.slice(0, MAX_LOTES), temMais: rows.length > MAX_LOTES };
}

export const etiquetasDoLote = (lote) => lerEtiquetas(pool, 'u.lote_codigo = $1', lote);

export function reimprimir({ etiquetas, motivo, observacao }, ator) {
  const codigos = [...new Set((Array.isArray(etiquetas) ? etiquetas : []).filter((e) => typeof e === 'string').map((e) => e.trim().toUpperCase()).filter(Boolean))];
  if (codigos.length === 0) throw invalido('Escolha pelo menos uma etiqueta.');
  if (codigos.length > MAX_ETIQUETAS) throw invalido(`Reimprima até ${MAX_ETIQUETAS} etiquetas por vez.`);
  if (!MOTIVOS.includes(motivo)) throw invalido('Informe o motivo da reimpressão.');
  const nota = typeof observacao === 'string' ? observacao.trim().slice(0, 200) || null : null;
  if (motivo === 'OUTRO' && !nota) throw invalido('Escreva o motivo da reimpressão.');
  return inTransaction(ator, async (client) => {
    const achadas = await lerEtiquetas(client, 'u.lpn = ANY($1)', codigos);
    if (achadas.length !== codigos.length) {
      const faltam = codigos.filter((c) => !achadas.some((a) => a.etiqueta === c));
      throw new DomainError({ status: 409, code: 'ETIQUETA_INDISPONIVEL', title: `${faltam.length === 1 ? `A etiqueta ${faltam[0]} não está` : `${faltam.length} etiquetas não estão`} mais no terminal. Atualize a lista e tente de novo.` });
    }
    await client.query(
      `INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, details)
       SELECT 'inventory_units', e.lpn, 'ETIQUETA_REIMPRESSA', $3, $4, jsonb_strip_nulls(jsonb_build_object('via', e.via, 'motivo', $5::text, 'observacao', $6::text, 'juntas', $7::int))
       FROM unnest($1::text[], $2::int[]) AS e(lpn, via)`,
      [achadas.map((a) => a.etiqueta), achadas.map((a) => a.vias + 1), ator.login, ator.name, motivo, nota, achadas.length]);
    return { etiquetas: achadas.map((a) => ({ ...a, vias: a.vias + 1, via: a.vias + 1 })) };
  });
}
