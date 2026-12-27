-- V046: a lista de desovas soma as etiquetas de cada contêiner. Sem este índice o banco lê a tabela inteira de etiquetas uma vez por contêiner.
CREATE INDEX IF NOT EXISTS idx_units_devanning_session ON inventory_units (devanning_session_id) WHERE devanning_session_id IS NOT NULL;
