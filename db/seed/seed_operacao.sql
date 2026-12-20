-- Cenário operacional de desenvolvimento: estoque, desova, agendamentos e lotes.
-- Dados fictícios. Horários relativos a NOW(), para os indicadores do dia (seção 9.5) terem sempre dados.
-- Executado por infra/db/seed.mjs somente quando o cenário ainda não existe.

-- ---------------------------------------------------------------------------
-- Layout: ruas e racks adicionais (ALF_A alfandegado, NAO_ALF não alfandegado)
-- ---------------------------------------------------------------------------
INSERT INTO warehouse_streets (zone_id, street_code)
SELECT z.id, s.street_code
FROM (VALUES ('ALF_A', 'RUA2'), ('NAO_ALF', 'RUA3')) AS s(zone_code, street_code)
JOIN warehouse_zones z ON z.zone_code = s.zone_code
ON CONFLICT (zone_id, street_code) DO NOTHING;

-- Posições no mapa (m) sem sobreposição: o rack R01 da RUA1 fica em (0,0) no seed_dev.
INSERT INTO warehouse_racks (street_id, rack_code, levels_count, positions_per_level,
                             pos_x, pos_y, width_m, depth_m, height_m, capacity_kg_pos)
SELECT st.id, r.rack_code, 2, 3, r.pos_x, r.pos_y, 6.00, 1.20, 4.00, 800
FROM (VALUES ('ALF_A', 'RUA1', 'R02',  0,  3),
             ('ALF_A', 'RUA2', 'R01',  0,  6),
             ('ALF_A', 'RUA2', 'R02',  0,  9),
             ('NAO_ALF', 'RUA3', 'R01', 20, 0))
     AS r(zone_code, street_code, rack_code, pos_x, pos_y)
JOIN warehouse_zones z ON z.zone_code = r.zone_code
JOIN warehouse_streets st ON st.zone_id = z.id AND st.street_code = r.street_code
ON CONFLICT (street_id, rack_code) DO NOTHING;

-- Posições de todos os racks que ainda não têm posição (o R01 da RUA1 já vem do seed_dev).
INSERT INTO warehouse_slots (slot_code, zone_code, street_code, zone_id, rack_id, slot_type,
                             level_no, position_no, capacity_kg)
SELECT
    format('%s-%s-N%s-P%s', st.street_code, r.rack_code, lpad(l::text, 2, '0'), lpad(p::text, 2, '0')),
    z.zone_code, st.street_code, z.id, r.id, 'RACK', l, p, 800
FROM warehouse_racks r
JOIN warehouse_streets st ON st.id = r.street_id
JOIN warehouse_zones z ON z.id = st.zone_id
CROSS JOIN generate_series(1, r.levels_count) AS l
CROSS JOIN generate_series(1, r.positions_per_level) AS p
WHERE NOT EXISTS (SELECT 1 FROM warehouse_slots ws WHERE ws.rack_id = r.id)
ON CONFLICT (slot_code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Desova: uma sessão DTA concluída, uma em andamento (com divergências) e uma aberta
-- ---------------------------------------------------------------------------
INSERT INTO devanning_sessions (client_id, container_no, seal_number, customs_regime, dta_number,
                                dta_expires_at, dta_status, status, opened_by, opened_at, closed_at)
SELECT c.id, v.container_no, v.seal_number, v.regime::customs_regime, v.dta_number,
       v.dta_expires_at::date, v.dta_status, v.status::devanning_status, v.opened_by,
       NOW() - v.opened_ago::interval,
       CASE WHEN v.closed_ago IS NULL THEN NULL ELSE NOW() - v.closed_ago::interval END
FROM clients c
CROSS JOIN (VALUES
    ('CONT-OPS-0001', 'LACRE-OPS-0001', 'DTA',     'DTA-26/0048192-1', '2027-03-31', 'PENDENTE',
     'CONCLUIDA',    'gestor.dev',   '6 hours',   '5 hours'),
    ('CONT-OPS-0002', 'LACRE-OPS-0002', 'NACIONAL', NULL,              NULL,         'PENDENTE',
     'EM_ANDAMENTO', 'operador.dev', '50 minutes', NULL),
    ('CONT-OPS-0003', NULL,             'NACIONAL', NULL,              NULL,         'PENDENTE',
     'ABERTA',       'operador.dev', '5 minutes',  NULL)
) AS v(container_no, seal_number, regime, dta_number, dta_expires_at, dta_status, status,
       opened_by, opened_ago, closed_ago)
WHERE c.client_code = 'CLI-DEV'
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Unidades (LPN). Status, endereço e sessão de desova conforme o cenário.
-- Regra R-01: DTA só em zona alfandegada (o trigger recusa o contrário).
-- ---------------------------------------------------------------------------
INSERT INTO inventory_units (lpn, client_id, customs_regime, dta_number, devanning_session_id,
                             current_slot_id, status, net_weight_kg, ncm_code,
                             bl_number, uom)
SELECT v.lpn, c.id, v.regime::customs_regime, v.dta_number, ds.id, s.id, v.status::unit_status,
       v.net_weight_kg, v.ncm_code, v.bl_number, 'UN'
FROM clients c
CROSS JOIN (VALUES
    -- Alfandegado (DTA) em RUA2-R01: disponível
    ('LPN-OPS-0001', 'DTA',      'DISPONIVEL',       'RUA2-R01-N01-P01', 'CONT-OPS-0001', 'DTA-26/0048192-1', 310.000::numeric, '6109.10.00', 'BL-OPS-1001'),
    ('LPN-OPS-0002', 'DTA',      'DISPONIVEL',       'RUA2-R01-N01-P02', 'CONT-OPS-0001', 'DTA-26/0048192-1', 310.000, '6109.10.00', 'BL-OPS-1001'),
    ('LPN-OPS-0003', 'DTA',      'DISPONIVEL',       'RUA2-R01-N01-P03', 'CONT-OPS-0001', 'DTA-26/0048192-1', 310.000, '6109.10.00', 'BL-OPS-1001'),
    ('LPN-OPS-0004', 'DTA',      'DISPONIVEL',       'RUA2-R01-N02-P01', 'CONT-OPS-0001', 'DTA-26/0048192-1', 310.000, '6109.10.00', 'BL-OPS-1001'),
    ('LPN-OPS-0005', 'DTA',      'DISPONIVEL',       'RUA2-R01-N02-P02', 'CONT-OPS-0001', 'DTA-26/0048192-1', 310.000, '6109.10.00', 'BL-OPS-1001'),
    ('LPN-OPS-0006', 'DTA',      'DISPONIVEL',       'RUA2-R01-N02-P03', 'CONT-OPS-0001', 'DTA-26/0048192-1', 310.000, '6109.10.00', 'BL-OPS-1001'),
    -- DTA com trava de averbação pendente
    ('LPN-OPS-0007', 'DTA',      'DISPONIVEL',       'RUA2-R02-N01-P01', 'CONT-OPS-0001', 'DTA-26/0048192-1', 280.000, '6109.10.00', 'BL-OPS-1001'),
    ('LPN-OPS-0008', 'DTA',      'DISPONIVEL',       'RUA2-R02-N01-P02', 'CONT-OPS-0001', 'DTA-26/0048192-1', 280.000, '6109.10.00', 'BL-OPS-1001'),
    -- DTA reservada para os agendamentos AGD-OPS-0001 e AGD-OPS-0002
    ('LPN-OPS-0009', 'DTA',      'RESERVADA_CARGA',  'RUA1-R02-N01-P01', 'CONT-OPS-0001', 'DTA-26/0048192-1', 330.000, '6109.10.00', 'BL-OPS-1001'),
    ('LPN-OPS-0010', 'DTA',      'RESERVADA_CARGA',  'RUA1-R02-N01-P02', 'CONT-OPS-0001', 'DTA-26/0048192-1', 330.000, '6109.10.00', 'BL-OPS-1001'),
    ('LPN-OPS-0011', 'DTA',      'RESERVADA_CARGA',  'RUA1-R02-N01-P03', 'CONT-OPS-0001', 'DTA-26/0048192-1', 330.000, '6109.10.00', 'BL-OPS-1001'),
    ('LPN-OPS-0012', 'DTA',      'RESERVADA_CARGA',  'RUA1-R02-N02-P01', 'CONT-OPS-0001', 'DTA-26/0048192-1', 330.000, '6109.10.00', 'BL-OPS-1001'),
    -- Nacional em estoque, reservado para AGD-OPS-0003 e AGD-OPS-0004
    ('LPN-OPS-0013', 'NACIONAL', 'RESERVADA_CARGA',  'RUA1-R02-N02-P02', 'CONT-DEV-0001', NULL, 210.000, '3923.21.00', 'BL-OPS-2001'),
    ('LPN-OPS-0014', 'NACIONAL', 'RESERVADA_CARGA',  'RUA1-R02-N02-P03', 'CONT-DEV-0001', NULL, 210.000, '3923.21.00', 'BL-OPS-2001'),
    ('LPN-OPS-0015', 'NACIONAL', 'RESERVADA_CARGA',  'RUA3-R01-N01-P01', 'CONT-DEV-0001', NULL, 205.000, '3923.21.00', 'BL-OPS-2002'),
    ('LPN-OPS-0016', 'NACIONAL', 'RESERVADA_CARGA',  'RUA3-R01-N01-P02', 'CONT-DEV-0001', NULL, 205.000, '3923.21.00', 'BL-OPS-2002'),
    ('LPN-OPS-0017', 'NACIONAL', 'RESERVADA_CARGA',  'RUA3-R01-N01-P03', 'CONT-DEV-0001', NULL, 205.000, '3923.21.00', 'BL-OPS-2002'),
    -- Nacional disponível (estoque livre)
    ('LPN-OPS-0018', 'NACIONAL', 'DISPONIVEL',      'RUA3-R01-N02-P02', 'CONT-DEV-0001', NULL, 205.000, '3923.21.00', 'BL-OPS-2002'),
    ('LPN-OPS-0019', 'NACIONAL', 'DISPONIVEL',      'RUA3-R01-N02-P03', 'CONT-DEV-0001', NULL, 205.000, '3923.21.00', 'BL-OPS-2002'),
    ('LPN-OPS-0020', 'NACIONAL', 'DISPONIVEL',      'RUA1-R01-N01-P02', 'CONT-DEV-0001', NULL, 180.000, '3923.21.00', 'BL-OPS-2003'),
    -- Nacional com trava de avaria (OCO-0001)
    ('LPN-OPS-0021', 'NACIONAL', 'DISPONIVEL',      'RUA2-R02-N02-P01', 'CONT-DEV-0001', NULL, 220.000, '3923.21.00', 'BL-OPS-2003'),
    -- Nacional em separação e carregamento
    ('LPN-OPS-0022', 'NACIONAL', 'CARREGADA',       NULL,               'CONT-DEV-0001', NULL, 195.000, '3923.21.00', 'BL-OPS-2003'),
    ('LPN-OPS-0023', 'NACIONAL', 'RESERVADA_CARGA', 'RUA2-R02-N02-P02', 'CONT-DEV-0001', NULL, '3923.21.00', 'BL-OPS-2003'),
    ('LPN-OPS-0024', 'NACIONAL', 'EM_SEPARACAO',    'RUA2-R02-N02-P03', 'CONT-DEV-0001', NULL, 195.000, '3923.21.00', 'BL-OPS-2003'),
    -- Já carregadas (AGD-OPS-0006) e expedida (AGD-OPS-0012)
    ('LPN-OPS-0030', 'NACIONAL', 'CARREGADA',       NULL,               'CONT-DEV-0001', NULL, 180.000, '3923.21.00', 'BL-OPS-2004'),
    ('LPN-OPS-0031', 'NACIONAL', 'CARREGADA',       NULL,               'CONT-DEV-0001', NULL, 180.000, '3923.21.00', 'BL-OPS-2004'),
    ('LPN-OPS-0032', 'NACIONAL', 'EXPEDIDA',        NULL,               'CONT-DEV-0001', NULL, 180.000, '3923.21.00', 'BL-OPS-2004'),
    -- Retida pela RFB (AGD-OPS-0009)
    ('LPN-OPS-0033', 'NACIONAL', 'DISPONIVEL',      'RUA3-R01-N02-P01', 'CONT-DEV-0001', NULL, 215.000, '3923.21.00', 'BL-OPS-2005'),
    -- Ainda na desova
    ('LPN-OPS-0025', 'NACIONAL', 'DESOVA_PENDENTE',  NULL,              'CONT-OPS-0003', NULL, 200.000, '3923.21.00', 'BL-OPS-3001'),
    ('LPN-OPS-0026', 'NACIONAL', 'DESOVA_PENDENTE',  NULL,              'CONT-OPS-0003', NULL, 200.000, '3923.21.00', 'BL-OPS-3001'),
    ('LPN-OPS-0027', 'NACIONAL', 'DESOVA_PENDENTE',  NULL,              'CONT-OPS-0003', NULL, 200.000, '3923.21.00', 'BL-OPS-3001'),
    ('LPN-OPS-0028', 'NACIONAL', 'EM_DESOVA',        NULL,              'CONT-OPS-0002', NULL, 198.000, '3923.21.00', 'BL-OPS-3002'),
    ('LPN-OPS-0029', 'NACIONAL', 'EM_DESOVA',        NULL,              'CONT-OPS-0002', NULL, 198.000, '3923.21.00', 'BL-OPS-3002')
) AS v(lpn, regime, status, slot_code, session_code, dta_number, net_weight_kg, ncm_code, bl_number)
LEFT JOIN warehouse_slots s ON s.slot_code = v.slot_code
LEFT JOIN devanning_sessions ds ON ds.container_no = v.session_code
WHERE c.client_code = 'CLI-DEV'
ON CONFLICT (lpn) DO NOTHING;

-- Travas ativas (o trigger atualiza active_locks_count) e uma baixa histórica.
INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, applied_by)
SELECT u.id, v.lock_type::lock_type, v.reference_code, v.reason, v.applied_by
FROM (VALUES
    ('LPN-OPS-0007', 'BLOQ_DTA',    'DTA-26/0048192-1', 'Aguardando averbação da DTA', 'coord.dev'),
    ('LPN-OPS-0008', 'BLOQ_DTA',    'DTA-26/0048192-1', 'Aguardando averbação da DTA', 'coord.dev'),
    ('LPN-OPS-0021', 'BLOQ_AVARIA', 'OCO-0001',         'Embalagem amassada na desova', 'operador.dev'),
    ('LPN-OPS-0033', 'BLOQ_RFB',    'RFB-OPS-7781',     'Retenção para conferência fiscal', 'coord.dev')
) AS v(lpn, lock_type, reference_code, reason, applied_by)
JOIN inventory_units u ON u.lpn = v.lpn
WHERE NOT EXISTS (SELECT 1 FROM unit_locks ul WHERE ul.unit_id = u.id AND ul.reference_code = v.reference_code);

INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, applied_by, is_active,
                        released_by, released_at, unlock_reason)
SELECT u.id, 'BLOQ_LACRE', 'LACRE-OPS-0001', 'Lacre violado na chegada', 'operador.dev', FALSE,
       'coord.dev', NOW() - INTERVAL '5 hours', 'Lacre verificado e conferido com o manifesto'
FROM inventory_units u
WHERE u.lpn = 'LPN-OPS-0004'
  AND NOT EXISTS (SELECT 1 FROM unit_locks ul WHERE ul.unit_id = u.id AND ul.lock_type = 'BLOQ_LACRE');

-- Movimentações de endereçamento (putaway) para o mapa e o heatmap.
INSERT INTO unit_movements (unit_id, from_slot_id, to_slot_id, movement_type, idempotency_key,
                            actor_user, device_id, occurred_at)
SELECT u.id, NULL, u.current_slot_id, 'PUTAWAY', gen_random_uuid(), 'operador.dev',
       'COLETOR-DEV-01', NOW() - (v.minutes_ago * INTERVAL '1 minute')
FROM (VALUES ('LPN-OPS-0001', 300), ('LPN-OPS-0002', 296), ('LPN-OPS-0003', 290),
             ('LPN-OPS-0004', 281), ('LPN-OPS-0005', 270), ('LPN-OPS-0006', 262),
             ('LPN-OPS-0018', 240), ('LPN-OPS-0019', 231), ('LPN-OPS-0020', 220)) AS v(lpn, minutes_ago)
JOIN inventory_units u ON u.lpn = v.lpn
WHERE NOT EXISTS (SELECT 1 FROM unit_movements m WHERE m.unit_id = u.id);

-- ---------------------------------------------------------------------------
-- Registros de desova e lacres
-- ---------------------------------------------------------------------------
INSERT INTO devanning_scans (session_id, unit_id, lpn, divergence_type, qty_expected, qty_counted,
                             notes, idempotency_key, scanned_by, device_id, scanned_at)
SELECT ds.id, u.id, v.lpn, v.divergence, v.qty_expected, v.qty_counted, v.notes, gen_random_uuid(),
       'operador.dev', 'COLETOR-DEV-01', NOW() - (v.minutes_ago * INTERVAL '1 minute')
FROM (VALUES
    ('CONT-OPS-0002', 'LPN-OPS-0028', 'OK',    1, 1, NULL,                                  30),
    ('CONT-OPS-0002', 'LPN-OPS-0029', 'AVARIA', 1, 1, 'Caixa amassada no canto inferior',   20),
    ('CONT-OPS-0002', 'LPN-OPS-0900', 'SOBRA',  0, 1, 'Volume não previsto no manifesto',    10)
) AS v(container_no, lpn, divergence, qty_expected, qty_counted, notes, minutes_ago)
JOIN devanning_sessions ds ON ds.container_no = v.container_no
LEFT JOIN inventory_units u ON u.lpn = v.lpn
WHERE NOT EXISTS (SELECT 1 FROM devanning_scans sc WHERE sc.session_id = ds.id AND sc.lpn = v.lpn);

INSERT INTO seal_events (seal_number, session_id, event_type, actor_user, device_id, occurred_at)
SELECT v.seal_number, ds.id, v.event_type, v.actor_user, v.device_id, NOW() - v.ago::interval
FROM (VALUES
    ('LACRE-OPS-0001', 'CONT-OPS-0001', 'VERIFICADO', 'gestor.dev',   'DESKTOP-DEV-01', '6 hours'),
    ('LACRE-OPS-0002', 'CONT-OPS-0002', 'APLICADO',   'operador.dev', 'COLETOR-DEV-01', '50 minutes')
) AS v(seal_number, container_no, event_type, actor_user, device_id, ago)
JOIN devanning_sessions ds ON ds.container_no = v.container_no
WHERE NOT EXISTS (SELECT 1 FROM seal_events se WHERE se.session_id = ds.id AND se.seal_number = v.seal_number);

-- ---------------------------------------------------------------------------
-- Agendamentos (veículos), lotes e itens
-- ---------------------------------------------------------------------------
INSERT INTO load_appointments (appointment_code, client_id, plate, dock_code, status,
                               scheduled_window_at, arrived_at, called_to_dock_at,
                               loading_started_at, loading_finished_at)
SELECT v.code, c.id, v.plate, v.dock, v.status::appointment_status,
       NOW() + v.window_offset::interval,
       CASE WHEN v.arrived_offset IS NULL THEN NULL ELSE NOW() + v.arrived_offset::interval END,
       CASE WHEN v.called_offset IS NULL THEN NULL ELSE NOW() + v.called_offset::interval END,
       CASE WHEN v.started_offset IS NULL THEN NULL ELSE NOW() + v.started_offset::interval END,
       CASE WHEN v.finished_offset IS NULL THEN NULL ELSE NOW() + v.finished_offset::interval END
FROM clients c
CROSS JOIN (VALUES
    -- Ainda não chegou
    ('AGD-OPS-0001', 'ABC1D23', 'DOCA-01', 'AGENDADO',         '2 hours',     NULL,       NULL,       NULL,       NULL,       NULL),
    -- Esperando no terminal (chegou, sem doca)
    ('AGD-OPS-0002', 'DEF2G34', NULL,      'NO_PATIO',         '-20 minutes', '-25 minutes', NULL,      NULL,       NULL,       NULL),
    ('AGD-OPS-0003', 'GHI3J45', NULL,      'NO_PATIO',         '-40 minutes', '-50 minutes', NULL,      NULL,       NULL,       NULL),
    -- Chamado para a doca
    ('AGD-OPS-0004', 'JKL4K56', 'DOCA-02', 'EM_DOCA',          '-15 minutes', '-30 minutes', '-8 minutes', NULL,       NULL,       NULL),
    -- Carregando agora
    ('AGD-OPS-0005', 'MNO5L67', 'DOCA-03', 'CARREGANDO',       '-1 hour',     '-70 minutes', '-55 minutes', '-40 minutes', NULL,     NULL),
    -- Carregado e conferido
    ('AGD-OPS-0006', 'PQR6M78', 'DOCA-04', 'CONFERIDO',        '-3 hours',    '-185 minutes','-175 minutes','-120 minutes','-20 minutes', NULL),
    -- Finalizado hoje
    ('AGD-OPS-0007', 'STU7N89', 'DOCA-01', 'FINALIZADO',       '-4 hours',    '-245 minutes','-235 minutes','-230 minutes','-150 minutes', NULL),
    -- Não apareceu
    ('AGD-OPS-0008', 'VWX8O90', NULL,      'NO_SHOW',          '-3 hours',    NULL,       NULL,       NULL,       NULL,       NULL),
    -- Retido pela RFB
    ('AGD-OPS-0009', 'YZA9P01', 'DOCA-02', 'RETIDO_BLOQUEIO',  '-90 minutes', '-95 minutes', '-85 minutes', '-80 minutes', NULL,   NULL),
    -- Cancelado
    ('AGD-OPS-0010', 'BCD0Q12', NULL,      'CANCELADO',        '4 hours',     NULL,       NULL,       NULL,       NULL,       NULL),
    -- Próximo agendamento
    ('AGD-OPS-0011', 'EFG1R23', 'DOCA-04', 'AGENDADO',         '5 hours',     NULL,       NULL,       NULL,       NULL,       NULL),
    -- Ontem (fora do indicador de hoje)
    ('AGD-OPS-0012', 'XYZ0A01', 'DOCA-01', 'FINALIZADO',       '-1 day',      '-1 day -5 minutes', '-1 day', '-1 day 10 minutes', '-1 day 1 hour', NULL)
) AS v(code, plate, dock, status, window_offset, arrived_offset, called_offset, started_offset,
       finished_offset, unused)
WHERE c.client_code = 'CLI-DEV'
ON CONFLICT (appointment_code) DO NOTHING;

INSERT INTO load_lots (appointment_id, lot_code, quantity, uom, status, loaded_at)
SELECT la.id, v.lot_code, v.quantity, 'UN', v.status,
       CASE WHEN v.status = 'CARREGADO' THEN NOW() - INTERVAL '25 minutes' END
FROM (VALUES
    ('AGD-OPS-0001', 'L-01', 2, 'PENDENTE'),
    ('AGD-OPS-0002', 'L-01', 2, 'PENDENTE'),
    ('AGD-OPS-0003', 'L-01', 2, 'PENDENTE'),
    ('AGD-OPS-0004', 'L-01', 3, 'PENDENTE'),
    ('AGD-OPS-0005', 'L-01', 1, 'EM_CARREGAMENTO'),
    ('AGD-OPS-0005', 'L-02', 2, 'EM_CARREGAMENTO'),
    ('AGD-OPS-0006', 'L-01', 2, 'CARREGADO'),
    ('AGD-OPS-0008', 'L-01', 2, 'PENDENTE'),
    ('AGD-OPS-0009', 'L-01', 1, 'PENDENTE'),
    ('AGD-OPS-0012', 'L-01', 1, 'CARREGADO')
) AS v(appointment_code, lot_code, quantity, status)
JOIN load_appointments la ON la.appointment_code = v.appointment_code
ON CONFLICT (appointment_id, lot_code) DO NOTHING;

INSERT INTO appointment_items (appointment_id, unit_id, lot_id, expected_qty, picked_qty)
SELECT la.id, u.id, l.id, 1, v.picked
FROM (VALUES
    ('AGD-OPS-0001', 'LPN-OPS-0009', 'L-01', 0),
    ('AGD-OPS-0001', 'LPN-OPS-0010', 'L-01', 0),
    ('AGD-OPS-0002', 'LPN-OPS-0011', 'L-01', 0),
    ('AGD-OPS-0002', 'LPN-OPS-0012', 'L-01', 0),
    ('AGD-OPS-0003', 'LPN-OPS-0013', 'L-01', 0),
    ('AGD-OPS-0003', 'LPN-OPS-0014', 'L-01', 0),
    ('AGD-OPS-0004', 'LPN-OPS-0015', 'L-01', 0),
    ('AGD-OPS-0004', 'LPN-OPS-0016', 'L-01', 0),
    ('AGD-OPS-0004', 'LPN-OPS-0017', 'L-01', 0),
    ('AGD-OPS-0005', 'LPN-OPS-0022', 'L-01', 1),
    ('AGD-OPS-0005', 'LPN-OPS-0023', 'L-02', 0),
    ('AGD-OPS-0005', 'LPN-OPS-0024', 'L-02', 0),
    ('AGD-OPS-0006', 'LPN-OPS-0030', 'L-01', 1),
    ('AGD-OPS-0006', 'LPN-OPS-0031', 'L-01', 1),
    ('AGD-OPS-0009', 'LPN-OPS-0033', 'L-01', 0),
    ('AGD-OPS-0012', 'LPN-OPS-0032', 'L-01', 1)
) AS v(appointment_code, lpn, lot_code, picked)
JOIN load_appointments la ON la.appointment_code = v.appointment_code
JOIN inventory_units u ON u.lpn = v.lpn
JOIN load_lots l ON l.appointment_id = la.id AND l.lot_code = v.lot_code
ON CONFLICT (appointment_id, unit_id) DO NOTHING;
