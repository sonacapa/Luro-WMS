-- V033: lote com 7 dígitos em sequência única (não reinicia no ano) e troca de etiqueta da carga já registrada.
-- Portaria Coana 72/2022, art. 11: código sequencial irrepetível; desconsolidação gera lotes próprios.
ALTER SEQUENCE lote_desova_seq MINVALUE 1000001 MAXVALUE 9999999 START 1000001 RESTART 1000001 NO CYCLE;

-- Pula número que já exista em carga antiga. Quando a faixa acabar, o banco dá erro em vez de repetir.
CREATE OR REPLACE FUNCTION fn_proximo_lote()
RETURNS TEXT LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    v_lote TEXT;
BEGIN
    LOOP
        v_lote := nextval('lote_desova_seq')::TEXT;
        EXIT WHEN NOT EXISTS (SELECT 1 FROM devanning_lots WHERE lote_codigo = v_lote)
              AND NOT EXISTS (SELECT 1 FROM inventory_units WHERE lote_codigo = v_lote);
    END LOOP;
    RETURN v_lote;
END;
$$;

-- O banco recusa o mesmo lote em dois BLs. Vale para o padrão de 7 dígitos: a carga de exemplo antiga tem lotes repetidos.
CREATE UNIQUE INDEX uq_lote_7_digitos ON devanning_lots (lote_codigo) WHERE lote_codigo ~ '^[0-9]{7}$';

ALTER TABLE collector_operations DROP CONSTRAINT IF EXISTS collector_operations_operation_check;
ALTER TABLE collector_operations ADD CONSTRAINT collector_operations_operation_check
    CHECK (operation IN ('CARREGAMENTO','CHEGADA','INICIO_CARREGAMENTO','COLETA_ETIQUETA','SEPARACAO','ENDERECAMENTO','TRANSFERENCIA',
                         'DESOVA_ETIQUETA','DESOVA_DIVERGENCIA','DESOVA_LACRE','DESOVA_ETIQUETAS_LOTE','DESOVA_ROMPER_LACRE','DESOVA_CONFERENCIA',
                         'DESOVA_TROCA_ETIQUETA'));
