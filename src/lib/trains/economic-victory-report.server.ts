import "server-only";

import { and, eq } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import {
  ECONOMIC_VICTORY_BOARD_LIMIT,
  selectEconomicVictoryPool,
  selectEconomicVictorySharePool,
} from "@/lib/trains/economic-victory.shared";
import {
  buildEconomicVictoryReport,
  economicVictoryMatchSplit,
  type EconomicVictoryMatchSplit,
  type EconomicVictoryReport,
} from "@/lib/trains/economic-victory-report.shared";
import { loadTrainEconomyThreshold } from "@/lib/trains/train-economy-threshold.server";
import type { RollCandidate } from "@/lib/trains/types";
import { fetchAllianceVsTopScorersForTrainDate } from "@/lib/trains/vs-scores.server";
import { vsScoreReferenceDate } from "@/lib/trains/vs-week-days.shared";

export async function loadEconomicVictoryMatchSplit(
  allianceId: string,
  scoreDate: string,
): Promise<EconomicVictoryMatchSplit | null> {
  const row = await loadEconomicVictoryMatchTotals(allianceId, scoreDate);
  if (row?.ourScore == null || row.opponentScore == null) return null;
  return economicVictoryMatchSplit(row.ourScore, row.opponentScore);
}

export async function loadEconomicVictoryMatchTotals(
  allianceId: string,
  scoreDate: string,
): Promise<{ ourScore: string | null; opponentScore: string | null } | null> {
  const db = getDb();
  const [row] = await db
    .select({
      ourScore: schema.vsMatchDayResults.ourScore,
      opponentScore: schema.vsMatchDayResults.opponentScore,
    })
    .from(schema.vsMatchDayResults)
    .where(
      and(
        eq(schema.vsMatchDayResults.allianceId, allianceId),
        eq(schema.vsMatchDayResults.recordedDate, scoreDate),
      ),
    )
    .limit(1);
  if (!row) return null;
  return {
    ourScore: row.ourScore != null ? String(row.ourScore) : null,
    opponentScore: row.opponentScore != null ? String(row.opponentScore) : null,
  };
}

export type EconomicVictoryDraw =
  | {
      status: "ok";
      scoreDate: string;
      pool: RollCandidate[];
      report: EconomicVictoryReport;
    }
  | {
      status:
        | "minimum_unset"
        | "too_few_qualified"
        | "none_above_median"
        | "none_at_share_line"
        | "opponent_invalid";
      scoreDate: string;
      mode: "median" | "share";
    };

/** VS board, pool, and the day report for one train date. */
export async function prepareEconomicVictoryDraw(input: {
  allianceId: string;
  trainDate: string;
  leadDays: number;
}): Promise<EconomicVictoryDraw> {
  const economy = await loadTrainEconomyThreshold(input.allianceId, false);
  const scoreDate = vsScoreReferenceDate(input.trainDate, input.leadDays);
  const board = await fetchAllianceVsTopScorersForTrainDate(
    input.allianceId,
    input.trainDate,
    ECONOMIC_VICTORY_BOARD_LIMIT,
    input.leadDays,
  );
  const candidates = board.map((candidate) => ({
    ...candidate,
    score: candidate.priorDayVsScore ?? 0,
  }));

  let totals: { ourScore: string | null; opponentScore: string | null } | null =
    null;
  try {
    totals = await loadEconomicVictoryMatchTotals(input.allianceId, scoreDate);
  } catch {
    totals = null;
  }
  const opponentTotal =
    totals?.opponentScore != null && totals.opponentScore.trim() !== ""
      ? totals.opponentScore
      : null;

  const selected =
    opponentTotal != null
      ? selectEconomicVictorySharePool(
          candidates,
          economy.thresholdPoints,
          opponentTotal,
        )
      : selectEconomicVictoryPool(candidates, economy.thresholdPoints);

  if (selected.status !== "ok" || selected.floor == null) {
    return {
      status:
        selected.status === "ok" ? "too_few_qualified" : selected.status,
      scoreDate,
      mode: selected.mode,
    };
  }

  let match: EconomicVictoryMatchSplit | null = null;
  if (totals?.ourScore != null && totals.opponentScore != null) {
    match = economicVictoryMatchSplit(totals.ourScore, totals.opponentScore);
  }

  return {
    status: "ok",
    scoreDate,
    pool: selected.pool.map(
      (candidate): RollCandidate => ({
        ...candidate,
        ticketCount: 1,
      }),
    ),
    report: buildEconomicVictoryReport({
      scoreDate,
      mode: selected.mode,
      floor: selected.floor,
      median: selected.median,
      shareLine: selected.shareLine,
      match,
      members: board.flatMap((candidate) =>
        candidate.priorDayVsScore == null
          ? []
          : [
              {
                memberId: candidate.memberId,
                memberName: candidate.memberName,
                score: candidate.priorDayVsScore,
              },
            ],
      ),
    }),
  };
}
