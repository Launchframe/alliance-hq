import "server-only";

import { listActiveAllianceMembersForPool } from "@/lib/members/roster.server";
import { fetchDonationTotalsForDateRange } from "@/lib/trains/donation-scores.server";
import {
  donationDateRangeForTrainDate,
  rankDonationBoard,
  type DonationDateRange,
} from "@/lib/trains/donation-board.shared";
import {
  getAllianceRanksAsOf,
  resolveMemberPoolAllianceRank,
} from "@/lib/trains/rank-history";
import { throwNoWheelCandidates } from "@/lib/trains/roll-errors.server";
import type { DonationWindow } from "@/lib/trains/rules/catalog.shared";
import { loadTrainTopScoreEligibility } from "@/lib/trains/train-top-score-eligibility.server";
import { isMemberEligibleForTopScoreTrain } from "@/lib/trains/train-top-score-eligibility.shared";
import type { RollCandidate } from "@/lib/trains/types";
import {
  getAllianceById,
} from "@/lib/vr/repository";
import { resolveAllianceAshedConnection } from "@/lib/trains/vs-scores.server";

export type DonationBoard = {
  range: DonationDateRange;
  /** Active-roster donors, highest total first. */
  board: RollCandidate[];
};

/**
 * Donation leaderboard for a train day's rule window.
 *
 * Donation totals live in Ashed (`Donation` entity) — HQ stores no donation
 * ledger — so an alliance without an Ashed connection (native alliances, or
 * Ashed alliances without a credential) cannot draw from this board and falls
 * back to a manual officer pick.
 *
 * The board intersects the **active HQ roster** (departed members never win)
 * and applies the alliance top-score rank predicate before the sort, exactly
 * like Top VS, so an excluded donor cannot consume a Top N slot.
 */
export async function loadDonationBoardForTrainDate(input: {
  allianceId: string;
  trainDate: string;
  window: DonationWindow;
  leadDays?: number;
}): Promise<DonationBoard> {
  const range = donationDateRangeForTrainDate({
    window: input.window,
    trainDate: input.trainDate,
    leadDays: input.leadDays,
  });

  const alliance = await getAllianceById(input.allianceId);
  const resolved =
    alliance?.operatingMode === "native"
      ? null
      : await resolveAllianceAshedConnection(input.allianceId);
  if (!resolved) {
    throwNoWheelCandidates(
      "donation",
      "Donation boards require an Ashed connection — pick manually.",
    );
  }

  const [totals, activeMembers, eligibility, rankEvents] = await Promise.all([
    fetchDonationTotalsForDateRange(
      resolved.connection,
      resolved.ashedAllianceId,
      range.startDate,
      range.endDate,
    ),
    listActiveAllianceMembersForPool(input.allianceId),
    loadTrainTopScoreEligibility(input.allianceId, false),
    getAllianceRanksAsOf(input.allianceId, input.trainDate),
  ]);

  const rankEventByMember = new Map(
    rankEvents.map((event) => [event.ashedMemberId, event]),
  );
  const roster = new Map<
    string,
    { memberName: string; allianceRank: number | null }
  >();
  for (const member of activeMembers) {
    roster.set(member.ashedMemberId, {
      memberName: member.currentName,
      allianceRank: resolveMemberPoolAllianceRank(
        member,
        rankEventByMember.get(member.ashedMemberId),
      ),
    });
  }

  const board = rankDonationBoard({
    totals,
    roster,
    isEligible: (memberId) =>
      isMemberEligibleForTopScoreTrain(
        roster.get(memberId)?.allianceRank,
        eligibility.trainTopScoreMinRank,
        eligibility.trainTopScoreIncludesR4Plus,
      ),
  });

  if (board.length === 0) {
    throwNoWheelCandidates("donation", "No donation scores found.");
  }
  return { range, board };
}
