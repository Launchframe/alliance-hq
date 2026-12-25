-- One open commander claim invite per (alliance_id, target_ashed_member_id).
-- Expiry is enforced in application code; revoke expired rows so they do not
-- occupy the partial unique index predicate.

UPDATE "hq_invites"
SET "revoked_at" = NOW()
WHERE "target_ashed_member_id" IS NOT NULL
  AND "accepted_at" IS NULL
  AND "revoked_at" IS NULL
  AND "expires_at" <= NOW();

WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "alliance_id", "target_ashed_member_id"
      ORDER BY "created_at" DESC, "id" DESC
    ) AS rn
  FROM "hq_invites"
  WHERE "target_ashed_member_id" IS NOT NULL
    AND "accepted_at" IS NULL
    AND "revoked_at" IS NULL
)
UPDATE "hq_invites" AS h
SET "revoked_at" = NOW()
FROM ranked AS r
WHERE h."id" = r."id"
  AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS "hq_invites_open_claim_target_unique"
  ON "hq_invites" ("alliance_id", "target_ashed_member_id")
  WHERE "target_ashed_member_id" IS NOT NULL
    AND "accepted_at" IS NULL
    AND "revoked_at" IS NULL;