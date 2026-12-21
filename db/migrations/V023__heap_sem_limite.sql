-- V023: a área Heap é um local único, sem limite de itens (não tem posições individuais).
-- Zonas com sem_limite_posicao aceitam quantas unidades forem necessárias no mesmo local.
ALTER TABLE warehouse_zones ADD COLUMN sem_limite_posicao BOOLEAN NOT NULL DEFAULT FALSE;

-- Remove as 60 posições criadas na V022, se ainda estiverem vazias.
DELETE FROM warehouse_slots s
USING warehouse_zones z
WHERE z.id = s.zone_id AND z.zone_code = 'HEAP'
  AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.current_slot_id = s.id);

UPDATE warehouse_zones SET sem_limite_posicao = TRUE WHERE zone_code = 'HEAP';

-- Um único local: HEAP.
INSERT INTO warehouse_slots (slot_code, zone_code, street_code, zone_id, slot_type, level_no, position_no)
SELECT 'HEAP', 'HEAP', 'HEAP', z.id, 'SEPARACAO', 1, 1
FROM warehouse_zones z WHERE z.zone_code = 'HEAP'
ON CONFLICT (slot_code) DO NOTHING;
