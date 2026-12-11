import type { ConductorRule } from "@/lib/trains/rules/catalog.shared";
import type { PoolType } from "@/lib/trains/types";

const RANK_POOLS = ["r3", "r4_plus", "heavy_hitter"] as const;

export type RankPoolSkipType = (typeof RANK_POOLS)[number];

/** Depleting rank pools only. Event scores and other boards are not a generation. */
export function rankPoolForSkip(
  rule: ConductorRule | null | undefined,
): RankPoolSkipType | null {
  if (!rule || rule.kind !== "rank_pool") return null;
  return rule.pool;
}

export function isRankPoolSkipType(poolType: PoolType): poolType is RankPoolSkipType {
  return (RANK_POOLS as readonly string[]).includes(poolType);
}

/** Drop members who are out of this pool until an officer releases the skip. */
export function omitPermanentlySkippedCandidates<T extends { memberId: string }>(
  candidates: readonly T[],
  skippedMemberIds: ReadonlySet<string>,
): T[] {
  if (skippedMemberIds.size === 0) return [...candidates];
  return candidates.filter((candidate) => !skippedMemberIds.has(candidate.memberId));
}

/** Same placement as a newly eligible member: after the current maximum sequence. */
export function sequencePositionsAfterMax(
  maxSequence: number,
  count: number,
): number[] {
  return Array.from({ length: count }, (_, index) => maxSequence + index + 1);
}
