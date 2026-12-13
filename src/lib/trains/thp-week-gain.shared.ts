import type { RollCandidate } from "@/lib/trains/types";

export type ThpWeekSnapshots = {
  /** Last LastRank total recorded inside the previous Monday–Sunday week. */
  lastInWeek: number;
  /** Last LastRank total recorded before that week started. */
  lastBefore: number;
};

/** Gain over the week; null when either snapshot is missing or unusable. */
export function thpWeekGain(
  snapshots: Partial<ThpWeekSnapshots> | null | undefined,
): number | null {
  const after = snapshots?.lastInWeek;
  const before = snapshots?.lastBefore;
  if (after == null || before == null) return null;
  if (!Number.isFinite(after) || !Number.isFinite(before)) return null;
  return after - before;
}

/**
 * Rank members by previous-week THP gain (highest first). Only members with
 * both snapshots are ranked. Ties break by name then id so the board is
 * deterministic; callers that draw from a tie use `topThpGainCandidates`.
 */
export function rankThpWeekGainBoard(
  entries: ReadonlyArray<{
    memberId: string;
    memberName: string;
    allianceRank?: number | null;
    snapshots: Partial<ThpWeekSnapshots> | null | undefined;
  }>,
): RollCandidate[] {
  const board: RollCandidate[] = [];
  for (const entry of entries) {
    const gain = thpWeekGain(entry.snapshots);
    if (gain == null) continue;
    board.push({
      memberId: entry.memberId,
      memberName: entry.memberName,
      allianceRank: entry.allianceRank ?? null,
      thpWeekGain: gain,
    });
  }
  return board.sort(
    (a, b) =>
      (b.thpWeekGain ?? 0) - (a.thpWeekGain ?? 0) ||
      a.memberName.localeCompare(b.memberName) ||
      a.memberId.localeCompare(b.memberId),
  );
}

/**
 * Everyone tied at the highest gain. Empty when nobody gained: a flat or
 * negative week is not a THP gain to reward.
 */
export function topThpGainCandidates(
  board: readonly RollCandidate[],
): RollCandidate[] {
  const best = board[0]?.thpWeekGain;
  if (best == null || best <= 0) return [];
  return board.filter((candidate) => candidate.thpWeekGain === best);
}
