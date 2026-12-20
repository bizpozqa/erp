-- Staff order: admins drag users into order on Masters → Users, and POS Billing lists staff in that order.
ALTER TABLE "users" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- users has FORCED RLS: without the bypass the UPDATE below would silently match no rows.
SELECT set_config('app.bypass', 'on', true);--> statement-breakpoint
-- Start from today's order: owner first, then by name.
UPDATE "users" u SET "sort_order" = r.n
FROM (SELECT id, row_number() OVER (PARTITION BY tenant_id ORDER BY is_owner DESC, full_name) AS n FROM "users" WHERE deleted_at IS NULL) r
WHERE u.id = r.id;
