ALTER TABLE "alliances" ADD COLUMN IF NOT EXISTS "vs_report_daily_enabled" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "alliances" ADD COLUMN IF NOT EXISTS "vs_report_weekly_enabled" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "vs_report_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"alliance_id" text NOT NULL,
	"scope_kind" text NOT NULL,
	"scope_key" text NOT NULL,
	"delivered_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "vs_report_deliveries" ADD CONSTRAINT "vs_report_deliveries_alliance_id_alliances_id_fk" FOREIGN KEY ("alliance_id") REFERENCES "public"."alliances"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "vs_report_deliveries_alliance_scope_unique" ON "vs_report_deliveries" USING btree ("alliance_id","scope_kind","scope_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "vs_report_deliveries_alliance_idx" ON "vs_report_deliveries" USING btree ("alliance_id");
