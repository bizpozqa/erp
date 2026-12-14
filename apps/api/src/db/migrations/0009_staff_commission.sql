ALTER TABLE "catalog_items" ADD COLUMN "commission_type" text;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "commission_value" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "pos_sale_items" ADD COLUMN "discount_amount" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "pos_sale_items" ADD COLUMN "net_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "pos_sale_items" ADD COLUMN "commission_type" text;--> statement-breakpoint
ALTER TABLE "pos_sale_items" ADD COLUMN "commission_rate" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "pos_sale_items" ADD COLUMN "commission_amount" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
SELECT set_config('app.bypass','on',true);
--> statement-breakpoint
-- Earlier sales: spread each bill's discount over its lines by value. They earned no commission.
UPDATE pos_sale_items li
SET discount_amount = CASE WHEN s.subtotal > 0 THEN round(s.discount_amount * li.line_total / s.subtotal, 2) ELSE 0 END,
    net_amount = li.line_total - CASE WHEN s.subtotal > 0 THEN round(s.discount_amount * li.line_total / s.subtotal, 2) ELSE 0 END
FROM pos_sales s
WHERE s.id = li.sale_id AND li.net_amount IS NULL;
--> statement-breakpoint
SELECT set_config('app.bypass','',true);
