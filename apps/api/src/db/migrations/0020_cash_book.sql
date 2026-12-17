-- Cash Book: daily opening per branch and day, and cash added or taken out (cash sales come from POS).
CREATE TABLE "cash_book_days" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"opening_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"updated_by" uuid,
	"updated_by_name" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_book_days_day_uq" UNIQUE("tenant_id","branch_id","business_date")
);
--> statement-breakpoint
CREATE TABLE "cash_book_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"type" text NOT NULL,
	"paid_to" text NOT NULL,
	"reason" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"created_by" uuid,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cash_book_days" ADD CONSTRAINT "cash_book_days_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_book_days" ADD CONSTRAINT "cash_book_days_branch_fk" FOREIGN KEY ("tenant_id","branch_id") REFERENCES "public"."branches"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_book_entries" ADD CONSTRAINT "cash_book_entries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_book_entries" ADD CONSTRAINT "cash_book_entries_branch_fk" FOREIGN KEY ("tenant_id","branch_id") REFERENCES "public"."branches"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_book_entries_day_idx" ON "cash_book_entries" USING btree ("tenant_id","branch_id","business_date");--> statement-breakpoint
ALTER TABLE "cash_book_days" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cash_book_days" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "cash_book_days" USING (app_bypass() OR tenant_id = app_current_tenant()) WITH CHECK (app_bypass() OR tenant_id = app_current_tenant());--> statement-breakpoint
ALTER TABLE "cash_book_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cash_book_entries" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "cash_book_entries" USING (app_bypass() OR tenant_id = app_current_tenant()) WITH CHECK (app_bypass() OR tenant_id = app_current_tenant());--> statement-breakpoint
-- New permission pos.cashbook.manage, given to every role that can already see the sales reports.
-- permissions and role_permissions have FORCED RLS, so bypass first or the statements match nothing.
SELECT set_config('app.bypass','on',true);--> statement-breakpoint
INSERT INTO permissions (key, module_key, resource, action, label, group_name, is_special, sort_order)
SELECT 'pos.cashbook.manage', 'pos', 'cashbook', 'manage', 'Open the Cash Book: set the daily opening, add and reduce cash', 'Cash Book', false, 1001
WHERE EXISTS (SELECT 1 FROM modules WHERE key = 'pos')
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint
INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT rp.tenant_id, rp.role_id, 'pos.cashbook.manage'
FROM role_permissions rp
WHERE rp.permission_key = 'pos.reports.view'
  AND EXISTS (SELECT 1 FROM permissions WHERE key = 'pos.cashbook.manage')
ON CONFLICT DO NOTHING;--> statement-breakpoint
SELECT set_config('app.bypass','',true);
