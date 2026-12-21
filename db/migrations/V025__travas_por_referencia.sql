-- V025: uma unidade pode ter mais de uma trava do mesmo tipo, desde que a referência seja diferente
-- (ex.: duas BLOQ_DTA de DTAs distintas). Decisão 3 da spec, resolvida a favor de permitir.
DROP INDEX IF EXISTS uq_unit_lock_active;
CREATE UNIQUE INDEX uq_unit_lock_active ON unit_locks (unit_id, lock_type, COALESCE(reference_code, '')) WHERE is_active;
