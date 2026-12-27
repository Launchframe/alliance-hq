import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const migrationSql = readFileSync(
  join(process.cwd(), "drizzle/0235_hq_invites_open_claim_unique.sql"),
  "utf8",
);

describe("0235 hq_invites open claim unique migration", () => {
  it("revokes expired and duplicate open claim invites before the unique index", () => {
    const expireIndex = migrationSql.indexOf('"expires_at" <= NOW()');
    const duplicateIndex = migrationSql.indexOf("ROW_NUMBER() OVER");
    const indexCreate = migrationSql.indexOf(
      "hq_invites_open_claim_target_unique",
    );

    expect(expireIndex).toBeGreaterThanOrEqual(0);
    expect(duplicateIndex).toBeGreaterThan(expireIndex);
    expect(indexCreate).toBeGreaterThan(duplicateIndex);
    expect(migrationSql).toContain(
      'PARTITION BY "alliance_id", "target_ashed_member_id"',
    );
    expect(migrationSql).toContain('"accepted_at" IS NULL');
    expect(migrationSql).toContain('"revoked_at" IS NULL');
  });
});