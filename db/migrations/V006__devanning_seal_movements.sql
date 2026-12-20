-- V006: desova, divergências, lacres e movimentações (spec, seção 5.9).

CREATE TABLE devanning_scans (
    id                BIGSERIAL PRIMARY KEY,
    session_id        UUID         NOT NULL REFERENCES devanning_sessions(id),
    unit_id           UUID REFERENCES inventory_units(id),
    lpn               VARCHAR(64)  NOT NULL,
    divergence_type   VARCHAR(16)  NOT NULL DEFAULT 'OK'
                      CHECK (divergence_type IN ('OK','SOBRA','FALTA','AVARIA')),
    qty_expected      NUMERIC(14,3),
    qty_counted       NUMERIC(14,3),
    notes             TEXT,
    photo_url         TEXT,
    idempotency_key   UUID         NOT NULL UNIQUE,
    scanned_by        VARCHAR(80)  NOT NULL,
    device_id         VARCHAR(80),
    scanned_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_scans_session ON devanning_scans (session_id, scanned_at);

CREATE TABLE seal_events (
    id              BIGSERIAL PRIMARY KEY,
    seal_number     VARCHAR(40)  NOT NULL,
    session_id      UUID REFERENCES devanning_sessions(id),
    appointment_id  UUID REFERENCES load_appointments(id),
    event_type      VARCHAR(16)  NOT NULL
                    CHECK (event_type IN ('APLICADO','VERIFICADO','ROMPIDO','SUBSTITUIDO')),
    actor_user      VARCHAR(80)  NOT NULL,
    device_id       VARCHAR(80),
    occurred_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CHECK (session_id IS NOT NULL OR appointment_id IS NOT NULL)
);

CREATE TABLE unit_movements (
    id              BIGSERIAL PRIMARY KEY,
    unit_id         UUID         NOT NULL REFERENCES inventory_units(id),
    from_slot_id    UUID REFERENCES warehouse_slots(id),
    to_slot_id      UUID REFERENCES warehouse_slots(id),
    movement_type   VARCHAR(24)  NOT NULL
                    CHECK (movement_type IN ('DESOVA_ENDERECAMENTO','PUTAWAY','TRANSFERENCIA',
                                             'PICK','CARGA','AJUSTE')),
    idempotency_key UUID         UNIQUE,
    actor_user      VARCHAR(80)  NOT NULL,
    device_id       VARCHAR(80),
    occurred_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_movements_unit_time ON unit_movements (unit_id, occurred_at DESC);
