-- V004: unidades (LPN), sessões de desova, agendamentos e lotes (spec, seções 5.7 e 5.6).
-- Tabelas criadas no formato final: o banco é novo, não há migração a partir da v1.

CREATE TABLE devanning_sessions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id         UUID REFERENCES clients(id),
    container_no      VARCHAR(20)  NOT NULL,
    seal_number       VARCHAR(40),
    customs_regime    customs_regime NOT NULL,              -- R-01: herdado pelas unidades
    dta_number        VARCHAR(40),
    dta_expires_at    DATE,                                 -- prazo da DTA (alerta, R-07)
    dta_status        VARCHAR(16) NOT NULL DEFAULT 'PENDENTE'
                      CHECK (dta_status IN ('PENDENTE','AVERBADA','VENCIDA','CANCELADA')),
    status            devanning_status NOT NULL DEFAULT 'ABERTA',
    opened_by         VARCHAR(80)  NOT NULL,
    opened_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    closed_at         TIMESTAMPTZ
);

CREATE TABLE inventory_units (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lpn                  VARCHAR(64)    NOT NULL UNIQUE,
    client_id            UUID REFERENCES clients(id),
    status               unit_status    NOT NULL DEFAULT 'DESOVA_PENDENTE',
    customs_regime       customs_regime NOT NULL,
    dta_number           VARCHAR(40),
    devanning_session_id UUID REFERENCES devanning_sessions(id),
    current_slot_id      UUID REFERENCES warehouse_slots(id),
    active_locks_count   INTEGER        NOT NULL DEFAULT 0 CHECK (active_locks_count >= 0),
    net_weight_kg        NUMERIC(12,3),
    volume_m3            NUMERIC(10,3),
    ncm_code             VARCHAR(10),
    bl_number            VARCHAR(40),
    uom                  VARCHAR(10)    NOT NULL DEFAULT 'UN',
    row_version          BIGINT         NOT NULL DEFAULT 1,
    last_movement_at     TIMESTAMPTZ,
    created_at           TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_units_client_status ON inventory_units (client_id, status);
CREATE INDEX idx_units_regime_dta    ON inventory_units (customs_regime, dta_number);

CREATE TABLE load_appointments (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_code     VARCHAR(30)  NOT NULL UNIQUE,
    client_id            UUID REFERENCES clients(id),
    plate                VARCHAR(10)  NOT NULL,
    dock_code            VARCHAR(20),
    status               appointment_status NOT NULL DEFAULT 'AGENDADO',
    scheduled_window_at  TIMESTAMPTZ  NOT NULL,
    arrived_at           TIMESTAMPTZ,
    called_to_dock_at    TIMESTAMPTZ,                       -- NO_PATIO -> EM_DOCA (seção 7.2)
    loading_started_at   TIMESTAMPTZ,                       -- primeira bipagem (CARREGANDO)
    loading_finished_at  TIMESTAMPTZ,                       -- entrada em CONFERIDO ou FINALIZADO
    row_version          BIGINT       NOT NULL DEFAULT 1,
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE load_lots (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id  UUID          NOT NULL REFERENCES load_appointments(id) ON DELETE CASCADE,
    lot_code        VARCHAR(40)   NOT NULL,
    quantity        NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
    uom             VARCHAR(10)   NOT NULL DEFAULT 'UN',
    status          VARCHAR(20)   NOT NULL DEFAULT 'PENDENTE'
                    CHECK (status IN ('PENDENTE','EM_CARREGAMENTO','CARREGADO','CANCELADO')),
    loaded_at       TIMESTAMPTZ,
    UNIQUE (appointment_id, lot_code)
);

CREATE TABLE appointment_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id  UUID          NOT NULL REFERENCES load_appointments(id) ON DELETE CASCADE,
    unit_id         UUID          NOT NULL REFERENCES inventory_units(id),
    lot_id          UUID REFERENCES load_lots(id),
    expected_qty    NUMERIC(14,3) NOT NULL DEFAULT 1 CHECK (expected_qty > 0),
    picked_qty      NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (picked_qty >= 0),
    UNIQUE (appointment_id, unit_id)
);

CREATE INDEX idx_items_lot ON appointment_items (lot_id);

-- R-03: regime alfandegado só em posição de zona alfandegada (spec, seção 5.6).
-- Lista de regimes ainda é decisão em aberto (seção 16, item 1).
CREATE OR REPLACE FUNCTION fn_check_bonded_placement()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_bonded BOOLEAN;
BEGIN
    IF NEW.current_slot_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT z.is_bonded INTO v_bonded
    FROM warehouse_slots ws
    JOIN warehouse_zones z ON z.id = ws.zone_id
    WHERE ws.id = NEW.current_slot_id;

    IF NEW.customs_regime IN ('DTA', 'IMPORTACAO', 'ENTREPOSTO', 'TRANSBORDO')
       AND COALESCE(v_bonded, FALSE) = FALSE THEN
        RAISE EXCEPTION 'REGIME_EXIGE_ZONA_ALFANDEGADA (lpn=%)', NEW.lpn;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_check_bonded_placement
BEFORE INSERT OR UPDATE OF current_slot_id, customs_regime ON inventory_units
FOR EACH ROW EXECUTE FUNCTION fn_check_bonded_placement();
