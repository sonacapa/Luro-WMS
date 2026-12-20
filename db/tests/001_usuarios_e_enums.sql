-- Usuários e enums (spec, seções 4 C1, 5.3 e 12.1).

-- Login: só minúsculas, números, ponto, traço e underline, de 3 a 40 caracteres.
SELECT test_expect_error(
    $sql$ INSERT INTO app_users (login, full_name, role, password_hash, password_expires_at)
          VALUES ('AB', 'Teste', 'OPERADOR', 'x', NOW() + INTERVAL '90 days') $sql$,
    'violates check constraint',
    'login curto demais deve ser recusado');

-- Função fora da lista (CHECK de role).
SELECT test_expect_error(
    $sql$ INSERT INTO app_users (login, full_name, role, password_hash, password_expires_at)
          VALUES ('teste.role', 'Teste', 'SUPERUSER', 'x', NOW() + INTERVAL '90 days') $sql$,
    'violates check constraint',
    'role fora da lista deve ser recusada');

-- Senha é guardada como hash; a coluna existe e é obrigatória.
SELECT test_expect_error(
    $sql$ INSERT INTO app_users (login, full_name, role, password_expires_at)
          VALUES ('sem.senha', 'Teste', 'OPERADOR', NOW() + INTERVAL '90 days') $sql$,
    'null value in column "password_hash"',
    'usuário sem hash de senha deve ser recusado');

-- C1: bloqueio não é status. unit_status não tem BLOQUEADA.
SELECT test_assert(
    NOT EXISTS (SELECT 1 FROM unnest(enum_range(NULL::unit_status)) AS v WHERE v::text = 'BLOQUEADA'),
    'unit_status não pode ter o valor BLOQUEADA (C1)');

-- C12: scan_outcome sem DUPLICATE.
SELECT test_assert(
    (SELECT array_agg(v::text ORDER BY v) FROM unnest(enum_range(NULL::scan_outcome)) AS v)
        = ARRAY['ALLOW', 'DENY'],
    'scan_outcome deve ser exatamente ALLOW e DENY (C12)');
