ALTER TABLE "commanders" ALTER COLUMN "weekly_pass_active" SET DEFAULT true;
--> statement-breakpoint
UPDATE "commanders"
SET "weekly_pass_active" = true
WHERE "weekly_pass_source" IS NULL AND "weekly_pass_active" = false;
--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN IF NOT EXISTS "war_rank_vr_bonus" integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "commanders" ADD COLUMN IF NOT EXISTS "war_rank_vr_bonus_updated_at" timestamp with time zone;
