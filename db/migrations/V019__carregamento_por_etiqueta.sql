-- V019: carregamento por etiqueta (coletor). Registra quem iniciou o carregamento e quem coletou cada LPN.
ALTER TABLE load_appointments
    ADD COLUMN loading_started_by VARCHAR(80);

ALTER TABLE appointment_items
    ADD COLUMN picked_by VARCHAR(80),
    ADD COLUMN picked_at TIMESTAMPTZ;

ALTER TABLE collector_operations DROP CONSTRAINT IF EXISTS collector_operations_operation_check;
ALTER TABLE collector_operations ADD CONSTRAINT collector_operations_operation_check
    CHECK (operation IN ('CARREGAMENTO','CHEGADA','INICIO_CARREGAMENTO','COLETA_ETIQUETA','ENDERECAMENTO','TRANSFERENCIA'));
-- CARREGAMENTO ficou para registros do fluxo antigo (3-way), que foi substituído por esta versão.
