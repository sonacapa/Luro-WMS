-- V030: contêineres fictícios pendentes de desova (para teste) e suporte a voltar status sem apagar nada.
-- Divergência desfeita numa reversão não é apagada: fica marcada como cancelada.
ALTER TABLE devanning_scans ADD COLUMN cancelada BOOLEAN NOT NULL DEFAULT FALSE;

-- Cria contêineres pendentes de desova (aguardando lacre), com lotes de regimes diferentes. Idempotente.
CREATE OR REPLACE FUNCTION fn_criar_desovas_pendentes_exemplo()
RETURNS INTEGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    c RECORD;
    v_sessao UUID;
    v_n INTEGER := 0;
BEGIN
    FOR c IN SELECT * FROM (VALUES
        (1, 'MBL-PEND-01', 'DOCA-01', 'PL-1001', 2),
        (2, 'MBL-PEND-02', 'DOCA-02', 'PL-1002', 3),
        (3, 'MBL-PEND-03', 'DOCA-03', 'PL-1003', 1),
        (4, 'MBL-PEND-04', 'DOCA-04', 'PL-1004', 4),
        (5, 'MBL-PEND-05', 'DOCA-05', 'PL-1005', 2)
    ) AS t(n, master, doca, lacre, lotes)
    LOOP
        IF EXISTS (SELECT 1 FROM devanning_sessions WHERE master_bl = c.master) THEN CONTINUE; END IF;
        INSERT INTO devanning_sessions (container_no, seal_number, master_bl, ce_master, dock_code, scheduled_at, opened_by, status)
        VALUES (fn_conteiner_com_digito('PNDU' || lpad((900000 + c.n)::TEXT, 6, '0')), c.lacre, c.master,
                '1526050' || lpad(c.n::TEXT, 8, '0'), c.doca, NOW() + make_interval(hours => c.n), 'sistema', 'ABERTA')
        RETURNING id INTO v_sessao;
        FOR i IN 1..c.lotes LOOP
            INSERT INTO devanning_lots (session_id, house_bl, ce_house, consignee_name, consignee_tax_id, customs_regime,
                                        qty_declared, especie, lote_codigo)
            VALUES (v_sessao, 'HBL-PEND-' || c.n || '-' || i, '1526051' || lpad((c.n * 10 + i)::TEXT, 8, '0'),
                    (ARRAY['Importadora Alfa', 'Comercial Beta', 'Distribuidora Gama', 'Indústria Delta'])[i],
                    NULL,
                    (ARRAY['DTA', 'IMPORTACAO', 'NACIONAL', 'ENTREPOSTO'])[i]::customs_regime,
                    (ARRAY[6, 4, 3, 5])[i], (ARRAY['CAIXA', 'PALETE', 'CAIXA', 'BOBINA'])[i],
                    'HBL-PEND-' || c.n || '-' || i);
        END LOOP;
        v_n := v_n + 1;
    END LOOP;
    RETURN v_n;
END;
$$;

SELECT fn_criar_desovas_pendentes_exemplo();
