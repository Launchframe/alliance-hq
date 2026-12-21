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
 * Week-over-week relative gain `(after − before) / before`.
 * Missing snapshots, a non-positive baseline, or a non-positive gain are
 * excluded — those members are not "growing".
 */
export function thpWeekPctGain(
  snapshots: Partial<ThpWeekSnapshots> | null | undefined,
): number | null {
  const after = snapshots?.lastInWeek;
  const before = snapshots?.lastBefore;
  if (after == null || before == null) return null;
  if (!Number.isFinite(after) || !Number.isFinite(before)) return null;
  if (before <= 0) return null;
  const gain = after - before;
  if (gain <= 0) return null;
  return gain / before;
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

export type ThpWeekEntry = {
  memberId: string;
  memberName: string;
  allianceRank?: number | null;
  snapshots: Partial<ThpWeekSnapshots> | null | undefined;
};

/**
 * Rank by percentage gain (highest first). Ties break by absolute gain, then
 * name, then id. Members without a positive baseline and a positive gain
 * are left off.
 */
export function rankThpWeekPctGainBoard(
  entries: ReadonlyArray<ThpWeekEntry>,
): RollCandidate[] {
  const board: RollCandidate[] = [];
  for (const entry of entries) {
    const pct = thpWeekPctGain(entry.snapshots);
    if (pct == null) continue;
    const absolute = thpWeekGain(entry.snapshots);
    board.push({
      memberId: entry.memberId,
      memberName: entry.memberName,
      allianceRank: entry.allianceRank ?? null,
      thpWeekGain: absolute ?? undefined,
      thpWeekPctGain: pct,
    });
  }
  return board.sort(
    (a, b) =>
      (b.thpWeekPctGain ?? 0) - (a.thpWeekPctGain ?? 0) ||
      (b.thpWeekGain ?? 0) - (a.thpWeekGain ?? 0) ||
      a.memberName.localeCompare(b.memberName) ||
      a.memberId.localeCompare(b.memberId),
  );
}

/**
 * Top N of a percentage-gain board. The VIP's conductor never counts, and
 * members on time off are dropped after the slice so they do not consume a
 * slot they cannot take.
 */
export function selectThpPctTopN(input: {
  board: readonly RollCandidate[];
  topN: number;
  excludeMemberId?: string | null;
  awayMemberIds?: ReadonlySet<string>;
}): { scoped: RollCandidate[]; available: RollCandidate[] } {
  const exclude = input.excludeMemberId ?? null;
  const scoped = input.board
    .filter((candidate) => candidate.memberId !== exclude)
    .slice(0, input.topN);
  const away = input.awayMemberIds;
  const available = away
    ? scoped.filter((candidate) => !away.has(candidate.memberId))
    : [...scoped];
  return { scoped, available };
}
