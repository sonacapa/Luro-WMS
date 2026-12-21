-- V020: área de separação (spec, seção 7). Carga separada = unidade parada numa posição da área de separação.
-- A área será desenhada no mapa; até lá, o carregamento fica bloqueado para cargas que não estão nela.
ALTER TYPE zone_type ADD VALUE IF NOT EXISTS 'SEPARACAO';
ALTER TYPE slot_type ADD VALUE IF NOT EXISTS 'SEPARACAO';
