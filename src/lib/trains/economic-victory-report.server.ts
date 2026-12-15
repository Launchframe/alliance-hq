import "server-only";

import { and, eq } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import {
  ECONOMIC_VICTORY_BOARD_LIMIT,
  selectEconomicVictoryPool,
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
  if (row?.ourScore == null || row.opponentScore == null) return null;
  return economicVictoryMatchSplit(String(row.ourScore), String(row.opponentScore));
}

export type EconomicVictoryDraw =
  | {
      status: "ok";
      scoreDate: string;
      pool: RollCandidate[];
      report: EconomicVictoryReport;
    }
  | {
      status: "minimum_unset" | "too_few_qualified" | "none_above_median";
      scoreDate: string;
    };

/** VS board, above-median pool, and the day report for one train date. */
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
  const selected = selectEconomicVictoryPool(
    board.map((candidate) => ({
      ...candidate,
      score: candidate.priorDayVsScore ?? 0,
    })),
    economy.thresholdPoints,
  );
  if (selected.status !== "ok" || selected.floor == null || selected.median == null) {
    return {
      status:
        selected.status === "ok" ? "too_few_qualified" : selected.status,
      scoreDate,
    };
  }

  let match: EconomicVictoryMatchSplit | null = null;
  try {
    match = await loadEconomicVictoryMatchSplit(input.allianceId, scoreDate);
  } catch {
    match = null;
  }

  return {
    status: "ok",
    scoreDate,
    pool: selected.pool.map((candidate): RollCandidate => ({
      ...candidate,
      ticketCount: 1,
    })),
    report: buildEconomicVictoryReport({
      scoreDate,
      floor: selected.floor,
      median: selected.median,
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
