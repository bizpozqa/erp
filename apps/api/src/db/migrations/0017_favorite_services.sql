-- Services: "Favorite" puts a service first (with its own card colour) on POS Billing and in the services list.
ALTER TABLE "catalog_items" ADD COLUMN "favorite" boolean DEFAULT false NOT NULL;