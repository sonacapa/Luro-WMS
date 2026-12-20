-- V011: embalagem da carga (spec, seção 5.7). Usada pelo mapa 3D para desenhar caixa, palete, bobina ou rolo.
-- Valor livre até o cadastro de produtos existir: NULL = não informado.

ALTER TABLE inventory_units
    ADD COLUMN embalagem VARCHAR(20)
        CHECK (embalagem IN ('CAIXA_MADEIRA', 'PALETE_MADEIRA', 'BOBINA', 'ROLO'));
