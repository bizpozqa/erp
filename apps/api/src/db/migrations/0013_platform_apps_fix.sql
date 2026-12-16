-- 0012 meant to keep every existing module active, but "modules" has forced row-level security,
-- so its UPDATE matched no rows. Run it in system context. Only touches installs where no module
-- is active at all (i.e. the ones 0012 left all-inactive); fresh installs and admin choices stay.
SELECT set_config('app.bypass', 'on', true);--> statement-breakpoint
UPDATE "modules" SET "platform_active" = true WHERE NOT EXISTS (SELECT 1 FROM "modules" WHERE "platform_active");--> statement-breakpoint
SELECT set_config('app.bypass', 'off', true);
