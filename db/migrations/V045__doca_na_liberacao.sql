-- V045: o agendamento não prende doca. Ela é definida quando o veículo é liberado: automática, escolhida ou sem doca.
-- docas do terminal: nulo = ainda não informado (o sistema usa as que já apareceram); lista vazia = o terminal não tem docas.
ALTER TABLE terminal_profile ADD COLUMN docas TEXT[] CHECK (cardinality(docas) <= 100);

-- Quem ainda não foi liberado deixa de ter doca marcada.
UPDATE load_appointments SET dock_code = NULL, updated_at = NOW() WHERE status IN ('AGENDADO', 'NO_PATIO', 'NO_SHOW') AND dock_code IS NOT NULL;
