import "server-only";

import { loadActiveAlliancePoolMembers } from "@/lib/members/game-roster";
import { loadTimeOffAvailability } from "@/lib/time-off/availability.server";
import { loadAllianceTrainLeadTimeDays } from "@/lib/trains/alliance-train-lead-time.server";
import { filterDaySpinCandidates } from "@/lib/trains/day-spin-exclusions.shared";
import { buildHeavyHitterPoolCandidates } from "@/lib/trains/heavy-hitter-pool.server";
import {
  classifyPriceIsFreightEmptyReason,
  pickPairedVipCandidate,
  pickUniformRollCandidate,
  pickWeightedRollCandidate,
} from "@/lib/trains/price-is-freight-roll.shared";
import {
  getAllianceRanksAsOf,
  resolveMemberPoolAllianceRank,
} from "@/lib/trains/rank-history";
import { loadTrainTopScoreEligibility } from "@/lib/trains/train-top-score-eligibility.server";
import { isMemberEligibleForTopScoreTrain } from "@/lib/trains/train-top-score-eligibility.shared";
import {
  throwNoWheelCandidates,
  throwPoolEmpty,
  throwPoolUnavailable,
} from "@/lib/trains/roll-errors.server";
import { filterMemberIdsByConductorMinimums } from "@/lib/trains/train-conductor-minimums.server";
import {
  buildPriceIsRightWeightedCandidates,
  loadPriceIsRightTicketSettings,
  loadTrainEconomyThreshold,
} from "@/lib/trains/train-economy-threshold.server";
import { tpirEligibleLiveCandidates } from "@/lib/trains/train-economy-threshold.shared";
import { priceIsRightWeightingActive } from "@/lib/trains/train-price-is-right-tickets.shared";
import type { ConductorRule } from "@/lib/trains/rules/catalog.shared";
import type {
  PoolType,
  RollCandidate,
  RollResult,
} from "@/lib/trains/types";
import { fetchAlliancePriorDayVsScoresByMember } from "@/lib/trains/vs-scores.server";
import { vsScoreReferenceDate } from "@/lib/trains/vs-week-days.shared";

export async function applyConductorMinimumsFilter(
  allianceId: string,
  trainDate: string,
  candidates: RollCandidate[],
  options?: {
    rule?: ConductorRule | null;
    leadDays?: number;
  },
): Promise<RollCandidate[]> {
  const qualifiedIds = await filterMemberIdsByConductorMinimums(
    allianceId,
    trainDate,
    candidates.map((candidate) => candidate.memberId),
    options,
  );
  const { awayMemberIds } = await loadTimeOffAvailability(allianceId, trainDate);
  const qualified = qualifiedIds == null ? null : new Set(qualifiedIds);
  return candidates.filter((candidate) =>
    !awayMemberIds.has(candidate.memberId) && (qualified == null || qualified.has(candidate.memberId)),
  );
}

function throwFromPriceIsFreightEmptyReason(
  poolType: PoolType,
  reason: NonNullable<ReturnType<typeof classifyPriceIsFreightEmptyReason>>,
): never {
  if (reason.kind === "no_roster_candidates") {
    throwPoolEmpty(poolType);
  }
  if (reason.kind === "missing_vs_scores") {
    throwNoWheelCandidates("vs", "No VS scores found for the wheel.", {
      scoreDate: reason.scoreDate,
      leadDays: reason.leadDays,
    });
  }
  throwPoolUnavailable(poolType);
}

export async function loadPriceIsFreightR3Candidates(input: {
  allianceId: string;
  date: string;
  rule?: ConductorRule | null;
  leadDays?: number;
}): Promise<RollCandidate[]> {
  const [members, rankEvents, topScoreEligibility] = await Promise.all([
    loadActiveAlliancePoolMembers({ allianceId: input.allianceId }),
    getAllianceRanksAsOf(input.allianceId, input.date),
    loadTrainTopScoreEligibility(input.allianceId, false),
  ]);
  const rankByMember = new Map(
    rankEvents.map((event) => [event.ashedMemberId, event]),
  );
  // Price Is Freight stays within R1–R3; ignore the Top VS R4/R5 checkbox.
  const minRank = topScoreEligibility.trainTopScoreMinRank;

  const candidates: RollCandidate[] = [];
  for (const member of members) {
    const rankEvent = rankByMember.get(member.ashedMemberId);
    const rank = resolveMemberPoolAllianceRank(member, rankEvent);
    if (!isMemberEligibleForTopScoreTrain(rank, minRank, false)) continue;
    candidates.push({
      memberId: member.ashedMemberId,
      memberName: member.currentName,
      allianceRank: rank,
    });
  }
  return applyConductorMinimumsFilter(input.allianceId, input.date, candidates, {
    rule: input.rule,
    leadDays: input.leadDays,
  });
}

/**
 * With-replacement Price Is Freight conductor draw. Does not seed, mark, or
 * reseed `conductor_pool_entries`.
 */
export async function rollPriceIsFreightConductor(input: {
  allianceId: string;
  date: string;
  rule: Extract<ConductorRule, { kind: "price_is_freight" }>;
  /** Day-scoped re-spin exclusions (does not touch depleting pools). */
  excludedMemberIds?: ReadonlySet<string>;
  /**
   * Also draw a VIP from the remaining VS Save Days list.
   * Weekday board only; the caller checks the day's VIP rule.
   */
  drawPairedVip?: boolean;
}): Promise<RollResult> {
  // The board is stated by the rule — no weekday inference.
  const isHeavyHitter = input.rule.board === "heavy_hitter";
  const excluded = input.excludedMemberIds ?? new Set<string>();
  const leadDays = await loadAllianceTrainLeadTimeDays(input.allianceId);
  const scoreDate = vsScoreReferenceDate(input.date, leadDays);

  if (isHeavyHitter) {
    const rosterCandidates = await applyConductorMinimumsFilter(
      input.allianceId,
      input.date,
      await buildHeavyHitterPoolCandidates(input.allianceId, input.date),
      { rule: input.rule, leadDays },
    );
    const wheelCandidates = filterDaySpinCandidates(rosterCandidates, excluded);
    if (wheelCandidates.length === 0) {
      // Saturday HH list is settings-configured, not VS-band filtered here.
      throwPoolEmpty("heavy_hitter");
    }
    const winner = pickUniformRollCandidate(wheelCandidates);
    if (!winner) {
      throwPoolEmpty("heavy_hitter");
    }
    return {
      memberId: winner.memberId,
      memberName: winner.memberName,
      mechanism: "heavy_hitter_lottery",
      isAutomatic: false,
      wheelCandidates,
    };
  }

  const ticketSettings = await loadPriceIsRightTicketSettings(input.allianceId);
  const rosterR3 = await loadPriceIsFreightR3Candidates({
    allianceId: input.allianceId,
    date: input.date,
    rule: input.rule,
    leadDays,
  });
  const r3Candidates = filterDaySpinCandidates(rosterR3, excluded);

  if (priceIsRightWeightingActive(ticketSettings)) {
    if (rosterR3.length === 0) {
      throwPoolEmpty("r3");
    }
    if (r3Candidates.length === 0) {
      throwNoWheelCandidates(
        "vs",
        "Everyone eligible for this day's raffle was already drawn.",
        { spinBlockReason: "day_spin_exhausted" },
      );
    }
    const weighted = await buildPriceIsRightWeightedCandidates({
      allianceId: input.allianceId,
      trainDate: input.date,
      candidates: r3Candidates,
      settings: ticketSettings,
      leadDays,
    });
    const vsScores = await fetchAlliancePriorDayVsScoresByMember(
      input.allianceId,
      scoreDate,
    );
    const emptyReason = classifyPriceIsFreightEmptyReason({
      rosterCandidateCount: rosterR3.length,
      scoreDate,
      leadDays,
      vsScoreMemberCount: vsScores.size,
      eligibleCount: weighted.candidates.length,
    });
    if (emptyReason) {
      throwFromPriceIsFreightEmptyReason("r3", emptyReason);
    }
    const winner = pickWeightedRollCandidate(weighted.candidates);
    if (!winner) {
      throwPoolUnavailable("r3");
    }
    return finishPriceIsFreightDraw({
      winner,
      wheelCandidates: weighted.candidates,
      weighted: true,
      drawPairedVip: input.drawPairedVip,
    });
  }

  if (rosterR3.length === 0) {
    throwPoolEmpty("r3");
  }
  if (r3Candidates.length === 0) {
    throwNoWheelCandidates(
      "vs",
      "Everyone eligible for this day's raffle was already drawn.",
      { spinBlockReason: "day_spin_exhausted" },
    );
  }

  const economy = await loadTrainEconomyThreshold(input.allianceId, false);
  const vsScores = await fetchAlliancePriorDayVsScoresByMember(
    input.allianceId,
    scoreDate,
  );
  const eligible = tpirEligibleLiveCandidates(
    r3Candidates,
    vsScores,
    economy,
    ticketSettings.maxTicketMemberIds,
  );
  const emptyReason = classifyPriceIsFreightEmptyReason({
    rosterCandidateCount: rosterR3.length,
    scoreDate,
    leadDays,
    vsScoreMemberCount: vsScores.size,
    eligibleCount: eligible.length,
  });
  if (emptyReason) {
    throwFromPriceIsFreightEmptyReason("r3", emptyReason);
  }
  const scored = eligible.map((candidate) => {
    const score = vsScores.get(candidate.memberId);
    return score != null && score > 0
      ? { ...candidate, priorDayVsScore: score }
      : candidate;
  });
  const winner = pickUniformRollCandidate(scored);
  if (!winner) {
    throwPoolUnavailable("r3");
  }
  return finishPriceIsFreightDraw({
    winner,
    wheelCandidates: scored,
    weighted: false,
    drawPairedVip: input.drawPairedVip,
  });
}

function finishPriceIsFreightDraw(input: {
  winner: RollCandidate;
  wheelCandidates: RollCandidate[];
  weighted: boolean;
  drawPairedVip?: boolean;
}): RollResult {
  const result: RollResult = {
    memberId: input.winner.memberId,
    memberName: input.winner.memberName,
    mechanism: "r3_lottery",
    isAutomatic: false,
    wheelCandidates: input.wheelCandidates,
  };
  if (!input.drawPairedVip) return result;
  const paired = pickPairedVipCandidate(
    input.wheelCandidates,
    input.winner.memberId,
    input.weighted,
  );
  if (!paired) {
    throwNoWheelCandidates(
      "vs",
      "Need two eligible members to draw a conductor and a VIP.",
    );
  }
  result.pairedVip = {
    memberId: paired.vip.memberId,
    memberName: paired.vip.memberName,
    wheelCandidates: paired.wheelCandidates,
  };
  return result;
}
