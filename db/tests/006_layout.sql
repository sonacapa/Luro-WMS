-- Layout do armazém (spec, seções 3.2, 5.5, 9.4, R-08 e R-09).

INSERT INTO warehouse_zones (zone_code, name, is_bonded)
VALUES ('TST_LAY', 'Teste de layout', TRUE);

INSERT INTO warehouse_streets (zone_id, street_code)
SELECT id, 'LRUA' FROM warehouse_zones WHERE zone_code = 'TST_LAY';

-- Rack de 6 m x 1,2 m, 2 níveis x 3 posições. Coordenadas longe do cenário de desenvolvimento.
INSERT INTO warehouse_racks (street_id, rack_code, levels_count, positions_per_level,
                             pos_x, pos_y, width_m, depth_m, height_m, capacity_kg_pos)
SELECT st.id, 'RK1', 2, 3, 1000, 1000, 6.00, 1.20, 4.00, 800
FROM warehouse_streets st
JOIN warehouse_zones z ON z.id = st.zone_id
WHERE z.zone_code = 'TST_LAY' AND st.street_code = 'LRUA';

-- Geração de posições (V011).
SELECT test_assert(
    fn_generate_rack_positions((SELECT id FROM warehouse_racks WHERE rack_code = 'RK1')) = 6,
    'rack de 2 níveis x 3 posições deve gerar 6 posições');

SELECT test_assert(
    fn_generate_rack_positions((SELECT id FROM warehouse_racks WHERE rack_code = 'RK1')) = 0,
    'gerar de novo não pode duplicar posições');

SELECT test_assert(
    EXISTS (SELECT 1 FROM warehouse_slots WHERE slot_code = 'LRUA-RK1-N02-P03' AND level_no = 2 AND position_no = 3),
    'endereço deve seguir o padrão RUA-RACK-Nxx-Pxx');

-- R-08: rack com unidade não pode mudar de tamanho nem ser removido.
INSERT INTO inventory_units (lpn, customs_regime, current_slot_id)
SELECT 'LPN-TST-LAY-1', 'NACIONAL', id FROM warehouse_slots WHERE slot_code = 'LRUA-RK1-N01-P01';

SELECT test_expect_error(
    $sql$ UPDATE warehouse_racks SET levels_count = 3 WHERE rack_code = 'RK1' $sql$,
    'RACK_COM_UNIDADE',
    'mudar níveis de rack ocupado deve ser recusado (R-08)');

SELECT test_expect_error(
    $sql$ DELETE FROM warehouse_racks WHERE rack_code = 'RK1' $sql$,
    'RACK_COM_UNIDADE',
    'remover rack ocupado deve ser recusado (R-08)');

-- Sobreposição: racks encostados podem; racks que se cruzam não.
INSERT INTO warehouse_racks (street_id, rack_code, levels_count, positions_per_level,
                             pos_x, pos_y, width_m, depth_m, height_m)
SELECT street_id, 'RK2', 1, 1, 1006, 1000, 2, 1.2, 4 FROM warehouse_racks WHERE rack_code = 'RK1';

SELECT test_expect_error(
    $sql$ INSERT INTO warehouse_racks (street_id, rack_code, levels_count, positions_per_level,
                                       pos_x, pos_y, width_m, depth_m, height_m)
          SELECT street_id, 'RK3', 1, 1, 1005, 1000, 2, 1.2, 4 FROM warehouse_racks WHERE rack_code = 'RK1' $sql$,
    'RACK_SOBREPOSTO',
    'rack que cruza outro rack deve ser recusado');

-- Rotação de 90 graus troca largura e profundidade. Em x=1005,5 e y=998, o rack girado (1,2 m de largura
-- e 6 m de comprimento) cruza o RK1. Sem a troca, o mesmo rack não cruzaria.
SELECT test_expect_error(
    $sql$ INSERT INTO warehouse_racks (street_id, rack_code, levels_count, positions_per_level,
                                       pos_x, pos_y, width_m, depth_m, height_m, rotation_deg)
          SELECT street_id, 'RK4', 1, 1, 1005.5, 998, 6, 1.2, 4, 90 FROM warehouse_racks WHERE rack_code = 'RK1' $sql$,
    'RACK_SOBREPOSTO',
    'rotação de 90 graus deve considerar as dimensões trocadas');

-- Publicação de versão do layout: grava versão, auditoria e evento de outbox na mesma transação (R-10).
SELECT set_config('app.actor_user', 'coord.dev', true);
SELECT set_config('app.actor_name', 'Coordenadora de Teste', true);

SELECT test_assert(
    fn_publish_layout('coord.dev') > 0,
    'publicar layout deve devolver o número da versão');

SELECT test_assert(
    EXISTS (SELECT 1 FROM audit_logs WHERE entity = 'layout_versions' AND action = 'LAYOUT_PUBLISHED'
            AND actor_user = 'coord.dev'),
    'publicação deve gerar auditoria com o ator');

SELECT test_assert(
    EXISTS (SELECT 1 FROM outbox_events WHERE topic = 'LAYOUT_PUBLISHED' AND published_at IS NULL),
    'publicação deve gerar evento LAYOUT_PUBLISHED no outbox');

-- Rotação de 180 graus: o rack cresce para a esquerda e para baixo a partir da origem.
-- RK5 em (1005, 1002) com 180 graus ocupa x 1003..1005 e y 1000.8..1002, e cruza o RK1 (y até 1001.2).
SELECT test_expect_error(
    $sql$ INSERT INTO warehouse_racks (street_id, rack_code, levels_count, positions_per_level,
                                       pos_x, pos_y, width_m, depth_m, height_m, rotation_deg)
          SELECT street_id, 'RK5', 1, 1, 1005, 1002, 2, 1.2, 4, 180 FROM warehouse_racks WHERE rack_code = 'RK1' $sql$,
    'RACK_SOBREPOSTO',
    'rotação de 180 graus deve cruzar para a esquerda e para baixo da origem');
