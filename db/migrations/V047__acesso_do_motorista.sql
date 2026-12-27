-- V047: o motorista acompanha o próprio agendamento pelo celular. Entra com a placa e o celular informados no agendamento, sem conta nem senha.
-- Agendamento de antes desta versão fica sem celular: nele o motorista não entra até a equipe informar.
ALTER TABLE load_appointments
    ADD COLUMN motorista_nome        VARCHAR(80),
    ADD COLUMN motorista_celular     VARCHAR(11) CHECK (motorista_celular ~ '^[1-9][0-9]9[0-9]{8}$'),
    ADD COLUMN motorista_viu_em      TIMESTAMPTZ,
    ADD COLUMN motorista_a_caminho_em TIMESTAMPTZ;
CREATE INDEX idx_appointments_motorista ON load_appointments (motorista_celular) WHERE motorista_celular IS NOT NULL;

-- Um aparelho por celular: o primeiro que entra fica valendo, até a equipe autorizar outro. Guarda só o resumo (hash) da chave de acesso.
CREATE TABLE driver_devices (
    id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    celular      VARCHAR(11) NOT NULL,
    token_hash   CHAR(64)    NOT NULL UNIQUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at   TIMESTAMPTZ,
    revoked_by   VARCHAR(80)
);
CREATE UNIQUE INDEX uq_driver_device_ativo ON driver_devices (celular) WHERE revoked_at IS NULL;
ALTER TABLE driver_devices ENABLE ROW LEVEL SECURITY;

-- Tentativas de entrada, por placa e por origem (a origem fica como hash). Passou do limite, trava por 15 minutos.
CREATE TABLE driver_attempts (
    chave   VARCHAR(80) PRIMARY KEY,
    falhas  INT         NOT NULL,
    desde   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE driver_attempts ENABLE ROW LEVEL SECURITY;
