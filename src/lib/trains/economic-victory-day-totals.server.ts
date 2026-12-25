import "server-only";

import { getDb } from "@/lib/db";
import { loadAllianceTrainLeadTimeDays } from "@/lib/trains/alliance-train-lead-time.server";
import { vsScoreReferenceDate } from "@/lib/trains/vs-week-days.shared";
import { saveVsMatchDayResultTx } from "@/lib/vs-performance/match-results.server";
import {
  loadVsMatchDayResultForUpdate,
  upsertVsMatchup,
} from "@/lib/vs-performance/match-results.repository.server";
import { vsActorForSession } from "@/lib/vs-performance/api-helpers.server";
import { normalizeVsResult } from "@/lib/vs-performance/match-results.shared";
import { vsScope } from "@/lib/vs-performance/vs-scope.server";
import {
  isVsCalendarDate,
  vsWeekForDate,
  VsPerformanceError,
} from "@/lib/vs-performance/weekly-plan.shared";
import { NextResponse } from "next/server";

function parseScore(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  try {
    const value = BigInt(trimmed);
    if (value < BigInt(0)) return null;
    return value.toString();
  } catch {
    return null;
  }
}

/**
 * Persist ours + opponent day totals for the EV score date (hq_manual).
 * Creates the week matchup when needed.
 */
export async function saveEconomicVictoryDayTotals(input: {
  session: {
    id: string;
    hqUserId?: string | null;
    currentAllianceId?: string | null;
    allianceId?: string | null;
  };
  /** Train calendar date — score date is derived from lead time. */
  trainDate: string;
  ourScore: string;
  opponentScore: string;
}): Promise<{ scoreDate: string } | NextResponse> {
  if (!isVsCalendarDate(input.trainDate)) {
    return NextResponse.json({ error: "invalid_date" }, { status: 400 });
  }
  const ourScore = parseScore(input.ourScore);
  const opponentScore = parseScore(input.opponentScore);
  if (ourScore == null || opponentScore == null) {
    return NextResponse.json({ error: "invalid_scores" }, { status: 400 });
  }
  if (BigInt(opponentScore) <= BigInt(0)) {
    return NextResponse.json({ error: "invalid_scores" }, { status: 400 });
  }

  const actor = vsActorForSession(input.session);
  if (actor instanceof NextResponse) return actor;

  const leadDays = await loadAllianceTrainLeadTimeDays(actor.allianceId);
  const scoreDate = vsScoreReferenceDate(input.trainDate, leadDays);
  const weekStart = vsWeekForDate(scoreDate);
  const scope = vsScope(actor, weekStart);
  const requestId = `ev-day-totals:${scoreDate}:${crypto.randomUUID()}`;

  const db = getDb();
  try {
    await db.transaction(async (tx) => {
      const matchup = await upsertVsMatchup(tx, {
        allianceId: actor.allianceId,
        weekStart,
        identitySource: "hq_manual",
        expectedVersion: null,
        actorHqUserId: actor.hqUserId,
      });
      const head = await loadVsMatchDayResultForUpdate(
        tx,
        matchup.id,
        scoreDate,
        actor.allianceId,
      );
      const normalized = normalizeVsResult({
        totals: { ourScore, opponentScore },
        reportedOutcome: null,
        finality: "final",
      });
      await saveVsMatchDayResultTx(tx, {
        actor,
        matchupId: matchup.id,
        recordedDate: scoreDate,
        expectedVersion: head?.version ?? 0,
        requestId,
        scope,
        normalized,
        hqConfirmed: true,
        evidence: { kind: "hq_manual" },
        markOpponentDirty: true,
      });
    });
  } catch (error) {
    if (error instanceof VsPerformanceError) {
      return NextResponse.json(
        { error: error.code },
        { status: error.status },
      );
    }
    throw error;
  }

  return { scoreDate };
}
