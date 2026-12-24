-- V035: posição liberada na expedição e confirmação aduaneira antes de abrir o contêiner.

-- Carga expedida não ocupa posição. O histórico de onde ela estava continua em unit_movements.
UPDATE inventory_units SET current_slot_id = NULL, updated_at = NOW() WHERE status = 'EXPEDIDA' AND current_slot_id IS NOT NULL;

-- IN RFB 800/2007, art. 36: só inicia a desunitização sem bloqueio registrado e, no CE genérico, com a desconsolidação concluída.
-- Quem confirma é a coordenação; o conferente só rompe o lacre depois disso.
ALTER TABLE devanning_sessions
    ADD COLUMN customs_check_type      VARCHAR(12) CHECK (customs_check_type IN ('DIRETO', 'CONSOLIDADO')),
    ADD COLUMN customs_check_reference TEXT,
    ADD COLUMN customs_checked_by      VARCHAR(80),
    ADD COLUMN customs_checked_at      TIMESTAMPTZ,
    ADD CONSTRAINT devanning_customs_check_completo
        CHECK (customs_checked_at IS NULL OR (customs_check_type IS NOT NULL AND customs_check_reference IS NOT NULL AND customs_checked_by IS NOT NULL));

-- Consulta de posição livre, mapa e agendamento da etiqueta.
CREATE INDEX IF NOT EXISTS idx_units_current_slot ON inventory_units (current_slot_id) WHERE current_slot_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_items_unit ON appointment_items (unit_id);
