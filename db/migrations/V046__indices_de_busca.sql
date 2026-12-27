-- V046: índices que faltavam nas buscas do dia a dia. Não muda nenhum dado.
-- Lista de desovas: somava as etiquetas de cada contêiner lendo a tabela inteira uma vez por contêiner.
CREATE INDEX IF NOT EXISTS idx_units_devanning_session ON inventory_units (devanning_session_id) WHERE devanning_session_id IS NOT NULL;
-- Troca de etiqueta: acha as novas a partir da antiga.
CREATE INDEX IF NOT EXISTS idx_units_lpn_anterior ON inventory_units (lpn_anterior) WHERE lpn_anterior IS NOT NULL;
-- Registro de ações por período. Esta tabela só cresce.
CREATE INDEX IF NOT EXISTS idx_audit_occurred ON audit_logs (occurred_at);
-- Lote pelo número: o índice único só cobre os de 7 dígitos.
CREATE INDEX IF NOT EXISTS idx_devanning_lots_lote ON devanning_lots (lote_codigo);
-- Faltas, sobras e avarias de cada lote.
CREATE INDEX IF NOT EXISTS idx_scans_lot ON devanning_scans (lot_id) WHERE lot_id IS NOT NULL;
-- Nome curto da posição: confere se o rack se repete em outra rua.
CREATE INDEX IF NOT EXISTS idx_racks_code ON warehouse_racks (rack_code);
