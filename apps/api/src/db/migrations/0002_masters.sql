CREATE TABLE "catalog_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"category" text,
	"description" text,
	"unit" text,
	"price" numeric(14, 2) DEFAULT '0' NOT NULL,
	"cost" numeric(14, 2),
	"tax_rate" numeric(5, 2) DEFAULT '0' NOT NULL,
	"barcode" text,
	"duration_minutes" integer,
	"validity_days" integer,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "catalog_items_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "package_items" (
	"tenant_id" uuid NOT NULL,
	"package_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity" numeric(12, 3) DEFAULT '1' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "package_items_package_id_item_id_pk" PRIMARY KEY("package_id","item_id")
);
--> statement-breakpoint
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_items" ADD CONSTRAINT "package_items_package_fk" FOREIGN KEY ("tenant_id","package_id") REFERENCES "public"."catalog_items"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_items" ADD CONSTRAINT "package_items_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "public"."catalog_items"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_items_tenant_kind_code_uq" ON "catalog_items" USING btree ("tenant_id","kind",lower("code")) WHERE "catalog_items"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "catalog_items_tenant_kind_idx" ON "catalog_items" USING btree ("tenant_id","kind","status");--> statement-breakpoint
CREATE INDEX "package_items_item_idx" ON "package_items" USING btree ("item_id");--> statement-breakpoint
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_kind_chk" CHECK ("kind" IN ('product','service','package'));
--> statement-breakpoint
-- Tenant isolation (same policy as every other tenant-owned table, see 0001_security.sql).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['catalog_items','package_items'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (app_bypass() OR tenant_id = app_current_tenant()) '
      'WITH CHECK (app_bypass() OR tenant_id = app_current_tenant())', t);
  END LOOP;
END $$;
