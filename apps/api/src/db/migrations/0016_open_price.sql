-- Services: "Open price" lets the cashier change the unit price on the bill.
ALTER TABLE "catalog_items" ADD COLUMN "open_price" boolean DEFAULT false NOT NULL;