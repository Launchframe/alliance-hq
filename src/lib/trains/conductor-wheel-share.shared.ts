import type { ConductorRule, VipRule } from "@/lib/trains/rules/catalog.shared";
import type { MemberQualificationPayload } from "@/lib/trains/train-conductor-minimums.shared";
import { PRICE_IS_RIGHT_MIN_VS_SCORE } from "@/lib/trains/train-economy-threshold.shared";
import { formatPriceIsRightVsScoreDelta } from "@/lib/trains/train-price-is-right-tickets.shared";

export type WheelShareCandidate = {
  memberId: string;
  memberName: string;
  priorDayVsScore?: number;
  /** Ticket weight when the draw was a Price Is Freight raffle. */
  ticketCount?: number;
  winProbability?: number;
};

export type WheelShareEligibility =
  | {
      kind: "vs_minimum";
      score: number;
      minimum: number;
    }
  | {
      kind: "tpif";
      score: number;
      sweetSpot: number;
      /** Raffle win chance in [0, 1] when ticket weighting applies. */
      winProbability?: number | null;
    }
  | {
      kind: "vs_leaderboard";
      score: number;
      suffix: "VS" | "VR";
      /** Rank among alliance scoreboard entries (1-based), not alliance R-rank. */
      rank: number | null;
    }
  | {
      kind: "economic_victory";
      score: number;
      /** Equal-odds raffle chance in (0, 1]. */
      winProbability: number | null;
      /** Commanders who cleared the fair-share / median line. */
      poolSize: number | null;
    }
  | null;

export function formatWheelShareScore(
  score: number,
  locale = "en-US",
): string {
  if (score >= 1_000_000) {
    const millions = score / 1_000_000;
    return Number.isInteger(millions)
      ? `${millions}M`
      : `${millions.toFixed(1)}M`;
  }
  if (score >= 1_000) return `${Math.round(score / 1_000)}K`;
  return score.toLocaleString(locale);
}

export function formatWheelSharePoints(
  score: number,
  locale = "en-US",
): string {
  return `${formatWheelShareScore(score, locale)} pts`;
}

export function formatWheelShareWinChance(
  winProbability: number,
  locale = "en-US",
): string {
  if (!Number.isFinite(winProbability) || winProbability <= 0) {
    return (0).toLocaleString(locale, {
      style: "percent",
      maximumFractionDigits: 2,
    });
  }
  const digits = winProbability >= 0.01 ? 1 : 2;
  return winProbability.toLocaleString(locale, {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function vsLeaderboardSuffix(
  rule: ConductorRule | VipRule | null,
): "VS" | "VR" | null {
  if (rule?.kind === "vs_top_n" || rule?.kind === "vs_min_score") return "VS";
  if (rule?.kind === "vr_top_n") return "VR";
  return null;
}

export function resolveWheelShareEligibility(input: {
  rule: ConductorRule | VipRule | null;
  winner: WheelShareCandidate;
  qualification?: MemberQualificationPayload | null;
  /** Explicit scoreboard rank among alliance VS/VR scores (1-based). */
  leaderboardRank?: number | null;
  winProbability?: number | null;
  /** Economic Victory drawing-pool size, when known. */
  poolSize?: number | null;
}): WheelShareEligibility {
  const score =
    input.winner.priorDayVsScore != null && input.winner.priorDayVsScore > 0
      ? input.winner.priorDayVsScore
      : input.qualification?.vs.score != null &&
          input.qualification.vs.score > 0
        ? input.qualification.vs.score
        : null;

  const winProbability =
    input.winProbability ??
    input.winner.winProbability ??
    null;

  // TPIF / scoreboard proof beats conductor-minimums framing. Qualification is
  // attached on Price Is Freight paints, so preferring vs_minimum hid win chance
  // (and used the evaluation-window score instead of prior-day VS).
  if (input.rule?.kind === "economic_victory" && score != null) {
    return {
      kind: "economic_victory",
      score,
      winProbability:
        winProbability != null && Number.isFinite(winProbability)
          ? winProbability
          : null,
      poolSize:
        input.poolSize != null &&
        Number.isFinite(input.poolSize) &&
        input.poolSize > 0
          ? Math.trunc(input.poolSize)
          : null,
    };
  }

  if (
    input.rule?.kind === "price_is_freight" &&
    input.rule.board === "weekday" &&
    score != null
  ) {
    return {
      kind: "tpif",
      score,
      sweetSpot: PRICE_IS_RIGHT_MIN_VS_SCORE,
      winProbability:
        winProbability != null && Number.isFinite(winProbability)
          ? winProbability
          : null,
    };
  }

  const suffix = vsLeaderboardSuffix(input.rule);
  if (suffix && score != null) {
    return {
      kind: "vs_leaderboard",
      score,
      suffix,
      rank:
        input.leaderboardRank != null && input.leaderboardRank >= 1
          ? input.leaderboardRank
          : null,
    };
  }

  if (
    input.qualification?.vs.minimum != null &&
    input.qualification.vs.minimum > 0 &&
    input.qualification.qualified
  ) {
    return {
      kind: "vs_minimum",
      score: input.qualification.vs.score,
      minimum: input.qualification.vs.effectiveMinimum,
    };
  }

  return null;
}

export type WheelShareEligibilityLabels = {
  vsMinimum: (score: string, minimum: string) => string;
  tpif: (score: string, sweetSpot: string) => string;
  tpifWithChance: (score: string, chance: string) => string;
  economicVictory: (
    score: string,
    chance: string,
    poolSize: number | null,
  ) => string;
  vsLeaderboardRank: (rank: number, score: string, suffix: string) => string;
  vsLeaderboardScore: (score: string, suffix: string) => string;
};

export function formatWheelShareEligibilityLine(
  eligibility: WheelShareEligibility,
  labels: WheelShareEligibilityLabels,
  locale = "en-US",
): string | null {
  if (!eligibility) return null;
  switch (eligibility.kind) {
    case "vs_minimum":
      return labels.vsMinimum(
        formatWheelSharePoints(eligibility.score, locale),
        formatWheelSharePoints(eligibility.minimum, locale),
      );
    case "tpif": {
      // Closeness to 7.2M matters more than the compact absolute (everyone is ~7.2M).
      const scoreDelta = `${formatPriceIsRightVsScoreDelta(eligibility.score, locale)} pts`;
      if (
        eligibility.winProbability != null &&
        eligibility.winProbability > 0
      ) {
        return labels.tpifWithChance(
          scoreDelta,
          formatWheelShareWinChance(eligibility.winProbability, locale),
        );
      }
      return labels.tpif(
        scoreDelta,
        formatWheelSharePoints(eligibility.sweetSpot, locale),
      );
    }
    case "economic_victory":
      return labels.economicVictory(
        formatWheelShareScore(eligibility.score, locale),
        eligibility.winProbability != null && eligibility.winProbability > 0
          ? formatWheelShareWinChance(eligibility.winProbability, locale)
          : (0).toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 }),
        eligibility.poolSize,
      );
    case "vs_leaderboard":
      if (eligibility.rank != null && eligibility.rank >= 1) {
        return labels.vsLeaderboardRank(
          eligibility.rank,
          formatWheelShareScore(eligibility.score, locale),
          eligibility.suffix,
        );
      }
      return labels.vsLeaderboardScore(
        formatWheelShareScore(eligibility.score, locale),
        eligibility.suffix,
      );
    default:
      return null;
  }
}

/** Derive raffle win chance from ticket weights on the drawn pool. */
export function winProbabilityFromTicketPool(
  candidates: ReadonlyArray<{ memberId: string; ticketCount?: number }>,
  winnerMemberId: string,
): number | null {
  const total = candidates.reduce(
    (sum, row) => sum + Math.max(0, row.ticketCount ?? 0),
    0,
  );
  if (total <= 0) return null;
  const winner = candidates.find((row) => row.memberId === winnerMemberId);
  const tickets = winner?.ticketCount ?? 0;
  if (tickets <= 0) return null;
  return tickets / total;
}

export type WheelShareLeaderboardRow = {
  memberId: string;
  memberName: string;
  rank: number;
  score: number;
};

/** Ranked VS/VR board for the share image — same ordering as the result dialog. */
export function rankedWheelShareLeaderboard(
  candidates: ReadonlyArray<{
    memberId: string;
    memberName: string;
    priorDayVsScore?: number;
  }>,
  limit = 10,
): WheelShareLeaderboardRow[] {
  return [...candidates]
    .filter((row) => row.priorDayVsScore != null && row.priorDayVsScore > 0)
    .sort((a, b) => (b.priorDayVsScore ?? 0) - (a.priorDayVsScore ?? 0))
    .slice(0, limit)
    .map((row, index) => ({
      memberId: row.memberId,
      memberName: row.memberName,
      rank: index + 1,
      score: row.priorDayVsScore!,
    }));
}

/**
 * Price Is Freight weekday board: the lowest prior-day VS scores at or above
 * the cliff, closest first — the scores that win, not the highest ones.
 */
export function closestAboveCliffWheelShareLeaderboard(
  candidates: ReadonlyArray<{
    memberId: string;
    memberName: string;
    priorDayVsScore?: number;
  }>,
  cliff = PRICE_IS_RIGHT_MIN_VS_SCORE,
  limit = 10,
): WheelShareLeaderboardRow[] {
  return [...candidates]
    .filter(
      (row) => row.priorDayVsScore != null && row.priorDayVsScore >= cliff,
    )
    .sort((a, b) => (a.priorDayVsScore ?? 0) - (b.priorDayVsScore ?? 0))
    .slice(0, limit)
    .map((row, index) => ({
      memberId: row.memberId,
      memberName: row.memberName,
      rank: index + 1,
      score: row.priorDayVsScore!,
    }));
}

/**
 * Scores nearest the fair-share / median line, highest first, so the share
 * image can show who just cleared the line instead of the highest scorers.
 */
export function aroundShareLineWheelShareLeaderboard(
  candidates: ReadonlyArray<{
    memberId: string;
    memberName: string;
    priorDayVsScore?: number;
  }>,
  line: number,
  limit = 10,
): WheelShareLeaderboardRow[] {
  if (!Number.isFinite(line) || limit <= 0) return [];
  const sorted = [...candidates]
    .filter(
      (row) =>
        row.priorDayVsScore != null &&
        Number.isFinite(row.priorDayVsScore) &&
        row.priorDayVsScore >= 0,
    )
    .sort(
      (a, b) =>
        (b.priorDayVsScore ?? 0) - (a.priorDayVsScore ?? 0) ||
        a.memberName.localeCompare(b.memberName),
    );
  if (sorted.length === 0) return [];

  const split = sorted.findIndex((row) => (row.priorDayVsScore ?? 0) < line);
  const firstBelow = split === -1 ? sorted.length : split;
  const belowWanted = Math.floor(limit / 2);
  const aboveWanted = limit - belowWanted;
  let start = Math.max(0, firstBelow - aboveWanted);
  let end = Math.min(sorted.length, firstBelow + belowWanted);
  while (end - start < Math.min(limit, sorted.length)) {
    if (start > 0) start -= 1;
    else if (end < sorted.length) end += 1;
    else break;
  }

  return sorted.slice(start, end).map((row, index) => ({
    memberId: row.memberId,
    memberName: row.memberName,
    rank: start + index + 1,
    score: row.priorDayVsScore!,
  }));
}

export type WheelShareScoreBoard = {
  /**
   * `top` ranks highest first; `closest_above_cliff` ranks from the cliff up;
   * `economic_draw` lists scores nearest the fair-share line.
   */
  kind: "top" | "closest_above_cliff" | "economic_draw";
  suffix: "VS" | "VR";
  rows: WheelShareLeaderboardRow[];
  /** Fair-share or median line for Economic Victory boards. */
  shareLine?: number | null;
};

/** Score board for the rule a wheel was drawn under, or null when it has none. */
export function wheelShareScoreBoard(
  rule: ConductorRule | VipRule | null,
  candidates: ReadonlyArray<{
    memberId: string;
    memberName: string;
    priorDayVsScore?: number;
  }>,
  options?: { economicShareLine?: number | null },
): WheelShareScoreBoard | null {
  if (rule?.kind === "economic_victory") {
    const shareLine = options?.economicShareLine ?? null;
    return {
      kind: "economic_draw",
      suffix: "VS",
      shareLine,
      rows:
        shareLine != null
          ? aroundShareLineWheelShareLeaderboard(candidates, shareLine)
          : rankedWheelShareLeaderboard(candidates),
    };
  }
  if (rule?.kind === "price_is_freight" && rule.board === "weekday") {
    return {
      kind: "closest_above_cliff",
      suffix: "VS",
      rows: closestAboveCliffWheelShareLeaderboard(candidates),
    };
  }
  const suffix = vsLeaderboardSuffix(rule);
  if (!suffix) return null;
  return { kind: "top", suffix, rows: rankedWheelShareLeaderboard(candidates) };
}
