-- V007: auditoria imutável e outbox (spec, seção 5.10 e C10).
-- Trigger bloqueia UPDATE/DELETE. A revogação de grants fica para o deploy (seção 14).

CREATE TABLE audit_logs (
    id           BIGSERIAL PRIMARY KEY,
    entity       VARCHAR(40)  NOT NULL,
    entity_id    TEXT         NOT NULL,
    action       VARCHAR(40)  NOT NULL,
    actor_user   VARCHAR(80),                 -- login, definido por app.actor_user
    actor_name   VARCHAR(120),                -- nome no momento da ação
    device_id    VARCHAR(80),
    details      JSONB        NOT NULL DEFAULT '{}'::jsonb,
    occurred_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_entity ON audit_logs (entity, entity_id, occurred_at);

CREATE OR REPLACE FUNCTION fn_block_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'AUDITORIA_IMUTAVEL';
END;
$$;

CREATE TRIGGER trg_audit_no_update
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION fn_block_audit_mutation();

-- Auditoria de travas. Ator vem de app.actor_user / app.actor_name (definido pela API na transação).
CREATE OR REPLACE FUNCTION fn_audit_unit_lock()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, details)
    VALUES (
        'unit_locks',
        NEW.id::text,
        TG_OP,
        current_setting('app.actor_user', true),
        current_setting('app.actor_name', true),
        jsonb_build_object('unit_id', NEW.unit_id, 'lock_type', NEW.lock_type, 'is_active', NEW.is_active)
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_audit_unit_lock
AFTER INSERT OR UPDATE ON unit_locks
FOR EACH ROW EXECUTE FUNCTION fn_audit_unit_lock();

-- Auditoria de mudança de status operacional da unidade.
CREATE OR REPLACE FUNCTION fn_audit_unit_status()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name, details)
    VALUES (
        'inventory_units',
        NEW.id::text,
        'STATUS_CHANGED',
        current_setting('app.actor_user', true),
        current_setting('app.actor_name', true),
        jsonb_build_object('lpn', NEW.lpn, 'from', OLD.status, 'to', NEW.status)
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_audit_unit_status
AFTER UPDATE OF status ON inventory_units
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION fn_audit_unit_status();

-- Outbox: toda mutação grava o evento na mesma transação (R-10). O worker publica no WebSocket.
CREATE TABLE outbox_events (
    id            BIGSERIAL PRIMARY KEY,
    topic         VARCHAR(40)  NOT NULL,      -- UNIT_LOCKED, UNIT_MOVED, DOCK_UPDATED, LOAD_COMPLETED, LAYOUT_PUBLISHED
    payload       JSONB        NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    published_at  TIMESTAMPTZ
);

CREATE INDEX idx_outbox_pending ON outbox_events (id) WHERE published_at IS NULL;
