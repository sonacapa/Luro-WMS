-- V034: ficha do marcante (embalagem, situação, peso e medidas da avaria) e lote pendente de regularização.

-- Embalagem apontada pelo conferente em cada marcante. Os quatro primeiros valores já existiam (V011).
ALTER TABLE inventory_units DROP CONSTRAINT IF EXISTS inventory_units_embalagem_check;
ALTER TABLE inventory_units ADD CONSTRAINT inventory_units_embalagem_check
    CHECK (embalagem IN ('CAIXA_MADEIRA','PALETE_MADEIRA','BOBINA','ROLO','CAIXA','PALETE','TAMBOR','SACO','FARDO','ENGRADADO','OUTRA'));

-- Divergência: marca, mercadoria ou embalagem diferente do manifesto. Avaria: volume pesado e medido (sem cálculo de m³).
ALTER TABLE devanning_scans DROP CONSTRAINT IF EXISTS devanning_scans_divergence_type_check;
ALTER TABLE devanning_scans ADD CONSTRAINT devanning_scans_divergence_type_check
    CHECK (divergence_type IN ('OK','SOBRA','FALTA','AVARIA','DIVERGENCIA'));
ALTER TABLE devanning_scans
    ADD COLUMN weight_kg   NUMERIC(12,3) CHECK (weight_kg > 0),
    ADD COLUMN length_cm   NUMERIC(8,1)  CHECK (length_cm > 0),
    ADD COLUMN width_cm    NUMERIC(8,1)  CHECK (width_cm > 0),
    ADD COLUMN height_cm   NUMERIC(8,1)  CHECK (height_cm > 0),
    ADD COLUMN measured_by VARCHAR(80),
    ADD COLUMN measured_at TIMESTAMPTZ;

-- Foto pode ser do marcante. DESOVA = contêiner aberto; IDENTIFICACAO = carga não identificada.
ALTER TABLE devanning_photos ADD COLUMN unit_id UUID REFERENCES inventory_units(id);
ALTER TABLE devanning_photos DROP CONSTRAINT IF EXISTS devanning_photos_kind_check;
ALTER TABLE devanning_photos ALTER COLUMN kind TYPE VARCHAR(16);
ALTER TABLE devanning_photos ADD CONSTRAINT devanning_photos_kind_check
    CHECK (kind IN ('LACRE','DESOVA','CARGA','AVARIA','IDENTIFICACAO','PONTO_1','PONTO_2','PONTO_3','PONTO_4','PONTO_5','PONTO_6','PONTO_7'));
CREATE INDEX idx_photos_unit ON devanning_photos (unit_id) WHERE unit_id IS NOT NULL;

-- Carga não identificada: o conferente pede o despachante ou o packing list/BL e o LOTE inteiro fica pendente até regularizar,
-- o que pode levar dias. Lote pendente pode ser armazenado, mas não pode ser agendado, separado nem carregado.
CREATE TABLE devanning_requests (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id   UUID        NOT NULL REFERENCES devanning_sessions(id),
    lot_id       UUID        NOT NULL REFERENCES devanning_lots(id),
    unit_id      UUID        NOT NULL REFERENCES inventory_units(id),
    kind         VARCHAR(16) NOT NULL CHECK (kind IN ('DESPACHANTE', 'PACKING_LIST_BL')),
    status       VARCHAR(12) NOT NULL DEFAULT 'ABERTA' CHECK (status IN ('ABERTA', 'RESOLVIDA', 'CANCELADA')),
    notes        TEXT,
    requested_by VARCHAR(80) NOT NULL,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    answer       TEXT,
    answered_by  VARCHAR(80),
    answered_at  TIMESTAMPTZ,
    CHECK (status <> 'RESOLVIDA' OR (length(trim(COALESCE(answer, ''))) > 0 AND answered_by IS NOT NULL))
);
CREATE UNIQUE INDEX uq_request_aberta ON devanning_requests (lot_id, kind) WHERE status = 'ABERTA';
CREATE INDEX idx_requests_session ON devanning_requests (session_id);
ALTER TABLE devanning_requests ENABLE ROW LEVEL SECURITY;
