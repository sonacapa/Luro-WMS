-- V045: cadastro das docas do terminal, cada uma para carregamento, desova ou as duas coisas.
-- O agendamento não prende doca: ela é definida quando o veículo é liberado. Sem nenhuma doca cadastrada, o terminal libera sem doca.
CREATE TABLE terminal_docks (
    id         UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    nome       VARCHAR(20)  NOT NULL UNIQUE CHECK (nome = UPPER(TRIM(nome)) AND nome <> ''),
    uso        VARCHAR(12)  NOT NULL CHECK (uso IN ('CARREGAMENTO', 'DESOVA', 'MISTA')),
    updated_by VARCHAR(80)  NOT NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
ALTER TABLE terminal_docks ENABLE ROW LEVEL SECURITY;

-- As docas que já aparecem no sistema entram como mistas, para nada deixar de funcionar.
INSERT INTO terminal_docks (nome, uso, updated_by)
SELECT DISTINCT UPPER(TRIM(d.doca)), 'MISTA', 'sistema'
FROM (SELECT dock_code AS doca FROM load_appointments UNION SELECT dock_code FROM devanning_sessions) d
WHERE TRIM(d.doca) <> '';

-- Quem ainda não foi liberado deixa de ter doca marcada.
UPDATE load_appointments SET dock_code = NULL, updated_at = NOW() WHERE status IN ('AGENDADO', 'NO_PATIO', 'NO_SHOW') AND dock_code IS NOT NULL;
