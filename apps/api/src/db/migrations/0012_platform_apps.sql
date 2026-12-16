ALTER TABLE "modules" ADD COLUMN "platform_active" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Keep every existing install exactly as it was: all modules already known stay visible to companies.
UPDATE "modules" SET "platform_active" = true;
