-- V042: documento aduaneiro e situação de cada lote (BL). Regime (customs_regime), documento e trava são coisas separadas:
-- o regime diz como a carga entrou, o documento diz com que papel ela anda ou sai, e a trava impede a saída.
-- DTAS e DUI ficam como aparecem no sistema do terminal (Microled).
CREATE TABLE lot_customs (
    lote_codigo    VARCHAR(40)  PRIMARY KEY,
    situacao       VARCHAR(24)  NOT NULL CHECK (situacao IN ('AGUARDANDO_DESPACHO', 'EM_DESPACHO', 'EXIGENCIA', 'ENTREPOSTADA', 'DESEMBARACADA', 'TRANSITO_AUTORIZADO')),
    documento      VARCHAR(10)  CHECK (documento IN ('DUIMP', 'DI', 'DSI', 'DUI', 'DTA', 'DTAS', 'DTC', 'DTT', 'MIC_DTA', 'TIF_DTA')),
    numero         VARCHAR(40),
    canal          VARCHAR(10)  CHECK (canal IN ('VERDE', 'AMARELO', 'VERMELHO', 'CINZA')),
    zona           VARCHAR(10)  CHECK (zona IN ('PRIMARIA', 'SECUNDARIA')),
    -- Aguardando despacho: descarga (zona primária) ou entrada no recinto (secundária). Exigência: dia em que o despacho parou.
    contagem_desde DATE,
    entreposto_ate DATE,
    updated_by     VARCHAR(80)  NOT NULL,
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
ALTER TABLE lot_customs ENABLE ROW LEVEL SECURITY;

-- Pagamento, frete, impostos e abandono são do lote. Etiqueta nova, ou que muda para o lote, nasce com a trava que o lote já tem.
CREATE OR REPLACE FUNCTION fn_herdar_trava_do_lote() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF NEW.lote_codigo IS NULL OR NEW.status IN ('EXPEDIDA', 'CANCELADA') THEN RETURN NULL; END IF;
    INSERT INTO unit_locks (unit_id, lock_type, reference_code, reason, evidence_url, applied_by, applied_at)
    SELECT DISTINCT ON (k.lock_type) NEW.id, k.lock_type, k.reference_code, k.reason, k.evidence_url, k.applied_by, k.applied_at
    FROM unit_locks k JOIN inventory_units u ON u.id = k.unit_id
    WHERE u.lote_codigo = NEW.lote_codigo AND u.id <> NEW.id AND u.status NOT IN ('EXPEDIDA', 'CANCELADA') AND k.is_active
      AND k.lock_type IN ('BLOQ_PAGAMENTO', 'BLOQ_FRETE', 'BLOQ_ICMS', 'BLOQ_AFRMM', 'BLOQ_FMA')
    ORDER BY k.lock_type, k.applied_at
    ON CONFLICT DO NOTHING;
    RETURN NULL;
END $$;
CREATE TRIGGER trg_herdar_trava_do_lote AFTER INSERT ON inventory_units FOR EACH ROW EXECUTE FUNCTION fn_herdar_trava_do_lote();
CREATE TRIGGER trg_herdar_trava_ao_mudar AFTER UPDATE OF lote_codigo ON inventory_units FOR EACH ROW
    WHEN (OLD.lote_codigo IS DISTINCT FROM NEW.lote_codigo) EXECUTE FUNCTION fn_herdar_trava_do_lote();
