CREATE TABLE "item_stock" (
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity" numeric(14, 3) DEFAULT '0' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_stock_branch_id_item_id_pk" PRIMARY KEY("branch_id","item_id")
);
--> statement-breakpoint
ALTER TABLE "item_stock" ADD CONSTRAINT "item_stock_branch_fk" FOREIGN KEY ("tenant_id","branch_id") REFERENCES "public"."branches"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_stock" ADD CONSTRAINT "item_stock_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "public"."catalog_items"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "item_stock_item_idx" ON "item_stock" USING btree ("tenant_id","item_id");--> statement-breakpoint
ALTER TABLE "item_stock" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "item_stock" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "item_stock" USING (app_bypass() OR tenant_id = app_current_tenant()) WITH CHECK (app_bypass() OR tenant_id = app_current_tenant());
