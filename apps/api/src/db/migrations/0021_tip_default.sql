-- Settings → General → Tips settings: who a POS tip goes to by default ('shared' = all staff, 'logged' = signed-in staff).
ALTER TABLE "tenant_settings" ADD COLUMN "tip_default" text DEFAULT 'shared' NOT NULL;
