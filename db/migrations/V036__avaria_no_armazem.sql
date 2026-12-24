-- V036: avaria encontrada no armazém, depois da desova. Mesma regra da desova: foto, motivo, peso e medidas sempre.
-- As colunas são obrigatórias: não existe registro pela metade.
CREATE TABLE unit_damages (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    unit_id     UUID          NOT NULL REFERENCES inventory_units(id),
    slot_id     UUID          REFERENCES warehouse_slots(id),
    damage_type VARCHAR(20)   NOT NULL CHECK (damage_type IN ('AMASSADA','MOLHADA','RASGADA','CONTAMINADA','OUTRA')),
    qty         INTEGER       NOT NULL CHECK (qty > 0),
    notes       TEXT          NOT NULL CHECK (length(trim(notes)) > 0),
    weight_kg   NUMERIC(12,3) NOT NULL CHECK (weight_kg > 0),
    length_cm   NUMERIC(8,1)  NOT NULL CHECK (length_cm > 0),
    width_cm    NUMERIC(8,1)  NOT NULL CHECK (width_cm > 0),
    height_cm   NUMERIC(8,1)  NOT NULL CHECK (height_cm > 0),
    photo_jpeg  BYTEA         NOT NULL,
    reported_by VARCHAR(80)   NOT NULL,
    reported_at TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    device_id   VARCHAR(80)
);
CREATE INDEX idx_unit_damages_unit ON unit_damages (unit_id);
ALTER TABLE unit_damages ENABLE ROW LEVEL SECURITY;

ALTER TABLE collector_operations DROP CONSTRAINT IF EXISTS collector_operations_operation_check;
ALTER TABLE collector_operations ADD CONSTRAINT collector_operations_operation_check
    CHECK (operation IN ('CARREGAMENTO','CHEGADA','INICIO_CARREGAMENTO','COLETA_ETIQUETA','SEPARACAO','ENDERECAMENTO','TRANSFERENCIA',
                         'DESOVA_ETIQUETA','DESOVA_DIVERGENCIA','DESOVA_LACRE','DESOVA_ETIQUETAS_LOTE','DESOVA_ROMPER_LACRE','DESOVA_CONFERENCIA',
                         'DESOVA_TROCA_ETIQUETA','AVARIA_ESTOQUE'));
