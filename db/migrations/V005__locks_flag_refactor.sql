-- V005: travas (bloqueios) como contador, não como status (spec, seções 4 C1/C5 e 5.8).
-- A baixa é por UPDATE com motivo obrigatório (C5): nunca DELETE.

CREATE TABLE unit_locks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    unit_id         UUID         NOT NULL REFERENCES inventory_units(id),
    lock_type       lock_type    NOT NULL,
    reference_code  VARCHAR(60),
    reason          TEXT         NOT NULL CHECK (length(trim(reason)) > 0),
    evidence_url    TEXT,
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
    applied_by      VARCHAR(80)  NOT NULL,
    applied_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    released_by     VARCHAR(80),
    released_at     TIMESTAMPTZ,
    unlock_reason   TEXT,
    CONSTRAINT chk_lock_release CHECK (
        (is_active AND released_at IS NULL)
        OR (NOT is_active AND released_at IS NOT NULL
            AND unlock_reason IS NOT NULL AND length(trim(unlock_reason)) > 0)
    )
);

-- Regra atual: uma trava ativa de cada tipo por unidade.
-- Decisão em aberto (seção 16, item 3): se houver duas BLOQ_DTA, trocar para (unit_id, lock_type, reference_code).
CREATE UNIQUE INDEX uq_unit_lock_active ON unit_locks (unit_id, lock_type) WHERE is_active;

-- Trigger só mantém o contador. Não altera o status operacional da unidade.
CREATE OR REPLACE FUNCTION fn_sync_unit_locks()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_unit_id    UUID;
    v_active_cnt INTEGER;
BEGIN
    v_unit_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.unit_id ELSE NEW.unit_id END;

    SELECT COUNT(*) INTO v_active_cnt
    FROM unit_locks
    WHERE unit_id = v_unit_id AND is_active = TRUE;

    UPDATE inventory_units
    SET active_locks_count = v_active_cnt,
        row_version = row_version + 1,
        updated_at = NOW()
    WHERE id = v_unit_id;

    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER trg_sync_unit_locks
AFTER INSERT OR UPDATE OR DELETE ON unit_locks
FOR EACH ROW EXECUTE FUNCTION fn_sync_unit_locks();
