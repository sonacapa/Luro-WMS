-- V029: padrão único de etiqueta L000000000 em todo o sistema, e toda carga com origem na desova.
-- Fluxo: desova -> estoque (endereçamento) -> agendamento -> separação -> carregamento.
-- 1) Cargas sem desova de origem (dados fictícios antigos) ganham uma desova fictícia: contêiner, BL master/house e lote.
-- 2) Etiquetas fora do padrão recebem código novo; o código antigo fica em lpn_anterior (a trilha não se perde).
-- 3) O banco passa a gerar o próximo código e a recusar qualquer etiqueta fora do padrão.

ALTER TABLE inventory_units
    ADD COLUMN lpn_anterior  VARCHAR(64),
    ADD COLUMN dados_exemplo BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON SEQUENCE lpn_desova_seq IS 'Sequência única das etiquetas (L + 9 dígitos), usada por todo o sistema.';

-- Dígito verificador ISO 6346 para gerar números de contêiner fictícios válidos.
CREATE OR REPLACE FUNCTION fn_conteiner_com_digito(p_base TEXT)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
    letras CONSTANT TEXT := 'A10B12C13D14E15F16G17H18I19J20K21L23M24N25O26P27Q28R29S30T31U32V34W35X36Y37Z38';
    soma INTEGER := 0;
    c TEXT;
    valor INTEGER;
BEGIN
    FOR i IN 1..10 LOOP
        c := substr(p_base, i, 1);
        IF c ~ '[0-9]' THEN valor := c::INTEGER;
        ELSE valor := substr(letras, strpos(letras, c) + 1, 2)::INTEGER;
        END IF;
        soma := soma + valor * (2 ^ (i - 1))::INTEGER;
    END LOOP;
    RETURN p_base || ((soma % 11) % 10)::TEXT;
END;
$$;

-- Dá uma desova de origem (fictícia, já concluída) às cargas que ainda não têm: um contêiner por lote,
-- um lote (BL house) por regime. Idempotente: só mexe em quem está sem desova.
CREATE OR REPLACE FUNCTION fn_origem_desova_exemplo()
RETURNS INTEGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    g RECORD;
    v_sessao UUID;
    v_lote UUID;
    v_n INTEGER := 0;
    v_conteiner TEXT;
BEGIN
    FOR g IN
        SELECT COALESCE(lote_codigo, 'SEM-LOTE') AS lote, customs_regime AS regime,
               SUM(COALESCE(volumes, 1)) AS volumes, MIN(created_at) AS desde
        FROM inventory_units
        WHERE devanning_lot_id IS NULL AND status <> 'CANCELADA'
        GROUP BY COALESCE(lote_codigo, 'SEM-LOTE'), customs_regime
        ORDER BY 1, 2
    LOOP
        SELECT id INTO v_sessao FROM devanning_sessions WHERE master_bl = 'MBL-EX-' || g.lote;
        IF v_sessao IS NULL THEN
            v_n := v_n + 1;
            v_conteiner := fn_conteiner_com_digito('EXMU' || lpad((nextval('lpn_desova_seq') % 1000000)::TEXT, 6, '0'));
            INSERT INTO devanning_sessions (container_no, seal_number, master_bl, ce_master, customs_regime, opened_by,
                                            status, seal_condition, seal_found, opened_at, closed_at, closed_by)
            VALUES (v_conteiner, 'EX-LACRE-' || g.lote, 'MBL-EX-' || g.lote, 'CE-EX-' || g.lote, NULL, 'sistema',
                    'CONCLUIDA', 'INTEGRO', 'EX-LACRE-' || g.lote, g.desde, g.desde, 'sistema')
            RETURNING id INTO v_sessao;
        END IF;
        INSERT INTO devanning_lots (session_id, house_bl, ce_house, consignee_name, customs_regime, qty_declared, especie, lote_codigo)
        VALUES (v_sessao, 'HBL-EX-' || g.lote || '-' || g.regime::TEXT, 'CEH-EX-' || g.lote, 'Cliente de exemplo',
                g.regime, GREATEST(g.volumes, 1), 'VOLUME', g.lote)
        ON CONFLICT (session_id, house_bl) DO NOTHING;
        SELECT id INTO v_lote FROM devanning_lots WHERE session_id = v_sessao AND house_bl = 'HBL-EX-' || g.lote || '-' || g.regime::TEXT;
        UPDATE inventory_units
        SET devanning_session_id = v_sessao, devanning_lot_id = v_lote,
            bl_number = COALESCE(bl_number, 'HBL-EX-' || g.lote || '-' || g.regime::TEXT)
        WHERE devanning_lot_id IS NULL AND status <> 'CANCELADA'
          AND COALESCE(lote_codigo, 'SEM-LOTE') = g.lote AND customs_regime = g.regime;
    END LOOP;
    RETURN v_n;
END;
$$;

-- Renumera etiquetas fora do padrão. Cenários fixos de desenvolvimento ganham números fixos (seed pode rodar de novo).
CREATE OR REPLACE FUNCTION fn_padronizar_etiquetas()
RETURNS INTEGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    v_total INTEGER;
BEGIN
    UPDATE inventory_units
    SET lpn_anterior = lpn,
        lpn = CASE
            WHEN lpn ~ '^LPN-OPS-[0-9]{4}$' THEN 'L80000' || substr(lpn, 9, 4)
            WHEN lpn ~ '^LPN-DEV-[0-9]{4}$' THEN 'L70000' || substr(lpn, 9, 4)
            ELSE 'L' || lpad(nextval('lpn_desova_seq')::TEXT, 9, '0')
        END
    WHERE lpn !~ '^L[0-9]{9}$';
    GET DIAGNOSTICS v_total = ROW_COUNT;
    RETURN v_total;
END;
$$;

-- Dados antigos são todos fictícios: marcar o estoque de exemplo.
UPDATE inventory_units SET dados_exemplo = TRUE WHERE lpn LIKE 'LPN-%';

SELECT fn_origem_desova_exemplo();
SELECT fn_padronizar_etiquetas();

-- Daqui em diante: o banco gera o código e recusa qualquer etiqueta fora do padrão.
ALTER TABLE inventory_units ALTER COLUMN lpn SET DEFAULT 'L' || lpad(nextval('lpn_desova_seq')::TEXT, 9, '0');
ALTER TABLE inventory_units ADD CONSTRAINT chk_lpn_padrao CHECK (lpn ~ '^L[0-9]{9}$');
