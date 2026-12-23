/**
 * Day report that rides with an Economic Victory draw.
 *
 * The match outcome is how far our share sits from a tie:
 * within 2% is an economic victory, then overshot, overcooked, and pyrrhic.
 * High-flyers are qualified scores at least two standard deviations above the
 * selection baseline (fair-share line or median). Everyone under the alliance
 * minimum is listed separately.
 */

import type { EconomicVictoryPoolMode } from "@/lib/trains/economic-victory.shared";
import { PRICE_IS_RIGHT_MIN_VS_SCORE } from "@/lib/trains/train-economy-threshold.shared";

/** Inclusive edges, as a share of the combined score (2% = 0.02). */
export const ECONOMIC_VICTORY_TIE_BAND = 0.02;
export const ECONOMIC_VICTORY_OVERSHOT_BAND = 0.04;
export const ECONOMIC_VICTORY_OVERCOOKED_BAND = 0.08;
export const ECONOMIC_VICTORY_HIGH_FLYER_SIGMAS = 2;

export type EconomicVictoryOutcome =
  | "economic_victory"
  | "overshot"
  | "overcooked"
  | "pyrrhic";

export type EconomicVictoryReportMember = {
  memberId: string;
  memberName: string;
  score: number;
};

export type EconomicVictoryMatchSplit = {
  ourScore: string;
  opponentScore: string;
  /** Share of our score plus the opponent's, in [0, 1]. */
  ourShare: number;
  opponentShare: number;
  /** How far our share sits from a 50/50 tie. */
  outcome: EconomicVictoryOutcome;
};

export type EconomicVictoryReport = {
  scoreDate: string;
  mode: EconomicVictoryPoolMode;
  floor: number;
  /** Present in median mode. */
  median: number | null;
  /** Fair-share line (decimal string) in share mode. */
  shareLine: string | null;
  match: EconomicVictoryMatchSplit | null;
  highFlyers: EconomicVictoryReportMember[];
  leftHanging: EconomicVictoryReportMember[];
  /** Full eligible board, including zeros, for the distribution chart and share line. */
  members: EconomicVictoryReportMember[];
};

/** Scores at or above this are never listed as left hanging. */
export const ECONOMIC_VICTORY_LEFT_HANGING_CEILING = PRICE_IS_RIGHT_MIN_VS_SCORE;

export function economicVictoryMatchSplit(
  ourScore: string,
  opponentScore: string,
): EconomicVictoryMatchSplit | null {
  let our: bigint;
  let opponent: bigint;
  try {
    our = BigInt(ourScore);
    opponent = BigInt(opponentScore);
  } catch {
    return null;
  }
  if (our < BigInt(0) || opponent < BigInt(0)) return null;
  const total = our + opponent;
  if (total <= BigInt(0)) return null;
  const ourShare = Number((our * BigInt(1_000_000)) / total) / 1_000_000;
  const opponentShare = 1 - ourShare;
  return {
    ourScore: our.toString(),
    opponentScore: opponent.toString(),
    ourShare,
    opponentShare,
    outcome: economicVictoryOutcome(ourShare),
  };
}

/** Distance from a tie, in either direction. Edges are inclusive. */
export function economicVictoryOutcome(ourShare: number): EconomicVictoryOutcome {
  const distance = Math.abs(ourShare - 0.5);
  if (distance <= ECONOMIC_VICTORY_TIE_BAND + 1e-9) return "economic_victory";
  if (distance <= ECONOMIC_VICTORY_OVERSHOT_BAND + 1e-9) return "overshot";
  if (distance <= ECONOMIC_VICTORY_OVERCOOKED_BAND + 1e-9) return "overcooked";
  return "pyrrhic";
}

/** Population standard deviation. Zero when the set is empty or uniform. */
export function populationStdDev(scores: readonly number[]): number {
  if (scores.length === 0) return 0;
  const mean = scores.reduce((sum, score) => sum + score, 0) / scores.length;
  const variance =
    scores.reduce((sum, score) => sum + (score - mean) ** 2, 0) / scores.length;
  return Math.sqrt(variance);
}

function highFlyerBaseline(input: {
  mode: EconomicVictoryPoolMode;
  median: number | null;
  shareLine: string | null;
}): number | null {
  if (input.mode === "share") {
    if (input.shareLine == null) return null;
    try {
      const line = BigInt(input.shareLine);
      if (line > BigInt(Number.MAX_SAFE_INTEGER)) return null;
      return Number(line);
    } catch {
      return null;
    }
  }
  return input.median;
}

export function buildEconomicVictoryReport(input: {
  scoreDate: string;
  mode: EconomicVictoryPoolMode;
  floor: number;
  median: number | null;
  shareLine?: string | null;
  members: readonly EconomicVictoryReportMember[];
  match?: EconomicVictoryMatchSplit | null;
}): EconomicVictoryReport {
  const shareLine = input.shareLine ?? null;
  const qualified = input.members.filter((member) => member.score >= input.floor);
  const spread = populationStdDev(qualified.map((member) => member.score));
  const baseline = highFlyerBaseline({
    mode: input.mode,
    median: input.median,
    shareLine,
  });
  const highFlyers =
    spread > 0 && baseline != null
      ? qualified
          .filter(
            (member) =>
              member.score >=
              baseline + ECONOMIC_VICTORY_HIGH_FLYER_SIGMAS * spread,
          )
          .sort(
            (a, b) =>
              b.score - a.score || a.memberName.localeCompare(b.memberName),
          )
      : [];
  const hangingCeiling = Math.min(
    input.floor,
    ECONOMIC_VICTORY_LEFT_HANGING_CEILING,
  );
  const leftHanging = input.members
    .filter(
      (member) =>
        Number.isFinite(member.score) && member.score < hangingCeiling,
    )
    .sort((a, b) => a.score - b.score || a.memberName.localeCompare(b.memberName));
  const members = [...input.members]
    .filter((member) => Number.isFinite(member.score) && member.score >= 0)
    .sort(
      (a, b) => a.score - b.score || a.memberName.localeCompare(b.memberName),
    );
  return {
    scoreDate: input.scoreDate,
    mode: input.mode,
    floor: input.floor,
    median: input.median,
    shareLine,
    match: input.match ?? null,
    highFlyers,
    leftHanging,
    members,
  };
}

/** Fair-share line, or the qualified median when opponent totals are missing. */
export function economicVictoryReportLine(
  report: Pick<EconomicVictoryReport, "mode" | "median" | "shareLine">,
): number | null {
  if (report.mode === "share") {
    if (report.shareLine == null) return null;
    try {
      const line = BigInt(report.shareLine);
      if (line < BigInt(0) || line > BigInt(Number.MAX_SAFE_INTEGER)) return null;
      return Number(line);
    } catch {
      return null;
    }
  }
  return report.median;
}

/** Headline percents that add to 100. */
export function economicVictorySharePercents(
  match: EconomicVictoryMatchSplit,
): { ours: number; theirs: number } {
  const ours = Math.round(match.ourShare * 100);
  return { ours, theirs: 100 - ours };
}
