// Mapa de ocupação: uma linha por posição do layout, com a carga que está nela (spec, seções 5.11 e 9.2).
// Posição com várias etiquetas mostra a primeira, a quantidade, a soma dos volumes e, em `cargas`, cada etiqueta com o lote dela.
// Basta uma delas estar bloqueada, agendada ou em DTA para a posição aparecer assim.
import { pool } from '../db.js';
import { OCUPA_POSICAO_SQL } from '../coletor/service.js';
import { codeFromName } from '../layout/importar.js';
import { layoutAtual } from '../layout/service.js';

const OCUPACAO_SQL = `
  SELECT z.zone_code AS zona,
         st.street_code AS rua,
         r.rack_code AS rack,
         s.level_no AS nivel,
         s.position_no AS posicao,
         s.slot_code AS endereco,
         u.lpn,
         u.status,
         CASE WHEN u.alguma_dta THEN 'DTA' ELSE u.customs_regime::text END AS regime,
         u.cargas,
         u.embalagem,
         la.appointment_code AS agendamento,
         la.scheduled_window_at AS agenda_em,
         la.transportadora,
         la.veiculo,
         la.plate AS placa,
         u.lote_codigo AS lote,
         u.total_volumes AS volumes,
         COALESCE(u.etiquetas, 0) AS etiquetas,
         la.status AS status_agendamento,
         COALESCE(u.alguma_bloqueada, FALSE) AS bloqueada,
         EXISTS (SELECT 1 FROM unit_locks k WHERE k.unit_id = ANY(u.ids) AND k.is_active AND k.lock_type = 'BLOQ_AVARIA') AS avariada
  FROM warehouse_slots s
  JOIN warehouse_zones z ON z.id = s.zone_id
  LEFT JOIN warehouse_racks r ON r.id = s.rack_id
  LEFT JOIN warehouse_streets st ON st.id = r.street_id
  LEFT JOIN LATERAL (
    SELECT u.*, COUNT(*) OVER ()::int AS etiquetas, SUM(u.volumes) OVER () AS total_volumes, bool_or(u.active_locks_count > 0) OVER () AS alguma_bloqueada,
           bool_or(u.customs_regime = 'DTA') OVER () AS alguma_dta, array_agg(u.id) OVER () AS ids,
           CASE WHEN COUNT(*) OVER () > 1 THEN jsonb_agg(jsonb_build_object('lpn', u.lpn, 'lote', u.lote_codigo, 'volumes', u.volumes::float, 'regime', u.customs_regime)) OVER () END AS cargas
    FROM inventory_units u WHERE u.current_slot_id = s.id AND ${OCUPA_POSICAO_SQL} ORDER BY u.lpn LIMIT 1) u ON TRUE
  LEFT JOIN LATERAL (
    SELECT a.* FROM appointment_items ai JOIN load_appointments a ON a.id = ai.appointment_id
    WHERE ai.unit_id = ANY(u.ids) AND a.status NOT IN ('CANCELADO', 'FINALIZADO', 'NO_SHOW') ORDER BY a.scheduled_window_at DESC LIMIT 1) la ON TRUE
  WHERE s.slot_type = 'RACK' AND s.is_active
  ORDER BY z.zone_code, st.street_code, r.rack_code, s.level_no, s.position_no`;

export async function listarOcupacao() {
  const [{ rows }, layout] = await Promise.all([pool.query(OCUPACAO_SQL), layoutAtual()]);
  // Código curto só quando o nome do rack é único no armazém; senão, o endereço completo (evita código repetido).
  const ruasPorRack = new Map();
  for (const row of rows) {
    if (!ruasPorRack.has(row.rack)) ruasPorRack.set(row.rack, new Set());
    ruasPorRack.get(row.rack).add(row.rua);
  }
  const codigoCurto = (row) => (ruasPorRack.get(row.rack).size > 1
    ? row.endereco
    : `${row.rack}-${String(row.posicao).padStart(2, '0')}${String(row.nivel).padStart(2, '0')}`);
  return {
    // Nome do corredor como foi escrito no layout. O código não tem espaço nem acento.
    nomes: Object.fromEntries((layout?.ruas ?? []).map((r) => [codeFromName(r.nome), r.nome])),
    slots: rows.map((row) => ({
      zona: row.zona,
      rua: row.rua,
      rack: row.rack,
      nivel: row.nivel,
      posicao: row.posicao,
      endereco: row.endereco,
      codigoCurto: codigoCurto(row),
      lpn: row.lpn,
      status: row.status,
      regime: row.regime,
      embalagem: row.embalagem,
      agendamento: row.agendamento,
      agendaEm: row.agenda_em,
      transportadora: row.transportadora,
      veiculo: row.veiculo,
      placa: row.placa,
      lote: row.lote,
      etiquetas: row.etiquetas,
      ...(row.cargas ? { cargas: row.cargas } : {}),
      volumes: row.volumes === null ? null : Number(row.volumes),
      statusAgendamento: row.status_agendamento,
      bloqueada: row.bloqueada,
      ...(row.avariada ? { avariada: true } : {}),
    })),
  };
}
