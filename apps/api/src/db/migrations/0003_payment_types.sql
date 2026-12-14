CREATE TABLE "payment_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"method" text DEFAULT 'other' NOT NULL,
	"requires_reference" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"description" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "payment_types_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "payment_types" ADD CONSTRAINT "payment_types_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_types_tenant_code_uq" ON "payment_types" USING btree ("tenant_id",lower("code")) WHERE "payment_types"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_types_tenant_name_uq" ON "payment_types" USING btree ("tenant_id",lower("name")) WHERE "payment_types"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "payment_types" ADD CONSTRAINT "payment_types_method_chk" CHECK ("method" IN ('cash','card','bank_transfer','wallet','cheque','other'));
--> statement-breakpoint
ALTER TABLE "payment_types" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payment_types" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "payment_types"
  USING (app_bypass() OR tenant_id = app_current_tenant())
  WITH CHECK (app_bypass() OR tenant_id = app_current_tenant());
--> statement-breakpoint
-- Every existing company starts with Cash, Card and Fawran (new companies get them at sign-up).
INSERT INTO "payment_types" ("tenant_id", "name", "code", "method", "requires_reference", "sort_order", "description")
SELECT t.id, d.name, d.code, d.method, d.ref, d.sort, d.descr
FROM "tenants" t
CROSS JOIN (VALUES
  ('Cash', 'CASH', 'cash', false, 1, NULL),
  ('Card', 'CARD', 'card', false, 2, 'Debit or credit card'),
  ('Fawran', 'FAWRAN', 'bank_transfer', true, 3, 'Instant bank transfer (QCB Fawran)')
) AS d(name, code, method, ref, sort, descr);
