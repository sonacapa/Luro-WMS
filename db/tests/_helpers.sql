-- Helpers de teste. Carregados antes de cada arquivo de teste (infra/db/test.mjs).
-- Ficam dentro da transação do teste e são desfeitos no fim.

CREATE OR REPLACE FUNCTION test_assert(p_condition BOOLEAN, p_message TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    IF NOT COALESCE(p_condition, FALSE) THEN
        RAISE EXCEPTION 'FALHOU: %', p_message;
    END IF;
END;
$$;

-- Executa p_sql e exige erro contendo p_expected.
CREATE OR REPLACE FUNCTION test_expect_error(p_sql TEXT, p_expected TEXT, p_message TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM LIKE '%' || p_expected || '%' THEN
            RETURN;
        END IF;
        RAISE EXCEPTION 'FALHOU: % (erro diferente do esperado: %)', p_message, SQLERRM;
    END;
    RAISE EXCEPTION 'FALHOU: % (nenhum erro foi lançado)', p_message;
END;
$$;
