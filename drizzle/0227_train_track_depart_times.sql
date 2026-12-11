ALTER TABLE "alliances" ADD COLUMN IF NOT EXISTS "train_track_1_depart_minute" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "alliances" ADD COLUMN IF NOT EXISTS "train_track_2_depart_minute" integer DEFAULT 720 NOT NULL;
--> statement-breakpoint
ALTER TABLE "alliances" DROP CONSTRAINT IF EXISTS "alliances_train_track_depart_minute_check";
--> statement-breakpoint
ALTER TABLE "alliances" ADD CONSTRAINT "alliances_train_track_depart_minute_check" CHECK (
  "train_track_1_depart_minute" BETWEEN 0 AND 1439
  AND "train_track_2_depart_minute" BETWEEN 0 AND 1439
);
