-- V040: a carga fica na posição, não no corredor. A prateleira com carga pode crescer, e pode diminuir se as posições que saem estão vazias.
-- Antes (V009), qualquer carga na prateleira travava o tamanho dela.
CREATE OR REPLACE FUNCTION fn_guard_rack_edit()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF fn_rack_is_busy(OLD.id) THEN
            RAISE EXCEPTION 'RACK_COM_UNIDADE (rack=%)', OLD.rack_code;
        END IF;
        RETURN OLD;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM warehouse_slots s
        JOIN inventory_units u ON u.current_slot_id = s.id
        WHERE s.rack_id = OLD.id
          AND (s.level_no > NEW.levels_count OR s.position_no > NEW.positions_per_level)
    ) THEN
        RAISE EXCEPTION 'RACK_COM_UNIDADE (rack=%)', OLD.rack_code;
    END IF;

    RETURN NEW;
END;
$$;

-- Tirar uma posição do layout confere o histórico dela: sem estes índices fica lento quando houver muito movimento.
CREATE INDEX IF NOT EXISTS idx_movements_from_slot ON unit_movements (from_slot_id);
CREATE INDEX IF NOT EXISTS idx_movements_to_slot ON unit_movements (to_slot_id);
CREATE INDEX IF NOT EXISTS idx_unit_damages_slot ON unit_damages (slot_id);
