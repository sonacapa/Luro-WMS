// Mapa de ocupação: uma linha por posição do layout, com a carga que está nela (spec, seções 5.11 e 9.2).
import { pool } from '../db.js';

const OCUPACAO_SQL = `
  SELECT z.zone_code AS zona,
         st.street_code AS rua,
         r.rack_code AS rack,
         s.level_no AS nivel,
         s.position_no AS posicao,
         s.slot_code AS endereco,
         u.lpn,
         u.status,
         u.customs_regime AS regime,
         u.embalagem,
         la.appointment_code AS agendamento,
         la.scheduled_window_at AS agenda_em,
         la.transportadora,
         la.veiculo,
         la.plate AS placa,
         u.lote_codigo AS lote,
         u.volumes,
         la.status AS status_agendamento,
         EXISTS (SELECT 1 FROM unit_locks l WHERE l.unit_id = u.id AND l.is_active) AS bloqueada
  FROM warehouse_slots s
  JOIN warehouse_zones z ON z.id = s.zone_id
  LEFT JOIN warehouse_racks r ON r.id = s.rack_id
  LEFT JOIN warehouse_streets st ON st.id = r.street_id
  LEFT JOIN inventory_units u ON u.current_slot_id = s.id
  LEFT JOIN appointment_items ai ON ai.unit_id = u.id
  LEFT JOIN load_appointments la ON la.id = ai.appointment_id AND la.status NOT IN ('CANCELADO', 'FINALIZADO')
  WHERE s.slot_type = 'RACK' AND s.is_active
  ORDER BY z.zone_code, st.street_code, r.rack_code, s.level_no, s.position_no`;

export async function listarOcupacao() {
  const { rows } = await pool.query(OCUPACAO_SQL);
  return {
    slots: rows.map((row) => ({
      zona: row.zona,
      rua: row.rua,
      rack: row.rack,
      nivel: row.nivel,
      posicao: row.posicao,
      endereco: row.endereco,
      codigoCurto: `${row.rack}-${String(row.posicao).padStart(2, '0')}${String(row.nivel).padStart(2, '0')}`,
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
      volumes: row.volumes === null ? null : Number(row.volumes),
      statusAgendamento: row.status_agendamento,
      bloqueada: row.bloqueada,
    })),
  };
}
