-- V031: desova na ordem da operação: manifesto e etiquetas -> lacre conferido e rompido -> conferência por bipagem -> 7 pontos.
-- Etiqueta gerada antes da desova fica "aguarda_conferencia": não conta como volume desovado e não pode ser endereçada até ser bipada.

-- Dados do manifesto do contêiner.
ALTER TABLE devanning_sessions
    ADD COLUMN container_type     VARCHAR(10),
    ADD COLUMN carrier_name       VARCHAR(80),
    ADD COLUMN vessel_name        VARCHAR(80),
    ADD COLUMN voyage             VARCHAR(20),
    ADD COLUMN origin_port        VARCHAR(60),
    ADD COLUMN gross_weight_kg    NUMERIC(12,3) CHECK (gross_weight_kg > 0),
    ADD COLUMN tare_kg            NUMERIC(12,3) CHECK (tare_kg > 0),
    ADD COLUMN seal_customs_found VARCHAR(40),
    ADD COLUMN seal_broken_at     TIMESTAMPTZ,
    ADD COLUMN seal_broken_by     VARCHAR(80);

-- Dados do manifesto de cada BL house.
ALTER TABLE devanning_lots
    ADD COLUMN cargo_description TEXT,
    ADD COLUMN shipping_marks    VARCHAR(200),
    ADD COLUMN gross_weight_kg   NUMERIC(12,3) CHECK (gross_weight_kg > 0),
    ADD COLUMN wood_packaging    BOOLEAN,
    ADD COLUMN imo_class         VARCHAR(10);

ALTER TABLE inventory_units
    ADD COLUMN aguarda_conferencia BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN conferida_em        TIMESTAMPTZ,
    ADD COLUMN conferida_por       VARCHAR(80);

CREATE INDEX idx_units_devanning_lot ON inventory_units (devanning_lot_id) WHERE devanning_lot_id IS NOT NULL;

ALTER TABLE devanning_scans
    ADD COLUMN damage_type VARCHAR(16) CHECK (damage_type IN ('AMASSADA', 'MOLHADA', 'RASGADA', 'CONTAMINADA', 'OUTRA'));

-- Vistoria de 7 pontos do contêiner vazio. Resposta refeita não apaga a anterior: fica cancelada.
CREATE TABLE devanning_inspections (
    id           BIGSERIAL PRIMARY KEY,
    session_id   UUID        NOT NULL REFERENCES devanning_sessions(id) ON DELETE CASCADE,
    point_no     SMALLINT    NOT NULL CHECK (point_no BETWEEN 1 AND 7),
    is_ok        BOOLEAN     NOT NULL,
    notes        TEXT,
    inspected_by VARCHAR(80) NOT NULL,
    inspected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    cancelada    BOOLEAN     NOT NULL DEFAULT FALSE,
    CHECK (is_ok OR length(trim(COALESCE(notes, ''))) > 0)
);
CREATE UNIQUE INDEX uq_inspection_point ON devanning_inspections (session_id, point_no) WHERE NOT cancelada;

CREATE TABLE devanning_photos (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID        NOT NULL REFERENCES devanning_sessions(id) ON DELETE CASCADE,
    lot_id     UUID REFERENCES devanning_lots(id) ON DELETE CASCADE,
    kind       VARCHAR(12) NOT NULL CHECK (kind IN ('LACRE', 'CARGA', 'AVARIA', 'PONTO_1', 'PONTO_2', 'PONTO_3', 'PONTO_4', 'PONTO_5', 'PONTO_6', 'PONTO_7')),
    image_jpeg BYTEA       NOT NULL,
    taken_by   VARCHAR(80) NOT NULL,
    taken_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    cancelada  BOOLEAN     NOT NULL DEFAULT FALSE
);
CREATE INDEX idx_photos_session ON devanning_photos (session_id);

ALTER TABLE devanning_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE devanning_photos      ENABLE ROW LEVEL SECURITY;

ALTER TABLE collector_operations DROP CONSTRAINT IF EXISTS collector_operations_operation_check;
ALTER TABLE collector_operations ADD CONSTRAINT collector_operations_operation_check
    CHECK (operation IN ('CARREGAMENTO','CHEGADA','INICIO_CARREGAMENTO','COLETA_ETIQUETA','SEPARACAO','ENDERECAMENTO','TRANSFERENCIA',
                         'DESOVA_ETIQUETA','DESOVA_DIVERGENCIA','DESOVA_LACRE','DESOVA_ETIQUETAS_LOTE','DESOVA_ROMPER_LACRE','DESOVA_CONFERENCIA'));

-- Contêineres fictícios da V030 (MBL-PEND-*): completa o manifesto, sem tocar em desova que já tenha etiqueta.
UPDATE devanning_sessions s
SET container_type = '40HC', carrier_name = 'Armador de exemplo', vessel_name = 'Navio Exemplo', voyage = '601E',
    origin_port = 'Shanghai', gross_weight_kg = 18400, tare_kg = 3900,
    seal_customs_declared = 'RFB-' || right(s.seal_number, 4)
WHERE s.master_bl LIKE 'MBL-PEND-%' AND s.status = 'ABERTA'
  AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.devanning_session_id = s.id);

UPDATE devanning_lots l
SET lote_codigo = '28' || split_part(l.house_bl, '-', 3) || lpad(split_part(l.house_bl, '-', 4), 3, '0'),
    cargo_description = CASE l.especie WHEN 'CAIXA' THEN 'Peças e acessórios' WHEN 'PALETE' THEN 'Material elétrico' ELSE 'Chapa laminada' END,
    shipping_marks = 'MARCA ' || l.house_bl, gross_weight_kg = l.qty_declared * 250, wood_packaging = (l.especie = 'PALETE')
FROM devanning_sessions s
WHERE s.id = l.session_id AND s.master_bl LIKE 'MBL-PEND-%' AND s.status = 'ABERTA'
  AND l.house_bl ~ '^HBL-PEND-[0-9]+-[0-9]+$'
  AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.devanning_session_id = s.id);
