import "server-only";

import { createHash } from "node:crypto";
import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import { nanoid } from "nanoid";

import { getDb, schema } from "@/lib/db";
import { compareEventResults } from "@/lib/hq-events/event-types.shared";
import { loadAllianceRow } from "@/lib/members/game-roster";
import { listActiveAllianceMembersForPool } from "@/lib/members/roster.server";
import {
  assertDutyCoverage,
  CoverageConflictError,
} from "@/lib/time-off/coverage.server";
import { lockAllianceAvailability } from "@/lib/time-off/availability.server";
import { previewEventEligibility } from "@/lib/trains/event-eligibility.server";
import { fetchNativeVrTopScorers } from "@/lib/trains/native-scores.server";
import {
  resolveMemberAtNumberedRank,
  resolveNumberedSpinPoolSize,
} from "@/lib/trains/numbered-spin.shared";
import {
  conductorRuleIdentity,
  parseConductorRule,
  parseVipRule,
  vipRuleIdentity,
  type ConductorRule,
  type EventScoresRule,
  type VipRule,
} from "@/lib/trains/rules/catalog.shared";
import { parseTrainTrack, type TrainTrack } from "@/lib/trains/track.shared";
import { fetchAllianceVsTopScorersForTrainDate } from "@/lib/trains/vs-scores.server";
import { vsScoreReferenceDate } from "@/lib/trains/vs-week-days.shared";
import { listAllianceSeasonVrForLeaderboard } from "@/lib/vr/repository";

export type NumberedSpinBackfillSource = "vs" | "vr" | "event";

export type NumberedSpinBackfillResult = {
  conductorBackfilled: number;
  vipBackfilled: number;
};

type RankedCandidate = { memberId: string; memberName: string };

type EventBackfillPreview = {
  candidates: RankedCandidate[];
  receiptCandidates: Array<{
    memberId: string;
    memberName: string | null;
    eventScore: string | null;
    stage: number | null;
    evidenceKind: string;
  }>;
  fingerprint: string;
  boardRevisions: unknown;
  occurrenceId: string;
  rule: EventScoresRule;
};

function ruleMatchesSource(
  rule: ConductorRule | VipRule | null,
  source: NumberedSpinBackfillSource,
  options?: {
    trainDate: string;
    leadDays: number;
    vsRecordedDate?: string | null;
    occurrenceId?: string | null;
  },
): boolean {
  if (!rule) return false;
  if (resolveNumberedSpinPoolSize(rule) === null) return false;

  if (source === "vs") {
    if (rule.kind !== "vs_top_n") return false;
    if (options?.vsRecordedDate) {
      return (
        vsScoreReferenceDate(options.trainDate, options.leadDays) ===
        options.vsRecordedDate
      );
    }
    return true;
  }

  if (source === "vr") {
    return rule.kind === "vr_top_n";
  }

  if (source === "event") {
    if (rule.kind !== "event_scores") return false;
    if (options?.occurrenceId && rule.source.occurrenceId) {
      return rule.source.occurrenceId === options.occurrenceId;
    }
    return true;
  }

  return false;
}

async function vrLeaderboardComplete(
  allianceId: string,
  seasonKey: string,
): Promise<boolean> {
  const members = await listActiveAllianceMembersForPool(allianceId);
  if (members.length === 0) return false;
  const rows = await listAllianceSeasonVrForLeaderboard(allianceId, seasonKey);
  const scored = new Set(
    rows
      .filter((row) => row.highestBaseVr > 0)
      .map((row) => row.ashedMemberId),
  );
  return members.every((member) => scored.has(member.ashedMemberId));
}

async function loadEventBackfillPreview(input: {
  allianceId: string;
  trainDate: string;
  role: "conductor" | "vip";
  rule: EventScoresRule;
  seasonKey: string | null;
  track: TrainTrack;
}): Promise<EventBackfillPreview | null> {
  const preview = await previewEventEligibility(
    { allianceId: input.allianceId, hqUserId: null, sessionId: null },
    {
      date: input.trainDate,
      role: input.role,
      rule: input.rule,
      seasonKey: input.seasonKey,
      track: input.track,
    },
  );
  if (!preview.eligibility.ok || !preview.fingerprint) return null;
  const occurrenceId = preview.sourceIdentity.occurrenceId;
  if (!occurrenceId) return null;

  const ranked = [...preview.eligibility.candidates].sort((left, right) => {
    if (left.eventScore && right.eventScore) {
      return (
        compareEventResults(
          input.rule.source.target,
          { score: left.eventScore, stage: left.stage },
          { score: right.eventScore, stage: right.stage },
        ) || left.memberId.localeCompare(right.memberId)
      );
    }
    if (left.eventScore) return -1;
    if (right.eventScore) return 1;
    return left.memberId.localeCompare(right.memberId);
  });

  return {
    candidates: ranked.map((candidate) => ({
      memberId: candidate.memberId,
      memberName: candidate.memberName ?? candidate.memberId,
    })),
    receiptCandidates: ranked.map((candidate) => ({
      memberId: candidate.memberId,
      memberName: candidate.memberName,
      eventScore: candidate.eventScore,
      stage: candidate.stage,
      evidenceKind: candidate.evidenceKind,
    })),
    fingerprint: preview.fingerprint,
    boardRevisions: preview.boardRevisions,
    occurrenceId,
    rule: input.rule,
  };
}

async function loadRankedCandidatesForRule(input: {
  allianceId: string;
  trainDate: string;
  role: "conductor" | "vip";
  rule: ConductorRule | VipRule;
  poolSize: number;
  leadDays: number;
  seasonKey: string | null;
  track: TrainTrack;
}): Promise<{
  ranked: RankedCandidate[];
  eventPreview: EventBackfillPreview | null;
}> {
  if (input.rule.kind === "vs_top_n") {
    const limit = input.role === "vip" ? input.poolSize + 1 : input.poolSize;
    const ranked = await fetchAllianceVsTopScorersForTrainDate(
      input.allianceId,
      input.trainDate,
      limit,
      input.leadDays,
    );
    return { ranked, eventPreview: null };
  }

  if (input.rule.kind === "vr_top_n") {
    if (!input.seasonKey) return { ranked: [], eventPreview: null };
    const ranked = await fetchNativeVrTopScorers(
      input.allianceId,
      input.poolSize,
      input.seasonKey,
    );
    return { ranked, eventPreview: null };
  }

  if (input.rule.kind === "event_scores") {
    const eventPreview = await loadEventBackfillPreview({
      allianceId: input.allianceId,
      trainDate: input.trainDate,
      role: input.role,
      rule: input.rule,
      seasonKey: input.seasonKey,
      track: input.track,
    });
    return {
      ranked: eventPreview?.candidates ?? [],
      eventPreview,
    };
  }

  return { ranked: [], eventPreview: null };
}

async function assignNumberedSeat(input: {
  allianceId: string;
  rowId: string;
  role: "conductor" | "vip";
  winner: RankedCandidate;
  expectedRank: number;
  expectedPoolSize: number;
  expectedConductorMemberId: string | null;
  eventPreview: EventBackfillPreview | null;
  track: TrainTrack;
  date: string;
}): Promise<boolean> {
  const db = getDb();
  try {
    return await db.transaction(async (tx) => {
      await lockAllianceAvailability(tx, input.allianceId);
      const [current] = await tx
        .select()
        .from(schema.trainConductorRecords)
        .where(eq(schema.trainConductorRecords.id, input.rowId))
        .for("update");
      if (!current) return false;

      if (input.role === "conductor") {
        if (
          current.conductorMemberId ||
          current.conductorNumberedRank !== input.expectedRank ||
          current.conductorNumberedPoolSize !== input.expectedPoolSize
        ) {
          return false;
        }
      } else if (
        current.vipMemberId ||
        current.noVip !== 0 ||
        current.vipNumberedRank !== input.expectedRank ||
        current.vipNumberedPoolSize !== input.expectedPoolSize ||
        current.conductorMemberId !== input.expectedConductorMemberId ||
        (current.conductorNumberedRank != null && !current.conductorMemberId)
      ) {
        return false;
      }

      if (
        input.role === "vip" &&
        current.conductorMemberId === input.winner.memberId
      ) {
        return false;
      }

      await assertDutyCoverage(tx, input.allianceId, [
        {
          assignmentId: current.id,
          assignmentVersion: "numbered-backfill",
          dutyDate: current.date,
          dutyRole: input.role,
          memberId: input.winner.memberId,
          memberName: input.winner.memberName,
          lockedAt: current.lockedAt?.toISOString() ?? null,
        },
      ]);

      let eventDrawId: string | null = null;
      if (input.eventPreview) {
        const ruleIdentity =
          input.role === "vip"
            ? vipRuleIdentity(input.eventPreview.rule)
            : conductorRuleIdentity(input.eventPreview.rule);
        const [draw] = await tx
          .insert(schema.trainEventDraws)
          .values({
            id: nanoid(),
            allianceId: input.allianceId,
            date: input.date,
            track: input.track,
            role: input.role,
            requestId: `numbered-backfill:${input.rowId}:${input.role}:${nanoid(8)}`,
            requestSignature: createHash("sha256")
              .update(
                JSON.stringify({
                  rowId: input.rowId,
                  role: input.role,
                  rank: input.expectedRank,
                  winner: input.winner.memberId,
                  fingerprint: input.eventPreview.fingerprint,
                }),
              )
              .digest("hex")
              .slice(0, 32),
            ruleIdentity,
            rule: input.eventPreview.rule,
            hqEventId: input.eventPreview.occurrenceId,
            boardRevisions: input.eventPreview.boardRevisions,
            eligibilityFingerprint: input.eventPreview.fingerprint,
            candidates: input.eventPreview.receiptCandidates,
            candidatesHash: createHash("sha256")
              .update(JSON.stringify(input.eventPreview.receiptCandidates))
              .digest("hex"),
            winnerMemberId: input.winner.memberId,
            winnerMemberName: input.winner.memberName,
            fallbackUsed: 0,
            fallbackAcknowledged: 0,
            actorHqUserId: null,
          })
          .returning({ id: schema.trainEventDraws.id });
        if (!draw) return false;
        eventDrawId = draw.id;
      }

      const updated = await tx
        .update(schema.trainConductorRecords)
        .set(
          input.role === "conductor"
            ? {
                conductorMemberId: input.winner.memberId,
                conductorMemberName: input.winner.memberName,
                ...(eventDrawId ? { conductorEventDrawId: eventDrawId } : {}),
                updatedAt: new Date(),
              }
            : {
                vipMemberId: input.winner.memberId,
                vipMemberName: input.winner.memberName,
                ...(eventDrawId ? { vipEventDrawId: eventDrawId } : {}),
                updatedAt: new Date(),
              },
        )
        .where(
          and(
            eq(schema.trainConductorRecords.id, input.rowId),
            input.role === "conductor"
              ? and(
                  isNull(schema.trainConductorRecords.conductorMemberId),
                  eq(
                    schema.trainConductorRecords.conductorNumberedRank,
                    input.expectedRank,
                  ),
                  eq(
                    schema.trainConductorRecords.conductorNumberedPoolSize,
                    input.expectedPoolSize,
                  ),
                )
              : and(
                  isNull(schema.trainConductorRecords.vipMemberId),
                  eq(schema.trainConductorRecords.noVip, 0),
                  eq(
                    schema.trainConductorRecords.vipNumberedRank,
                    input.expectedRank,
                  ),
                  eq(
                    schema.trainConductorRecords.vipNumberedPoolSize,
                    input.expectedPoolSize,
                  ),
                  input.expectedConductorMemberId
                    ? eq(
                        schema.trainConductorRecords.conductorMemberId,
                        input.expectedConductorMemberId,
                      )
                    : isNull(schema.trainConductorRecords.conductorMemberId),
                ),
          ),
        )
        .returning({ id: schema.trainConductorRecords.id });

      return updated.length > 0;
    });
  } catch (error) {
    if (error instanceof CoverageConflictError) return false;
    throw error;
  }
}

/**
 * Auto-backfill unresolved numbered-spin conductor and/or VIP slots when scores
 * are uploaded or event evidence is committed.
 *
 * Idempotent and race-safe: updates only rows whose target member column is
 * still NULL (and for VIP, `noVip = 0`), never overwriting an already-assigned
 * or locked member. VR ranks stay pending until the season leaderboard is
 * complete or an officer weekly pass marks the board settled.
 */
export async function backfillNumberedSpinsForScoreSource(input: {
  allianceId: string;
  source: NumberedSpinBackfillSource;
  vsRecordedDate?: string | null;
  occurrenceId?: string | null;
  /** Officer weekly pass treats the current VR board as settled. */
  settled?: boolean;
}): Promise<NumberedSpinBackfillResult> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.trainConductorRecords)
    .where(
      and(
        eq(schema.trainConductorRecords.allianceId, input.allianceId),
        or(
          and(
            isNull(schema.trainConductorRecords.conductorMemberId),
            isNotNull(schema.trainConductorRecords.conductorNumberedRank),
          ),
          and(
            isNull(schema.trainConductorRecords.vipMemberId),
            eq(schema.trainConductorRecords.noVip, 0),
            isNotNull(schema.trainConductorRecords.vipNumberedRank),
          ),
        ),
      ),
    );

  if (rows.length === 0) {
    return { conductorBackfilled: 0, vipBackfilled: 0 };
  }

  const allianceRow =
    input.source === "vs" ? await loadAllianceRow(input.allianceId) : null;
  const leadDays = allianceRow?.trainConductorLeadTimeDays ?? 0;

  let conductorBackfilled = 0;
  let vipBackfilled = 0;

  for (const row of rows) {
    const track = parseTrainTrack(row.track);
    let seasonKey = row.seasonKey ?? null;
    if (input.source === "vr" && !seasonKey) {
      seasonKey = (
        await (
          await import("@/lib/game-season/sync")
        ).getEffectiveSeasonForAlliance(input.allianceId)
      ).seasonKey;
    }

    if (
      input.source === "vr" &&
      input.settled !== true &&
      seasonKey &&
      !(await vrLeaderboardComplete(input.allianceId, seasonKey))
    ) {
      continue;
    }

    let effectiveConductorMemberId = row.conductorMemberId;

    if (
      !row.conductorMemberId &&
      row.conductorNumberedRank != null &&
      row.conductorNumberedPoolSize != null
    ) {
      const conductorRule = parseConductorRule(row.conductorRule);
      if (
        conductorRule &&
        ruleMatchesSource(conductorRule, input.source, {
          trainDate: row.date,
          leadDays,
          vsRecordedDate: input.vsRecordedDate,
          occurrenceId: input.occurrenceId,
        })
      ) {
        const loaded = await loadRankedCandidatesForRule({
          allianceId: input.allianceId,
          trainDate: row.date,
          role: "conductor",
          rule: conductorRule,
          poolSize: row.conductorNumberedPoolSize,
          leadDays,
          seasonKey,
          track,
        });
        const winner = resolveMemberAtNumberedRank(
          loaded.ranked,
          row.conductorNumberedRank,
        );
        if (winner) {
          const assigned = await assignNumberedSeat({
            allianceId: input.allianceId,
            rowId: row.id,
            role: "conductor",
            winner,
            expectedRank: row.conductorNumberedRank,
            expectedPoolSize: row.conductorNumberedPoolSize,
            expectedConductorMemberId: null,
            eventPreview: loaded.eventPreview,
            track,
            date: row.date,
          });
          if (assigned) {
            conductorBackfilled += 1;
            effectiveConductorMemberId = winner.memberId;
          }
        }
      }
    }

    // VIP rank exclusion depends on the resolved conductor. Keep VIP pending
    // until that seat has a real member.
    if (!effectiveConductorMemberId) {
      continue;
    }

    if (
      !row.vipMemberId &&
      row.noVip === 0 &&
      row.vipNumberedRank != null &&
      row.vipNumberedPoolSize != null
    ) {
      const vipRule = parseVipRule(row.vipRule);
      if (
        vipRule &&
        ruleMatchesSource(vipRule, input.source, {
          trainDate: row.date,
          leadDays,
          vsRecordedDate: input.vsRecordedDate,
          occurrenceId: input.occurrenceId,
        })
      ) {
        const loaded = await loadRankedCandidatesForRule({
          allianceId: input.allianceId,
          trainDate: row.date,
          role: "vip",
          rule: vipRule,
          poolSize: row.vipNumberedPoolSize,
          leadDays,
          seasonKey,
          track,
        });
        const winner = resolveMemberAtNumberedRank(
          loaded.ranked,
          row.vipNumberedRank,
          effectiveConductorMemberId,
        );
        if (winner) {
          const assigned = await assignNumberedSeat({
            allianceId: input.allianceId,
            rowId: row.id,
            role: "vip",
            winner,
            expectedRank: row.vipNumberedRank,
            expectedPoolSize: row.vipNumberedPoolSize,
            expectedConductorMemberId: effectiveConductorMemberId,
            eventPreview: loaded.eventPreview,
            track,
            date: row.date,
          });
          if (assigned) {
            vipBackfilled += 1;
          }
        }
      }
    }
  }

  return { conductorBackfilled, vipBackfilled };
}
