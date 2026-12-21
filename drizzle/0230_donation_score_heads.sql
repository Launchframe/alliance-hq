CREATE TABLE IF NOT EXISTS "donation_score_heads" (
  "id" text PRIMARY KEY NOT NULL,
  "alliance_id" text NOT NULL,
  "member_id" text NOT NULL,
  "member_name" text NOT NULL,
  "recorded_date" text NOT NULL,
  "amount" bigint,
  "origin" text NOT NULL,
  "version" integer DEFAULT 0 NOT NULL,
  "batch_id" text,
  "source_job_id" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "donation_score_heads" DROP CONSTRAINT IF EXISTS "donation_score_heads_alliance_id_alliances_id_fk";
--> statement-breakpoint
ALTER TABLE "donation_score_heads" ADD CONSTRAINT "donation_score_heads_alliance_id_alliances_id_fk" FOREIGN KEY ("alliance_id") REFERENCES "public"."alliances"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "donation_score_heads_key_unique" ON "donation_score_heads" ("alliance_id", "member_id", "recorded_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "donation_score_heads_scope_idx" ON "donation_score_heads" ("alliance_id", "recorded_date");
--> statement-breakpoint
ALTER TABLE "donation_score_heads" DROP CONSTRAINT IF EXISTS "donation_score_heads_origin_check";
--> statement-breakpoint
ALTER TABLE "donation_score_heads" ADD CONSTRAINT "donation_score_heads_origin_check" CHECK ("origin" IN ('hq', 'ashed'));
--> statement-breakpoint
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT con.conname, con.conrelid::regclass AS tbl
    FROM pg_constraint con
    WHERE con.conrelid IN ('vs_score_heads'::regclass, 'vs_score_revisions'::regclass)
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%origin%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;
--> statement-breakpoint
ALTER TABLE "vs_score_heads" ADD CONSTRAINT "vs_score_heads_origin_check" CHECK ("origin" IN ('hq', 'derived', 'ashed'));
--> statement-breakpoint
ALTER TABLE "vs_score_revisions" ADD CONSTRAINT "vs_score_revisions_origin_check" CHECK ("origin" IN ('hq', 'derived', 'ashed'));
