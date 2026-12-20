-- V008: indicadores do modo TV (spec, seção 9.5).
-- Dia de negócio em America/Sao_Paulo. Cancelados ficam fora.
-- Correção em relação à spec: o tempo médio e o total consideram só carregamentos concluídos
-- (CONFERIDO ou FINALIZADO), como pede o texto da seção 9.5.

CREATE OR REPLACE VIEW v_tv_daily_kpis AS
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
    (SELECT COALESCE(SUM(u.volume_m3), 0)
       FROM appointment_items ai
       JOIN lots l ON l.id = ai.lot_id
       JOIN inventory_units u ON u.id = ai.unit_id)                              AS volume_agendado_m3,
    (SELECT COALESCE(SUM(u.volume_m3), 0)
       FROM appointment_items ai
       JOIN lots l ON l.id = ai.lot_id
       JOIN inventory_units u ON u.id = ai.unit_id
      WHERE ai.picked_qty >= ai.expected_qty)                                    AS volume_carregado_m3,
    (SELECT AVG(EXTRACT(EPOCH FROM (loading_finished_at - loading_started_at)))
       FROM concluded)                                                           AS tempo_medio_carregamento_seg,
    (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (loading_finished_at - loading_started_at))), 0)
       FROM concluded)                                                           AS tempo_total_carregamento_seg;
