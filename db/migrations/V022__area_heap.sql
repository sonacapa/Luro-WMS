-- V022: área de separação "Heap" (local onde a carga é separada para carregar). Alfandegada.
-- 60 posições iniciais (HEAP-001 a HEAP-060). A geometria e a quantidade ficam para o desenho no mapa.
INSERT INTO warehouse_zones (zone_code, name, zone_type, is_bonded)
VALUES ('HEAP', 'Heap', 'SEPARACAO', TRUE)
ON CONFLICT (zone_code) DO NOTHING;

INSERT INTO warehouse_slots (slot_code, zone_code, street_code, zone_id, slot_type, level_no, position_no)
SELECT 'HEAP-' || lpad(g::text, 3, '0'), 'HEAP', 'HEAP', z.id, 'SEPARACAO', 1, g
FROM warehouse_zones z, generate_series(1, 60) AS g
WHERE z.zone_code = 'HEAP'
ON CONFLICT (slot_code) DO NOTHING;
