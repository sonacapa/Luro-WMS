-- V009: layout do armazém (spec, seções 3.2, 5.5, 9.4, R-08 e R-09).
-- Geração de posições, guarda de edição de rack ocupado, sobreposição de racks e publicação de versão.

CREATE TABLE layout_versions (
    id            BIGSERIAL PRIMARY KEY,
    version_no    INTEGER      NOT NULL UNIQUE,
    published_by  VARCHAR(80)  NOT NULL,
    published_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    snapshot      JSONB        NOT NULL
);

-- Gera as posições de um rack (spec, seção 5.5). Idempotente: posições já existentes não são recriadas.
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
                             lpad(v_lvl::text, 2, '0'),
                             lpad(v_pos::text, 2, '0'));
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

-- Retângulo ocupado pelo rack no mapa: [x1, y1, x2, y2].
-- Rotação de 90 ou 270 graus troca largura e profundidade. Outros ângulos usam o retângulo sem rotação
-- (limitação documentada: o painel só gera racks em múltiplos de 90 graus).
CREATE OR REPLACE FUNCTION fn_rack_box(p_x NUMERIC, p_y NUMERIC, p_w NUMERIC, p_d NUMERIC, p_rot NUMERIC)
RETURNS NUMERIC[]
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_quarter INTEGER := ((ROUND(p_rot)::INTEGER % 180) + 180) % 180;
    v_w NUMERIC := p_w;
    v_d NUMERIC := p_d;
BEGIN
    IF v_quarter = 90 THEN
        v_w := p_d;
        v_d := p_w;
    END IF;
    RETURN ARRAY[p_x, p_y, p_x + v_w, p_y + v_d];
END;
$$;

-- Racks não podem se sobrepor. Encostar (aresta com aresta) é permitido.
CREATE OR REPLACE FUNCTION fn_check_rack_overlap()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    a        NUMERIC[];
    v_other  TEXT;
BEGIN
    IF NOT NEW.is_active THEN
        RETURN NEW;
    END IF;

    a := fn_rack_box(NEW.pos_x, NEW.pos_y, NEW.width_m, NEW.depth_m, NEW.rotation_deg);

    SELECT o.rack_code INTO v_other
    FROM warehouse_racks o
    CROSS JOIN LATERAL (
        SELECT fn_rack_box(o.pos_x, o.pos_y, o.width_m, o.depth_m, o.rotation_deg) AS b
    ) box
    WHERE o.id <> NEW.id
      AND o.is_active
      AND box.b[1] < a[3] AND a[1] < box.b[3]
      AND box.b[2] < a[4] AND a[2] < box.b[4]
    LIMIT 1;

    IF v_other IS NOT NULL THEN
        RAISE EXCEPTION 'RACK_SOBREPOSTO (rack=%, conflito=%)', NEW.rack_code, v_other;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_check_rack_overlap
BEFORE INSERT OR UPDATE OF pos_x, pos_y, width_m, depth_m, rotation_deg, is_active ON warehouse_racks
FOR EACH ROW EXECUTE FUNCTION fn_check_rack_overlap();

-- R-08: rack com unidade em alguma posição não muda de níveis/posições e não é removido.
CREATE OR REPLACE FUNCTION fn_rack_is_busy(p_rack_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM warehouse_slots s
        JOIN inventory_units u ON u.current_slot_id = s.id
        WHERE s.rack_id = p_rack_id
    );
$$;

CREATE OR REPLACE FUNCTION fn_guard_rack_edit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF fn_rack_is_busy(OLD.id) THEN
            RAISE EXCEPTION 'RACK_COM_UNIDADE (rack=%)', OLD.rack_code;
        END IF;
        RETURN OLD;
    END IF;

    IF (NEW.levels_count, NEW.positions_per_level)
       IS DISTINCT FROM (OLD.levels_count, OLD.positions_per_level) THEN
        IF fn_rack_is_busy(OLD.id) THEN
            RAISE EXCEPTION 'RACK_COM_UNIDADE (rack=%)', OLD.rack_code;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_rack_update
BEFORE UPDATE OF levels_count, positions_per_level ON warehouse_racks
FOR EACH ROW EXECUTE FUNCTION fn_guard_rack_edit();

CREATE TRIGGER trg_guard_rack_delete
BEFORE DELETE ON warehouse_racks
FOR EACH ROW EXECUTE FUNCTION fn_guard_rack_edit();

-- Publica uma versão do layout: snapshot, auditoria e evento de outbox na mesma transação (R-10).
CREATE OR REPLACE FUNCTION fn_publish_layout(p_actor TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_version  INTEGER;
    v_snapshot JSONB;
BEGIN
    SELECT COALESCE(MAX(version_no), 0) + 1 INTO v_version FROM layout_versions;

    SELECT jsonb_build_object(
        'zones', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('zone_code', z.zone_code, 'is_bonded', z.is_bonded)
                             ORDER BY z.zone_code)
            FROM warehouse_zones z), '[]'::jsonb),
        'racks', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                       'zone_code', z.zone_code,
                       'street_code', st.street_code,
                       'rack_code', r.rack_code,
                       'pos_x', r.pos_x, 'pos_y', r.pos_y, 'rotation_deg', r.rotation_deg,
                       'width_m', r.width_m, 'depth_m', r.depth_m,
                       'levels_count', r.levels_count,
                       'positions_per_level', r.positions_per_level)
                   ORDER BY z.zone_code, st.street_code, r.rack_code)
            FROM warehouse_racks r
            JOIN warehouse_streets st ON st.id = r.street_id
            JOIN warehouse_zones z ON z.id = st.zone_id), '[]'::jsonb)
    ) INTO v_snapshot;

    INSERT INTO layout_versions (version_no, published_by, snapshot)
    VALUES (v_version, p_actor, v_snapshot);

    INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, details)
    VALUES ('layout_versions', v_version::text, 'LAYOUT_PUBLISHED', p_actor,
            current_setting('app.actor_name', true),
            jsonb_build_object('version', v_version));

    INSERT INTO outbox_events (topic, payload)
    VALUES ('LAYOUT_PUBLISHED', jsonb_build_object('version', v_version));

    RETURN v_version;
END;
$$;
