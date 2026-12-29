-- Loyalty Stamps: rewards per company, one stamp card per customer, and every change to it.
CREATE TABLE "loyalty_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"stamps" integer DEFAULT 0 NOT NULL,
	"used" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_cards_customer_uq" UNIQUE("tenant_id","customer_id")
);
--> statement-breakpoint
CREATE TABLE "loyalty_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"sale_id" uuid,
	"type" text NOT NULL,
	"change" integer NOT NULL,
	"stamps_after" integer NOT NULL,
	"reward_stamps" integer,
	"reward_percent" numeric(5, 2),
	"reason" text,
	"created_by" uuid,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loyalty_settings" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"rewards" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos_sales" ALTER COLUMN "payment_type_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "loyalty_cards" ADD CONSTRAINT "loyalty_cards_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_cards" ADD CONSTRAINT "loyalty_cards_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "public"."customers"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "public"."customers"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_sale_fk" FOREIGN KEY ("tenant_id","sale_id") REFERENCES "public"."pos_sales"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_settings" ADD CONSTRAINT "loyalty_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "loyalty_entries_customer_idx" ON "loyalty_entries" USING btree ("tenant_id","customer_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_entries_sale_uq" ON "loyalty_entries" USING btree ("tenant_id","sale_id");--> statement-breakpoint
ALTER TABLE "loyalty_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "loyalty_settings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "loyalty_settings" USING (app_bypass() OR tenant_id = app_current_tenant()) WITH CHECK (app_bypass() OR tenant_id = app_current_tenant());--> statement-breakpoint
ALTER TABLE "loyalty_cards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "loyalty_cards" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "loyalty_cards" USING (app_bypass() OR tenant_id = app_current_tenant()) WITH CHECK (app_bypass() OR tenant_id = app_current_tenant());--> statement-breakpoint
ALTER TABLE "loyalty_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "loyalty_entries" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "loyalty_entries" USING (app_bypass() OR tenant_id = app_current_tenant()) WITH CHECK (app_bypass() OR tenant_id = app_current_tenant());--> statement-breakpoint
-- Existing installs: put the app in every plan that has POS Billing (no company has it switched on until its
-- admin does so), and give its permissions to the roles that already see sales reports.
-- These tables have FORCED RLS, so bypass first or the statements match nothing. Fresh installs have no modules yet.
SELECT set_config('app.bypass','on',true);--> statement-breakpoint
INSERT INTO modules (key, name, icon, description, category, status, version, tenant_available, branch_scoped, is_placeholder, platform_active)
SELECT 'loyalty', 'Loyalty Stamps', 'Stamp', 'A stamp for every customer bill, with discounts when the card fills up.', 'sales', 'available', '1.0.0', true, true, false, true
WHERE EXISTS (SELECT 1 FROM modules WHERE key = 'pos')
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint
INSERT INTO plan_modules (plan_id, module_key)
SELECT plan_id, 'loyalty' FROM plan_modules WHERE module_key = 'pos'
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO permissions (key, module_key, resource, action, label, group_name, is_special, sort_order)
SELECT v.key, 'loyalty', v.resource, v.action, v.label, 'Loyalty Stamps', v.special, 1002
FROM (VALUES
  ('loyalty.module.view', 'module', 'view', 'View loyalty stamps', false),
  ('loyalty.stamps.manage', 'stamps', 'manage', 'Change stamp rewards and correct customer stamps', true)
) AS v(key, resource, action, label, special)
WHERE EXISTS (SELECT 1 FROM modules WHERE key = 'loyalty')
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT rp.tenant_id, rp.role_id, p.key
FROM role_permissions rp CROSS JOIN permissions p
WHERE rp.permission_key = 'pos.reports.view' AND p.module_key = 'loyalty'
ON CONFLICT DO NOTHING;--> statement-breakpoint
SELECT set_config('app.bypass','',true);
