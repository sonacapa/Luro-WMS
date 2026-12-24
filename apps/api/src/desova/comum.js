// Partes comuns da desova: validação de texto, trava da sessão e progresso de cada lote.
import { DomainError } from '../http/problem.js';

export const TOTAL_PONTOS = 7;

export function invalido(detail) {
  return new DomainError({ status: 400, code: 'DADOS_INVALIDOS', title: detail, detail });
}

export function txt(v, max = 120) {
  const t = typeof v === 'string' ? v.trim() : '';
  return t ? t.slice(0, max) : null;
}

const INICIO_JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const MAX_MINIATURA = 60 * 1024;
export const ehJpeg = (b) => Buffer.isBuffer(b) && b.subarray(0, 3).equals(INICIO_JPEG);
export const deBase64 = (v) => Buffer.from(typeof v === 'string' ? v : '', 'base64');
// Miniatura é opcional: sem ela (ou inválida), a lista usa a própria foto.
export const miniaturaValida = (b) => (ehJpeg(b) && b.length <= MAX_MINIATURA ? b : null);

export function naoEncontrada() {
  return new DomainError({ status: 404, code: 'DESOVA_NAO_ENCONTRADA', title: 'Desova não encontrada' });
}

export async function sessaoTravada(client, id) {
  const { rows } = await client.query(
    `SELECT id, container_no, seal_number, seal_customs_declared, status, seal_condition, seal_broken_at, master_bl, customs_checked_at
     FROM devanning_sessions WHERE id = $1 AND master_bl IS NOT NULL FOR UPDATE`,
    [id],
  );
  if (rows.length === 0) throw naoEncontrada();
  return rows[0];
}

// Progresso de cada lote. "contado" são os volumes já conferidos; "etiquetado" inclui as etiquetas que ainda aguardam bipagem.
export async function lotesComProgresso(executor, sessionId) {
  const { rows } = await executor.query(
    `SELECT l.id, l.lote_codigo AS lote, l.house_bl AS "houseBl", l.ce_house AS "ceHouse", l.consignee_name AS consignatario,
            l.consignee_tax_id AS cnpj, l.customs_regime AS regime, l.qty_declared::float AS declarado, l.especie, l.ncm_code AS ncm,
            l.dta_number AS dta, l.cargo_description AS mercadoria, l.shipping_marks AS marcas, l.gross_weight_kg::float AS "pesoBruto",
            l.wood_packaging AS "embalagemMadeira", l.imo_class AS imo,
            l.parent_lot_id AS "origemId", (SELECT o.house_bl FROM devanning_lots o WHERE o.id = l.parent_lot_id) AS "desconsolidadoDe",
            COALESCE((SELECT array_agg(p.kind ORDER BY p.kind) FROM devanning_requests p WHERE p.lot_id = l.id AND p.status = 'ABERTA'), '{}') AS pendencias,
            u.contado, u.etiquetado, u.etiquetas, u.conferidas, d.faltas, d.sobras, d.avarias, d.divergentes
     FROM devanning_lots l
     CROSS JOIN LATERAL (
       SELECT COALESCE(SUM(volumes) FILTER (WHERE NOT aguarda_conferencia), 0)::float AS contado,
              COALESCE(SUM(volumes), 0)::float AS etiquetado,
              COUNT(*)::int AS etiquetas, (COUNT(*) FILTER (WHERE NOT aguarda_conferencia))::int AS conferidas
       FROM inventory_units WHERE devanning_lot_id = l.id AND status <> 'CANCELADA') u
     CROSS JOIN LATERAL (
       SELECT COALESCE(SUM(qty_counted) FILTER (WHERE divergence_type = 'FALTA'), 0)::float AS faltas,
              COALESCE(SUM(qty_counted) FILTER (WHERE divergence_type = 'SOBRA'), 0)::float AS sobras,
              COALESCE(SUM(qty_counted) FILTER (WHERE divergence_type = 'AVARIA'), 0)::float AS avarias,
              COALESCE(SUM(qty_counted) FILTER (WHERE divergence_type = 'DIVERGENCIA'), 0)::float AS divergentes
       FROM devanning_scans WHERE lot_id = l.id AND NOT cancelada) d
     WHERE l.session_id = $1 AND l.deconsolidated_at IS NULL ORDER BY l.house_bl`,
    [sessionId],
  );
  return rows.map((l) => {
    const diferenca = l.contado - l.declarado;
    // Falta e sobra não se compensam: cada uma precisa ser igual à diferença contada.
    const conferido = l.faltas === Math.max(-diferenca, 0) && l.sobras === Math.max(diferenca, 0);
    return { ...l, diferenca, conferido };
  });
}
