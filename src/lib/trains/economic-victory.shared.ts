/**
 * Economic Victory pool.
 *
 * Members must clear the alliance's configured VS minimum before they count.
 *
 * When an opponent day total is present, the draw is everyone at or above the
 * fair-share line (opponentTotal ÷ qualified count), with equal odds.
 *
 * When opponent totals are missing, the median is taken only from the qualified
 * set (sit-outs do not pull it down) and the draw is everyone strictly above
 * that median — scoring further above does not add tickets.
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
  | "none_above_median"
  | "none_at_share_line"
  | "opponent_invalid";

export type EconomicVictoryPoolMode = "median" | "share";

export type EconomicVictoryPool<T extends EconomicVictoryCandidate> = {
  status: EconomicVictoryPoolStatus;
  mode: EconomicVictoryPoolMode;
  /** Alliance VS minimum used as the inclusive qualification floor. */
  floor: number | null;
  /** Median of floor-qualified scores (median mode only). */
  median: number | null;
  /** Fair-share line as a decimal string (share mode only). */
  shareLine: string | null;
  qualified: T[];
  pool: T[];
};

function emptyPool<T extends EconomicVictoryCandidate>(
  status: Exclude<EconomicVictoryPoolStatus, "ok">,
  mode: EconomicVictoryPoolMode,
  floor: number | null,
  qualified: T[] = [],
  extras?: { median?: number | null; shareLine?: string | null },
): EconomicVictoryPool<T> {
  return {
    status,
    mode,
    floor,
    median: extras?.median ?? null,
    shareLine: extras?.shareLine ?? null,
    qualified,
    pool: [],
  };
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

/** Truncating BigInt division: opponentTotal / qualifiedCount. */
export function economicVictoryShareLine(
  opponentTotal: string,
  qualifiedCount: number,
): bigint | null {
  if (!Number.isInteger(qualifiedCount) || qualifiedCount < 1) return null;
  try {
    const opponent = BigInt(opponentTotal.trim());
    if (opponent <= BigInt(0)) return null;
    return opponent / BigInt(qualifiedCount);
  } catch {
    return null;
  }
}

export function scoreMeetsShareLine(score: number, shareLine: bigint): boolean {
  if (!Number.isFinite(score)) return false;
  try {
    return BigInt(Math.trunc(score)) >= shareLine;
  } catch {
    return false;
  }
}

/** Median fallback when opponent day totals are missing. */
export function selectEconomicVictoryPool<T extends EconomicVictoryCandidate>(
  candidates: readonly T[],
  thresholdPoints: number | null | undefined,
): EconomicVictoryPool<T> {
  const floor = economicVictoryFloor(thresholdPoints);
  if (floor == null) return emptyPool("minimum_unset", "median", null);

  const qualified = candidates.filter((candidate) => candidate.score >= floor);
  if (qualified.length < 2) {
    return emptyPool("too_few_qualified", "median", floor, qualified);
  }

  const median = economicVictoryMedian(qualified);
  const pool = qualified.filter((candidate) => candidate.score > median);
  if (pool.length === 0) {
    return emptyPool("none_above_median", "median", floor, qualified, {
      median,
    });
  }
  return {
    status: "ok",
    mode: "median",
    floor,
    median,
    shareLine: null,
    qualified,
    pool,
  };
}

/**
 * Opponent-present path: fair share = opponentTotal ÷ N (N = floor-qualified).
 * Pool is everyone at or above that share line (equal odds).
 */
export function selectEconomicVictorySharePool<
  T extends EconomicVictoryCandidate,
>(
  candidates: readonly T[],
  thresholdPoints: number | null | undefined,
  opponentTotal: string,
): EconomicVictoryPool<T> {
  const floor = economicVictoryFloor(thresholdPoints);
  if (floor == null) return emptyPool("minimum_unset", "share", null);

  const qualified = candidates.filter((candidate) => candidate.score >= floor);
  if (qualified.length < 2) {
    return emptyPool("too_few_qualified", "share", floor, qualified);
  }

  const shareLine = economicVictoryShareLine(opponentTotal, qualified.length);
  if (shareLine == null) {
    return emptyPool("opponent_invalid", "share", floor, qualified);
  }

  const shareLineText = shareLine.toString();
  const pool = qualified.filter((candidate) =>
    scoreMeetsShareLine(candidate.score, shareLine),
  );
  if (pool.length === 0) {
    return emptyPool("none_at_share_line", "share", floor, qualified, {
      shareLine: shareLineText,
    });
  }
  return {
    status: "ok",
    mode: "share",
    floor,
    median: null,
    shareLine: shareLineText,
    qualified,
    pool,
  };
}
