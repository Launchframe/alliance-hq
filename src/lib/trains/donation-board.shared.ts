import type { DonationWindow } from "@/lib/trains/rules/catalog.shared";
import {
  previousWeekRangeForTrainDate,
  type CalendarDateRange,
} from "@/lib/trains/previous-week.shared";
import { vsScoreReferenceDate } from "@/lib/trains/vs-week-days.shared";
import type { RollCandidate } from "@/lib/trains/types";

/** Inclusive Ashed `Donation.recorded_date` range. */
export type DonationDateRange = CalendarDateRange;

/**
 * Donation window for a train day.
 *
 * - `previous_week`: the Monday–Sunday calendar week before the Monday of the
 *   train day's week (server calendar).
 * - `score_day`: the single score reference day (`trainDate − 1 − leadDays`,
 *   the same day Top VS reads).
 */
export function donationDateRangeForTrainDate(input: {
  window: DonationWindow;
  trainDate: string;
  leadDays?: number;
}): DonationDateRange {
  if (input.window === "previous_week") {
    return previousWeekRangeForTrainDate(input.trainDate);
  }
  const scoreDate = vsScoreReferenceDate(input.trainDate, input.leadDays ?? 0);
  return { startDate: scoreDate, endDate: scoreDate };
}

export type DonationRosterMember = {
  memberName: string;
  allianceRank?: number | null;
};

/**
 * Rank donation totals into a board (highest first). Only active roster
 * members with a positive total appear, so departed members cannot win and a
 * zero row never fills a Top N slot. `isEligible` is the alliance's top-score
 * rank predicate, applied before the sort/slice so an excluded donor does not
 * consume a slot. Ties break by name then id so the board is deterministic.
 */
export function rankDonationBoard(input: {
  totals: ReadonlyMap<string, number>;
  roster: ReadonlyMap<string, DonationRosterMember>;
  isEligible?: (memberId: string) => boolean;
}): RollCandidate[] {
  const rows: RollCandidate[] = [];
  for (const [memberId, amount] of input.totals) {
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const member = input.roster.get(memberId);
    if (!member) continue;
    if (input.isEligible && !input.isEligible(memberId)) continue;
    rows.push({
      memberId,
      memberName: member.memberName,
      allianceRank: member.allianceRank ?? null,
      donationScore: amount,
    });
  }
  return rows.sort(
    (a, b) =>
      (b.donationScore ?? 0) - (a.donationScore ?? 0) ||
      a.memberName.localeCompare(b.memberName) ||
      a.memberId.localeCompare(b.memberId),
  );
}

/**
 * Candidates for a Top N donation draw. The VIP's conductor never counts
 * toward Top N (so Top 1 is the best non-conductor). Members on time off are
 * dropped after scoping, matching VS spins.
 */
export function selectDonationTopN(input: {
  board: readonly RollCandidate[];
  topN: number;
  excludeMemberId?: string | null;
  awayMemberIds?: ReadonlySet<string>;
}): { scoped: RollCandidate[]; available: RollCandidate[] } {
  const others = input.excludeMemberId
    ? input.board.filter(
        (candidate) => candidate.memberId !== input.excludeMemberId,
      )
    : [...input.board];
  const scoped = others.slice(0, input.topN);
  const away = input.awayMemberIds;
  const available = away
    ? scoped.filter((candidate) => !away.has(candidate.memberId))
    : scoped;
  return { scoped, available };
}

/**
 * The donor at a fixed board position (1-based). Used by `donations_top`
 * (#1) and the legacy VIP `donations_second` (#2). Returns `null` when the
 * board is shorter than the position.
 */
export function donationCandidateAtRank(
  board: readonly RollCandidate[],
  rank: 1 | 2,
): RollCandidate | null {
  return board[rank - 1] ?? null;
}
