-- Travas como contador (spec, seções 4 C1, C5, 5.8 e R-02).

INSERT INTO inventory_units (lpn, customs_regime)
VALUES ('LPN-TESTE-TRAVA-1', 'NACIONAL');

-- Trava ativa atualiza o contador, sem mudar o status operacional (C1).
INSERT INTO unit_locks (unit_id, lock_type, reason, applied_by)
SELECT id, 'BLOQ_DTA', 'Aguardando averbação', 'coord.dev'
FROM inventory_units WHERE lpn = 'LPN-TESTE-TRAVA-1';

SELECT test_assert(
    (SELECT active_locks_count FROM inventory_units WHERE lpn = 'LPN-TESTE-TRAVA-1') = 1,
    'contador deve ser 1 com uma trava ativa');

SELECT test_assert(
    (SELECT status FROM inventory_units WHERE lpn = 'LPN-TESTE-TRAVA-1') = 'DESOVA_PENDENTE',
    'aplicar trava não pode mudar o status operacional (C1)');

-- Uma trava ativa por tipo na mesma unidade (regra atual, seção 16 item 3).
SELECT test_expect_error(
    $sql$ INSERT INTO unit_locks (unit_id, lock_type, reason, applied_by)
          SELECT id, 'BLOQ_DTA', 'Segunda trava', 'coord.dev'
          FROM inventory_units WHERE lpn = 'LPN-TESTE-TRAVA-1' $sql$,
    'uq_unit_lock_active',
    'segunda trava ativa do mesmo tipo deve ser recusada');

-- Baixa sem motivo é recusada (C5).
SELECT test_expect_error(
    $sql$ UPDATE unit_locks SET is_active = FALSE, released_at = NOW(), released_by = 'coord.dev'
          WHERE lock_type = 'BLOQ_DTA' $sql$,
    'chk_lock_release',
    'baixa de trava sem unlock_reason deve ser recusada');

-- Baixa com motivo: contador volta a zero.
UPDATE unit_locks
SET is_active = FALSE, released_at = NOW(), released_by = 'coord.dev',
    unlock_reason = 'Averbação concluída'
WHERE lock_type = 'BLOQ_DTA';

SELECT test_assert(
    (SELECT active_locks_count FROM inventory_units WHERE lpn = 'LPN-TESTE-TRAVA-1') = 0,
    'contador deve voltar a zero após a baixa');

-- Trava baixada não pode ser apagada (C5: baixa por registro, não por DELETE). A auditoria bloqueia DELETE de audit_logs, aqui conferimos que a trava continua no histórico.
SELECT test_assert(
    EXISTS (SELECT 1 FROM unit_locks WHERE lock_type = 'BLOQ_DTA' AND is_active = FALSE),
    'trava baixada deve permanecer no histórico');
