/**
 * Per-day VS policy scoring: floors, Economic Victory individual targets,
 * and attention flags (below minimum / sweet spot / high-flyer).
 */

import { ECONOMIC_VICTORY_HIGH_FLYER_SIGMAS, populationStdDev } from "@/lib/trains/economic-victory-report.shared";
import { PRICE_IS_RIGHT_MIN_VS_SCORE } from "@/lib/trains/train-economy-threshold.shared";
import type { ConductorRule } from "@/lib/trains/rules/catalog.shared";
import { VsPerformanceError } from "@/lib/vs-performance/weekly-plan.shared";

export const VS_POLICY_FLAGS = [
  "below_minimum",
  "sweet_spot",
  "high_flyer",
] as const;

export type VsPolicyFlag = (typeof VS_POLICY_FLAGS)[number];

export type VsPolicyKind = "price_is_freight" | "economic_victory" | "hard_push" | "none";

/** Opponent total ÷ count of floor-qualified members (BigInt-safe). */
export function economicVictoryIndividualTarget(
  opponentTotalScore: string | bigint,
  eligiblePlayerCount: number,
): number | null {
  if (!Number.isInteger(eligiblePlayerCount) || eligiblePlayerCount < 1) {
    return null;
  }
  let opponent: bigint;
  try {
    opponent =
      typeof opponentTotalScore === "bigint"
        ? opponentTotalScore
        : BigInt(opponentTotalScore);
  } catch {
    throw new VsPerformanceError("invalid");
  }
  if (opponent < BigInt(0)) throw new VsPerformanceError("invalid");
  const target = opponent / BigInt(eligiblePlayerCount);
  // VS totals are numeric(30,0). A quotient above MAX_SAFE_INTEGER is still
  // valid evidence; Number cannot represent it, so the target is unavailable.
  if (target > BigInt(Number.MAX_SAFE_INTEGER)) {
    return null;
  }
  return Number(target);
}

export function countFloorQualifiedScores(
  scores: readonly number[],
  floor: number,
): number {
  if (!Number.isFinite(floor) || floor <= 0) return 0;
  return scores.filter((score) => Number.isFinite(score) && score >= floor).length;
}

export function policyKindForRule(
  rule: ConductorRule | null | undefined,
): VsPolicyKind {
  if (!rule) return "none";
  if (rule.kind === "price_is_freight") return "price_is_freight";
  if (rule.kind === "economic_victory") return "economic_victory";
  if (rule.kind === "vs_top_n") return "hard_push";
  return "none";
}

export function policyFloorForKind(
  kind: VsPolicyKind,
  economyThresholdPoints: number | null | undefined,
): number | null {
  if (kind === "price_is_freight") return PRICE_IS_RIGHT_MIN_VS_SCORE;
  if (kind === "economic_victory" || kind === "hard_push") {
    if (
      economyThresholdPoints == null ||
      !Number.isFinite(economyThresholdPoints) ||
      economyThresholdPoints <= 0
    ) {
      return null;
    }
    return Math.trunc(economyThresholdPoints);
  }
  return null;
}

/**
 * Classify one member score under a day's policy.
 * High-flyer / sweet-spot need the floor-qualified population for σ and EV target.
 */
export function classifyVsPolicyScore(input: {
  score: number | null;
  kind: VsPolicyKind;
  floor: number | null;
  /** Floor-qualified scores for this day (for σ / EV eligible count). */
  qualifiedScores: readonly number[];
  opponentTotal?: string | null;
}): { flags: VsPolicyFlag[]; target: number | null } {
  const { score, kind, floor } = input;
  if (score == null || !Number.isFinite(score) || score < 0) {
    return { flags: [], target: null };
  }
  if (kind === "none") return { flags: [], target: null };

  const flags: VsPolicyFlag[] = [];
  if (floor != null && score < floor) {
    flags.push("below_minimum");
    return { flags, target: null };
  }

  if (kind === "hard_push") {
    return { flags, target: null };
  }

  let target: number | null = null;
  if (kind === "price_is_freight") {
    target = PRICE_IS_RIGHT_MIN_VS_SCORE;
  } else if (kind === "economic_victory") {
    if (input.opponentTotal == null || input.opponentTotal === "") {
      return { flags, target: null };
    }
    target = economicVictoryIndividualTarget(
      input.opponentTotal,
      input.qualifiedScores.length,
    );
    if (target == null) return { flags, target: null };
  }

  if (target == null) return { flags, target: null };

  const qualified =
    floor == null
      ? [...input.qualifiedScores]
      : input.qualifiedScores.filter((s) => s >= floor);
  const spread = populationStdDev(qualified);
  const highFlyerCutoff =
    spread > 0 ? target + ECONOMIC_VICTORY_HIGH_FLYER_SIGMAS * spread : null;

  if (highFlyerCutoff != null && score >= highFlyerCutoff) {
    flags.push("high_flyer");
    return { flags, target };
  }

  // Sweet spot: at or above floor, not a high-flyer, and within 1σ of target
  // (or within 5% of target when the set is uniform).
  const sweetBand =
    spread > 0 ? spread : Math.max(1, Math.round(target * 0.05));
  if (Math.abs(score - target) <= sweetBand) {
    flags.push("sweet_spot");
  }

  return { flags, target };
}

export function rankClosestToTarget(input: {
  members: ReadonlyArray<{ memberId: string; memberName: string; score: number }>;
  target: number;
  floor: number;
  limit?: number;
}): Array<{
  rank: number;
  memberId: string;
  memberName: string;
  score: number;
  distance: number;
}> {
  const limit = input.limit ?? 10;
  const qualified = input.members
    .filter((m) => m.score >= input.floor)
    .map((m) => ({
      ...m,
      distance: Math.abs(m.score - input.target),
    }))
    .sort(
      (a, b) =>
        a.distance - b.distance ||
        a.memberName.localeCompare(b.memberName) ||
        a.memberId.localeCompare(b.memberId),
    )
    .slice(0, limit);
  return qualified.map((entry, index) => ({
    rank: index + 1,
    memberId: entry.memberId,
    memberName: entry.memberName,
    score: entry.score,
    distance: entry.distance,
  }));
}

export function rankTopScores(input: {
  members: ReadonlyArray<{ memberId: string; memberName: string; score: number }>;
  limit?: number;
}): Array<{
  rank: number;
  memberId: string;
  memberName: string;
  score: number;
}> {
  const limit = input.limit ?? 10;
  return [...input.members]
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.memberName.localeCompare(b.memberName) ||
        a.memberId.localeCompare(b.memberId),
    )
    .slice(0, limit)
    .map((entry, index) => ({
      rank: index + 1,
      memberId: entry.memberId,
      memberName: entry.memberName,
      score: entry.score,
    }));
}
