CREATE TABLE IF NOT EXISTS "inbound_score_sync_state" (
  "alliance_id" text PRIMARY KEY NOT NULL,
  "status" text NOT NULL,
  "synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inbound_score_sync_state" DROP CONSTRAINT IF EXISTS "inbound_score_sync_state_alliance_id_alliances_id_fk";
--> statement-breakpoint
ALTER TABLE "inbound_score_sync_state" ADD CONSTRAINT "inbound_score_sync_state_alliance_id_alliances_id_fk" FOREIGN KEY ("alliance_id") REFERENCES "public"."alliances"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "inbound_score_sync_state" DROP CONSTRAINT IF EXISTS "inbound_score_sync_state_status_check";
--> statement-breakpoint
ALTER TABLE "inbound_score_sync_state" ADD CONSTRAINT "inbound_score_sync_state_status_check" CHECK ("status" IN ('synced', 'skipped', 'credentials_required', 'failed'));
