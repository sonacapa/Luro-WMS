-- V043: o cliente agenda o lote inteiro. Os agendamentos de exemplo levavam etiquetas soltas de vários lotes: passam a levar lotes completos.
-- Só mexe em dados de exemplo (dados_exemplo), em agendamento que ainda não começou a carregar.
DO $$
DECLARE
    a RECORD;
    v_lote TEXT;
    i INTEGER;
BEGIN
    CREATE TEMP TABLE ajuste ON COMMIT DROP AS
    SELECT la.id, la.appointment_code FROM load_appointments la
    WHERE la.status IN ('AGENDADO', 'NO_PATIO', 'EM_DOCA')
      AND EXISTS (SELECT 1 FROM appointment_items ai WHERE ai.appointment_id = la.id)
      AND NOT EXISTS (SELECT 1 FROM appointment_items ai JOIN inventory_units u ON u.id = ai.unit_id
                      WHERE ai.appointment_id = la.id AND (NOT u.dados_exemplo OR ai.picked_qty > 0 OR u.status <> 'RESERVADA_CARGA'))
      AND EXISTS (SELECT 1 FROM appointment_items ai JOIN inventory_units u ON u.id = ai.unit_id
                  JOIN inventory_units o ON o.lote_codigo = u.lote_codigo AND o.status NOT IN ('EXPEDIDA', 'CANCELADA')
                  WHERE ai.appointment_id = la.id AND NOT EXISTS (SELECT 1 FROM appointment_items x WHERE x.appointment_id = la.id AND x.unit_id = o.id));

    UPDATE inventory_units SET status = 'DISPONIVEL', updated_at = NOW()
    WHERE id IN (SELECT ai.unit_id FROM appointment_items ai JOIN ajuste j ON j.id = ai.appointment_id);
    DELETE FROM appointment_items WHERE appointment_id IN (SELECT id FROM ajuste);

    FOR a IN SELECT * FROM ajuste ORDER BY appointment_code LOOP
        -- Os três grandes levam dois lotes; os outros, um.
        FOR i IN 1..(CASE WHEN a.appointment_code LIKE 'AGD-10K-%' THEN 2 ELSE 1 END) LOOP
            SELECT u.lote_codigo INTO v_lote FROM inventory_units u
            WHERE u.lote_codigo IS NOT NULL AND u.status NOT IN ('EXPEDIDA', 'CANCELADA')
            GROUP BY u.lote_codigo
            HAVING bool_and(u.dados_exemplo AND u.status = 'DISPONIVEL' AND u.active_locks_count = 0 AND u.current_slot_id IS NOT NULL) AND COUNT(*) >= 6
               AND NOT EXISTS (SELECT 1 FROM lot_customs c WHERE c.lote_codigo = u.lote_codigo)
               AND NOT EXISTS (SELECT 1 FROM appointment_items ai JOIN inventory_units x ON x.id = ai.unit_id JOIN load_appointments la ON la.id = ai.appointment_id
                               WHERE x.lote_codigo = u.lote_codigo AND la.status NOT IN ('NO_SHOW', 'CANCELADO'))
            ORDER BY md5(u.lote_codigo) LIMIT 1;
            EXIT WHEN v_lote IS NULL;
            INSERT INTO appointment_items (appointment_id, unit_id, expected_qty, picked_qty)
            SELECT a.id, id, 1, 0 FROM inventory_units WHERE lote_codigo = v_lote AND status = 'DISPONIVEL';
            UPDATE inventory_units SET status = 'RESERVADA_CARGA', updated_at = NOW() WHERE lote_codigo = v_lote AND status = 'DISPONIVEL';
        END LOOP;
    END LOOP;
END $$;
