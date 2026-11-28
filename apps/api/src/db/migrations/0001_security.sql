-- =====================================================================================
-- Tenant isolation at the database level: PostgreSQL Row-Level Security (RLS).
--
-- The API runs every tenant request inside a transaction that first calls
--   select set_config('app.tenant_id', '<tenant uuid from the server session>', true)
-- and every platform/system operation inside one that calls
--   select set_config('app.bypass', 'on', true)
-- Both settings are transaction-local. A query with neither set sees NO tenant rows.
--
-- The runtime database role must NOT be a superuser and must NOT have BYPASSRLS.
-- FORCE ROW LEVEL SECURITY makes the policies apply to the table owner as well.
-- =====================================================================================

CREATE OR REPLACE FUNCTION app_current_tenant() RETURNS uuid
  LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_bypass() RETURNS boolean
  LANGUAGE sql STABLE AS
$$ SELECT coalesce(current_setting('app.bypass', true), '') = 'on' $$;
--> statement-breakpoint

-- Tenant-owned tables: rows visible only to their own tenant (or system context).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'tenant_settings','subscriptions','tenant_modules','users','branches','branch_modules',
    'user_branch_access','roles','role_permissions','user_roles','support_requests'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (app_bypass() OR tenant_id = app_current_tenant()) '
      'WITH CHECK (app_bypass() OR tenant_id = app_current_tenant())', t);
  END LOOP;
END $$;
--> statement-breakpoint

-- The tenants table itself: a tenant sees only its own row.
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON tenants
  USING (app_bypass() OR id = app_current_tenant())
  WITH CHECK (app_bypass() OR id = app_current_tenant());
--> statement-breakpoint

-- Mixed tables (tenant_id NULL = platform row): tenant sees only its own rows.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sessions','password_reset_tokens','audit_logs','login_history','notification_reads'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (app_bypass() OR (tenant_id IS NOT NULL AND tenant_id = app_current_tenant())) '
      'WITH CHECK (app_bypass() OR (tenant_id IS NOT NULL AND tenant_id = app_current_tenant()))', t);
  END LOOP;
END $$;
--> statement-breakpoint

-- Notifications: tenants also READ platform broadcasts (tenant_id NULL, audience 'tenants'),
-- but can only write their own.
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY notifications_read ON notifications FOR SELECT
  USING (app_bypass() OR tenant_id = app_current_tenant() OR (tenant_id IS NULL AND audience = 'tenants' AND app_current_tenant() IS NOT NULL));
--> statement-breakpoint
CREATE POLICY notifications_write ON notifications FOR ALL
  USING (app_bypass() OR tenant_id = app_current_tenant())
  WITH CHECK (app_bypass() OR tenant_id = app_current_tenant());
--> statement-breakpoint

-- Platform-only tables: invisible to tenant context.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['platform_users','platform_settings','system_logs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY platform_only ON %I USING (app_bypass()) WITH CHECK (app_bypass())', t);
  END LOOP;
END $$;
--> statement-breakpoint

-- Global catalogs: readable by everyone, writable only in system context.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['modules','permissions','subscription_plans','plan_modules'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY catalog_read ON %I FOR SELECT USING (true)', t);
    EXECUTE format('CREATE POLICY catalog_write ON %I FOR ALL USING (app_bypass()) WITH CHECK (app_bypass())', t);
  END LOOP;
END $$;
--> statement-breakpoint

-- Grant the runtime role data access only (no DDL). The migrate script sets
-- app.migrate_app_role for this session before running migrations.
DO $$
DECLARE r text := nullif(current_setting('app.migrate_app_role', true), '');
BEGIN
  IF r IS NOT NULL THEN
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', r);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', r);
    EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', r);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', r);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I', r);
  END IF;
END $$;
