-- Indicadores do modo TV (spec, seção 9.5).
-- Os testes medem a variação em relação ao estado antes da inserção, porque o cenário de desenvolvimento já tem dados.

CREATE TEMP TABLE kpis_antes AS SELECT * FROM v_tv_daily_kpis;

-- Hoje: pendente, concluído com lote carregado e volumes, e não apareceu.
INSERT INTO load_appointments (appointment_code, plate, status, scheduled_window_at, arrived_at,
                               loading_started_at, loading_finished_at)
VALUES
    ('AGD-TST-PEND', 'TST0A01', 'AGENDADO', NOW(), NULL, NULL, NULL),
    ('AGD-TST-CONF', 'TST0C02', 'CONFERIDO', NOW(), NOW() - INTERVAL '40 minutes',
     NOW() - INTERVAL '30 minutes', NOW() - INTERVAL '10 minutes'),
    ('AGD-TST-NOSH', 'TST0N03', 'NO_SHOW', NOW(), NULL, NULL, NULL);

-- Fora do indicador: cancelado hoje e finalizado ontem.
INSERT INTO load_appointments (appointment_code, plate, status, scheduled_window_at)
VALUES
    ('AGD-TST-CANC', 'TST0X04', 'CANCELADO', NOW()),
    ('AGD-TST-ONTEM', 'TST0Y05', 'FINALIZADO', NOW() - INTERVAL '1 day');

INSERT INTO load_lots (appointment_id, lot_code, quantity, status, loaded_at)
SELECT id, 'L-TST', 1, 'CARREGADO', NOW() - INTERVAL '10 minutes'
FROM load_appointments WHERE appointment_code = 'AGD-TST-CONF';

INSERT INTO inventory_units (lpn, customs_regime, volumes)
VALUES ('LPN-TST-VOL-1', 'NACIONAL', 2);

INSERT INTO appointment_items (appointment_id, unit_id, lot_id, expected_qty, picked_qty)
SELECT la.id, u.id, l.id, 1, 1
FROM load_appointments la, inventory_units u, load_lots l
WHERE la.appointment_code = 'AGD-TST-CONF'
  AND u.lpn = 'LPN-TST-VOL-1'
  AND l.appointment_id = la.id AND l.lot_code = 'L-TST';

-- Veículos: +3 (pendente, concluído e não apareceu); cancelado e de ontem ficam de fora.
SELECT test_assert(
    (SELECT carregamentos_total FROM v_tv_daily_kpis) - (SELECT carregamentos_total FROM kpis_antes) = 3,
    'total de veículos deve somar só os agendamentos de hoje, sem cancelados');

SELECT test_assert(
    (SELECT carregamentos_concluidos FROM v_tv_daily_kpis) - (SELECT carregamentos_concluidos FROM kpis_antes) = 1,
    'concluídos devem contar CONFERIDO e FINALIZADO');

SELECT test_assert(
    (SELECT carregamentos_pendentes FROM v_tv_daily_kpis) - (SELECT carregamentos_pendentes FROM kpis_antes) = 1,
    'pendentes devem contar AGENDADO e NO_PATIO');

SELECT test_assert(
    (SELECT carregamentos_com_problema FROM v_tv_daily_kpis) - (SELECT carregamentos_com_problema FROM kpis_antes) = 1,
    'com problema deve contar NO_SHOW e RETIDO_BLOQUEIO');

-- Lotes e quantidade de volumes.
SELECT test_assert(
    (SELECT lotes_agendados FROM v_tv_daily_kpis) - (SELECT lotes_agendados FROM kpis_antes) = 1,
    'lotes agendados deve contar o lote do agendamento de hoje');

SELECT test_assert(
    (SELECT lotes_carregados FROM v_tv_daily_kpis) - (SELECT lotes_carregados FROM kpis_antes) = 1,
    'lotes carregados deve contar lotes CARREGADO');

SELECT test_assert(
    (SELECT quantidade_agendada FROM v_tv_daily_kpis) - (SELECT quantidade_agendada FROM kpis_antes) = 2.000,
    'quantidade agendada deve somar os volumes das unidades dos lotes de hoje');

SELECT test_assert(
    (SELECT quantidade_carregada FROM v_tv_daily_kpis) - (SELECT quantidade_carregada FROM kpis_antes) = 2.000,
    'quantidade carregada deve somar os volumes das unidades com quantidade bipada completa');

-- Tempo: só carregamentos concluídos. O de 20 minutos entra; o NO_SHOW e o pendente não têm horários.
SELECT test_assert(
    (SELECT tempo_total_carregamento_seg FROM v_tv_daily_kpis)
        - (SELECT tempo_total_carregamento_seg FROM kpis_antes) = 1200,
    'tempo total deve somar a janela de 20 minutos do carregamento concluído');

-- Tempo médio só considera concluídos: agendamento CARREGANDO com horários entra fora da média.
INSERT INTO load_appointments (appointment_code, plate, status, scheduled_window_at,
                               loading_started_at, loading_finished_at)
VALUES ('AGD-TST-EM-CARGA', 'TST0E06', 'CARREGANDO', NOW(), NOW() - INTERVAL '5 minutes', NOW());

SELECT test_assert(
    (SELECT tempo_total_carregamento_seg FROM v_tv_daily_kpis)
        - (SELECT tempo_total_carregamento_seg FROM kpis_antes) = 1200,
    'carregamento em andamento não entra no tempo de carregamento concluído');
