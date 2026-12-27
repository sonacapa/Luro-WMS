-- V044: carga avariada sai com o lote. O motorista recebe o termo de avaria antes de o carregamento ser fechado.
-- Cada entrega é uma linha: se aparecer outra avaria depois, um termo novo precisa ser entregue.
CREATE TABLE damage_terms (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id UUID         NOT NULL REFERENCES load_appointments(id),
    motorista      VARCHAR(80)  NOT NULL,
    etiquetas      TEXT[]       NOT NULL CHECK (cardinality(etiquetas) > 0),
    entregue_por   VARCHAR(80)  NOT NULL,
    entregue_em    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_damage_terms_appointment ON damage_terms (appointment_id);
ALTER TABLE damage_terms ENABLE ROW LEVEL SECURITY;
