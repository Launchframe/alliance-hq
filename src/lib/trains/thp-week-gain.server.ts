import "server-only";

import { and, desc, eq, gte, inArray, isNull, lt } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import { listActiveAllianceMembersForPool } from "@/lib/members/roster.server";
import {
  previousWeekRangeForTrainDate,
  serverDateRangeInstants,
  type CalendarDateRange,
} from "@/lib/trains/previous-week.shared";
import {
  rankThpWeekGainBoard,
  rankThpWeekPctGainBoard,
  type ThpWeekEntry,
  type ThpWeekSnapshots,
} from "@/lib/trains/thp-week-gain.shared";
import type { RollCandidate } from "@/lib/trains/types";

/** `commander_thp_events.source` written by LastRank roster sync. */
const LASTRANK_THP_SOURCE = "lastrank_sync";

export type ThpWeekGainBoard = {
  /** The previous Monday–Sunday week the gain was measured over. */
  range: CalendarDateRange;
  /** Active-roster members with both snapshots, highest gain first. */
  board: RollCandidate[];
};

/**
 * Previous-week THP gain for every active roster member.
 *
 * Gain = the last `lastrank_sync` total inside the previous server-calendar
 * Monday–Sunday week minus the last `lastrank_sync` total before that week
 * began. A member needs **both** snapshots; anyone missing either (a new
 * commander, a week without a sync) is left off rather than guessed at.
 * Discarded events never count. Commanders map to roster members through the
 * alliance's `commander_alliance_memberships`, so only the active roster can
 * appear.
 */
async function loadThpWeekEntries(input: {
  allianceId: string;
  trainDate: string;
}): Promise<{ range: CalendarDateRange; entries: ThpWeekEntry[] }> {
  const range = previousWeekRangeForTrainDate(input.trainDate);
  const { start, endExclusive } = serverDateRangeInstants(range);
  const db = getDb();

  const [activeMembers, memberships] = await Promise.all([
    listActiveAllianceMembersForPool(input.allianceId),
    db
      .select({
        commanderId: schema.commanderAllianceMemberships.commanderId,
        ashedMemberId: schema.commanderAllianceMemberships.ashedMemberId,
      })
      .from(schema.commanderAllianceMemberships)
      .where(
        and(
          eq(schema.commanderAllianceMemberships.allianceId, input.allianceId),
          eq(schema.commanderAllianceMemberships.status, "active"),
        ),
      ),
  ]);

  const commanderIdByMember = new Map(
    memberships.map((row) => [row.ashedMemberId, row.commanderId]),
  );
  const rosterCommanderIds = [
    ...new Set(
      activeMembers
        .map((member) => commanderIdByMember.get(member.ashedMemberId))
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (rosterCommanderIds.length === 0) return { range, entries: [] };

  const events = schema.commanderThpEvents;
  const lastrankBase = and(
    inArray(events.commanderId, rosterCommanderIds),
    eq(events.source, LASTRANK_THP_SOURCE),
    isNull(events.discardedAt),
  );
  const [inWeekRows, beforeRows] = await Promise.all([
    db
      .selectDistinctOn([events.commanderId], {
        commanderId: events.commanderId,
        total: events.total,
      })
      .from(events)
      .where(
        and(
          lastrankBase,
          gte(events.createdAt, start),
          lt(events.createdAt, endExclusive),
        ),
      )
      .orderBy(events.commanderId, desc(events.createdAt), desc(events.id)),
    db
      .selectDistinctOn([events.commanderId], {
        commanderId: events.commanderId,
        total: events.total,
      })
      .from(events)
      .where(and(lastrankBase, lt(events.createdAt, start)))
      .orderBy(events.commanderId, desc(events.createdAt), desc(events.id)),
  ]);

  const inWeek = new Map(inWeekRows.map((row) => [row.commanderId, row.total]));
  const before = new Map(beforeRows.map((row) => [row.commanderId, row.total]));
  const entries: ThpWeekEntry[] = activeMembers.map((member) => {
    const commanderId = commanderIdByMember.get(member.ashedMemberId);
    const snapshots: Partial<ThpWeekSnapshots> | null = commanderId
      ? {
          lastInWeek: inWeek.get(commanderId),
          lastBefore: before.get(commanderId),
        }
      : null;
    return {
      memberId: member.ashedMemberId,
      memberName: member.currentName,
      snapshots,
    };
  });

  return { range, entries };
}

export async function loadThpWeekGainBoardForTrainDate(input: {
  allianceId: string;
  trainDate: string;
}): Promise<ThpWeekGainBoard> {
  const { range, entries } = await loadThpWeekEntries(input);
  return { range, board: rankThpWeekGainBoard(entries) };
}

/** Same snapshots as absolute gain, ranked by percentage growth. */
export async function loadThpWeekPctGainBoardForTrainDate(input: {
  allianceId: string;
  trainDate: string;
}): Promise<ThpWeekGainBoard> {
  const { range, entries } = await loadThpWeekEntries(input);
  return { range, board: rankThpWeekPctGainBoard(entries) };
}
