-- Cashiers may give a bill discount (% or amount) at checkout. Existing "Cashier" roles get the permission.
SELECT set_config('app.bypass', 'on', true);--> statement-breakpoint
INSERT INTO "role_permissions" ("tenant_id", "role_id", "permission_key")
SELECT r."tenant_id", r."id", 'pos.sales.discount' FROM "roles" r
WHERE lower(r."name") = 'cashier' AND EXISTS (SELECT 1 FROM "permissions" p WHERE p."key" = 'pos.sales.discount')
ON CONFLICT DO NOTHING;--> statement-breakpoint
SELECT set_config('app.bypass', '', true);
