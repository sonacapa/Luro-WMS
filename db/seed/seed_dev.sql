-- Seed de desenvolvimento: dados fictícios apenas (spec, seção 14).
-- Os usuários de teste são criados por infra/db/seed.mjs (senha em argon2id).
-- Idempotente: pode rodar de novo sem duplicar.

INSERT INTO clients (client_code, name, tax_id)
VALUES ('CLI-DEV', 'Cliente Fictício Ltda', '00.000.000/0001-00')
ON CONFLICT (client_code) DO NOTHING;

INSERT INTO devices (device_id, kind, label) VALUES
    ('COLETOR-DEV-01', 'COLETOR', 'Zebra de teste 01'),
    ('DESKTOP-DEV-01', 'DESKTOP', 'Painel de teste'),
    ('TV-DEV-01', 'TV', 'TV de teste do pátio')
ON CONFLICT (device_id) DO NOTHING;

INSERT INTO warehouse_zones (zone_code, name, zone_type, is_bonded) VALUES
    ('ALF_A',   'Alfandegado A',     'ARMAZENAGEM', TRUE),
    ('NAO_ALF', 'Não alfandegado',   'ARMAZENAGEM', FALSE),
    ('DOCAS',   'Docas',             'DOCA',        FALSE)
ON CONFLICT (zone_code) DO NOTHING;

INSERT INTO warehouse_streets (zone_id, street_code)
SELECT z.id, s.street_code
FROM (VALUES ('ALF_A', 'RUA1'), ('NAO_ALF', 'RUA2'), ('DOCAS', 'DOCA')) AS s(zone_code, street_code)
JOIN warehouse_zones z ON z.zone_code = s.zone_code
ON CONFLICT (zone_id, street_code) DO NOTHING;

INSERT INTO warehouse_racks (street_id, rack_code, levels_count, positions_per_level,
                             width_m, depth_m, height_m)
SELECT st.id, 'R01', 2, 2, 4.00, 1.20, 4.00
FROM warehouse_streets st
JOIN warehouse_zones z ON z.id = st.zone_id
WHERE z.zone_code = 'ALF_A' AND st.street_code = 'RUA1'
  AND NOT EXISTS (SELECT 1 FROM warehouse_racks rx WHERE rx.street_id = st.id AND rx.rack_code = 'R01')
ON CONFLICT (street_id, rack_code) DO NOTHING;

-- Posições do rack R01 (2 níveis x 2 posições), com o mesmo formato de endereço da spec: RUA-RACK-Nxx-Pxx.
INSERT INTO warehouse_slots (slot_code, zone_code, street_code, zone_id, rack_id, slot_type,
                             level_no, position_no, capacity_kg)
SELECT
    format('RUA1-R01-N%s-P%s', lpad(lvl::text, 2, '0'), lpad(pos::text, 2, '0')),
    'ALF_A', 'RUA1', z.id, r.id, 'RACK', lvl, pos, 800
FROM warehouse_racks r
JOIN warehouse_streets st ON st.id = r.street_id
JOIN warehouse_zones z ON z.id = st.zone_id
CROSS JOIN generate_series(1, 2) AS lvl
CROSS JOIN generate_series(1, 2) AS pos
WHERE z.zone_code = 'ALF_A' AND st.street_code = 'RUA1' AND r.rack_code = 'R01'
ON CONFLICT (slot_code) DO NOTHING;

INSERT INTO warehouse_slots (slot_code, zone_code, street_code, zone_id, slot_type)
SELECT 'DOCA-01', 'DOCAS', 'DOCA', z.id, 'DOCK'
FROM warehouse_zones z WHERE z.zone_code = 'DOCAS'
ON CONFLICT (slot_code) DO NOTHING;

INSERT INTO devanning_sessions (client_id, container_no, seal_number, customs_regime,
                                dta_number, opened_by, status)
SELECT c.id, 'CONT-DEV-0001', 'LACRE-DEV-001', 'NACIONAL', NULL, 'gestor.dev', 'CONCLUIDA'
FROM clients c WHERE c.client_code = 'CLI-DEV'
AND NOT EXISTS (SELECT 1 FROM devanning_sessions WHERE container_no = 'CONT-DEV-0001');

INSERT INTO inventory_units (lpn, client_id, customs_regime, current_slot_id,
                             net_weight_kg, uom, status)
SELECT 'LPN-DEV-0001', c.id, 'NACIONAL', s.id, 340.000, 'UN', 'DISPONIVEL'
FROM clients c, warehouse_slots s
WHERE c.client_code = 'CLI-DEV' AND s.slot_code = 'RUA1-R01-N01-P01'
ON CONFLICT (lpn) DO NOTHING;

INSERT INTO inventory_units (lpn, client_id, customs_regime, net_weight_kg, uom, status)
SELECT lpn, c.id, 'NACIONAL', 210.000, 'UN', 'DESOVA_PENDENTE'
FROM clients c, (VALUES ('LPN-DEV-0002'), ('LPN-DEV-0003')) AS v(lpn)
WHERE c.client_code = 'CLI-DEV'
ON CONFLICT (lpn) DO NOTHING;

INSERT INTO load_appointments (appointment_code, client_id, plate, dock_code, status,
                               scheduled_window_at)
SELECT 'AGD-DEV-0001', c.id, 'ABC1D23', 'DOCA-01', 'AGENDADO', NOW() + INTERVAL '2 hours'
FROM clients c WHERE c.client_code = 'CLI-DEV'
ON CONFLICT (appointment_code) DO NOTHING;
