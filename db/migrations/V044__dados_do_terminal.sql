-- V044: identificação do terminal que usa o sistema, para os documentos que ele emite (termo de avaria). Uma linha só.
-- Sem linha, ou com campo vazio, o documento traz o espaço para o carimbo.
CREATE TABLE terminal_profile (
    id         BOOLEAN      PRIMARY KEY DEFAULT TRUE CHECK (id),
    nome       VARCHAR(120),
    cnpj       VARCHAR(14)  CHECK (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
    endereco   VARCHAR(200),
    logo       BYTEA        CHECK (octet_length(logo) <= 614400),
    updated_by VARCHAR(80)  NOT NULL,
    updated_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
ALTER TABLE terminal_profile ENABLE ROW LEVEL SECURITY;
