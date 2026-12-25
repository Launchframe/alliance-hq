CREATE TABLE IF NOT EXISTS "hq_event_storm_team_matches" (
  "id" text PRIMARY KEY,
  "alliance_id" text NOT NULL REFERENCES "alliances"("id") ON DELETE CASCADE,
  "hq_event_id" text NOT NULL,
  "team" text NOT NULL,
  "match_outcome" text NOT NULL DEFAULT 'pending',
  "opponent_server" text,
  "opponent_tag" text,
  "opponent_name" text,
  "ours_total" bigint,
  "theirs_total" bigint,
  "filled_from_ocr" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "hq_event_storm_team_matches_team_check" CHECK ("team" IN ('A', 'B')),
  CONSTRAINT "hq_event_storm_team_matches_outcome_check" CHECK (
    "match_outcome" IN ('pending', 'win', 'loss')
  )
);

ALTER TABLE "hq_event_storm_team_matches"
  ADD CONSTRAINT "hq_event_storm_team_matches_event_fk"
  FOREIGN KEY ("alliance_id", "hq_event_id")
  REFERENCES "hq_events"("alliance_id", "id") ON DELETE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS "hq_event_storm_team_matches_event_team_unique"
  ON "hq_event_storm_team_matches"("hq_event_id", "team");

CREATE UNIQUE INDEX IF NOT EXISTS "hq_event_storm_team_matches_alliance_id_unique"
  ON "hq_event_storm_team_matches"("alliance_id", "id");