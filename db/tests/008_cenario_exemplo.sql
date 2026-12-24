-- Cenário fictício: um contêiner em cada etapa da desova, travas, avarias e agendamentos (V039).
CREATE TEMP TABLE antes AS
SELECT (SELECT COUNT(*) FROM unit_damages) AS avarias, (SELECT COUNT(*) FROM load_appointments) AS agendamentos, NOW() AS desde;

SELECT fn_criar_cenario_exemplo();
CREATE TEMP TABLE demo AS SELECT * FROM devanning_sessions WHERE master_bl LIKE 'MBLDEMO%' ORDER BY master_bl DESC LIMIT 10;

SELECT test_assert((SELECT COUNT(*) FROM demo WHERE customs_checked_at IS NULL) = 3, 'três contêineres aguardam documentação');
SELECT test_assert((SELECT COUNT(*) FROM demo WHERE customs_checked_at IS NOT NULL AND status = 'ABERTA') = 2, 'dois estão liberados e fechados');
SELECT test_assert((SELECT COUNT(*) FROM demo WHERE status = 'DIVERGENCIA') = 1, 'um tem lacre divergente');
SELECT test_assert((SELECT COUNT(*) FROM demo WHERE status = 'EM_ANDAMENTO') = 2, 'dois estão abertos');
SELECT test_assert((SELECT COUNT(*) FROM demo WHERE status = 'CONCLUIDA' AND closed_at > NOW() - INTERVAL '48 hours') = 2, 'dois finalizados ainda na lista de 48 horas');
SELECT test_assert((SELECT COUNT(*) FROM unit_damages) = (SELECT avarias + 3 FROM antes), 'três avarias no estoque');
SELECT test_assert((SELECT COUNT(*) FROM load_appointments) = (SELECT agendamentos + 5 FROM antes), 'cinco agendamentos novos');

-- Chamar de novo cria outra remessa, com contêineres diferentes.
SELECT fn_criar_cenario_exemplo();
SELECT test_assert((SELECT COUNT(*) = COUNT(DISTINCT container_no) FROM devanning_sessions WHERE master_bl LIKE 'MBLDEMO%'), 'remessas não repetem contêiner');
