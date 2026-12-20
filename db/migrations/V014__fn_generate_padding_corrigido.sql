-- V014: corrige o endereço de posições acima de 99. lpad('100', 2, '0') corta para '10' e a posição
-- era descartada pelo ON CONFLICT. Agora só preenche com zero quando o número tem um dígito.
CREATE OR REPLACE FUNCTION fn_generate_rack_positions(p_rack_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    r        warehouse_racks%ROWTYPE;
    s        warehouse_streets%ROWTYPE;
    z        warehouse_zones%ROWTYPE;
    v_lvl    INTEGER;
    v_pos    INTEGER;
    v_total  INTEGER := 0;
    v_code   TEXT;
    v_x      NUMERIC(10,2);
    v_z      NUMERIC(10,2);
    v_wstep  NUMERIC;
    v_hstep  NUMERIC;
BEGIN
    SELECT * INTO r FROM warehouse_racks WHERE id = p_rack_id;
    IF r.id IS NULL THEN
        RAISE EXCEPTION 'RACK_NAO_ENCONTRADO';
    END IF;

    SELECT * INTO s FROM warehouse_streets WHERE id = r.street_id;
    SELECT * INTO z FROM warehouse_zones  WHERE id = s.zone_id;

    v_wstep := r.width_m / r.positions_per_level;
    v_hstep := r.height_m / r.levels_count;

    FOR v_lvl IN 1..r.levels_count LOOP
        FOR v_pos IN 1..r.positions_per_level LOOP
            v_code := format('%s-%s-N%s-P%s',
                             s.street_code, r.rack_code,
                             CASE WHEN v_lvl < 10 THEN '0' || v_lvl ELSE v_lvl::text END,
                             CASE WHEN v_pos < 10 THEN '0' || v_pos ELSE v_pos::text END);
            v_x := r.pos_x + (v_pos - 1) * v_wstep;
            v_z := (v_lvl - 1) * v_hstep;

            INSERT INTO warehouse_slots (
                zone_code, street_code, slot_code, slot_type,
                zone_id, rack_id, level_no, position_no,
                pos_x, pos_y, pos_z, capacity_kg, is_active
            ) VALUES (
                z.zone_code, s.street_code, v_code, 'RACK',
                z.id, r.id, v_lvl, v_pos,
                v_x, r.pos_y, v_z, r.capacity_kg_pos, r.is_active
            )
            ON CONFLICT (slot_code) DO NOTHING;

            IF FOUND THEN
                v_total := v_total + 1;
            END IF;
        END LOOP;
    END LOOP;

    RETURN v_total;
END;
$$;
