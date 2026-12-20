-- V016: a operação é por quantidade, sem metro cúbico (ADR 0001).
-- Remove volume_m3 das unidades e recria os indicadores do TV usando a quantidade de volumes.
DROP VIEW IF EXISTS v_tv_daily_kpis;

ALTER TABLE inventory_units DROP COLUMN IF EXISTS volume_m3;

CREATE VIEW v_tv_daily_kpis AS
WITH day AS (
    SELECT (NOW() AT TIME ZONE 'America/Sao_Paulo')::date AS d
),
appts AS (
    SELECT la.*
    FROM load_appointments la
    CROSS JOIN day
    WHERE (la.scheduled_window_at AT TIME ZONE 'America/Sao_Paulo')::date = day.d
      AND la.status <> 'CANCELADO'
),
lots AS (
    SELECT l.*
    FROM load_lots l
    JOIN appts a ON a.id = l.appointment_id
    WHERE l.status <> 'CANCELADO'
),
concluded AS (
    SELECT * FROM appts
    WHERE status IN ('CONFERIDO', 'FINALIZADO')
      AND loading_started_at IS NOT NULL
      AND loading_finished_at IS NOT NULL
)
SELECT
    (SELECT d FROM day)                                                          AS business_date,
    (SELECT COUNT(*) FROM appts)                                                 AS carregamentos_total,
    (SELECT COUNT(*) FROM appts WHERE status IN ('CONFERIDO','FINALIZADO'))      AS carregamentos_concluidos,
    (SELECT COUNT(*) FROM appts WHERE status IN ('EM_DOCA','CARREGANDO'))        AS carregamentos_em_andamento,
    (SELECT COUNT(*) FROM appts WHERE status IN ('AGENDADO','NO_PATIO'))         AS carregamentos_pendentes,
    (SELECT COUNT(*) FROM appts WHERE status IN ('NO_SHOW','RETIDO_BLOQUEIO'))   AS carregamentos_com_problema,
    (SELECT COUNT(*) FROM lots)                                                  AS lotes_agendados,
    (SELECT COUNT(*) FROM lots WHERE status = 'CARREGADO')                       AS lotes_carregados,
    (SELECT COALESCE(SUM(u.volumes), 0)
       FROM appointment_items ai
       JOIN lots l ON l.id = ai.lot_id
       JOIN inventory_units u ON u.id = ai.unit_id)                              AS quantidade_agendada,
    (SELECT COALESCE(SUM(u.volumes), 0)
       FROM appointment_items ai
       JOIN lots l ON l.id = ai.lot_id
       JOIN inventory_units u ON u.id = ai.unit_id
      WHERE ai.picked_qty >= ai.expected_qty)                                    AS quantidade_carregada,
    (SELECT AVG(EXTRACT(EPOCH FROM (loading_finished_at - loading_started_at)))
       FROM concluded)                                                           AS tempo_medio_carregamento_seg,
    (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (loading_finished_at - loading_started_at))), 0)
       FROM concluded)                                                           AS tempo_total_carregamento_seg;
