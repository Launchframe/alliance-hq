import "server-only";

import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";

import { getDb, schema } from "@/lib/db";
import type {
  DesertStormMatchHeader,
  DesertStormStormTeam,
} from "@/lib/video/desert-storm-match-header.shared";

export async function upsertHqEventStormTeamMatch(params: {
  allianceId: string;
  hqEventId: string;
  team: DesertStormStormTeam;
  header: DesertStormMatchHeader;
}): Promise<void> {
  const db = getDb();
  const now = new Date();
  const [existing] = await db
    .select({ id: schema.hqEventStormTeamMatches.id })
    .from(schema.hqEventStormTeamMatches)
    .where(
      and(
        eq(schema.hqEventStormTeamMatches.allianceId, params.allianceId),
        eq(schema.hqEventStormTeamMatches.hqEventId, params.hqEventId),
        eq(schema.hqEventStormTeamMatches.team, params.team),
      ),
    )
    .limit(1);

  const values = {
    matchOutcome: params.header.outcome,
    opponentServer: params.header.opponentServer.trim() || null,
    opponentTag: params.header.opponentTag.trim() || null,
    opponentName: params.header.opponentName.trim() || null,
    oursTotal: params.header.oursTotal ?? null,
    theirsTotal: params.header.theirsTotal ?? null,
    filledFromOcr: params.header.filledFromOcr ? 1 : 0,
    updatedAt: now,
  };

  if (existing) {
    await db
      .update(schema.hqEventStormTeamMatches)
      .set(values)
      .where(eq(schema.hqEventStormTeamMatches.id, existing.id));
    return;
  }

  await db.insert(schema.hqEventStormTeamMatches).values({
    id: nanoid(16),
    allianceId: params.allianceId,
    hqEventId: params.hqEventId,
    team: params.team,
    ...values,
    createdAt: now,
  });
}