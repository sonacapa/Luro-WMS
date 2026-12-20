-- V015: dados do agendamento e do lote (spec, seções 5.7 e 9.5).
-- Agendamento: transportadora e tipo de veículo (a placa e a janela já existem).
-- Carga: número do lote e quantidade de volumes nesta posição.
ALTER TABLE load_appointments
    ADD COLUMN transportadora VARCHAR(80),
    ADD COLUMN veiculo        VARCHAR(30);

ALTER TABLE inventory_units
    ADD COLUMN lote_codigo VARCHAR(40),
    ADD COLUMN volumes     NUMERIC(14,3) CHECK (volumes IS NULL OR volumes > 0);

CREATE INDEX idx_units_lote ON inventory_units (lote_codigo);
