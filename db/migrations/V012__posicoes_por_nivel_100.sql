-- V012: limite de posições por nível sobe de 50 para 100 (layout de 84 posições por nível, decisão de dez/2026).
ALTER TABLE warehouse_racks DROP CONSTRAINT IF EXISTS warehouse_racks_positions_per_level_check;
ALTER TABLE warehouse_racks ADD CONSTRAINT warehouse_racks_positions_per_level_check
    CHECK (positions_per_level BETWEEN 1 AND 100);
