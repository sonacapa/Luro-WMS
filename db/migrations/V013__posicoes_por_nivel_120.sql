-- V013: limite de posições por nível sobe de 100 para 120 (armazém de exemplo com 104 posições por nível).
ALTER TABLE warehouse_racks DROP CONSTRAINT IF EXISTS warehouse_racks_positions_per_level_check;
ALTER TABLE warehouse_racks ADD CONSTRAINT warehouse_racks_positions_per_level_check
    CHECK (positions_per_level BETWEEN 1 AND 120);
