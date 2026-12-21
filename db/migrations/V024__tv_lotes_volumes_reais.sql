-- V024: indicadores do TV com os dados reais do fluxo por etiqueta.
-- Lotes e volumes vêm das etiquetas do agendamento (lote_codigo e volumes), não da tabela load_lots.
-- Novo: tempo dos carregamentos em andamento (desde o início até agora).
CREATE OR REPLACE VIEW v_tv_daily_kpis AS
WITH day AS (
    SELECT (NOW() AT TIME ZONE 'America/Sao_Paulo')::date AS d
),
appts AS (
    SELECT la.* FROM load_appointments la CROSS JOIN day
    WHERE (la.scheduled_window_at AT TIME ZONE 'America/Sao_Paulo')::date = day.d
      AND la.status <> 'CANCELADO'
),
itens AS (
    SELECT ai.appointment_id, u.lote_codigo, COALESCE(u.volumes, 0) AS volumes,
           (ai.picked_qty >= ai.expected_qty) AS coletado
    FROM appointment_items ai
    JOIN appts a ON a.id = ai.appointment_id
    JOIN inventory_units u ON u.id = ai.unit_id
),
lotes AS (
    SELECT appointment_id, COALESCE(lote_codigo, 'SEM LOTE') AS lote, BOOL_AND(coletado) AS carregado
    FROM itens GROUP BY appointment_id, COALESCE(lote_codigo, 'SEM LOTE')
),
concluded AS (
    SELECT * FROM appts
    WHERE status IN ('CONFERIDO', 'FINALIZADO')
      AND loading_started_at IS NOT NULL AND loading_finished_at IS NOT NULL
)
SELECT
    (SELECT d FROM day)                                                          AS business_date,
    (SELECT COUNT(*) FROM appts)                                                 AS carregamentos_total,
    (SELECT COUNT(*) FROM appts WHERE status IN ('CONFERIDO','FINALIZADO'))      AS carregamentos_concluidos,
    (SELECT COUNT(*) FROM appts WHERE status IN ('EM_DOCA','CARREGANDO'))        AS carregamentos_em_andamento,
    (SELECT COUNT(*) FROM appts WHERE status IN ('AGENDADO','NO_PATIO'))         AS carregamentos_pendentes,
    (SELECT COUNT(*) FROM appts WHERE status IN ('NO_SHOW','RETIDO_BLOQUEIO'))   AS carregamentos_com_problema,
    (SELECT COUNT(*) FROM lotes)                                                 AS lotes_agendados,
    (SELECT COUNT(*) FROM lotes WHERE carregado)                                 AS lotes_carregados,
    (SELECT COALESCE(SUM(volumes), 0) FROM itens)                                AS quantidade_agendada,
    (SELECT COALESCE(SUM(volumes), 0) FROM itens WHERE coletado)                 AS quantidade_carregada,
    (SELECT AVG(EXTRACT(EPOCH FROM (loading_finished_at - loading_started_at))) FROM concluded) AS tempo_medio_carregamento_seg,
    (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (loading_finished_at - loading_started_at))), 0) FROM concluded) AS tempo_total_carregamento_seg,
    (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (NOW() - loading_started_at))), 0)
       FROM appts WHERE status = 'CARREGANDO' AND loading_started_at IS NOT NULL) AS tempo_em_andamento_seg;

ALTER VIEW v_tv_daily_kpis SET (security_invoker = true);
