/**
 * Economic Victory pool.
 *
 * Members must clear the alliance's configured VS minimum before they count.
 * The median is taken only from that qualified set, so people who sat the day
 * out do not pull it down. The draw is everyone strictly above that median,
 * with equal odds — scoring further above does not add tickets.
 */

/** Full VS board, not a Top-N slice — the median and the under-minimum list need the low scores. */
export const ECONOMIC_VICTORY_BOARD_LIMIT = 5_000;

export type EconomicVictoryCandidate = {
  memberId: string;
  score: number;
};

export type EconomicVictoryPoolStatus =
  | "ok"
  | "minimum_unset"
  | "too_few_qualified"
  | "none_above_median";

export type EconomicVictoryPool<T extends EconomicVictoryCandidate> = {
  status: EconomicVictoryPoolStatus;
  /** Alliance VS minimum used as the inclusive qualification floor. */
  floor: number | null;
  median: number | null;
  qualified: T[];
  pool: T[];
};

function emptyPool<T extends EconomicVictoryCandidate>(
  status: Exclude<EconomicVictoryPoolStatus, "ok">,
  floor: number | null,
  qualified: T[] = [],
  median: number | null = null,
): EconomicVictoryPool<T> {
  return { status, floor, median, qualified, pool: [] };
}

/** Inclusive floor. Null, non-finite, or non-positive means the minimum is unset. */
export function economicVictoryFloor(
  thresholdPoints: number | null | undefined,
): number | null {
  if (thresholdPoints == null || !Number.isFinite(thresholdPoints)) return null;
  const floor = Math.trunc(thresholdPoints);
  return floor > 0 ? floor : null;
}

/**
 * Median of a non-empty score list. Odd count: the middle score. Even count:
 * the average of the two middle scores. Ties break by member id so the two
 * middle rows are stable.
 */
export function economicVictoryMedian(
  qualified: readonly EconomicVictoryCandidate[],
): number {
  const sorted = [...qualified].sort(
    (a, b) => a.score - b.score || a.memberId.localeCompare(b.memberId),
  );
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!.score;
  return (sorted[mid - 1]!.score + sorted[mid]!.score) / 2;
}

export function selectEconomicVictoryPool<T extends EconomicVictoryCandidate>(
  candidates: readonly T[],
  thresholdPoints: number | null | undefined,
): EconomicVictoryPool<T> {
  const floor = economicVictoryFloor(thresholdPoints);
  if (floor == null) return emptyPool("minimum_unset", null);

  const qualified = candidates.filter((candidate) => candidate.score >= floor);
  if (qualified.length < 2) {
    return emptyPool("too_few_qualified", floor, qualified);
  }

  const median = economicVictoryMedian(qualified);
  const pool = qualified.filter((candidate) => candidate.score > median);
  if (pool.length === 0) {
    return emptyPool("none_above_median", floor, qualified, median);
  }
  return { status: "ok", floor, median, qualified, pool };
}
