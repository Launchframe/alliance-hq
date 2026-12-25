/**
 * VS performance report model: effectiveness points, callouts, streaks,
 * weekly curves, contribution, and period deltas. Client-safe.
 */

import { ECONOMIC_VICTORY_HIGH_FLYER_SIGMAS, populationStdDev } from "@/lib/trains/economic-victory-report.shared";
import { PRICE_IS_RIGHT_MIN_VS_SCORE } from "@/lib/trains/train-economy-threshold.shared";
import { VS_DAY_POINTS } from "@/lib/vs-performance/weekly-plan.shared";
import type { VsPolicyKind } from "@/lib/vs-performance/policy-score.shared";

export type VsReportOutcome = "won" | "lost" | "pending";

export type VsReportMemberScore = {
  memberId: string;
  name: string;
  /** Absolute day (or average) score. Null = missing. */
  score: number | null;
};

export type VsReportScatterPoint = {
  memberId: string;
  name: string;
  score: number;
  /** score − target (signed effectiveness). */
  effectiveness: number;
  callout: VsReportCallout | null;
};

export type VsReportCallout =
  | "below_minimum"
  | "no_show"
  | "high_flyer"
  | "on_target"
  | "outsized_share";

export type VsReportAttentionKind = "below_streak" | "zero_streak" | "multi_zero";

export type VsReportAttentionItem = {
  memberId: string;
  name: string;
  kind: VsReportAttentionKind;
  count: number;
};

export type VsReportStatKey =
  | "scored"
  | "zeros"
  | "missing"
  | "median"
  | "middleHalf"
  | "topScore"
  | "topTenth";

export type VsReportStat = {
  key: VsReportStatKey;
  value: number;
  /** Lower values are worse for the alliance when true. */
  worseWhenHigher: boolean;
};

export type VsReportPeriodDelta = {
  percent: number;
  direction: "up" | "down" | "flat";
  /** Colored by whether the move is worse for the alliance. */
  worse: boolean;
};

export type VsReportDeltaMessageKey =
  | "deltaFlatWeek"
  | "deltaFlatMonth"
  | "deltaUpWeek"
  | "deltaDownWeek"
  | "deltaUpMonth"
  | "deltaDownMonth";

export function vsReportDeltaMessageKey(
  delta: VsReportPeriodDelta,
  week: boolean,
): VsReportDeltaMessageKey {
  if (delta.direction === "flat") {
    return week ? "deltaFlatWeek" : "deltaFlatMonth";
  }
  if (delta.direction === "up") {
    return week ? "deltaUpWeek" : "deltaUpMonth";
  }
  return week ? "deltaDownWeek" : "deltaDownMonth";
}

/** Signed distance from the day's goal: score − target. */
export function signedEffectiveness(score: number, target: number): number {
  if (!Number.isFinite(score) || !Number.isFinite(target)) {
    throw new RangeError("signedEffectiveness requires finite numbers");
  }
  return score - target;
}

/**
 * Classify a scored member against the day's target/floor population.
 * Outsized share is a callout (not a quadrant): high score while the pack
 * sits left of the goal.
 */
export function classifyReportCallout(input: {
  score: number;
  target: number | null;
  floor: number | null;
  qualifiedScores: readonly number[];
  packMedianEffectiveness: number | null;
}): VsReportCallout | null {
  const { score, target, floor, qualifiedScores } = input;
  if (!Number.isFinite(score) || score < 0) return null;
  if (score === 0) return "no_show";
  if (floor != null && score < floor) return "below_minimum";
  if (target == null) return null;

  const qualified =
    floor == null
      ? [...qualifiedScores]
      : qualifiedScores.filter((s) => s >= floor);
  const spread = populationStdDev(qualified);
  const highFlyerCutoff =
    spread > 0 ? target + ECONOMIC_VICTORY_HIGH_FLYER_SIGMAS * spread : null;
  if (highFlyerCutoff != null && score >= highFlyerCutoff) {
    return "high_flyer";
  }

  const sweetBand =
    spread > 0 ? spread : Math.max(1, Math.round(target * 0.05));
  if (Math.abs(score - target) <= sweetBand) {
    return "on_target";
  }

  const effectiveness = signedEffectiveness(score, target);
  if (
    input.packMedianEffectiveness != null &&
    input.packMedianEffectiveness < 0 &&
    effectiveness > 0 &&
    score > target
  ) {
    return "outsized_share";
  }

  return null;
}

export function buildScatterPoints(input: {
  members: readonly VsReportMemberScore[];
  target: number;
  floor: number | null;
}): VsReportScatterPoint[] {
  const scored = input.members.filter(
    (m): m is VsReportMemberScore & { score: number } =>
      m.score != null && Number.isFinite(m.score) && m.score >= 0,
  );
  const qualified = scored
    .filter((m) => input.floor == null || m.score >= input.floor)
    .map((m) => m.score);
  const packEffs = scored
    .filter((m) => input.floor == null || m.score >= input.floor)
    .map((m) => signedEffectiveness(m.score, input.target))
    .sort((a, b) => a - b);
  const packMedian =
    packEffs.length === 0
      ? null
      : packEffs.length % 2 === 1
        ? packEffs[(packEffs.length - 1) / 2]!
        : (packEffs[packEffs.length / 2 - 1]! + packEffs[packEffs.length / 2]!) /
          2;

  return scored.map((m) => {
    const effectiveness = signedEffectiveness(m.score, input.target);
    return {
      memberId: m.memberId,
      name: m.name,
      score: m.score,
      effectiveness,
      callout: classifyReportCallout({
        score: m.score,
        target: input.target,
        floor: input.floor,
        qualifiedScores: qualified,
        packMedianEffectiveness: packMedian,
      }),
    };
  });
}

/** Ascending scores for distribution charts (excludes missing). */
export function ascendingScores(
  members: readonly VsReportMemberScore[],
): number[] {
  return members
    .map((m) => m.score)
    .filter((s): s is number => s != null && Number.isFinite(s) && s >= 0)
    .sort((a, b) => a - b);
}

/** Domain for log scale: zeros map to a small epsilon so they remain visible. */
export function distributionDomain(
  scores: readonly number[],
  scale: "linear" | "log",
): { min: number; max: number; map: (score: number) => number } {
  if (scores.length === 0) {
    return { min: 0, max: 1, map: () => 0 };
  }
  const max = Math.max(...scores, 1);
  if (scale === "linear") {
    return {
      min: 0,
      max,
      map: (score) => Math.max(0, Math.min(1, score / max)),
    };
  }
  const epsilon = Math.max(1, max * 1e-6);
  const logMax = Math.log10(Math.max(max, epsilon));
  const logMin = Math.log10(epsilon);
  const span = Math.max(logMax - logMin, 1e-9);
  return {
    min: epsilon,
    max,
    map: (score) => {
      const v = Math.max(score, epsilon);
      return (Math.log10(v) - logMin) / span;
    },
  };
}

export function summarizeDayStats(
  members: readonly VsReportMemberScore[],
): VsReportStat[] {
  let scored = 0;
  let zeros = 0;
  let missing = 0;
  const known: number[] = [];
  for (const m of members) {
    if (m.score == null || !Number.isFinite(m.score) || m.score < 0) {
      missing += 1;
      continue;
    }
    scored += 1;
    if (m.score === 0) zeros += 1;
    known.push(m.score);
  }
  known.sort((a, b) => a - b);
  const median = percentile(known, 0.5);
  const q1 = percentile(known, 0.25);
  const q3 = percentile(known, 0.75);
  const topScore = known.length === 0 ? 0 : known[known.length - 1]!;
  const total = known.reduce((sum, s) => sum + s, 0);
  const topTenthCount = Math.max(1, Math.ceil(known.length / 10));
  const topTenthSum = known
    .slice(Math.max(0, known.length - topTenthCount))
    .reduce((sum, s) => sum + s, 0);
  const topTenthShare = total > 0 ? (topTenthSum / total) * 100 : 0;

  return [
    { key: "scored", value: scored, worseWhenHigher: false },
    { key: "zeros", value: zeros, worseWhenHigher: true },
    { key: "missing", value: missing, worseWhenHigher: true },
    { key: "median", value: median ?? 0, worseWhenHigher: false },
    {
      key: "middleHalf",
      value: q1 != null && q3 != null ? q3 - q1 : 0,
      worseWhenHigher: false,
    },
    { key: "topScore", value: topScore, worseWhenHigher: false },
    { key: "topTenth", value: topTenthShare, worseWhenHigher: false },
  ];
}

function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0]!;
  const index = (sorted.length - 1) * p;
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  if (lo === hi) return sorted[lo]!;
  const t = index - lo;
  return sorted[lo]! * (1 - t) + sorted[hi]! * t;
}

/**
 * Period percent change on the stat itself.
 * Omit when prior is missing or prior value is 0 (nothing to divide by).
 * A real 0% change returns a flat tile.
 */
export function periodDeltaPercent(
  current: number,
  prior: number | null | undefined,
): VsReportPeriodDelta | null {
  if (prior == null || !Number.isFinite(prior) || prior === 0) return null;
  if (!Number.isFinite(current)) return null;
  const percent = ((current - prior) / Math.abs(prior)) * 100;
  if (!Number.isFinite(percent)) return null;
  if (percent === 0) {
    return { percent: 0, direction: "flat", worse: false };
  }
  return {
    percent: Math.abs(percent),
    direction: percent > 0 ? "up" : "down",
    worse: false, // filled by attachDeltaTone
  };
}

export function attachDeltaTone(
  delta: VsReportPeriodDelta,
  worseWhenHigher: boolean,
): VsReportPeriodDelta {
  if (delta.direction === "flat") {
    return { ...delta, worse: false };
  }
  const rose = delta.direction === "up";
  return {
    ...delta,
    worse: worseWhenHigher ? rose : !rose,
  };
}

/** Running sum of scores high→low against an opponent total. */
export function contributionCurve(input: {
  scores: readonly number[];
  opponentTotal: number | null;
}): { score: number; running: number; opponentTotal: number | null }[] {
  const sorted = [...input.scores]
    .filter((s) => Number.isFinite(s) && s >= 0)
    .sort((a, b) => b - a);
  let running = 0;
  return sorted.map((score) => {
    running += score;
    return {
      score,
      running,
      opponentTotal: input.opponentTotal,
    };
  });
}

/**
 * Scan member day histories for attention streaks.
 * `days` are oldest→newest within the current VS week (Mon–Sat).
 * Score null = missing (breaks a streak). Score 0 = no-show.
 */
export function scanAttention(input: {
  members: ReadonlyArray<{
    memberId: string;
    name: string;
    days: ReadonlyArray<{ score: number | null; floor: number | null }>;
  }>;
}): VsReportAttentionItem[] {
  const items: VsReportAttentionItem[] = [];
  for (const member of input.members) {
    let belowStreak = 0;
    let zeroStreak = 0;
    let zeroCount = 0;
    for (const day of member.days) {
      if (day.score == null || !Number.isFinite(day.score)) {
        belowStreak = 0;
        zeroStreak = 0;
        continue;
      }
      if (day.score === 0) {
        zeroStreak += 1;
        zeroCount += 1;
        belowStreak =
          day.floor != null && day.score < day.floor ? belowStreak + 1 : 0;
      } else {
        zeroStreak = 0;
        if (day.floor != null && day.score < day.floor) {
          belowStreak += 1;
        } else {
          belowStreak = 0;
        }
      }
    }
    if (belowStreak >= 2) {
      items.push({
        memberId: member.memberId,
        name: member.name,
        kind: "below_streak",
        count: belowStreak,
      });
    }
    if (zeroStreak >= 2) {
      items.push({
        memberId: member.memberId,
        name: member.name,
        kind: "zero_streak",
        count: zeroStreak,
      });
    }
    if (zeroCount > 1) {
      items.push({
        memberId: member.memberId,
        name: member.name,
        kind: "multi_zero",
        count: zeroCount,
      });
    }
  }
  return items.sort(
    (a, b) =>
      b.count - a.count ||
      a.kind.localeCompare(b.kind) ||
      a.name.localeCompare(b.name),
  );
}

/**
 * Weekly effectiveness curve for TPIF / EV days.
 * Includes zeros (they pull effectiveness down). Hard-push days are omitted
 * from the effectiveness axis (caller filters).
 */
export function weeklyEffectiveness(input: {
  days: ReadonlyArray<{
    score: number | null;
    target: number;
    /** Relative weight — EV uses target; TPIF uses 1. */
    weight: number;
  }>;
}): number | null {
  let weightedSum = 0;
  let weightTotal = 0;
  for (const day of input.days) {
    if (day.score == null || !Number.isFinite(day.score) || day.score < 0) {
      continue;
    }
    if (!Number.isFinite(day.target) || day.target <= 0) continue;
    const weight = Number.isFinite(day.weight) && day.weight > 0 ? day.weight : 1;
    // Accuracy: 100% at target; linear falloff with distance, floored at 0.
    const accuracy = Math.max(
      0,
      1 - Math.abs(day.score - day.target) / day.target,
    );
    weightedSum += accuracy * weight;
    weightTotal += weight;
  }
  if (weightTotal === 0) return null;
  return (weightedSum / weightTotal) * 100;
}

export function dayPointValue(dayIndex: number): number {
  if (dayIndex < 0 || dayIndex > 5) return 0;
  return VS_DAY_POINTS[dayIndex]!;
}

export function resolveReportTarget(input: {
  kind: VsPolicyKind;
  opponentTotal: string | null;
  eligibleCount: number;
}): number | null {
  if (input.kind === "price_is_freight") return PRICE_IS_RIGHT_MIN_VS_SCORE;
  if (input.kind === "economic_victory") {
    if (input.opponentTotal == null || input.opponentTotal === "") return null;
    if (!Number.isInteger(input.eligibleCount) || input.eligibleCount < 1) {
      return null;
    }
    try {
      const opponent = BigInt(input.opponentTotal);
      if (opponent < BigInt(0)) return null;
      const target = opponent / BigInt(input.eligibleCount);
      if (target > BigInt(Number.MAX_SAFE_INTEGER)) return null;
      return Number(target);
    } catch {
      return null;
    }
  }
  return null;
}

export function isReportScopeSettled(input: {
  ourScoresPresent: boolean;
  opponentTotalPresent: boolean;
}): boolean {
  return input.ourScoresPresent && input.opponentTotalPresent;
}

export { PRICE_IS_RIGHT_MIN_VS_SCORE };
