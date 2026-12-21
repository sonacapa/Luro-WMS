-- V028: etiqueta cancelada não é apagada. Fica com status CANCELADA, mantendo o histórico (nada se perde).
ALTER TYPE unit_status ADD VALUE IF NOT EXISTS 'CANCELADA';
