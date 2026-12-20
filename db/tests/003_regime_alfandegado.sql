-- Regime alfandegado só em zona alfandegada (spec, seção 5.6 e R-03).

INSERT INTO warehouse_zones (zone_code, name, is_bonded)
VALUES ('TESTE_NAO_ALF', 'Teste não alfandegado', FALSE),
       ('TESTE_ALF', 'Teste alfandegado', TRUE);

INSERT INTO warehouse_streets (zone_id, street_code)
SELECT id, 'RT' FROM warehouse_zones WHERE zone_code IN ('TESTE_NAO_ALF', 'TESTE_ALF');

INSERT INTO warehouse_slots (slot_code, zone_code, street_code, zone_id, slot_type)
SELECT 'TESTE-NAO-ALF-01', 'TESTE_NAO_ALF', 'RT', id, 'RACK'
FROM warehouse_zones WHERE zone_code = 'TESTE_NAO_ALF';

INSERT INTO warehouse_slots (slot_code, zone_code, street_code, zone_id, slot_type)
SELECT 'TESTE-ALF-01', 'TESTE_ALF', 'RT', id, 'RACK'
FROM warehouse_zones WHERE zone_code = 'TESTE_ALF';

-- DTA em zona não alfandegada: recusado.
SELECT test_expect_error(
    $sql$ INSERT INTO inventory_units (lpn, customs_regime, current_slot_id)
          SELECT 'LPN-TESTE-DTA-1', 'DTA', id FROM warehouse_slots WHERE slot_code = 'TESTE-NAO-ALF-01' $sql$,
    'REGIME_EXIGE_ZONA_ALFANDEGADA',
    'DTA em zona não alfandegada deve ser recusada');

-- DTA em zona alfandegada: aceito.
INSERT INTO inventory_units (lpn, customs_regime, current_slot_id)
SELECT 'LPN-TESTE-DTA-2', 'DTA', id FROM warehouse_slots WHERE slot_code = 'TESTE-ALF-01';

SELECT test_assert(
    EXISTS (SELECT 1 FROM inventory_units WHERE lpn = 'LPN-TESTE-DTA-2'),
    'DTA em zona alfandegada deve ser aceita');

-- Regime NACIONAL não exige zona alfandegada.
INSERT INTO inventory_units (lpn, customs_regime, current_slot_id)
SELECT 'LPN-TESTE-NAC-1', 'NACIONAL', id FROM warehouse_slots WHERE slot_code = 'TESTE-NAO-ALF-01';

SELECT test_assert(
    EXISTS (SELECT 1 FROM inventory_units WHERE lpn = 'LPN-TESTE-NAC-1'),
    'regime NACIONAL deve aceitar zona não alfandegada');
