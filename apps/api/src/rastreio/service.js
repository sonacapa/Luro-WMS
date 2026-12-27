// Trilha de uma etiqueta (LPN): auditoria, travas e movimentações em ordem de data e hora (spec, R-10 e §8.1 /audit).
import { pool } from '../db.js';
import { DomainError } from '../http/problem.js';

export async function trilhaDaEtiqueta(lpn) {
  const { rows: unidade } = await pool.query(
    `SELECT u.id, u.lpn, u.lpn_anterior, u.status, u.customs_regime AS regime, u.lote_codigo AS lote, u.active_locks_count AS travas, u.volumes::float AS volumes,
            (SELECT json_build_object('volumes', SUM(x.volumes), 'etiquetas', COUNT(*)) FROM inventory_units x WHERE x.lote_codigo = u.lote_codigo AND x.status <> 'CANCELADA') AS "totalDoLote",
            s.slot_code AS endereco
     FROM inventory_units u LEFT JOIN warehouse_slots s ON s.id = u.current_slot_id WHERE u.lpn = $1`,
    [lpn],
  );
  if (unidade.length === 0) throw new DomainError({ status: 404, code: 'LPN_DESCONHECIDO', title: 'Etiqueta não encontrada' });
  const u = unidade[0];
  const { rows: eventos } = await pool.query(
    `SELECT occurred_at AS quando, actor_user AS quem, action AS acao, details AS detalhes, 'auditoria' AS origem
     FROM audit_logs
     WHERE (entity = 'inventory_units' AND (entity_id = $1 OR entity_id = $3 OR entity_id = $4))
        OR (entity = 'unit_locks' AND details->>'unit_id' = $3)
     UNION ALL
     SELECT m.occurred_at, m.actor_user, 'MOVIMENTO_' || m.movement_type,
            jsonb_build_object('de', so.slot_code, 'para', sd.slot_code), 'movimento'
     FROM unit_movements m
     LEFT JOIN warehouse_slots so ON so.id = m.from_slot_id
     LEFT JOIN warehouse_slots sd ON sd.id = m.to_slot_id
     WHERE m.unit_id = $2
     ORDER BY quando DESC
     LIMIT 500`,
    [lpn, u.id, String(u.id), u.lpn_anterior ?? '-'],
  );
  // Origem (desova) e destino (carregamento): amarram a etiqueta do contêiner até a saída.
  const { rows: origem } = await pool.query(
    `SELECT s.container_no AS conteiner, s.master_bl AS "masterBl", l.house_bl AS "houseBl", l.ce_house AS "ceHouse",
            l.consignee_name AS consignatario, l.customs_regime AS regime, s.opened_at AS "desovaEm"
     FROM inventory_units u
     JOIN devanning_lots l ON l.id = u.devanning_lot_id
     JOIN devanning_sessions s ON s.id = l.session_id
     WHERE u.id = $1`,
    [u.id],
  );
  const { rows: carregamentos } = await pool.query(
    `SELECT la.appointment_code AS agendamento, la.plate AS placa, la.transportadora, la.status,
            ai.picked_by AS "coletadaPor", ai.picked_at AS "coletadaEm", la.loading_started_by AS "iniciadoPor"
     FROM appointment_items ai JOIN load_appointments la ON la.id = ai.appointment_id
     WHERE ai.unit_id = $1 ORDER BY la.scheduled_window_at`,
    [u.id],
  );
  const { id, ...dados } = u;
  return { ...dados, origem: origem[0] ?? null, carregamentos, eventos };
}
