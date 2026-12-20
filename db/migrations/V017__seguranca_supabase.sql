-- V017: endurecimento para exposição pela API do Supabase.
-- O app acessa o banco pela conexão do servidor (role dona das tabelas, que ignora RLS).
-- Ativar RLS sem políticas bloqueia o acesso direto pela API pública (anon/authenticated).
-- Views passam a respeitar as permissões de quem consulta, e funções fixam o search_path.

ALTER TABLE clients              ENABLE ROW LEVEL SECURITY;
ALTER TABLE devices              ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_users            ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sessions         ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_zones      ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_streets    ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_racks      ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_slots      ENABLE ROW LEVEL SECURITY;
ALTER TABLE devanning_sessions   ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_units      ENABLE ROW LEVEL SECURITY;
ALTER TABLE load_appointments    ENABLE ROW LEVEL SECURITY;
ALTER TABLE load_lots            ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_items    ENABLE ROW LEVEL SECURITY;
ALTER TABLE unit_locks           ENABLE ROW LEVEL SECURITY;
ALTER TABLE devanning_scans      ENABLE ROW LEVEL SECURITY;
ALTER TABLE seal_events          ENABLE ROW LEVEL SECURITY;
ALTER TABLE unit_movements       ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox_events        ENABLE ROW LEVEL SECURITY;
ALTER TABLE layout_versions      ENABLE ROW LEVEL SECURITY;

ALTER VIEW v_tv_daily_kpis SET (security_invoker = true);

ALTER FUNCTION fn_check_bonded_placement() SET search_path = public;
ALTER FUNCTION fn_sync_unit_locks()        SET search_path = public;
ALTER FUNCTION fn_block_audit_mutation()   SET search_path = public;
ALTER FUNCTION fn_audit_unit_lock()        SET search_path = public;
ALTER FUNCTION fn_audit_unit_status()      SET search_path = public;
ALTER FUNCTION fn_generate_rack_positions(uuid) SET search_path = public;
ALTER FUNCTION fn_rack_box(numeric, numeric, numeric, numeric, numeric) SET search_path = public;
ALTER FUNCTION fn_check_rack_overlap()     SET search_path = public;
ALTER FUNCTION fn_rack_is_busy(uuid)       SET search_path = public;
ALTER FUNCTION fn_guard_rack_edit()        SET search_path = public;
ALTER FUNCTION fn_publish_layout(text)     SET search_path = public;
