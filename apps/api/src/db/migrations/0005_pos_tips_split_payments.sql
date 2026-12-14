CREATE TABLE "pos_sale_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"payment_type_id" uuid NOT NULL,
	"payment_type_name" text NOT NULL,
	"method" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"reference" text,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos_sales" ADD COLUMN "tip_amount" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "pos_sales" ADD COLUMN "tip_staff_user_id" uuid;--> statement-breakpoint
ALTER TABLE "pos_sales" ADD COLUMN "tip_staff_name" text;--> statement-breakpoint
ALTER TABLE "pos_sale_payments" ADD CONSTRAINT "pos_sale_payments_sale_fk" FOREIGN KEY ("tenant_id","sale_id") REFERENCES "public"."pos_sales"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_sale_payments" ADD CONSTRAINT "pos_sale_payments_type_fk" FOREIGN KEY ("tenant_id","payment_type_id") REFERENCES "public"."payment_types"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pos_sale_payments_sale_idx" ON "pos_sale_payments" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "pos_sale_payments_type_idx" ON "pos_sale_payments" USING btree ("tenant_id","payment_type_id");--> statement-breakpoint
ALTER TABLE "pos_sales" ADD CONSTRAINT "pos_sales_tip_staff_fk" FOREIGN KEY ("tenant_id","tip_staff_user_id") REFERENCES "public"."users"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_sale_payments" ADD CONSTRAINT "pos_sale_payments_amount_ck" CHECK ("amount" > 0);--> statement-breakpoint
ALTER TABLE "pos_sales" ADD CONSTRAINT "pos_sales_tip_ck" CHECK ("tip_amount" >= 0);--> statement-breakpoint
ALTER TABLE "pos_sale_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pos_sale_payments" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "pos_sale_payments" USING (app_bypass() OR tenant_id = app_current_tenant()) WITH CHECK (app_bypass() OR tenant_id = app_current_tenant());--> statement-breakpoint
-- Sales made before split payments had a single payment: copy it across.
-- pos_sales has forced row-level security, so read it with the bypass on for this transaction only.
SELECT set_config('app.bypass', 'on', true);--> statement-breakpoint
INSERT INTO "pos_sale_payments" ("tenant_id", "sale_id", "payment_type_id", "payment_type_name", "method", "amount", "reference", "position")
SELECT s."tenant_id", s."id", s."payment_type_id", s."payment_type_name", coalesce(pt."method", 'other'), coalesce(s."amount_received", s."total"), s."payment_reference", 0
FROM "pos_sales" s LEFT JOIN "payment_types" pt ON pt."id" = s."payment_type_id"
WHERE coalesce(s."amount_received", s."total") > 0;--> statement-breakpoint
SELECT set_config('app.bypass', '', true);
