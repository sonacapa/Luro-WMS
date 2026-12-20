-- Regressão: posições acima de 99 não podem sumir por causa do preenchimento de zeros (V014).
INSERT INTO warehouse_zones (zone_code, name, is_bonded) VALUES ('TST_PAD', 'Teste de padding', FALSE);
INSERT INTO warehouse_streets (zone_id, street_code)
SELECT id, 'PADRUA' FROM warehouse_zones WHERE zone_code = 'TST_PAD';
INSERT INTO warehouse_racks (street_id, rack_code, levels_count, positions_per_level,
                             pos_x, pos_y, width_m, depth_m, height_m)
SELECT st.id, 'LONGO', 1, 104, 5000, 5000, 280.80, 1.2, 1.8
FROM warehouse_streets st JOIN warehouse_zones z ON z.id = st.zone_id
WHERE z.zone_code = 'TST_PAD';

SELECT test_assert(
    fn_generate_rack_positions((SELECT id FROM warehouse_racks WHERE rack_code = 'LONGO')) = 104,
    'rack de 104 posições deve gerar as 104, inclusive P100 a P104');

SELECT test_assert(
    EXISTS (SELECT 1 FROM warehouse_slots WHERE slot_code = 'PADRUA-LONGO-N01-P100' AND position_no = 100),
    'posição 100 deve ter endereço próprio (não cortado para P10)');
