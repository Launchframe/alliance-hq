ALTER TABLE "train_week_schedules" ADD COLUMN IF NOT EXISTS "track" integer DEFAULT 1 NOT NULL;
ALTER TABLE "train_day_configs" ADD COLUMN IF NOT EXISTS "track" integer DEFAULT 1 NOT NULL;
ALTER TABLE "train_conductor_records" ADD COLUMN IF NOT EXISTS "track" integer DEFAULT 1 NOT NULL;
ALTER TABLE "train_day_spin_exclusions" ADD COLUMN IF NOT EXISTS "track" integer DEFAULT 1 NOT NULL;
ALTER TABLE "train_event_draws" ADD COLUMN IF NOT EXISTS "track" integer DEFAULT 1 NOT NULL;
ALTER TABLE "conductor_pool_entries" ADD COLUMN IF NOT EXISTS "selected_for_track" integer;
ALTER TABLE "conductor_pool_entries" ADD COLUMN IF NOT EXISTS "skipped_at" timestamp with time zone;

UPDATE "conductor_pool_entries"
SET "selected_for_track" = 1
WHERE "selected_at" IS NOT NULL
  AND "selected_for_track" IS NULL;

ALTER TABLE "train_week_schedules" DROP CONSTRAINT IF EXISTS "train_week_schedules_alliance_week_unique";
DROP INDEX IF EXISTS "train_week_schedules_alliance_week_unique";
ALTER TABLE "train_week_schedules" DROP CONSTRAINT IF EXISTS "train_week_schedules_alliance_week_track_unique";
DROP INDEX IF EXISTS "train_week_schedules_alliance_week_track_unique";
ALTER TABLE "train_week_schedules"
  ADD CONSTRAINT "train_week_schedules_alliance_week_track_unique"
  UNIQUE ("alliance_id", "week_start", "track");

ALTER TABLE "train_day_configs" DROP CONSTRAINT IF EXISTS "train_day_configs_alliance_date_unique";
DROP INDEX IF EXISTS "train_day_configs_alliance_date_unique";
ALTER TABLE "train_day_configs" DROP CONSTRAINT IF EXISTS "train_day_configs_alliance_date_track_unique";
DROP INDEX IF EXISTS "train_day_configs_alliance_date_track_unique";
ALTER TABLE "train_day_configs"
  ADD CONSTRAINT "train_day_configs_alliance_date_track_unique"
  UNIQUE ("alliance_id", "date", "track");

ALTER TABLE "train_conductor_records" DROP CONSTRAINT IF EXISTS "train_conductor_records_alliance_date_unique";
DROP INDEX IF EXISTS "train_conductor_records_alliance_date_unique";
ALTER TABLE "train_conductor_records" DROP CONSTRAINT IF EXISTS "train_conductor_records_alliance_date_track_unique";
DROP INDEX IF EXISTS "train_conductor_records_alliance_date_track_unique";
ALTER TABLE "train_conductor_records"
  ADD CONSTRAINT "train_conductor_records_alliance_date_track_unique"
  UNIQUE ("alliance_id", "date", "track");

ALTER TABLE "train_day_spin_exclusions" DROP CONSTRAINT IF EXISTS "train_day_spin_exclusions_unique";
DROP INDEX IF EXISTS "train_day_spin_exclusions_unique";
ALTER TABLE "train_day_spin_exclusions"
  ADD CONSTRAINT "train_day_spin_exclusions_unique"
  UNIQUE ("alliance_id", "date", "track", "member_id");

ALTER TABLE "train_week_schedules" DROP CONSTRAINT IF EXISTS "train_week_schedules_track_check";
ALTER TABLE "train_week_schedules"
  ADD CONSTRAINT "train_week_schedules_track_check" CHECK ("track" in (1, 2));
ALTER TABLE "train_day_configs" DROP CONSTRAINT IF EXISTS "train_day_configs_track_check";
ALTER TABLE "train_day_configs"
  ADD CONSTRAINT "train_day_configs_track_check" CHECK ("track" in (1, 2));
ALTER TABLE "train_conductor_records" DROP CONSTRAINT IF EXISTS "train_conductor_records_track_check";
ALTER TABLE "train_conductor_records"
  ADD CONSTRAINT "train_conductor_records_track_check" CHECK ("track" in (1, 2));
ALTER TABLE "train_day_spin_exclusions" DROP CONSTRAINT IF EXISTS "train_day_spin_exclusions_track_check";
ALTER TABLE "train_day_spin_exclusions"
  ADD CONSTRAINT "train_day_spin_exclusions_track_check" CHECK ("track" in (1, 2));
ALTER TABLE "train_event_draws" DROP CONSTRAINT IF EXISTS "train_event_draws_track_check";
ALTER TABLE "train_event_draws"
  ADD CONSTRAINT "train_event_draws_track_check" CHECK ("track" in (1, 2));
ALTER TABLE "conductor_pool_entries" DROP CONSTRAINT IF EXISTS "conductor_pool_entries_selected_track_check";
ALTER TABLE "conductor_pool_entries"
  ADD CONSTRAINT "conductor_pool_entries_selected_track_check"
  CHECK ("selected_for_track" is null or "selected_for_track" in (1, 2));
