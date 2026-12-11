import "server-only";

import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";

import { getDb, schema } from "@/lib/db";
import type { TrainsDb } from "@/lib/trains/repository";
import { DEFAULT_TRAIN_TRACK, type TrainTrack } from "@/lib/trains/track.shared";

/** Member ids already drawn from today's non-deterministic conductor spin. */
export async function listDaySpinExcludedMemberIds(
  allianceId: string,
  date: string,
  db: TrainsDb = getDb(),
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<string[]> {
  const rows = await db
    .select({ memberId: schema.trainDaySpinExclusions.memberId })
    .from(schema.trainDaySpinExclusions)
    .where(
      and(
        eq(schema.trainDaySpinExclusions.allianceId, allianceId),
        eq(schema.trainDaySpinExclusions.date, date),
        eq(schema.trainDaySpinExclusions.track, track),
      ),
    );
  return rows.map((row) => row.memberId);
}

/** Record a drawn winner for the rest of this calendar day (server date). */
export async function recordDaySpinExclusion(input: {
  allianceId: string;
  date: string;
  memberId: string;
  memberName: string;
  track?: TrainTrack;
  tx?: TrainsDb;
}): Promise<void> {
  const db = input.tx ?? getDb();
  await db
    .insert(schema.trainDaySpinExclusions)
    .values({
      id: nanoid(),
      allianceId: input.allianceId,
      date: input.date,
      track: input.track ?? DEFAULT_TRAIN_TRACK,
      memberId: input.memberId,
      memberName: input.memberName,
    })
    .onConflictDoNothing();
}
