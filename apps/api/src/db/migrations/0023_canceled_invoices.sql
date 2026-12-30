ALTER TABLE "pos_sales" ADD COLUMN "canceled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pos_sales" ADD COLUMN "canceled_by" uuid;--> statement-breakpoint
ALTER TABLE "pos_sales" ADD COLUMN "canceled_by_name" text;--> statement-breakpoint
ALTER TABLE "pos_sales" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
CREATE INDEX "pos_sales_canceled_idx" ON "pos_sales" USING btree ("tenant_id","canceled_at") WHERE "pos_sales"."canceled_at" is not null;--> statement-breakpoint
-- New permission pos.sales.cancel, for administrators only: roles that see the sales reports and may also edit roles.
-- permissions and role_permissions have FORCED RLS, so bypass first or the statements match nothing.
SELECT set_config('app.bypass','on',true);--> statement-breakpoint
INSERT INTO permissions (key, module_key, resource, action, label, group_name, is_special, sort_order)
SELECT 'pos.sales.cancel', 'pos', 'sales', 'cancel', 'Cancel invoices', 'POS sales', true, 1003
WHERE EXISTS (SELECT 1 FROM modules WHERE key = 'pos')
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT rp.tenant_id, rp.role_id, 'pos.sales.cancel'
FROM role_permissions rp
WHERE rp.permission_key = 'pos.reports.view'
  AND EXISTS (SELECT 1 FROM role_permissions e WHERE e.role_id = rp.role_id AND e.permission_key = 'core.roles.edit')
  AND EXISTS (SELECT 1 FROM permissions WHERE key = 'pos.sales.cancel')
ON CONFLICT DO NOTHING;--> statement-breakpoint
SELECT set_config('app.bypass','',true);
