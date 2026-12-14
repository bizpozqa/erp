CREATE TABLE "pos_shifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"user_name" text NOT NULL,
	"business_date" date NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"report" jsonb,
	CONSTRAINT "pos_shifts_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "pos_sales" ADD COLUMN "shift_id" uuid;--> statement-breakpoint
ALTER TABLE "pos_sales" ADD COLUMN "business_date" date;--> statement-breakpoint
ALTER TABLE "pos_shifts" ADD CONSTRAINT "pos_shifts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_shifts" ADD CONSTRAINT "pos_shifts_branch_fk" FOREIGN KEY ("tenant_id","branch_id") REFERENCES "public"."branches"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_shifts" ADD CONSTRAINT "pos_shifts_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pos_shifts_one_open_uq" ON "pos_shifts" USING btree ("tenant_id","branch_id","user_id") WHERE "pos_shifts"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "pos_shifts_branch_date_idx" ON "pos_shifts" USING btree ("tenant_id","branch_id","business_date");--> statement-breakpoint
ALTER TABLE "pos_sales" ADD CONSTRAINT "pos_sales_shift_fk" FOREIGN KEY ("tenant_id","shift_id") REFERENCES "public"."pos_shifts"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pos_sales_shift_idx" ON "pos_sales" USING btree ("shift_id");--> statement-breakpoint
ALTER TABLE "pos_shifts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos_shifts" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "pos_shifts" USING (app_bypass() OR tenant_id = app_current_tenant()) WITH CHECK (app_bypass() OR tenant_id = app_current_tenant());--> statement-breakpoint
-- The next statements touch tables with forced row-level security: bypass for this transaction only.
SELECT set_config('app.bypass', 'on', true);--> statement-breakpoint
-- Sales made before shifts count for the day they were made (company time zone).
UPDATE "pos_sales" s SET "business_date" = (s."created_at" AT TIME ZONE coalesce(t."timezone", 'UTC'))::date
FROM "tenants" t WHERE t."id" = s."tenant_id" AND s."business_date" IS NULL;--> statement-breakpoint
-- Cashiers go straight to POS Billing and no longer see the dashboard.
DELETE FROM "role_permissions" rp USING "roles" r
WHERE r."id" = rp."role_id" AND lower(r."name") = 'cashier' AND rp."permission_key" = 'core.dashboard.view';--> statement-breakpoint
SELECT set_config('app.bypass', '', true);
