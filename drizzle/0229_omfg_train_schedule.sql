ALTER TABLE "alliances" ADD COLUMN IF NOT EXISTS "train_season_phase" text DEFAULT 'season' NOT NULL;
--> statement-breakpoint
ALTER TABLE "alliances" ADD COLUMN IF NOT EXISTS "train_track_1_save_competition_alternation" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "alliances" DROP CONSTRAINT IF EXISTS "alliances_train_season_phase_check";
--> statement-breakpoint
ALTER TABLE "alliances" ADD CONSTRAINT "alliances_train_season_phase_check" CHECK (
  "train_season_phase" IN ('season', 'off_season')
);
--> statement-breakpoint
ALTER TABLE "train_week_schedules" ADD COLUMN IF NOT EXISTS "week_role" text;
--> statement-breakpoint
ALTER TABLE "train_week_schedules" DROP CONSTRAINT IF EXISTS "train_week_schedules_week_role_check";
--> statement-breakpoint
ALTER TABLE "train_week_schedules" ADD CONSTRAINT "train_week_schedules_week_role_check" CHECK (
  "week_role" IS NULL OR "week_role" IN ('push', 'economy')
);
