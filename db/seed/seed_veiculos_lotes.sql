-- Veículos de teste para o coletor: 3 agendamentos com 4, 2 e 1 lotes (3 etiquetas por lote).
-- As etiquetas saem do estoque disponível nas prateleiras (não estão na Heap). Roda uma vez: se o agendamento já existe, não faz nada.
DO $$
DECLARE
  cfg record;
  v_app uuid;
  v_unit record;
  n int;
BEGIN
  IF EXISTS (SELECT 1 FROM load_appointments WHERE appointment_code = 'AGD-LOTE-A') THEN
    RETURN;
  END IF;

  FOR cfg IN
    SELECT * FROM (VALUES
      ('AGD-LOTE-A', 'DOCA-04', 'LTA0A01', 'Transportadora Alfa', 4, 1),
      ('AGD-LOTE-B', 'DOCA-05', 'LTB0B02', 'Transportadora Beta', 2, 2),
      ('AGD-LOTE-C', 'DOCA-06', 'LTC0C03', 'Transportadora Gama', 1, 3)
    ) AS t(codigo, doca, placa, transp, lotes, hora)
  LOOP
    INSERT INTO load_appointments (appointment_code, plate, dock_code, status, scheduled_window_at, transportadora, veiculo)
    VALUES (cfg.codigo, cfg.placa, cfg.doca, 'AGENDADO', NOW() + make_interval(hours => cfg.hora), cfg.transp, 'Carreta')
    RETURNING id INTO v_app;

    FOR n IN 1..cfg.lotes LOOP
      FOR v_unit IN
        SELECT u.id FROM inventory_units u
        WHERE u.status = 'DISPONIVEL'
          AND u.current_slot_id IS NOT NULL
          AND u.active_locks_count = 0
          AND NOT EXISTS (SELECT 1 FROM appointment_items ai WHERE ai.unit_id = u.id)
          AND u.current_slot_id NOT IN (
            SELECT s.id FROM warehouse_slots s JOIN warehouse_zones z ON z.id = s.zone_id WHERE z.zone_type = 'SEPARACAO')
        ORDER BY u.id
        LIMIT 3
      LOOP
        UPDATE inventory_units
        SET status = 'RESERVADA_CARGA', lote_codigo = cfg.codigo || '-L' || n,
            volumes = COALESCE(volumes, 1), updated_at = NOW()
        WHERE id = v_unit.id;
        INSERT INTO appointment_items (appointment_id, unit_id, expected_qty, picked_qty)
        VALUES (v_app, v_unit.id, 1, 0);
      END LOOP;
    END LOOP;
  END LOOP;
END $$;
