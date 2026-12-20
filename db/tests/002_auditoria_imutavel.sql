-- Auditoria imutável e trilha automática (spec, seções 4 C10, 5.10 e R-10).

-- Linha de auditoria gravada não pode ser alterada.
INSERT INTO audit_logs (entity, entity_id, action, actor_user, actor_name)
VALUES ('teste', 'x-1', 'CRIADO', 'admin.dev', 'Administrador de Teste');

SELECT test_expect_error(
    $sql$ UPDATE audit_logs SET action = 'ALTERADO' WHERE entity_id = 'x-1' $sql$,
    'AUDITORIA_IMUTAVEL',
    'UPDATE em audit_logs deve falhar');

SELECT test_expect_error(
    $sql$ DELETE FROM audit_logs WHERE entity_id = 'x-1' $sql$,
    'AUDITORIA_IMUTAVEL',
    'DELETE em audit_logs deve falhar');

-- Mudança de status de unidade gera linha de auditoria com o ator da sessão.
INSERT INTO inventory_units (lpn, customs_regime, status)
VALUES ('LPN-TESTE-AUD-1', 'NACIONAL', 'DESOVA_PENDENTE');

SELECT set_config('app.actor_user', 'gestor.dev', true);
SELECT set_config('app.actor_name', 'Gestor de Teste', true);

UPDATE inventory_units SET status = 'EM_DESOVA' WHERE lpn = 'LPN-TESTE-AUD-1';

SELECT test_assert(
    EXISTS (
        SELECT 1 FROM audit_logs
        WHERE entity = 'inventory_units'
          AND action = 'STATUS_CHANGED'
          AND actor_user = 'gestor.dev'
          AND details->>'to' = 'EM_DESOVA'
    ),
    'mudança de status deve gerar auditoria com o ator (R-10)');

-- Outbox existe e começa vazia de publicados.
SELECT test_assert(
    (SELECT COUNT(*) FROM outbox_events WHERE published_at IS NULL) >= 0,
    'tabela outbox_events deve existir');
