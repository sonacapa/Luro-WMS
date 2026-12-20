-- V002: clientes, dispositivos, usuários e sessões (spec, seção 5.3).
-- Senhas, respostas secretas e números de registro ficam só como hash.

CREATE TABLE clients (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_code     VARCHAR(20)  NOT NULL UNIQUE,
    name            VARCHAR(120) NOT NULL,
    tax_id          VARCHAR(20),
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE devices (
    device_id       VARCHAR(80)  PRIMARY KEY,
    kind            VARCHAR(16)  NOT NULL CHECK (kind IN ('COLETOR', 'DESKTOP', 'TV')),
    label           VARCHAR(80),
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
    last_seen_at    TIMESTAMPTZ
);

CREATE TABLE app_users (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    login                VARCHAR(40)  NOT NULL UNIQUE
                         CHECK (login ~ '^[a-z0-9._-]{3,40}$'),
    full_name            VARCHAR(120) NOT NULL,
    role                 VARCHAR(24)  NOT NULL
                         CHECK (role IN ('COLETOR','OPERADOR','COORDENADOR','ADMIN','AUDITOR','GESTOR','GESTOR_TV')),
    responsible_user_id  UUID REFERENCES app_users(id),
    password_hash        TEXT         NOT NULL,
    must_change_password BOOLEAN      NOT NULL DEFAULT TRUE,
    password_changed_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    password_expires_at  TIMESTAMPTZ  NOT NULL,
    secret_question      VARCHAR(160),
    secret_answer_hash   TEXT,
    registration_hash    TEXT,
    recovery_fail_count  SMALLINT     NOT NULL DEFAULT 0,
    anonymized_at        TIMESTAMPTZ,
    failed_login_count   SMALLINT     NOT NULL DEFAULT 0,
    locked_until         TIMESTAMPTZ,
    last_login_at        TIMESTAMPTZ,
    is_active            BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE app_sessions (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID        NOT NULL REFERENCES app_users(id),
    device_id    VARCHAR(80) REFERENCES devices(device_id),
    token_hash   TEXT        NOT NULL UNIQUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at   TIMESTAMPTZ NOT NULL,
    revoked_at   TIMESTAMPTZ
);

CREATE INDEX idx_sessions_user_active ON app_sessions (user_id) WHERE revoked_at IS NULL;
