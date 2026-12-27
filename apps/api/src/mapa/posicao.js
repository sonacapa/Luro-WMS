// Tudo o que se quer saber ao tocar numa posição do mapa: a carga, a situação aduaneira, as travas, as avarias e onde está o resto do lote.
import { pool } from '../db.js';
import { OCUPA_POSICAO_SQL } from '../coletor/service.js';
import { situacoesDosLotes } from '../aduana/service.js';
import { avariasDaEtiqueta } from '../estoque/avaria.js';
import { DomainError } from '../http/problem.js';

export async function cargasDaPosicao(endereco) {
  const { rows: [posicao] } = await pool.query('SELECT id FROM warehouse_slots WHERE slot_code = $1 AND is_active', [endereco]);
  if (!posicao) throw new DomainError({ status: 404, code: 'POSICAO_NAO_ENCONTRADA', title: 'Posição não encontrada' });
  const { rows: cargas } = await pool.query(
    `SELECT u.lpn, u.lote_codigo AS lote, u.volumes::float AS volumes, u.embalagem, u.net_weight_kg::float AS peso, u.ncm_code AS ncm, u.customs_regime AS regime,
            COALESCE(l.house_bl, u.bl_number) AS "houseBl", l.consignee_name AS consignatario, l.cargo_description AS mercadoria, l.shipping_marks AS marcas, s.container_no AS conteiner,
            COALESCE((SELECT json_agg(json_build_object('tipo', k.lock_type, 'motivo', k.reason) ORDER BY k.applied_at) FROM unit_locks k WHERE k.unit_id = u.id AND k.is_active), '[]') AS travas
     FROM inventory_units u LEFT JOIN devanning_lots l ON l.id = u.devanning_lot_id LEFT JOIN devanning_sessions s ON s.id = l.session_id
     WHERE u.current_slot_id = $1 AND ${OCUPA_POSICAO_SQL} ORDER BY u.lpn`, [posicao.id]);
  const lotes = [...new Set(cargas.map((c) => c.lote).filter(Boolean))];
  const [avarias, situacoes, partes] = await Promise.all([
    Promise.all(cargas.map((c) => avariasDaEtiqueta(c.lpn))),
    situacoesDosLotes(lotes),
    // Uma linha por lugar. Sem posição, o status diz onde a parte está: na desova, no veículo ou já fora.
    pool.query(
      `SELECT u.lote_codigo AS lote, CASE WHEN ${OCUPA_POSICAO_SQL} THEN s.slot_code END AS endereco, COUNT(*)::int AS etiquetas, SUM(u.volumes)::float AS volumes,
              CASE WHEN u.status IN ('CARREGADA', 'EXPEDIDA') THEN u.status::text WHEN s.id IS NOT NULL THEN 'GUARDADA' WHEN u.status IN ('DESOVA_PENDENTE', 'EM_DESOVA') THEN 'NA_DESOVA' ELSE 'SEM_POSICAO' END AS onde
       FROM inventory_units u LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id
       WHERE u.lote_codigo = ANY($1) AND u.status <> 'CANCELADA' GROUP BY 1, 2, 5 ORDER BY 1, 2 NULLS LAST, 5`, [lotes]),
  ]);
  return {
    endereco,
    cargas: cargas.map((c, i) => ({ ...c, avarias: avarias[i] })),
    lotes: lotes.map((lote) => {
      const s = situacoes.find((x) => x.lote === lote);
      return { lote, situacao: s ? { vale: s.vale, travadas: s.travadas, etiquetas: s.etiquetas, situacao: s.situacao, documento: s.documento, numero: s.numero, prazo: s.prazo } : null,
        partes: partes.rows.filter((p) => p.lote === lote).map(({ lote: _, ...p }) => ({ ...p, aqui: p.endereco === endereco })) };
    }),
  };
}
