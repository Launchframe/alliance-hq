CREATE TABLE IF NOT EXISTS "conductor_pool_permanent_skips" (
  "id" text PRIMARY KEY NOT NULL,
  "alliance_id" text NOT NULL REFERENCES "alliances"("id") ON DELETE cascade,
  "pool_type" text NOT NULL,
  "member_id" text NOT NULL,
  "member_name" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by_hq_user_id" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "conductor_pool_permanent_skips_unique"
  ON "conductor_pool_permanent_skips" ("alliance_id", "pool_type", "member_id");
