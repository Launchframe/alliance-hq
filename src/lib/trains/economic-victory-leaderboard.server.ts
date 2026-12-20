import "server-only";

import { getHqMemberLinkForUser } from "@/lib/member-link/repository.server";
import {
  economicVictoryIndividualTarget,
  rankClosestToTarget,
} from "@/lib/vs-performance/policy-score.shared";
import { getWeekStartMonday } from "@/lib/trains/game-time";
import { loadAllianceTrainLeadTimeDays } from "@/lib/trains/alliance-train-lead-time.server";
import { loadEconomicVictoryMatchSplit } from "@/lib/trains/economic-victory-report.server";
import { loadVsMatchup } from "@/lib/vs-performance/match-results.repository.server";
import { vsDatesForWeek } from "@/lib/vs-performance/weekly-plan.shared";
import {
  ECONOMIC_VICTORY_BOARD_LIMIT,
} from "@/lib/trains/economic-victory.shared";
import {
  SCORE_LEADERBOARD_LIST_MAX,
  type ScoreLeaderboardPayload,
} from "@/lib/trains/score-leaderboard-podium.shared";
import { loadTrainEconomyThreshold } from "@/lib/trains/train-economy-threshold.server";
import { fetchAllianceVsTopScorersForTrainDate } from "@/lib/trains/vs-scores.server";
import { vsScoreReferenceDate } from "@/lib/trains/vs-week-days.shared";

/**
 * Closest-to-opponent-derived-target podium for Economic Victory train days.
 */
export async function loadEconomicVictoryLeaderboard(input: {
  allianceId: string;
  trainDate: string;
  hqUserId?: string | null;
}): Promise<ScoreLeaderboardPayload> {
  const leadDays = await loadAllianceTrainLeadTimeDays(input.allianceId);
  const scoreDate = vsScoreReferenceDate(input.trainDate, leadDays);
  const economy = await loadTrainEconomyThreshold(input.allianceId, false);
  const floor =
    economy.thresholdPoints != null &&
    Number.isFinite(economy.thresholdPoints) &&
    economy.thresholdPoints > 0
      ? Math.trunc(economy.thresholdPoints)
      : null;

  let viewerMemberId: string | null = null;
  if (input.hqUserId) {
    const link = await getHqMemberLinkForUser(
      input.allianceId,
      input.hqUserId,
    );
    viewerMemberId = link?.ashedMemberId ?? null;
  }

  const board = await fetchAllianceVsTopScorersForTrainDate(
    input.allianceId,
    input.trainDate,
    ECONOMIC_VICTORY_BOARD_LIMIT,
    leadDays,
  );
  const members = board.map((row) => ({
    memberId: row.memberId,
    memberName: row.memberName,
    score: row.priorDayVsScore ?? 0,
  }));

  if (floor == null) {
    return {
      kind: "economic_victory",
      trainDate: input.trainDate,
      scoreDate,
      podium: [],
      entries: [],
      unavailable: true,
    };
  }

  let opponentTotal: string | null = null;
  try {
    const split = await loadEconomicVictoryMatchSplit(
      input.allianceId,
      scoreDate,
    );
    opponentTotal = split?.opponentScore ?? null;
    if (opponentTotal == null) {
      const weekStart = getWeekStartMonday(scoreDate);
      const matchup = await loadVsMatchup(input.allianceId, weekStart);
      const dayIndex = vsDatesForWeek(weekStart).indexOf(scoreDate);
      const matchupScore =
        dayIndex >= 0 ? (matchup?.opponentDailyScores?.[dayIndex] ?? null) : null;
      opponentTotal = matchupScore != null ? String(matchupScore) : null;
    }
  } catch {
    opponentTotal = null;
  }

  if (opponentTotal == null) {
    return {
      kind: "economic_victory",
      trainDate: input.trainDate,
      scoreDate,
      podium: [],
      entries: [],
      unavailable: true,
    };
  }

  const qualifiedCount = members.filter((m) => m.score >= floor).length;
  const target = economicVictoryIndividualTarget(opponentTotal, qualifiedCount);
  if (target == null) {
    return {
      kind: "economic_victory",
      trainDate: input.trainDate,
      scoreDate,
      podium: [],
      entries: [],
      unavailable: true,
    };
  }

  const ranked = rankClosestToTarget({
    members,
    target,
    floor,
    limit: SCORE_LEADERBOARD_LIST_MAX,
  });
  const entries = ranked.map((entry) => ({
    rank: entry.rank,
    memberId: entry.memberId,
    memberName: entry.memberName,
    score: entry.score,
    ...(viewerMemberId === entry.memberId ? { isViewer: true as const } : {}),
  }));

  return {
    kind: "economic_victory",
    trainDate: input.trainDate,
    scoreDate,
    podium: entries.slice(0, 3),
    entries,
  };
}
