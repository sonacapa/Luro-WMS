-- V003: layout do armazém (spec, seção 5.4).
-- Zona > rua > rack > posição (warehouse_slots). Posição tem endereço único (slot_code).

CREATE TABLE warehouse_zones (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    zone_code       VARCHAR(24)  NOT NULL UNIQUE,
    name            VARCHAR(80)  NOT NULL,
    zone_type       zone_type    NOT NULL DEFAULT 'ARMAZENAGEM',
    is_bonded       BOOLEAN      NOT NULL DEFAULT FALSE,   -- alfandegado (R-03)
    client_id       UUID REFERENCES clients(id),           -- NULL = área comum
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE
);

CREATE TABLE warehouse_streets (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    zone_id         UUID          NOT NULL REFERENCES warehouse_zones(id),
    street_code     VARCHAR(24)   NOT NULL,
    pos_x           NUMERIC(10,2) NOT NULL DEFAULT 0,
    pos_y           NUMERIC(10,2) NOT NULL DEFAULT 0,
    rotation_deg    NUMERIC(6,2)  NOT NULL DEFAULT 0,
    is_active       BOOLEAN       NOT NULL DEFAULT TRUE,
    UNIQUE (zone_id, street_code)
);

CREATE TABLE warehouse_racks (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    street_id           UUID          NOT NULL REFERENCES warehouse_streets(id),
    rack_code           VARCHAR(24)   NOT NULL,
    rack_type           rack_type     NOT NULL DEFAULT 'PRATELEIRA',
    levels_count        SMALLINT      NOT NULL CHECK (levels_count BETWEEN 1 AND 20),
    positions_per_level SMALLINT      NOT NULL CHECK (positions_per_level BETWEEN 1 AND 50),
    pos_x               NUMERIC(10,2) NOT NULL DEFAULT 0,
    pos_y               NUMERIC(10,2) NOT NULL DEFAULT 0,
    rotation_deg        NUMERIC(6,2)  NOT NULL DEFAULT 0,
    width_m             NUMERIC(6,2)  NOT NULL CHECK (width_m > 0),
    depth_m             NUMERIC(6,2)  NOT NULL CHECK (depth_m > 0),
    height_m            NUMERIC(6,2)  NOT NULL CHECK (height_m > 0),
    capacity_kg_pos     NUMERIC(12,2),
    is_active           BOOLEAN       NOT NULL DEFAULT TRUE,
    UNIQUE (street_id, rack_code)
);

CREATE TABLE warehouse_slots (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slot_code       VARCHAR(60)   NOT NULL UNIQUE,
    zone_code       VARCHAR(24)   NOT NULL,
    street_code     VARCHAR(24)   NOT NULL,
    zone_id         UUID          NOT NULL REFERENCES warehouse_zones(id),
    rack_id         UUID REFERENCES warehouse_racks(id),
    slot_type       slot_type     NOT NULL DEFAULT 'RACK',
    level_no        SMALLINT,
    position_no     SMALLINT,
    pos_x           NUMERIC(10,2) NOT NULL DEFAULT 0,
    pos_y           NUMERIC(10,2) NOT NULL DEFAULT 0,
    pos_z           NUMERIC(10,2) NOT NULL DEFAULT 0,
    capacity_kg     NUMERIC(12,2),
    is_active       BOOLEAN       NOT NULL DEFAULT TRUE,
    CONSTRAINT uq_slot_rack_pos UNIQUE (rack_id, level_no, position_no)
);

CREATE INDEX idx_slots_zone_street ON warehouse_slots (zone_id, street_code);
CREATE INDEX idx_slots_rack_level  ON warehouse_slots (rack_id, level_no, position_no);
