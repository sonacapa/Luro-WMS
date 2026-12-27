// Números do dia na tela inicial: ocupação, carregamentos, desovas e o que pede atenção.
// "Atenção" segue a mesma regra do Modo TV (apps/map-dashboard/src/tv/painel.js): problema, ou 20 minutos depois do horário sem começar.
import { OCUPA_POSICAO_SQL } from '../coletor/service.js';
import { pool } from '../db.js';
import { TOLERANCIA_MIN } from '../agendamentos/atraso.js';

const TOLERANCIA_SQL = `INTERVAL '${TOLERANCIA_MIN} minutes'`;

export async function resumoDoInicio() {
  const { rows } = await pool.query(
    `WITH hoje AS (
       SELECT status, status IN ('NO_SHOW', 'RETIDO_BLOQUEIO')
              OR (status IN ('AGENDADO', 'NO_PATIO', 'EM_DOCA') AND loading_started_at IS NULL AND scheduled_window_at <= NOW() - ${TOLERANCIA_SQL}) AS atencao
       FROM load_appointments
       WHERE status <> 'CANCELADO'
         AND (scheduled_window_at AT TIME ZONE 'America/Sao_Paulo')::date = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
     ), abertas AS (
       SELECT status, status = 'DIVERGENCIA' OR (status = 'ABERTA' AND scheduled_at <= NOW() - ${TOLERANCIA_SQL}) AS atencao
       FROM devanning_sessions
       WHERE master_bl IS NOT NULL AND master_bl NOT LIKE 'MBL-EX-%' AND status IN ('ABERTA', 'EM_ANDAMENTO', 'DIVERGENCIA')
     )
     SELECT (SELECT COUNT(*) FROM warehouse_slots WHERE slot_type = 'RACK' AND is_active)::int AS posicoes,
            (SELECT COUNT(DISTINCT s.id) FROM warehouse_slots s JOIN inventory_units u ON u.current_slot_id = s.id AND ${OCUPA_POSICAO_SQL} WHERE s.slot_type = 'RACK' AND s.is_active)::int AS ocupadas,
            (SELECT COUNT(*) FROM hoje)::int AS carregamentos,
            (SELECT COUNT(*) FROM hoje WHERE status IN ('CONFERIDO', 'FINALIZADO'))::int AS "carregamentosConcluidos",
            (SELECT COUNT(*) FROM hoje WHERE atencao)::int AS "carregamentosAtencao",
            (SELECT COUNT(*) FROM abertas)::int AS desovas,
            (SELECT COUNT(*) FROM abertas WHERE status = 'EM_ANDAMENTO')::int AS "desovasEmAndamento",
            (SELECT COUNT(*) FROM abertas WHERE atencao)::int AS "desovasAtencao"`,
  );
  return rows[0];
}
