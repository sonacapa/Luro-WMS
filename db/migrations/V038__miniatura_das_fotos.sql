-- V038: miniatura gravada junto com a foto. As listas carregam só a miniatura; a foto inteira vem ao tocar.
ALTER TABLE devanning_photos ADD COLUMN thumb_jpeg BYTEA;
ALTER TABLE unit_damages     ADD COLUMN thumb_jpeg BYTEA;
-- A lista de finalizados mostra só as últimas 48 horas.
CREATE INDEX idx_devanning_closed_at ON devanning_sessions (closed_at) WHERE status = 'CONCLUIDA';
