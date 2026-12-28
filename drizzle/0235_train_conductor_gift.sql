ALTER TABLE "train_conductor_records"
  ADD COLUMN IF NOT EXISTS "gifted_to_member_id" text,
  ADD COLUMN IF NOT EXISTS "gifted_to_member_name" text,
  ADD COLUMN IF NOT EXISTS "gifted_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "gifted_by_hq_user_id" text,
  ADD COLUMN IF NOT EXISTS "gifted_via" text;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "train_conductor_records" ADD CONSTRAINT "train_conductor_records_gifted_by_hq_user_id_hq_users_id_fk" FOREIGN KEY ("gifted_by_hq_user_id") REFERENCES "public"."hq_users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
