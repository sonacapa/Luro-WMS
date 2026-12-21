-- V026: desova de contêiner por lote (BL house). Desenho do piloto, com os especialistas em alfândega e operação.
-- Contêiner (sessão): BL master, CE master, lacres declarados (origem e aduaneiro), doca e data prevista.
-- Lote: um por BL house, com CE house, consignatário, regime próprio e quantidade de volumes declarada.
-- Etiquetas (LPN) geradas pelo servidor na contagem, com sequência que nunca se repete.

ALTER TABLE devanning_sessions
    ALTER COLUMN customs_regime DROP NOT NULL,
    ADD COLUMN master_bl             VARCHAR(40),
    ADD COLUMN ce_master             VARCHAR(30),
    ADD COLUMN seal_customs_declared VARCHAR(40),
    ADD COLUMN seal_found            VARCHAR(40),
    ADD COLUMN seal_condition        VARCHAR(12) CHECK (seal_condition IN ('INTEGRO', 'DIVERGENTE', 'ROMPIDO', 'AUSENTE')),
    ADD COLUMN seal_released_by      VARCHAR(80),
    ADD COLUMN seal_fiscal           VARCHAR(120),
    ADD COLUMN seal_release_reason   TEXT,
    ADD COLUMN dock_code             VARCHAR(20),
    ADD COLUMN scheduled_at          TIMESTAMPTZ,
    ADD COLUMN closed_by             VARCHAR(80),
    ADD COLUMN close_justification   TEXT;

CREATE TABLE devanning_lots (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id       UUID          NOT NULL REFERENCES devanning_sessions(id) ON DELETE CASCADE,
    house_bl         VARCHAR(40)   NOT NULL,
    ce_house         VARCHAR(30)   NOT NULL,
    consignee_name   VARCHAR(120)  NOT NULL,
    consignee_tax_id VARCHAR(20),
    customs_regime   customs_regime NOT NULL,
    qty_declared     NUMERIC(14,3) NOT NULL CHECK (qty_declared > 0),
    especie          VARCHAR(30)   NOT NULL DEFAULT 'VOLUME',
    ncm_code         VARCHAR(10),
    dta_number       VARCHAR(40),
    lote_codigo      VARCHAR(40)   NOT NULL,
    UNIQUE (session_id, house_bl)
);

ALTER TABLE devanning_scans
    ADD COLUMN lot_id UUID REFERENCES devanning_lots(id);

ALTER TABLE inventory_units
    ADD COLUMN devanning_lot_id UUID REFERENCES devanning_lots(id);

CREATE SEQUENCE lpn_desova_seq START 1;

ALTER TABLE devanning_lots ENABLE ROW LEVEL SECURITY;
