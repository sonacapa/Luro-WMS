-- V032: lote gerado pelo sistema (um por BL) e desconsolidação do BL durante a desova.
-- Desconsolidar: o BL original sai de uso (fica no histórico) e cada BL house novo recebe o seu lote.
CREATE SEQUENCE lote_desova_seq START 1;

-- Lote = ano (2 dígitos) + 6 dígitos em sequência. Pula número que já exista em carga antiga.
CREATE OR REPLACE FUNCTION fn_proximo_lote()
RETURNS TEXT LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    v_lote TEXT;
BEGIN
    LOOP
        v_lote := to_char(NOW() AT TIME ZONE 'America/Sao_Paulo', 'YY') || lpad(nextval('lote_desova_seq')::TEXT, 6, '0');
        EXIT WHEN NOT EXISTS (SELECT 1 FROM devanning_lots WHERE lote_codigo = v_lote)
              AND NOT EXISTS (SELECT 1 FROM inventory_units WHERE lote_codigo = v_lote);
    END LOOP;
    RETURN v_lote;
END;
$$;

ALTER TABLE devanning_lots
    ADD COLUMN parent_lot_id     UUID REFERENCES devanning_lots(id) ON DELETE CASCADE,
    ADD COLUMN deconsolidated_at TIMESTAMPTZ,
    ADD COLUMN deconsolidated_by VARCHAR(80);
