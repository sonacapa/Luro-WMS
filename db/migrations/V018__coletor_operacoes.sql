-- V018: operações do coletor (spec, seções 8.1 e 11). Cada mutação traz uma Idempotency-Key.
-- Repetir a mesma chave devolve o resultado guardado, sem gravar de novo (replay seguro).
CREATE TABLE collector_operations (
    id               BIGSERIAL PRIMARY KEY,
    idempotency_key  UUID         NOT NULL UNIQUE,
    operation        VARCHAR(24)  NOT NULL
                     CHECK (operation IN ('CARREGAMENTO','ENDERECAMENTO','TRANSFERENCIA')),
    actor_user       VARCHAR(80)  NOT NULL,
    device_id        VARCHAR(80),
    result           JSONB        NOT NULL,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

ALTER TABLE collector_operations ENABLE ROW LEVEL SECURITY;
