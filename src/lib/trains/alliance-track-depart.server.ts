import "server-only";

import { eq } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import {
  clampTrackDepartMinutes,
  defaultTrackDepartMinutes,
  type TrackDepartMinutes,
} from "@/lib/trains/track.shared";

export async function loadAllianceTrackDepartMinutes(
  allianceId: string,
): Promise<TrackDepartMinutes> {
  const [row] = await getDb()
    .select({
      track1: schema.alliances.trainTrack1DepartMinute,
      track2: schema.alliances.trainTrack2DepartMinute,
    })
    .from(schema.alliances)
    .where(eq(schema.alliances.id, allianceId))
    .limit(1);
  const defaults = defaultTrackDepartMinutes();
  return {
    1: clampTrackDepartMinutes(row?.track1, defaults[1]),
    2: clampTrackDepartMinutes(row?.track2, defaults[2]),
  };
}

export async function saveAllianceTrackDepartMinutes(
  allianceId: string,
  input: TrackDepartMinutes,
): Promise<TrackDepartMinutes> {
  const defaults = defaultTrackDepartMinutes();
  const saved: TrackDepartMinutes = {
    1: clampTrackDepartMinutes(input[1], defaults[1]),
    2: clampTrackDepartMinutes(input[2], defaults[2]),
  };
  await getDb()
    .update(schema.alliances)
    .set({
      trainTrack1DepartMinute: saved[1],
      trainTrack2DepartMinute: saved[2],
      updatedAt: new Date(),
    })
    .where(eq(schema.alliances.id, allianceId));
  return saved;
}
