import { seasonNumberFromKey } from "@/lib/vr/institute-levels.shared";

export const WEEKLY_PASS_BOOST = 250;

/** Faction War Rank virus resistance applies from this game season onward. */
export const WAR_RANK_VR_FIRST_SEASON = 6;

/**
 * The weekly pass is free in-game, so a Commander is assumed to have it unless
 * they (or an officer) explicitly turned it off.
 */
export const DEFAULT_WEEKLY_PASS_ACTIVE = true;

/** Largest virus resistance bonus a Commander may self-report from Faction War Rank. */
export const WAR_RANK_VR_BONUS_MAX = 10_000;

export function normalizeWarRankVrBonus(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(WAR_RANK_VR_BONUS_MAX, Math.max(0, Math.trunc(value)));
}

export function applicableWarRankVrBonus(
  warRankVrBonus: number,
  seasonKey?: string,
): number {
  const normalized = normalizeWarRankVrBonus(warRankVrBonus);
  if (
    seasonKey != null &&
    seasonNumberFromKey(seasonKey) < WAR_RANK_VR_FIRST_SEASON
  ) {
    return 0;
  }
  return normalized;
}

export function effectiveBaseVr(
  highestBaseVr: number,
  weeklyPassActive: boolean,
  warRankVrBonus = 0,
  seasonKey?: string,
): number {
  return (
    highestBaseVr +
    (weeklyPassActive ? WEEKLY_PASS_BOOST : 0) +
    applicableWarRankVrBonus(warRankVrBonus, seasonKey)
  );
}

/** Numeric terms shown as "base + pass + war rank" on the My VR breakdown. */
export function vrBreakdownTerms(
  baseVr: number,
  weeklyPassActive: boolean,
  warRankVrBonus = 0,
  seasonKey?: string,
): number[] {
  const terms = [baseVr];
  if (weeklyPassActive) terms.push(WEEKLY_PASS_BOOST);
  const warRank = applicableWarRankVrBonus(warRankVrBonus, seasonKey);
  if (warRank > 0) terms.push(warRank);
  return terms;
}
