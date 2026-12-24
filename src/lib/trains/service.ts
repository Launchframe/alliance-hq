import { eq } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import { getEffectiveSeasonForAlliance } from "@/lib/game-season/sync";
import { resolveEffectiveSeasonFromRow } from "@/lib/game-season/resolve";
import { lockAllianceAvailability, type AvailabilityTransaction } from "@/lib/time-off/availability.server";
import { loadTimeOffAvailability } from "@/lib/time-off/availability.server";
import { CoverageConflictError } from "@/lib/time-off/coverage.server";
import { loadActiveAlliancePoolMembers, loadAllianceRow } from "@/lib/members/game-roster";
import { listActiveAllianceMembersForPool } from "@/lib/members/roster.server";
import type {
  ConductorMechanismType,
  DayConfigInput,
  PoolType,
  PoolRefreshedInfo,
  RollCandidate,
  RollResult,
  VipMechanismType,
  WeekTemplateType,
} from "@/lib/trains/types";
import {
  addCalendarDays,
  getServerCalendarDate,
  weekDatesFromMonday,
} from "@/lib/trains/game-time";
import {
  canOfficerChangeTemplateForDate,
  canRollForDate,
} from "@/lib/trains/trains-day-actions.shared";
import {
  allianceTrainWeekFromRow,
  scheduleWeekStart,
  weekDatesInTrainWeek,
  type AllianceTrainWeekConfig,
} from "@/lib/trains/train-week-calendar.shared";
import {
  TrainRollError,
  throwNoWheelCandidates,
  throwPoolEmpty,
  throwPoolExhausted,
  throwPoolUnavailable,
} from "@/lib/trains/roll-errors.server";
import {
  resolveRollDayConfig,
} from "@/lib/trains/day-config-resolve.server";
import { conductorRuleChanged } from "@/lib/trains/conductor-mechanism.shared";
import {
  mergeDayRulePatch,
  parseConductorRule,
  vipRuleIdentity,
  type ConductorRule,
  type VipRule,
} from "@/lib/trains/rules/catalog.shared";
import {
  conductorRuleDrawsPairedVip,
  conductorRulePoolType,
  conductorRuleUsesPriceIsFreightRoll,
  vipRulePoolType,
} from "@/lib/trains/rules/derive.shared";
import { prepareEconomicVictoryDraw } from "@/lib/trains/economic-victory-report.server";
import {
  buildPriceIsRightWeightedCandidates,
  loadPriceIsRightTicketSettings,
} from "@/lib/trains/train-economy-threshold.server";
import { buildHeavyHitterPoolCandidates } from "@/lib/trains/heavy-hitter-pool.server";
import { rollPriceIsFreightConductor } from "@/lib/trains/price-is-freight-roll.server";
import { priceIsRightWeightingActive } from "@/lib/trains/train-price-is-right-tickets.shared";
import { shouldReleasePriorPoolSelection } from "@/lib/trains/depleting-manual-pick.shared";
import { withConductorPoolClaimLock } from "@/lib/trains/conductor-pool-claim-lock.server";
import {
  getPoolSummary,
  listPoolEntries,
  listUnselectedPoolEntries,
  markPoolEntrySelected,
  markPoolMemberSelectedForDate,
  pickUniformPoolEntry,
  pickWeightedPoolEntryFromRows,
  releasePoolSelectionForDate,
  seedPool,
  skipPoolMembers,
  startNewPoolGeneration,
} from "@/lib/trains/pool";
import {
  evaluateConductorQualification,
  filterMemberIdsByConductorMinimums,
  loadTrainConductorMinimums,
  resolveConductorQualificationGateApplies,
  resolvePoolRespectsConductorMinimums,
} from "@/lib/trains/train-conductor-minimums.server";
import {
  assertConductorMinimumOverrideQualification,
  minimumsEnforcementEnabled,
} from "@/lib/trains/train-conductor-minimums.shared";
import { writeAuditLog } from "@/lib/bff/audit";
import {
  isVrTopScopeUnlocked,
} from "@/lib/trains/conductor-top-n.shared";
import { fetchNativeVrTopScorers } from "@/lib/trains/native-scores.server";
import { fetchAllianceVsTopScorersForTrainDate } from "@/lib/trains/vs-scores.server";
import { loadDonationBoardForTrainDate } from "@/lib/trains/donation-board.server";
import {
  donationCandidateAtRank,
  selectDonationTopN,
} from "@/lib/trains/donation-board.shared";
import {
  loadThpWeekGainBoardForTrainDate,
  loadThpWeekPctGainBoardForTrainDate,
} from "@/lib/trains/thp-week-gain.server";
import {
  selectThpPctTopN,
  topThpGainCandidates,
} from "@/lib/trains/thp-week-gain.shared";
import { loadStormCategoryBoard } from "@/lib/trains/storm-boards.server";
import { selectStormTopN } from "@/lib/trains/storm-boards.shared";
import { resolveRuleBranchesForDate } from "@/lib/trains/rules/resolve-context.server";
import {
  loadAllianceTrainLeadTimeDays,
  loadAllianceTrainLeadTimeSettings,
} from "@/lib/trains/alliance-train-lead-time.server";
import { conductorLockBlockedByPendingConfirmation } from "@/lib/trains/conductor-record.shared";
import { loadWeekFillTemplateById } from "@/lib/trains/rules/week-template-resolve.server";
import { getRuleTemplateByPresetKey } from "@/lib/trains/rules/templates.server";
import { templateRulesForDate } from "@/lib/trains/rules/template-days.shared";
import {
  DEFAULT_TRAIN_TRACK,
  type TrainTrack,
} from "@/lib/trains/track.shared";
import type { WeekFillTemplate } from "@/lib/trains/week-schedule-day-configs.shared";
import { clampTrainConductorLeadTimeDays, vsScoreReferenceDate } from "@/lib/trains/vs-week-days.shared";
import {
  effectiveConductorRuleForTrainDate,
  resolveVsBoardForTrainDate,
} from "@/lib/trains/vs-score-scope.shared";
import {
  encodeLegacyConductorMechanism,
  encodeLegacyVipMechanism,
} from "@/lib/trains/rules/encode.shared";
import { countAllianceVrReporters } from "@/lib/trains/vr-reporter-count.server";
import {
  buildDaySpinExclusionSet,
  filterDaySpinCandidates,
  usesDaySpinExclusions,
} from "@/lib/trains/day-spin-exclusions.shared";
import {
  listDaySpinExcludedMemberIds,
  recordDaySpinExclusion,
} from "@/lib/trains/day-spin-exclusions.server";
import {
  getAllianceRanksAsOf,
  memberIdsEligibleForPoolType,
  resolveMemberPoolAllianceRank,
  getMemberRankAsOf,
  isMemberEligibleForPool,
  resolveMemberAllianceRankAsOf,
} from "@/lib/trains/rank-history";
import { selectVipVsCandidates } from "@/lib/trains/vip-vs-candidates.shared";
import {
  assignVipOnLockedConductor,
  clearConductorAssignment,
  clearVipAssignment,
  deleteWeekScheduleAndDayConfigs,
  getConductorRecord,
  getWeekSchedule,
  type TrainsDb,
  listConductorRecordsForWeek,
  listConductorRecordsInRange,
  listDayConfigsForWeek,
  lockConductorRecord,
  replaceDayConfigs,
  upsertConductorDraft,
  upsertDayConfigOverride,
  upsertWeekSchedule,
  restampConductorRules,
  withTrainScheduleWriteLock,
  isAvailabilityTransaction,
} from "@/lib/trains/repository";
import { latestLockedDateInWeek } from "@/lib/trains/week-template-change.shared";
import { shouldKeepAssignedConductorOnPaint } from "@/lib/trains/paint-rule-conductor-gate.shared";

export async function resolveTrainSeasonKey(
  allianceId: string,
  db?: Parameters<typeof getEffectiveSeasonForAlliance>[1],
): Promise<string> {
  const effective = await getEffectiveSeasonForAlliance(allianceId, db);
  return effective.seasonKey;
}

export class TrainPastDateError extends Error {
  readonly status = 409 as const;

  constructor(message: string) {
    super(message);
    this.name = "TrainPastDateError";
  }
}

export class LockedDayPaintBlockedError extends Error {
  readonly status = 409 as const;
  readonly code = "locked_day_paint_blocked" as const;

  constructor(
    readonly date: string,
    readonly conductorName: string | null,
  ) {
    super(`Cannot repaint locked day ${date}.`);
    this.name = "LockedDayPaintBlockedError";
  }
}

export async function loadAllianceTrainWeekConfig(
  allianceId: string,
  db?: Parameters<typeof loadAllianceRow>[1],
): Promise<AllianceTrainWeekConfig> {
  const row = await loadAllianceRow(allianceId, db);
  return allianceTrainWeekFromRow(row ?? {});
}

export function assertRollAllowed(
  date: string,
  today = getServerCalendarDate(),
): void {
  if (!canRollForDate(date, today)) {
    throw new TrainPastDateError("Cannot roll for a past train day.");
  }
}

export function assertTemplateChangeAllowed(
  date: string,
  isPlatformAdmin: boolean,
  today = getServerCalendarDate(),
): void {
  if (
    !isPlatformAdmin &&
    !canOfficerChangeTemplateForDate(date, today)
  ) {
    throw new TrainPastDateError(`Cannot change template for past day ${date}.`);
  }
}

export function trainActionErrorResponse(error: unknown): {
  status: number;
  body: {
    error: string;
    code?: string;
    date?: string;
    conductorName?: string | null;
  };
} {
  if (error instanceof TrainPastDateError) {
    return { status: error.status, body: { error: error.message } };
  }
  if (error instanceof LockedDayPaintBlockedError) {
    return {
      status: error.status,
      body: {
        error: error.message,
        code: error.code,
        date: error.date,
        conductorName: error.conductorName,
      },
    };
  }

  const message =
    error instanceof Error ? error.message : "Request failed.";
  const status = message.includes("locked") ? 409 : 400;
  return { status, body: { error: message } };
}

/** Seven day configs for a week from a template's calendar-weekday slots. */
function weekDayConfigsForTemplate(
  template: WeekFillTemplate,
  weekStart: string,
): DayConfigInput[] {
  return weekDatesInTrainWeek(weekStart).map((date) => {
    const rules = templateRulesForDate(template.days, date);
    return {
      date,
      conductorRule: rules.conductorRule,
      vipRule: rules.vipRule,
      sourceTemplateId: template.id,
    };
  });
}

/** Whole-alliance VS board size for VIP threshold / Top N draws. */
const VIP_VS_BOARD_LIMIT = 500;

async function fetchVsTopScorersForTrainDateResolved(input: {
  hqAllianceId: string;
  trainDate: string;
  limit: number;
  leadDays?: number;
}): Promise<RollCandidate[]> {
  return fetchAllianceVsTopScorersForTrainDate(
    input.hqAllianceId,
    input.trainDate,
    input.limit,
    input.leadDays ?? 0,
  );
}

async function buildPoolCandidates(input: {
  hqAllianceId: string;
  poolType: PoolType;
  date: string;
  eventTopN?: number;
  rule?: ConductorRule | null;
  /** When true, drop members who fail alliance conductor minimums. */
  respectConductorMinimums?: boolean;
}): Promise<RollCandidate[]> {
  if (input.poolType === "event_top_x") {
    // Legacy event rules are display-only; event draws go through
    // rollEventForTrain against the reviewed evidence ledger.
    throw new TrainRollError("Select a reviewed event before spinning.", {
      code: "EVENT_NOT_SELECTED",
    });
  }

  if (input.poolType === "heavy_hitter") {
    return buildHeavyHitterPoolCandidates(input.hqAllianceId, input.date);
  }

  const [members, rankEvents] = await Promise.all([
    loadActiveAlliancePoolMembers({ allianceId: input.hqAllianceId }),
    getAllianceRanksAsOf(input.hqAllianceId, input.date),
  ]);
  const rankByMember = new Map(
    rankEvents.map((event) => [event.ashedMemberId, event]),
  );

  const candidates: RollCandidate[] = [];
  for (const member of members) {
    const rankEvent = rankByMember.get(member.ashedMemberId);
    const rank = resolveMemberPoolAllianceRank(member, rankEvent);

    if (!isMemberEligibleForPool(input.poolType, rank)) continue;

    candidates.push({
      memberId: member.ashedMemberId,
      memberName: member.currentName,
      allianceRank: rank,
    });
  }

  let poolCandidates = candidates;
  if (input.rule?.kind === "price_is_freight" && input.rule.board === "weekday") {
    const ticketSettings = await loadPriceIsRightTicketSettings(
      input.hqAllianceId,
    );
    if (priceIsRightWeightingActive(ticketSettings)) {
      const weighted = await buildPriceIsRightWeightedCandidates({
        allianceId: input.hqAllianceId,
        trainDate: input.date,
        candidates,
        settings: ticketSettings,
      });
      poolCandidates = weighted.candidates;
    }
  }

  if (!input.respectConductorMinimums) {
    return poolCandidates;
  }

  const qualifiedIds = await filterMemberIdsByConductorMinimums(
    input.hqAllianceId,
    input.date,
    poolCandidates.map((candidate) => candidate.memberId),
  );
  if (qualifiedIds == null) {
    return poolCandidates;
  }
  const qualified = new Set(qualifiedIds);
  return poolCandidates.filter((candidate) => qualified.has(candidate.memberId));
}

async function countPoolCandidates(input: {
  hqAllianceId: string;
  poolType: PoolType;
  date: string;
  rule?: ConductorRule | null;
  respectConductorMinimums: boolean;
}): Promise<number> {
  const candidates = await buildPoolCandidates({
    hqAllianceId: input.hqAllianceId,
    poolType: input.poolType,
    date: input.date,
    rule: input.rule,
    respectConductorMinimums: input.respectConductorMinimums,
  });
  return candidates.length;
}

/** Non-blocking probe for roster readiness on rank-based conductor pools. */
export async function countEligiblePoolMembers(input: {
  hqAllianceId: string;
  poolType: PoolType;
  date: string;
  rule?: ConductorRule | null;
}): Promise<number> {
  const respectConductorMinimums = await resolvePoolRespectsConductorMinimums({
    allianceId: input.hqAllianceId,
    poolType: input.poolType,
    rule: input.rule,
  });
  return countPoolCandidates({
    ...input,
    respectConductorMinimums,
  });
}

/** Rank-only pool size before conductor minimums filter. */
export async function countRankEligiblePoolMembers(input: {
  hqAllianceId: string;
  poolType: PoolType;
  date: string;
  paintTemplate?: WeekTemplateType | null;
}): Promise<number> {
  return countPoolCandidates({ ...input, respectConductorMinimums: false });
}

type DepletingPoolClaimEligibility = {
  /** `null` means conductor minimums are off — treat every member as qualified. */
  minimumsQualifiedIds: string[] | null;
  /** `null` means rank filter does not apply for this pool type. */
  rankEligibleIds: Set<string> | null;
};

/**
 * Resolve Ashed-minimums + roster-rank filters once per roll.
 * Must run outside {@link withConductorPoolClaimLock} — those fetches are slow
 * and must not pin the advisory lock across gateway timeouts.
 */
async function resolveDepletingPoolClaimEligibility(input: {
  allianceId: string;
  poolType: PoolType;
  date: string;
  respectConductorMinimums: boolean;
  memberIds: readonly string[];
}): Promise<DepletingPoolClaimEligibility> {
  let minimumsQualifiedIds: string[] | null = null;
  if (input.respectConductorMinimums) {
    minimumsQualifiedIds = await filterMemberIdsByConductorMinimums(
      input.allianceId,
      input.date,
      input.memberIds,
    );
  }

  let rankEligibleIds: Set<string> | null = null;
  if (input.poolType === "r3" || input.poolType === "r4_plus") {
    const idsForRank =
      minimumsQualifiedIds != null ? minimumsQualifiedIds : input.memberIds;
    rankEligibleIds = await memberIdsEligibleForPoolType(
      input.allianceId,
      input.poolType,
      input.date,
      idsForRank,
    );
  }

  return { minimumsQualifiedIds, rankEligibleIds };
}

function applyDepletingPoolClaimEligibility<T extends { memberId: string }>(
  rows: T[],
  eligibility: DepletingPoolClaimEligibility,
): T[] {
  let next = rows;
  if (eligibility.minimumsQualifiedIds != null) {
    const qualified = new Set(eligibility.minimumsQualifiedIds);
    next = next.filter((row) => qualified.has(row.memberId));
  }
  if (eligibility.rankEligibleIds != null) {
    next = next.filter((row) =>
      eligibility.rankEligibleIds!.has(row.memberId),
    );
  }
  return next;
}

async function poolHasViableUnselectedEntries(input: {
  allianceId: string;
  poolType: PoolType;
  date: string;
  respectConductorMinimums: boolean;
  /** When provided, skip a second Ashed/rank pass (caller already resolved). */
  claimEligibility?: DepletingPoolClaimEligibility;
}): Promise<boolean> {
  const summary = await getPoolSummary(input.allianceId, input.poolType);
  if (summary.total === 0) {
    return false;
  }

  const unselected = await listUnselectedPoolEntries(
    input.allianceId,
    input.poolType,
  );
  if (unselected.length === 0) {
    return false;
  }

  const eligibility =
    input.claimEligibility ??
    (await resolveDepletingPoolClaimEligibility({
      allianceId: input.allianceId,
      poolType: input.poolType,
      date: input.date,
      respectConductorMinimums: input.respectConductorMinimums,
      memberIds: unselected.map((row) => row.memberId),
    }));

  return applyDepletingPoolClaimEligibility(unselected, eligibility).length > 0;
}

/** Seed a conductor pool if it has no entries yet (used by rolls and manual picks). */
export async function ensureConductorPoolSeeded(input: {
  hqAllianceId: string;
  poolType: PoolType;
  date: string;
  useSequence: boolean;
  eventTopN?: number;
  rule?: ConductorRule | null;
  respectConductorMinimums?: boolean;
  /** Precomputed claim filters — avoids a duplicate Ashed/rank fetch on roll. */
  claimEligibility?: DepletingPoolClaimEligibility;
}): Promise<void> {
  const respectConductorMinimums =
    input.respectConductorMinimums ??
    (await resolvePoolRespectsConductorMinimums({
      allianceId: input.hqAllianceId,
      poolType: input.poolType,
      rule: input.rule,
    }));

  const hasViable = await poolHasViableUnselectedEntries({
    allianceId: input.hqAllianceId,
    poolType: input.poolType,
    date: input.date,
    respectConductorMinimums,
    claimEligibility: input.claimEligibility,
  });
  if (hasViable) {
    return;
  }

  const summary = await getPoolSummary(input.hqAllianceId, input.poolType);
  // Mid-generation leftovers that fail conductor minimums must not trigger a
  // reseed — that re-admits already-selected winners into a new generation.
  // rollFromPool throws POOL_UNAVAILABLE when none of the leftovers qualify.
  if (summary.total > 0 && !summary.exhausted) {
    return;
  }
  // A generation emptied only by skips stays closed. A real last draw still
  // reseeds through refreshExhaustedPoolIfNeeded after the claim.
  if (summary.skipped > 0) {
    return;
  }

  const candidates = await buildPoolCandidates({
    hqAllianceId: input.hqAllianceId,
    poolType: input.poolType,
    date: input.date,
    eventTopN: input.eventTopN,
    rule: input.rule,
    respectConductorMinimums,
  });
  if (candidates.length === 0) {
    throwPoolEmpty(input.poolType);
  }

  if (summary.total > 0) {
    await startNewPoolGeneration(input.hqAllianceId, input.poolType, candidates);
    return;
  }

  await seedPool(input.hqAllianceId, input.poolType, candidates);
}

async function rollFromPool(
  allianceId: string,
  poolType: PoolType,
  date: string,
  useSequence: boolean,
  mechanism: ConductorMechanismType | VipMechanismType,
  useWeightedPick = false,
  respectConductorMinimums = false,
  dayExcludedMemberIds?: ReadonlySet<string>,
  claimEligibility?: DepletingPoolClaimEligibility,
  options?: { skipClaimLock?: boolean },
): Promise<RollResult> {
  // Ashed VS + roster rank filters run once outside the claim lock. Holding
  // the lock across those fetches is what stacked swap→spin cycles into 504s
  // (next spin blocked on pg_advisory_lock until the gateway gave up).
  const unselectedSnapshot = await listUnselectedPoolEntries(
    allianceId,
    poolType,
  );
  const eligibility =
    claimEligibility ??
    (await resolveDepletingPoolClaimEligibility({
      allianceId,
      poolType,
      date,
      respectConductorMinimums,
      memberIds: unselectedSnapshot.map((row) => row.memberId),
    }));

  // Serialize list→pick→claim so parallel spins for different dates cannot
  // both mark the same pool row. Conditional claim + retry is defense in depth
  // if a manual pick races outside this lock.
  // VIP assign may call with skipClaimLock so claim+VIP persist share one lock.
  const claim = async (): Promise<RollResult> => {
    const summary = await getPoolSummary(allianceId, poolType);
    const maxAttempts = Math.max(summary.remaining, 1) + 2;

    let entry: Awaited<
      ReturnType<typeof listUnselectedPoolEntries>
    >[number] | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const { awayMemberIds } = await loadTimeOffAvailability(allianceId, date);
      let unselected = applyDepletingPoolClaimEligibility(
        await listUnselectedPoolEntries(allianceId, poolType),
        eligibility,
      ).filter((row) => !awayMemberIds.has(row.memberId));

      if (dayExcludedMemberIds && dayExcludedMemberIds.size > 0) {
        unselected = filterDaySpinCandidates(unselected, dayExcludedMemberIds);
      }

      let candidate: (typeof unselected)[number] | null = null;
      if (unselected.length > 0) {
        if (useSequence) {
          candidate =
            [...unselected].sort(
              (a, b) => (a.sequencePosition ?? 0) - (b.sequencePosition ?? 0),
            )[0] ?? null;
        } else if (useWeightedPick) {
          candidate = pickWeightedPoolEntryFromRows(unselected);
        } else {
          candidate = pickUniformPoolEntry(unselected);
        }
      }

      if (!candidate) {
        break;
      }

      const claimed = await markPoolEntrySelected(candidate.id, date);
      if (claimed) {
        entry = candidate;
        break;
      }
      // Lost the race to another claim — re-list and try the next eligible row.
    }

    if (!entry && summary.exhausted) {
      throwPoolExhausted(poolType);
    }

    if (!entry) {
      throwPoolUnavailable(poolType);
    }

    const { awayMemberIds } = await loadTimeOffAvailability(allianceId, date);
    const generationEntries = await listPoolEntries(allianceId, poolType);
    const reelMemberIds =
      eligibility.minimumsQualifiedIds ??
      generationEntries.map((row) => row.memberId);
    const reelAllowed = new Set(reelMemberIds);
    const dayExcluded = dayExcludedMemberIds ?? new Set<string>();
    const seenMemberIds = new Set<string>();
    const wheelCandidates = generationEntries.flatMap((row) => {
      if (!reelAllowed.has(row.memberId) || awayMemberIds.has(row.memberId)) return [];
      if (dayExcluded.has(row.memberId)) return [];
      if (seenMemberIds.has(row.memberId)) return [];
      seenMemberIds.add(row.memberId);
      return [
        {
          memberId: row.memberId,
          memberName: row.memberName,
          allianceRank: row.allianceRank,
        },
      ];
    });

    return {
      memberId: entry.memberId,
      memberName: entry.memberName,
      mechanism,
      isAutomatic: false,
      poolType,
      wheelCandidates,
    };
  };

  if (options?.skipClaimLock) {
    return claim();
  }
  return withConductorPoolClaimLock({ allianceId, poolType }, claim);
}

async function applyConductorQualificationGate(input: {
  allianceId: string;
  date: string;
  result: RollResult;
  rule?: ConductorRule | null;
  leadDays?: number;
  track?: TrainTrack;
}): Promise<RollResult> {
  const qualification = await evaluateConductorQualification({
    allianceId: input.allianceId,
    memberId: input.result.memberId,
    trainDate: input.date,
    rule: input.rule,
    leadDays: input.leadDays,
  });

  if (qualification && !qualification.qualified) {
    if (input.result.poolType) {
      await releasePoolSelectionForDate(
        input.allianceId,
        input.date,
        input.result.memberId,
        undefined,
        input.track ?? DEFAULT_TRAIN_TRACK,
      );
    }
    return {
      ...input.result,
      qualification,
      draftPersisted: false,
    };
  }

  return {
    ...input.result,
    qualification: qualification ?? undefined,
    draftPersisted: true,
  };
}

async function recheckAutomaticDutyAvailability(input: {
  allianceId: string;
  date: string;
  result: RollResult;
  track?: TrainTrack;
}): Promise<void> {
  const { awayMemberIds } = await loadTimeOffAvailability(input.allianceId, input.date);
  if (!awayMemberIds.has(input.result.memberId)) return;
  if (input.result.poolType) {
    await releasePoolSelectionForDate(
      input.allianceId,
      input.date,
      input.result.memberId,
      undefined,
      input.track ?? DEFAULT_TRAIN_TRACK,
    );
    throwPoolUnavailable(input.result.poolType);
  }
  throwPoolUnavailable();
}

async function persistConductorRoll(input: {
  allianceId: string;
  date: string;
  seasonKey: string;
  result: RollResult;
  mechanism: ConductorMechanismType;
  dayConfigId: string | null;
  /** Rules snapshotted onto the record alongside the legacy mechanisms. */
  conductorRule?: ConductorRule | null;
  vipRule?: VipRule | null;
  manualCoverageOverride?: boolean;
  pairedVip?: RollResult["pairedVip"];
  track?: TrainTrack;
}): Promise<RollResult> {
  const rankEvent = await getMemberRankAsOf(
    input.allianceId,
    input.result.memberId,
    input.date,
  );
  const vipRankEvent = input.pairedVip
    ? await getMemberRankAsOf(
        input.allianceId,
        input.pairedVip.memberId,
        input.date,
      )
    : null;

  if (!input.manualCoverageOverride) await recheckAutomaticDutyAvailability(input);
  await upsertConductorDraft({
    poolClaim: input.manualCoverageOverride ? input.result.poolType : undefined,
    automaticDuty: !input.manualCoverageOverride,
    allianceId: input.allianceId,
    date: input.date,
    track: input.track,
    seasonKey: input.seasonKey,
    conductorMemberId: input.result.memberId,
    conductorMemberName: input.result.memberName,
    conductorRankEventId: rankEvent?.id ?? null,
    conductorMechanism: input.mechanism,
    vipMemberId: input.pairedVip?.memberId,
    vipMemberName: input.pairedVip?.memberName,
    vipRankEventId: vipRankEvent?.id ?? null,
    vipMechanism: input.pairedVip
      ? "r3_lottery"
      : (encodeLegacyVipMechanism(input.vipRule ?? null) as VipMechanismType),
    conductorRule: input.conductorRule ?? null,
    vipRule: input.vipRule ?? null,
    dayConfigId: input.dayConfigId,
    conductorEligibilityOverridden: 0,
    conductorEligibilityOverriddenAt: null,
    conductorEligibilityOverriddenByHqUserId: null,
  }).catch(async (error) => {
    if (!input.manualCoverageOverride && input.result.poolType) {
      await releasePoolSelectionForDate(
        input.allianceId,
        input.date,
        input.result.memberId,
        undefined,
        input.track ?? DEFAULT_TRAIN_TRACK,
      );
    }
    if (!input.manualCoverageOverride && error instanceof CoverageConflictError) throwPoolUnavailable(input.result.poolType);
    throw error;
  });

  return { ...input.result, draftPersisted: true };
}

export async function confirmConductorMinimumOverride(input: {
  allianceId: string;
  date: string;
  memberId: string;
  memberName: string;
  mechanism: ConductorMechanismType;
  overrideReason?: string;
  sessionId: string;
  hqUserId?: string | null;
  track?: TrainTrack;
}): Promise<RollResult> {
  const settings = await loadTrainConductorMinimums(input.allianceId, false);
  if (!minimumsEnforcementEnabled(settings)) {
    throw new Error("Train conductor minimums are not enabled.");
  }

  const seasonKey = await resolveTrainSeasonKey(input.allianceId);
  const record = await getConductorRecord(
    input.allianceId,
    input.date,
    seasonKey,
    undefined,
    input.track,
  );
  if (record?.lockedAt) {
    throw new Error("Conductor is already locked for this day.");
  }

  const dayConfig = await resolveRollDayConfig(
    input.allianceId,
    input.date,
    seasonKey,
    { track: input.track },
  );
  const leadDays = await loadAllianceTrainLeadTimeDays(input.allianceId);

  const qualification = assertConductorMinimumOverrideQualification(
    await evaluateConductorQualification({
      allianceId: input.allianceId,
      memberId: input.memberId,
      trainDate: input.date,
      rule: dayConfig.conductorRule,
      leadDays,
    }),
  );

  const poolType = conductorRulePoolType(dayConfig.conductorRule);
  const result: RollResult = {
    memberId: input.memberId,
    memberName: input.memberName,
    mechanism: input.mechanism,
    isAutomatic: false,
    poolType: poolType ?? undefined,
    qualification,
  };

  const persisted = await persistConductorRoll({
    manualCoverageOverride: true,
    allianceId: input.allianceId,
    date: input.date,
    seasonKey,
    result,
    mechanism: input.mechanism,
    dayConfigId: dayConfig.dayConfigId,
    vipRule: dayConfig.vipRule,
    conductorRule: dayConfig.conductorRule,
    track: input.track,
  });

  await writeAuditLog({
    sessionId: input.sessionId,
    allianceId: input.allianceId,
    hqUserId: input.hqUserId ?? undefined,
    action: "trains.conductor_minimum_override",
    severity: "override",
    resourceType: "train_conductor_record",
    resourceId: `${input.allianceId}:${input.date}`,
    resourceName: input.memberName,
    metadata: {
      permission: "trains:write",
      date: input.date,
      memberId: input.memberId,
      mechanism: input.mechanism,
      overrideReason: input.overrideReason?.trim() || null,
      qualification,
      source: "manual",
    },
  });

  return persisted;
}

export async function getOrCreateWeekSchedule(
  allianceId: string,
  weekStart: string,
  templateId: string | null = null,
): Promise<{
  schedule: Awaited<ReturnType<typeof upsertWeekSchedule>>;
  dayConfigs: Awaited<ReturnType<typeof listDayConfigsForWeek>>;
}> {
  const seasonKey = await resolveTrainSeasonKey(allianceId);
  let schedule = await getWeekSchedule(allianceId, weekStart, seasonKey);
  if (!schedule) {
    schedule = await upsertWeekSchedule({
      allianceId,
      weekStart,
      templateId,
      seasonKey,
    });
    if (templateId) {
      await replaceDayConfigs(
        allianceId,
        schedule.id,
        weekDayConfigsForTemplate(
          await loadWeekFillTemplateById(templateId),
          weekStart,
        ),
      );
    }
  }

  const weekEnd = addCalendarDays(weekStart, 6);
  const dayConfigs = await listDayConfigsForWeek(
    allianceId,
    weekStart,
    weekEnd,
  );
  return { schedule, dayConfigs };
}

export async function setWeekTemplate(
  allianceId: string,
  weekStart: string,
  templateId: string,
  isPivot = false,
): Promise<void> {
  return withTrainScheduleWriteLock(allianceId, undefined, async (tx) => {
  const seasonKey = await resolveTrainSeasonKey(allianceId, tx);
  const weekEnd = addCalendarDays(weekStart, 6);
  const records = await listConductorRecordsForWeek(
    allianceId,
    weekStart,
    weekEnd,
    seasonKey,
    tx,
  );
  const preserveThroughDate = latestLockedDateInWeek(
    records.map((record) => ({
      date: record.date,
      lockedAt: record.lockedAt?.toISOString() ?? null,
    })),
    weekStart,
    weekEnd,
  );

  const schedule = await upsertWeekSchedule({
    allianceId,
    weekStart,
    templateId,
    seasonKey,
    isPivot,
    db: tx,
  });
  const configs = weekDayConfigsForTemplate(
    await loadWeekFillTemplateById(templateId, undefined, tx),
    weekStart,
  );
  const configsToApply = preserveThroughDate
    ? configs.filter((config) => config.date > preserveThroughDate)
    : configs;

  if (configsToApply.length > 0) {
    await replaceDayConfigs(allianceId, schedule.id, configsToApply, tx);
  }
  });
}

export type LockedAllianceTrainSettings = {
  leadDays: number;
  trainWeekConfig: AllianceTrainWeekConfig;
  seasonKey: string;
};

export async function lockAllianceTrainSettings(
  tx: AvailabilityTransaction,
  allianceId: string,
): Promise<LockedAllianceTrainSettings | null> {
  const [row] = await tx
    .select()
    .from(schema.alliances)
    .where(eq(schema.alliances.id, allianceId))
    .for("update")
    .limit(1);
  if (!row) return null;
  return {
    leadDays: clampTrainConductorLeadTimeDays(
      row.trainConductorLeadTimeDays ?? 0,
    ),
    trainWeekConfig: allianceTrainWeekFromRow(row),
    seasonKey: resolveEffectiveSeasonFromRow(row).seasonKey,
  };
}

/**
 * Ensure a `train_week_schedules` row exists before day-level mutations.
 * Does not bulk-seed day configs — single-day paints upsert overrides only.
 */
export async function ensureWeekScheduleBaseline(
  allianceId: string,
  weekStart: string,
  preferredTemplateId?: string | null,
  db?: AvailabilityTransaction,
  seasonKey?: string,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<(typeof import("@/lib/db/schema").trainWeekSchedules.$inferSelect)> {
  const resolvedSeasonKey =
    seasonKey ?? (await resolveTrainSeasonKey(allianceId, db ?? getDb()));
  let schedule = await getWeekSchedule(allianceId, weekStart, resolvedSeasonKey, {
    db,
    track,
  });
  if (!schedule) {
    // No template is a valid state: painting one day should not silently
    // declare a preset for the other six.
    schedule = await upsertWeekSchedule({
      allianceId,
      weekStart,
      templateId: preferredTemplateId ?? null,
      seasonKey: resolvedSeasonKey,
      track,
      db,
    });
  }
  return schedule;
}

/**
 * Pre-production helper: remove the persisted week schedule and day configs so
 * the dashboard returns to draft preview. Conductor records are left intact.
 */
export async function clearWeekSchedule(
  allianceId: string,
  weekStart: string,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<{ deletedSchedule: boolean; deletedDayConfigs: number }> {
  const weekEnd = addCalendarDays(weekStart, 6);
  return deleteWeekScheduleAndDayConfigs(allianceId, weekStart, weekEnd, undefined, track);
}

export async function recomputeWeekPivotFlag(
  allianceId: string,
  weekStart: string,
  db?: AvailabilityTransaction,
  seasonKey?: string,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<void> {
  const resolvedSeasonKey =
    seasonKey ?? (await resolveTrainSeasonKey(allianceId, db ?? getDb()));
  const schedule = await getWeekSchedule(allianceId, weekStart, resolvedSeasonKey, {
    db,
    track,
  });
  const vsPushWeek = await getRuleTemplateByPresetKey("vs_push_week", db ?? getDb());
  if (!schedule || !vsPushWeek || schedule.templateId !== vsPushWeek.id) {
    return;
  }

  const weekEnd = addCalendarDays(weekStart, 6);
  const configs = await listDayConfigsForWeek(
    allianceId,
    weekStart,
    weekEnd,
    db ?? getDb(),
    track,
  );
  const hasEconomyOverride = configs.some((config) => {
    if (config.isOverride !== 1) return false;
    const idx = weekDatesFromMonday(weekStart).indexOf(config.date);
    const rule = parseConductorRule(config.conductorRule);
    return idx >= 1 && rule?.kind === "rank_pool" && rule.pool === "r3";
  });

  if ((schedule.isPivot === 1) === hasEconomyOverride) {
    return;
  }

  await upsertWeekSchedule({
    allianceId,
    weekStart,
    templateId: schedule.templateId,
    seasonKey: resolvedSeasonKey,
    isPivot: hasEconomyOverride,
    track,
    db,
  });
}

export type TrainPaintPatch = {
  date: string;
  conductorRule?: ConductorRule | null;
  vipRule?: VipRule | null;
  sourceTemplateId?: string | null;
};

export type PreparedTrainPaint = {
  date: string;
  scheduleId: string;
  paintedConfig: DayConfigInput;
  mergedRules: {
    conductorRule: ConductorRule | null;
    vipRule: VipRule | null;
  };
  previousConductorRule: ConductorRule | null;
  previousVipRule: VipRule | null;
  record: Awaited<ReturnType<typeof getConductorRecord>>;
  conductorChanged: boolean;
  snapshotMismatch: boolean;
  keepAssigned: boolean;
};

export type TrainPaintInputs = {
  seasonKey: string;
  trainWeekConfig: AllianceTrainWeekConfig;
  weekStarts: string[];
  activeMemberIds: ReadonlySet<string>;
};

export async function loadTrainPaintInputs(
  allianceId: string,
  patches: readonly TrainPaintPatch[],
): Promise<TrainPaintInputs> {
  const [seasonKey, trainWeekConfig] = await Promise.all([
    resolveTrainSeasonKey(allianceId),
    loadAllianceTrainWeekConfig(allianceId),
  ]);
  const weekStarts = [
    ...new Set(patches.map((patch) => scheduleWeekStart(patch.date))),
  ].sort();
  const activeMemberIds = new Set(
    patches.every((patch) => patch.conductorRule === undefined)
      ? []
      : (await loadActiveAlliancePoolMembers({ allianceId })).map(
          (member) => member.ashedMemberId,
        ),
  );
  return { seasonKey, trainWeekConfig, weekStarts, activeMemberIds };
}

export async function prepareTrainPaints(
  allianceId: string,
  patches: readonly TrainPaintPatch[],
  inputs: TrainPaintInputs,
  options?: {
    db?: TrainsDb;
    updateSeason?: boolean;
    readOnly?: boolean;
    platformAdminPastOverride?: boolean;
    preferredWeekTemplate?: string | null;
    today?: string;
    track?: TrainTrack;
  },
): Promise<PreparedTrainPaint[]> {
  const db = options?.db;
  const track = options?.track ?? DEFAULT_TRAIN_TRACK;
  const today = options?.today ?? getServerCalendarDate();
  const isPlatformAdmin = options?.platformAdminPastOverride ?? false;
  const seasonKey = inputs.seasonKey;

  const uniqueDates = [...new Set(patches.map((patch) => patch.date))].sort();
  let reporterCount: number | null = null;
  for (const patch of patches) {
    if (patch.conductorRule?.kind === "vr_top_n") {
      reporterCount ??= await countAllianceVrReporters(allianceId, db);
      if (!isVrTopScopeUnlocked(patch.conductorRule.topN, reporterCount)) {
        throw new Error(
          `Need ${2 * patch.conductorRule.topN} VR reports for Top ${patch.conductorRule.topN} (have ${reporterCount}).`,
        );
      }
    }
  }
  for (const date of uniqueDates) {
    assertTemplateChangeAllowed(date, isPlatformAdmin, today);
  }

  if (!options?.readOnly) {
    const writeTx =
      db && isAvailabilityTransaction(db) ? db : undefined;
    for (const weekStart of inputs.weekStarts) {
      await ensureWeekScheduleBaseline(
        allianceId,
        weekStart,
        options?.preferredWeekTemplate,
        writeTx,
        seasonKey,
        track,
      );
    }
  }

  const prepared: PreparedTrainPaint[] = [];
  for (const patch of patches) {
    const { date } = patch;
    const weekStart = scheduleWeekStart(date);
    const schedule = await getWeekSchedule(allianceId, weekStart, seasonKey, {
      db,
      track,
      updateSeason: options?.readOnly ? false : options?.updateSeason,
    });
    if (!schedule && !options?.readOnly) {
      throw new Error(
        `Missing week schedule after baseline for ${weekStart}`,
      );
    }

    const previousDayConfig = await resolveRollDayConfig(
      allianceId,
      date,
      seasonKey,
      {
        db,
        track,
        updateSeason: options?.readOnly ? false : options?.updateSeason,
      },
    );
    const mergedRules = mergeDayRulePatch(
      {
        conductorRule: previousDayConfig.conductorRule,
        vipRule: previousDayConfig.vipRule,
      },
      patch,
    );

    const paintedConfig: DayConfigInput = {
      date,
      conductorRule: mergedRules.conductorRule,
      vipRule: mergedRules.vipRule,
      sourceTemplateId: patch.sourceTemplateId ?? null,
    };

    const conductorChanged = conductorRuleChanged(
      previousDayConfig.conductorRule,
      mergedRules.conductorRule,
    );
    const record = await getConductorRecord(allianceId, date, seasonKey, db, track);
    const snapshotMismatch = Boolean(
      record?.conductorMemberId &&
        conductorRuleChanged(
          parseConductorRule(record.conductorRule),
          mergedRules.conductorRule,
        ),
    );

    let keepAssigned = true;
    if (record?.conductorMemberId && (conductorChanged || snapshotMismatch)) {
      const resolved = await resolveMemberAllianceRankAsOf(
        allianceId,
        record.conductorMemberId,
        date,
        null,
        null,
        db,
        { lock: db !== undefined && isAvailabilityTransaction(db) },
      );
      keepAssigned = shouldKeepAssignedConductorOnPaint({
        ruleChanged: conductorChanged || snapshotMismatch,
        memberId: record.conductorMemberId,
        onRoster: inputs.activeMemberIds.has(record.conductorMemberId),
        allianceRank: resolved.rank,
        nextRule: mergedRules.conductorRule,
      });
      if (!keepAssigned && record.lockedAt) {
        throw new LockedDayPaintBlockedError(date, record.conductorMemberName);
      }
    }

    prepared.push({
      date,
      scheduleId: schedule?.id ?? "",
      paintedConfig,
      mergedRules,
      previousConductorRule: previousDayConfig.conductorRule,
      previousVipRule: previousDayConfig.vipRule,
      record,
      conductorChanged,
      snapshotMismatch,
      keepAssigned,
    });
  }
  return prepared;
}

export async function commitTrainPaints(
  db: AvailabilityTransaction,
  allianceId: string,
  prepared: readonly PreparedTrainPaint[],
  inputs: TrainPaintInputs,
  options?: { updateWeekTemplate?: string | null; track?: TrainTrack },
): Promise<void> {
  const seasonKey = inputs.seasonKey;
  const track = options?.track ?? DEFAULT_TRAIN_TRACK;
  for (const paint of prepared) {
    const {
      date,
      paintedConfig,
      mergedRules,
      previousVipRule,
      scheduleId,
      record,
      conductorChanged,
      snapshotMismatch,
      keepAssigned,
    } = paint;

    await upsertDayConfigOverride(
      allianceId,
      scheduleId,
      paintedConfig,
      true,
      db,
      track,
    );

    if (record?.conductorMemberId && (conductorChanged || snapshotMismatch)) {
      if (keepAssigned) {
        await restampConductorRules({
          allianceId,
          date,
          seasonKey,
          conductorRule: mergedRules.conductorRule,
          vipRule: mergedRules.vipRule,
          track,
          db,
        });
      } else {
        await clearConductorAssignment(allianceId, date, seasonKey, {
          db,
          track,
        });
        if (record.vipMemberId) {
          await clearVipAssignment(allianceId, date, seasonKey, db, track);
        }
      }
    } else if (
      record &&
      !record.lockedAt &&
      record.vipMemberId &&
      conductorChanged
    ) {
      await clearVipAssignment(allianceId, date, seasonKey, db, track);
    } else if (
      record &&
      vipRuleIdentity(previousVipRule) !==
        vipRuleIdentity(mergedRules.vipRule)
    ) {
      await restampConductorRules({
        allianceId,
        date,
        seasonKey,
        conductorRule: mergedRules.conductorRule,
        vipRule: mergedRules.vipRule,
        track,
        db,
      });
    }
  }

  const nextWeekTemplate = options?.updateWeekTemplate;
  for (const weekStart of inputs.weekStarts) {
    if (nextWeekTemplate) {
      const schedule = await getWeekSchedule(
        allianceId,
        weekStart,
        seasonKey,
        { db, track },
      );
      if (schedule) {
        await upsertWeekSchedule({
          allianceId,
          weekStart,
          templateId: nextWeekTemplate,
          seasonKey,
          isPivot: schedule.isPivot === 1,
          track,
          db,
        });
      }
    }
    await recomputeWeekPivotFlag(allianceId, weekStart, db, seasonKey, track);
  }
}

/**
 * The one paint command.
 *
 * Every surface — guided picker, long-press menu, month toolbar, hotkeys,
 * week editor — funnels here. `conductorRule` and `vipRule` are independent
 * patches: an omitted side preserves the day's current rule, `null` is a
 * deliberate clear (free choice / conductor's pick). A scoped board can no
 * longer arrive half-specified (the cause of both the 400 on Apply and the
 * silent Top 5 → Top 10 reset from hotkeys), and there is no composite
 * expansion to get wrong: a week is seven of these.
 */
export async function applyPaint(
  allianceId: string,
  input: {
    dates: string[];
    conductorRule?: ConductorRule | null;
    vipRule?: VipRule | null;
    /** Template this paint came from, for provenance. */
    sourceTemplateId?: string | null;
  },
  options?: {
    platformAdminPastOverride?: boolean;
    /** Persist the week schedule's preset (week template dropdown). */
    updateWeekTemplate?: string | null;
    /** Preset to persist when materializing a draft week on first paint. */
    preferredWeekTemplate?: string | null;
    track?: TrainTrack;
  },
): Promise<void> {
  if (input.dates.length === 0) return;
  if (input.conductorRule === undefined && input.vipRule === undefined) return;

  const patches: TrainPaintPatch[] = [...new Set(input.dates)]
    .sort()
    .map((date) => ({
      date,
      conductorRule: input.conductorRule,
      vipRule: input.vipRule,
      sourceTemplateId: input.sourceTemplateId,
    }));
  const inputs = await loadTrainPaintInputs(allianceId, patches);
  const db = getDb();
  await db.transaction(async (tx) => {
    await lockAllianceAvailability(tx, allianceId);
    const settings = await lockAllianceTrainSettings(tx, allianceId);
    const txInputs: TrainPaintInputs = {
      seasonKey: settings?.seasonKey ?? inputs.seasonKey,
      trainWeekConfig: settings?.trainWeekConfig ?? inputs.trainWeekConfig,
      weekStarts: inputs.weekStarts,
      activeMemberIds: patches.every(
        (patch) => patch.conductorRule === undefined,
      )
        ? inputs.activeMemberIds
        : new Set(
            (
              await listActiveAllianceMembersForPool(allianceId, tx, {
                lock: true,
              })
            ).map(
              (member) => member.ashedMemberId,
            ),
          ),
    };
    const prepared = await prepareTrainPaints(allianceId, patches, txInputs, {
      db: tx,
      platformAdminPastOverride: options?.platformAdminPastOverride,
      preferredWeekTemplate: options?.preferredWeekTemplate,
      track: options?.track,
    });
    await commitTrainPaints(tx, allianceId, prepared, txInputs, {
      updateWeekTemplate: options?.updateWeekTemplate,
      track: options?.track,
    });
  });
}

/** Apply a whole template to a week: seven independent day paints. */
export async function applyTemplateToWeek(
  allianceId: string,
  weekStart: string,
  templateId: string,
  options?: { platformAdminPastOverride?: boolean; isPivot?: boolean; track?: TrainTrack },
): Promise<void> {
  const template = await loadWeekFillTemplateById(templateId);
  const today = getServerCalendarDate();
  const canPaintPast = options?.platformAdminPastOverride === true;
  for (const config of weekDayConfigsForTemplate(template, weekStart)) {
    if (!canPaintPast && !canOfficerChangeTemplateForDate(config.date, today)) {
      continue;
    }
    await applyPaint(
      allianceId,
      {
        dates: [config.date],
        conductorRule: config.conductorRule,
        vipRule: config.vipRule,
        sourceTemplateId: templateId,
      },
      {
        platformAdminPastOverride: options?.platformAdminPastOverride,
        updateWeekTemplate: templateId,
        preferredWeekTemplate: templateId,
        track: options?.track,
      },
    );
  }

  if (options?.isPivot !== undefined) {
    const seasonKey = await resolveTrainSeasonKey(allianceId);
    await upsertWeekSchedule({
      allianceId,
      weekStart,
      templateId,
      seasonKey,
      isPivot: options.isPivot,
    });
  }
}

/**
 * Top donor (`donations_top`, #1 automatic) or Top N donors
 * (`donations_top_n`; Top 1 automatic, otherwise a raffle). `donations_top`
 * reads the score day; `donations_top_n` reads its own window.
 */
async function rollConductorFromDonations(input: {
  allianceId: string;
  date: string;
  rule: Extract<ConductorRule, { kind: "donations_top" | "donations_top_n" }>;
  leadDays: number;
  mechanism: ConductorMechanismType;
  dayExcluded: ReadonlySet<string>;
}): Promise<RollResult> {
  const window =
    input.rule.kind === "donations_top_n" ? input.rule.window : "score_day";
  const topN = input.rule.kind === "donations_top_n" ? input.rule.topN : 1;
  const { board } = await loadDonationBoardForTrainDate({
    allianceId: input.allianceId,
    trainDate: input.date,
    window,
    leadDays: input.leadDays,
  });
  const { awayMemberIds } = await loadTimeOffAvailability(
    input.allianceId,
    input.date,
  );
  const { available } = selectDonationTopN({ board, topN, awayMemberIds });
  if (available.length === 0) throwPoolUnavailable();
  if (topN === 1) {
    return { ...available[0]!, mechanism: input.mechanism, isAutomatic: true };
  }
  const eligible = filterDaySpinCandidates(available, input.dayExcluded);
  if (eligible.length === 0) {
    throwNoWheelCandidates(
      "donation",
      "Everyone in the Top donations board was already drawn. Try again tomorrow or pick manually.",
    );
  }
  const winner = eligible[Math.floor(Math.random() * eligible.length)]!;
  return {
    ...winner,
    mechanism: input.mechanism,
    isAutomatic: false,
    wheelCandidates: eligible,
  };
}

/**
 * Highest previous-week THP gain wins automatically; members tied at the top
 * go to the wheel. Needs LastRank snapshots on both sides of last week.
 */
async function rollConductorFromThpWeekGain(input: {
  allianceId: string;
  date: string;
  mechanism: ConductorMechanismType;
}): Promise<RollResult> {
  const { board } = await loadThpWeekGainBoardForTrainDate({
    allianceId: input.allianceId,
    trainDate: input.date,
  });
  const top = topThpGainCandidates(board);
  if (top.length === 0) {
    throwNoWheelCandidates(
      "thp",
      "No THP week gain found — no active member has LastRank THP snapshots both before and during last week. Pick manually.",
    );
  }
  const { awayMemberIds } = await loadTimeOffAvailability(
    input.allianceId,
    input.date,
  );
  const available = top.filter(
    (candidate) => !awayMemberIds.has(candidate.memberId),
  );
  if (available.length === 0) throwPoolUnavailable();
  if (available.length === 1) {
    return { ...available[0]!, mechanism: input.mechanism, isAutomatic: true };
  }
  const winner = available[Math.floor(Math.random() * available.length)]!;
  return {
    ...winner,
    mechanism: input.mechanism,
    isAutomatic: false,
    wheelCandidates: available,
  };
}

async function rollEconomicVictoryConductor(input: {
  allianceId: string;
  date: string;
  mechanism: ConductorMechanismType;
  leadDays: number;
  dayExcluded: Set<string>;
}): Promise<RollResult> {
  const draw = await prepareEconomicVictoryDraw({
    allianceId: input.allianceId,
    trainDate: input.date,
    leadDays: input.leadDays,
  });
  const scoreDate = draw.scoreDate;
  if (draw.status === "minimum_unset") {
    throwNoWheelCandidates(
      "vs",
      "Set the alliance VS minimum before spinning Economic Victory.",
      { scoreDate, leadDays: input.leadDays },
    );
  }
  if (draw.status === "too_few_qualified") {
    throwNoWheelCandidates(
      "vs",
      "Fewer than two members scored at or above the alliance VS minimum.",
      { scoreDate, leadDays: input.leadDays },
    );
  }
  if (draw.status === "opponent_invalid") {
    throwNoWheelCandidates(
      "vs",
      "Opponent day total is missing or invalid for Economic Victory.",
      { scoreDate, leadDays: input.leadDays },
    );
  }
  if (draw.status === "none_at_share_line") {
    throwNoWheelCandidates(
      "vs",
      "Nobody reached their fair share of the opponent's day total.",
      {
        scoreDate,
        leadDays: input.leadDays,
        spinBlockReason: "economic_victory_none_at_share",
      },
    );
  }
  if (draw.status !== "ok") {
    throwNoWheelCandidates(
      "vs",
      "Nobody scored above the median of members who hit the alliance VS minimum.",
      { scoreDate, leadDays: input.leadDays },
    );
  }
  const { awayMemberIds } = await loadTimeOffAvailability(
    input.allianceId,
    input.date,
  );
  const available = draw.pool.filter(
    (candidate) => !awayMemberIds.has(candidate.memberId),
  );
  if (available.length === 0) throwPoolUnavailable();
  const eligible = filterDaySpinCandidates(available, input.dayExcluded);
  if (eligible.length === 0) {
    const exhaustedMessage =
      draw.report.mode === "share"
        ? "Everyone at or above their fair share was already drawn or is away. Pick manually."
        : "Everyone above the median was already drawn or is away. Pick manually.";
    throwNoWheelCandidates("vs", exhaustedMessage, {
      scoreDate,
      leadDays: input.leadDays,
    });
  }
  const raffle = eligible.map((candidate) => ({ ...candidate, ticketCount: 1 }));
  const winner =
    raffle.length === 1
      ? raffle[0]!
      : raffle[Math.floor(Math.random() * raffle.length)]!;
  return {
    ...winner,
    mechanism: input.mechanism,
    isAutomatic: raffle.length === 1,
    wheelCandidates: raffle,
    economicVictoryReport: draw.report,
  };
}

/** Officer-awarded conductor rules — never a wheel. */
function manualAwardConductorMessage(
  rule: Extract<
    ConductorRule,
    { kind: "recognition" | "alliance_star_mvp" | "storm_award" }
  >,
): string {
  switch (rule.kind) {
    case "recognition":
      return "Recognition conductors are awarded by manual pick, not the wheel.";
    case "alliance_star_mvp":
      return "Alliance Star conductors are awarded by manual pick, not the wheel.";
    case "storm_award":
      return `Storm award conductors are an officer vouch that this member won Top ${rule.role === "capture" ? "capture points" : "MVP"} from Team ${rule.team}.`;
  }
}

async function rollConductorFromThpPctGain(input: {
  allianceId: string;
  date: string;
  rule: Extract<ConductorRule, { kind: "thp_week_pct_gain" }>;
  mechanism: ConductorMechanismType;
  dayExcluded: ReadonlySet<string>;
}): Promise<RollResult> {
  const { board } = await loadThpWeekPctGainBoardForTrainDate({
    allianceId: input.allianceId,
    trainDate: input.date,
  });
  const { awayMemberIds } = await loadTimeOffAvailability(
    input.allianceId,
    input.date,
  );
  const { available } = selectThpPctTopN({
    board,
    topN: input.rule.topN,
    awayMemberIds,
  });
  if (available.length === 0) {
    throwNoWheelCandidates(
      "thp",
      "No THP percentage gain found — no active member grew from a positive LastRank baseline last week. Pick manually.",
    );
  }
  if (input.rule.topN === 1) {
    return { ...available[0]!, mechanism: input.mechanism, isAutomatic: true };
  }
  const eligible = filterDaySpinCandidates(available, input.dayExcluded);
  if (eligible.length === 0) {
    throwNoWheelCandidates(
      "thp",
      "Everyone in the Top THP percentage board was already drawn. Try again tomorrow or pick manually.",
    );
  }
  const winner = eligible[Math.floor(Math.random() * eligible.length)]!;
  return {
    ...winner,
    mechanism: input.mechanism,
    isAutomatic: false,
    wheelCandidates: eligible,
  };
}

async function rollFromStormTop(input: {
  allianceId: string;
  date: string;
  rule: Extract<ConductorRule | VipRule, { kind: "storm_top" }>;
  mechanism: ConductorMechanismType | VipMechanismType;
  excludeMemberId?: string | null;
}): Promise<RollResult> {
  const board = await loadStormCategoryBoard({
    allianceId: input.allianceId,
    event: input.rule.event,
    team: input.rule.team,
    category: input.rule.category,
  });
  const { awayMemberIds } = await loadTimeOffAvailability(
    input.allianceId,
    input.date,
  );
  const { available } = selectStormTopN({
    board,
    topN: input.rule.topN,
    excludeMemberId: input.excludeMemberId,
    awayMemberIds,
  });
  if (available.length === 0) {
    throwNoWheelCandidates(
      "event",
      `No ${input.rule.category} scores for Team ${input.rule.team}. Assign manually and vouch the Top ${input.rule.category} winner.`,
    );
  }
  return { ...available[0]!, mechanism: input.mechanism, isAutomatic: true };
}

export async function rollForConductor(input: {
  allianceId: string;
  date: string;
  track?: TrainTrack;
  /**
   * Spin Again found nobody else in this generation after excluding the
   * current draft. Officer confirmed: skip that last member, reseed, and
   * draw fully at random from the new generation.
   */
  confirmSkipLastAndReseed?: boolean;
}): Promise<RollResult> {
  assertRollAllowed(input.date);

  const seasonKey = await resolveTrainSeasonKey(input.allianceId);
  const record = await getConductorRecord(
    input.allianceId,
    input.date,
    seasonKey,
    undefined,
    input.track,
  );
  if (record?.lockedAt) {
    throw new Error("Conductor is already locked for this day.");
  }

  const dayConfig = await resolveRollDayConfig(
    input.allianceId,
    input.date,
    seasonKey,
    { track: input.track },
  );

  const leadDays = await loadAllianceTrainLeadTimeDays(input.allianceId);
  // Week-role / season-phase branches resolve to a leaf before anything is
  // drawn. The record keeps the painted rule (so repaint comparisons stay
  // stable); the draw, labels, and result use the leaf.
  const branches = await resolveRuleBranchesForDate({
    allianceId: input.allianceId,
    date: input.date,
    track: input.track,
    conductorRule: dayConfig.conductorRule,
    vipRule: dayConfig.vipRule,
  });
  if (branches.conductorBranchUnresolved) {
    throw new Error(
      "Last week's train role isn't marked, so this day's rule can't be resolved — pick the conductor manually.",
    );
  }
  const rule = effectiveConductorRuleForTrainDate({
    trainRule: branches.conductorRule,
  });
  const mechanism = encodeLegacyConductorMechanism(rule) as ConductorMechanismType;
  const topBoard = resolveVsBoardForTrainDate({
    trainRule: branches.conductorRule,
  });

  let result: RollResult;
  /** Pool claim already applied conductor minimums — skip post-roll Ashed DQ. */
  let poolRollEnforcedMinimums = false;
  const applyDaySpinExclusion = usesDaySpinExclusions({ rule });
  const dayExcluded = applyDaySpinExclusion
    ? buildDaySpinExclusionSet({
        storedMemberIds: await listDaySpinExcludedMemberIds(
          input.allianceId,
          input.date,
          undefined,
          input.track,
        ),
        currentDraftMemberId: record?.conductorMemberId,
      })
    : new Set<string>();

  if (topBoard) {
    const scoreDate = vsScoreReferenceDate(input.date, leadDays);
    const top = await fetchVsTopScorersForTrainDateResolved({
      hqAllianceId: input.allianceId,
      trainDate: input.date,
      limit: topBoard.topN,
      leadDays,
    });
    if (top.length === 0) {
      throwNoWheelCandidates("vs", "No VS scores found for the wheel.", {
        scoreDate,
        leadDays,
      });
    }
    const { awayMemberIds } = await loadTimeOffAvailability(input.allianceId, input.date);
    const available = top.filter((candidate) => !awayMemberIds.has(candidate.memberId));
    if (available.length === 0) throwPoolUnavailable();
    if (topBoard.topN === 1) {
      const winner = available[0]!;
      result = {
        ...winner,
        mechanism,
        isAutomatic: true,
      };
    } else {
      const eligible = filterDaySpinCandidates(available, dayExcluded);
      if (eligible.length === 0) {
        throwNoWheelCandidates(
          "vs",
          "Everyone in today's Top VS board was already drawn. Try again tomorrow or pick manually.",
          { spinBlockReason: "day_spin_exhausted" },
        );
      }
      const winner = eligible[Math.floor(Math.random() * eligible.length)]!;
      result = {
        ...winner,
        mechanism,
        isAutomatic: false,
        wheelCandidates: eligible,
      };
    }
  } else if (rule?.kind === "vr_top_n") {
    const vrTopN = rule.topN;
    const reporterCount = await countAllianceVrReporters(input.allianceId);
    if (!isVrTopScopeUnlocked(vrTopN, reporterCount)) {
      throw new Error(
        `Need ${2 * vrTopN} VR reports for Top ${vrTopN} (have ${reporterCount}).`,
      );
    }
    const top = await fetchNativeVrTopScorers(input.allianceId, vrTopN);
    // Fail closed if the board is short of scope N (stale paint / roster churn
    // between unlock count and roll). Do not draw Top N from fewer candidates.
    if (top.length === 0) {
      throwNoWheelCandidates("vr", "No VR standings found for the wheel.");
    }
    if (top.length < vrTopN) {
      throwNoWheelCandidates(
        "vr",
        `Only ${top.length} of ${vrTopN} active-roster VR standings available for Top ${vrTopN}.`,
      );
    }
    const { awayMemberIds } = await loadTimeOffAvailability(input.allianceId, input.date);
    const available = top.filter((candidate) => !awayMemberIds.has(candidate.memberId));
    if (available.length === 0) throwPoolUnavailable();
    const eligible = filterDaySpinCandidates(available, dayExcluded);
    if (eligible.length === 0) {
      throwNoWheelCandidates(
        "vr",
        "Everyone in today's Top VR board was already drawn. Try again tomorrow or pick manually.",
        { spinBlockReason: "day_spin_exhausted" },
      );
    }
    const winner = eligible[Math.floor(Math.random() * eligible.length)]!;
    result = {
      ...winner,
      mechanism,
      isAutomatic: false,
      wheelCandidates: eligible,
    };
  } else if (rule?.kind === "donations_top" || rule?.kind === "donations_top_n") {
    result = await rollConductorFromDonations({
      allianceId: input.allianceId,
      date: input.date,
      rule,
      leadDays,
      mechanism,
      dayExcluded,
    });
  } else if (rule?.kind === "thp_week_gain") {
    result = await rollConductorFromThpWeekGain({
      allianceId: input.allianceId,
      date: input.date,
      mechanism,
    });
  } else if (rule?.kind === "thp_week_pct_gain") {
    result = await rollConductorFromThpPctGain({
      allianceId: input.allianceId,
      date: input.date,
      rule,
      mechanism,
      dayExcluded,
    });
  } else if (rule?.kind === "storm_top") {
    result = await rollFromStormTop({
      allianceId: input.allianceId,
      date: input.date,
      rule,
      mechanism,
    });
  } else if (rule?.kind === "economic_victory") {
    result = await rollEconomicVictoryConductor({
      allianceId: input.allianceId,
      date: input.date,
      mechanism,
      leadDays,
      dayExcluded,
    });
  } else if (
    rule?.kind === "recognition" ||
    rule?.kind === "alliance_star_mvp" ||
    rule?.kind === "storm_award"
  ) {
    throw new Error(manualAwardConductorMessage(rule));
  } else if (rule?.kind === "price_is_freight") {
    result = await rollPriceIsFreightConductor({
      allianceId: input.allianceId,
      date: input.date,
      rule,
      excludedMemberIds: dayExcluded,
      drawPairedVip: conductorRuleDrawsPairedVip({
        conductorRule: rule,
        vipRule: branches.vipRule,
      }),
    });
  } else if (rule?.kind === "rank_pool" || rule?.kind === "event_top_x") {
      if (rule.kind === "event_top_x") {
        throw new TrainRollError(
          "Legacy event rules no longer spin — configure a reviewed event.",
          { code: "EVENT_NOT_SELECTED" },
        );
      }
      if (rule.kind === "rank_pool" && rule.draw === "manual") {
        throw new Error(
          "R3 recognition conductors are awarded by manual pick, not the wheel.",
        );
      }

      const poolType = conductorRulePoolType(rule)!;
      const isSpinAgain = Boolean(
        record?.conductorMemberId && !record.lockedAt,
      );
      // First R4 spin walks sequence. Spin Again (and confirmed last-person
      // reset) draws uniformly among remaining eligible members.
      const useSequence =
        rule.kind === "rank_pool" &&
        rule.pool === "r4_plus" &&
        !isSpinAgain;
      const respectConductorMinimums =
        await resolvePoolRespectsConductorMinimums({
          allianceId: input.allianceId,
          poolType,
          rule,
        });
      // One Ashed + rank pass shared by seed check and claim (not under lock).
      const unselectedForEligibility = await listUnselectedPoolEntries(
        input.allianceId,
        poolType,
      );
      let claimEligibility = await resolveDepletingPoolClaimEligibility({
        allianceId: input.allianceId,
        poolType,
        date: input.date,
        respectConductorMinimums,
        memberIds: unselectedForEligibility.map((row) => row.memberId),
      });
      const hadViableBeforeSeed =
        applyDepletingPoolClaimEligibility(
          unselectedForEligibility,
          claimEligibility,
        ).length > 0;
      await ensureConductorPoolSeeded({
        hqAllianceId: input.allianceId,
        poolType,
        date: input.date,
        useSequence,
        rule,
        respectConductorMinimums,
        claimEligibility,
      });
      // Reseed/new generation changes the unselected set — refresh filters.
      if (!hadViableBeforeSeed) {
        const refreshedUnselected = await listUnselectedPoolEntries(
          input.allianceId,
          poolType,
        );
        claimEligibility = await resolveDepletingPoolClaimEligibility({
          allianceId: input.allianceId,
          poolType,
          date: input.date,
          respectConductorMinimums,
          memberIds: refreshedUnselected.map((row) => row.memberId),
        });
      }

      let spinAgainDayExcluded: ReadonlySet<string> | undefined =
        applyDaySpinExclusion ? dayExcluded : undefined;

      if (isSpinAgain && applyDaySpinExclusion) {
        const { awayMemberIds } = await loadTimeOffAvailability(
          input.allianceId,
          input.date,
        );
        const eligibleUnselected = applyDepletingPoolClaimEligibility(
          await listUnselectedPoolEntries(input.allianceId, poolType),
          claimEligibility,
        );
        const availableUnselected = eligibleUnselected.filter(
          (row) => !awayMemberIds.has(row.memberId),
        );
        const remaining = filterDaySpinCandidates(
          availableUnselected,
          dayExcluded,
        );
        // Last-remaining is "nobody left except people already drawn today"
        // (or a fully selected generation). All-away leftovers stay
        // POOL_UNAVAILABLE — do not offer skip+reseed for that.
        const lastRemaining =
          remaining.length === 0 &&
          (availableUnselected.length > 0 || eligibleUnselected.length === 0);
        if (lastRemaining) {
          if (!input.confirmSkipLastAndReseed) {
            throw new TrainRollError(
              "Only the current draft remains in this rotation. Confirm to skip them and start a new rotation.",
              {
                code: "POOL_EXHAUSTED",
                poolType,
                spinBlockReason: "spin_again_last_remaining",
              },
            );
          }
          const lastMemberId = record!.conductorMemberId!;
          await skipPoolMembers({
            allianceId: input.allianceId,
            poolType,
            memberIds: [lastMemberId],
            selectedForDate: input.date,
            track: input.track ?? DEFAULT_TRAIN_TRACK,
          });
          await reseedPool({
            allianceId: input.allianceId,
            poolType,
            date: input.date,
            useSequence: false,
            rule,
            respectConductorMinimums,
          });
          const refreshedUnselected = await listUnselectedPoolEntries(
            input.allianceId,
            poolType,
          );
          claimEligibility = await resolveDepletingPoolClaimEligibility({
            allianceId: input.allianceId,
            poolType,
            date: input.date,
            respectConductorMinimums,
            memberIds: refreshedUnselected.map((row) => row.memberId),
          });
          // Confirmed reset: fully random from the new generation.
          spinAgainDayExcluded = undefined;
        }
      }

      const useWeightedPick = false;
      // Do not release the prior depleting selection before claiming the next
      // winner. A failed re-roll (empty pool / qualification miss) must leave
      // the draft conductor's pool slot consumed.
      result = await rollFromPool(
        input.allianceId,
        poolType,
        input.date,
        useSequence,
        mechanism,
        useWeightedPick,
        respectConductorMinimums,
        spinAgainDayExcluded,
        claimEligibility,
      );
      poolRollEnforcedMinimums = respectConductorMinimums;
  } else {
    throw new Error("This day has no conductor rule to spin — pick manually.");
  }

  const gateApplies =
    !poolRollEnforcedMinimums &&
    (await resolveConductorQualificationGateApplies({
      allianceId: input.allianceId,
      poolType: result.poolType ?? conductorRulePoolType(rule) ?? null,
      rule,
    }));

  const gated = gateApplies
    ? await applyConductorQualificationGate({
        allianceId: input.allianceId,
        date: input.date,
        result,
        rule,
        leadDays,
        track: input.track,
      })
    : { ...result, draftPersisted: true };

  if (gated.draftPersisted) {
    await persistConductorRoll({
      allianceId: input.allianceId,
      date: input.date,
      seasonKey,
      result: gated,
      mechanism,
      dayConfigId: dayConfig.dayConfigId,
      vipRule: dayConfig.vipRule,
      conductorRule: dayConfig.conductorRule,
      pairedVip: gated.pairedVip,
      track: input.track,
    });
  } else {
    await recheckAutomaticDutyAvailability({ ...input, result: gated });
  }

  // Record drawn winners for non-deterministic spins even when qualification
  // rejects the draft — a re-spin means that member is unavailable today.
  if (applyDaySpinExclusion) {
    await recordDaySpinExclusion({
      allianceId: input.allianceId,
      date: input.date,
      memberId: gated.memberId,
      memberName: gated.memberName,
      track: input.track,
    });
    if (gated.draftPersisted && gated.pairedVip) {
      await recordDaySpinExclusion({
        allianceId: input.allianceId,
        date: input.date,
        memberId: gated.pairedVip.memberId,
        memberName: gated.pairedVip.memberName,
        track: input.track,
      });
    }
  }

  if (!gated.draftPersisted) {
    const { pairedVip: _unusedPairedVip, ...withoutVip } = gated;
    return { ...withoutVip, rule };
  }

  const poolRefreshed = gated.poolType
    ? await refreshExhaustedPoolIfNeeded({
        allianceId: input.allianceId,
        poolType: gated.poolType,
        date: input.date,
        rule,
      })
    : null;
  const persisted = poolRefreshed ? { ...gated, poolRefreshed } : gated;

  if (
    shouldReleasePriorPoolSelection({
      previousMemberId: record?.conductorMemberId,
      nextMemberId: gated.memberId,
    })
  ) {
    await releasePoolSelectionForDate(
      input.allianceId,
      input.date,
      record!.conductorMemberId!,
      undefined,
      input.track ?? DEFAULT_TRAIN_TRACK,
    );
  }

  return { ...persisted, rule };
}

type VipDonationPick = {
  winner: RollCandidate;
  automatic: boolean;
  wheelCandidates?: RollCandidate[];
};

/**
 * VIP from the donation board.
 *
 * - `donations_second`: the board's #2 donor (score day), automatic. If the
 *   conductor holds that spot there is no honest #2 — officers pick manually.
 * - `donations_top_n`: Top N over the rule's window with the conductor left
 *   out (so Top 1 is the best non-conductor); Top 1 is automatic, otherwise a
 *   raffle among those not on time off.
 */
async function pickVipFromDonations(input: {
  allianceId: string;
  date: string;
  rule: Extract<VipRule, { kind: "donations_second" | "donations_top_n" }>;
  leadDays: number;
  conductorMemberId: string;
}): Promise<VipDonationPick> {
  const window =
    input.rule.kind === "donations_top_n" ? input.rule.window : "score_day";
  const { board } = await loadDonationBoardForTrainDate({
    allianceId: input.allianceId,
    trainDate: input.date,
    window,
    leadDays: input.leadDays,
  });
  const { awayMemberIds } = await loadTimeOffAvailability(
    input.allianceId,
    input.date,
  );

  if (input.rule.kind === "donations_second") {
    const second = donationCandidateAtRank(board, 2);
    if (!second || second.memberId === input.conductorMemberId) {
      throwNoWheelCandidates(
        "donation",
        second
          ? "The second-ranked donor is already today's conductor — pick the VIP manually."
          : "Fewer than two donors on the donation board — pick the VIP manually.",
      );
    }
    if (awayMemberIds.has(second.memberId)) throwPoolUnavailable();
    return { winner: second, automatic: true };
  }

  const { available } = selectDonationTopN({
    board,
    topN: input.rule.topN,
    excludeMemberId: input.conductorMemberId,
    awayMemberIds,
  });
  if (available.length === 0) throwPoolUnavailable();
  if (input.rule.topN === 1) {
    return { winner: available[0]!, automatic: true };
  }
  return {
    winner: available[Math.floor(Math.random() * available.length)]!,
    automatic: false,
    wheelCandidates: available,
  };
}

/** Write a rolled VIP onto the draft (or the locked train) and shape the result. */
async function persistRolledVip(input: {
  allianceId: string;
  date: string;
  seasonKey: string;
  track?: TrainTrack;
  locked: boolean;
  pick: VipDonationPick;
  mechanism: VipMechanismType;
  /** Painted rule snapshotted onto the record (may be a branch). */
  storedVipRule: VipRule | null;
  /** Leaf rule the draw ran under. */
  effectiveVipRule: VipRule;
  dayConfigId: string | null;
}): Promise<RollResult> {
  const { winner, automatic, wheelCandidates } = input.pick;
  const rankEvent = await getMemberRankAsOf(
    input.allianceId,
    winner.memberId,
    input.date,
  );
  const vipWrite = {
    allianceId: input.allianceId,
    date: input.date,
    seasonKey: input.seasonKey,
    vipMemberId: winner.memberId,
    vipMemberName: winner.memberName,
    vipRankEventId: rankEvent?.id ?? null,
    vipMechanism: input.mechanism,
    vipRule: input.storedVipRule,
    dayConfigId: input.dayConfigId,
    track: input.track,
  };
  if (input.locked) {
    await assignVipOnLockedConductor(vipWrite);
  } else {
    await upsertConductorDraft(vipWrite);
  }
  return {
    ...winner,
    mechanism: input.mechanism,
    isAutomatic: automatic,
    ...(automatic || !wheelCandidates ? {} : { wheelCandidates }),
    draftPersisted: true,
    rule: input.effectiveVipRule,
  };
}

export async function rollForVip(input: {
  allianceId: string;
  date: string;
  track?: TrainTrack;
}): Promise<RollResult> {
  assertRollAllowed(input.date);

  const seasonKey = await resolveTrainSeasonKey(input.allianceId);
  const record = await getConductorRecord(
    input.allianceId,
    input.date,
    seasonKey,
    undefined,
    input.track,
  );
  if (!record?.conductorMemberId) {
    throw new Error("Select a conductor before assigning VIP.");
  }

  const dayConfig = await resolveRollDayConfig(
    input.allianceId,
    input.date,
    seasonKey,
    { track: input.track },
  );

  // Season-phase branches resolve to a leaf (or `null` = the conductor's
  // pick) before anything is drawn; the record keeps the painted rule.
  const { vipRule } = await resolveRuleBranchesForDate({
    allianceId: input.allianceId,
    date: input.date,
    track: input.track,
    conductorRule: null,
    vipRule: dayConfig.vipRule,
  });
  if (!vipRule || vipRule.kind === "none") {
    throw new Error("VIP is chosen by the conductor today, not by wheel.");
  }
  const mechanism = encodeLegacyVipMechanism(vipRule) as VipMechanismType;

  let result: RollResult;

  switch (vipRule.kind) {
    case "donations_second":
    case "donations_top_n": {
      const leadDays = await loadAllianceTrainLeadTimeDays(input.allianceId);
      const winner = await pickVipFromDonations({
        allianceId: input.allianceId,
        date: input.date,
        rule: vipRule,
        leadDays,
        conductorMemberId: record.conductorMemberId,
      });
      return persistRolledVip({
        allianceId: input.allianceId,
        date: input.date,
        seasonKey,
        track: input.track,
        locked: Boolean(record.lockedAt),
        pick: winner,
        mechanism,
        storedVipRule: dayConfig.vipRule,
        effectiveVipRule: vipRule,
        dayConfigId: dayConfig.dayConfigId,
      });
    }
    case "recognition":
    case "storm_award": {
      throw new Error(
        vipRule.kind === "recognition"
          ? "Recognition VIPs are awarded by manual pick, not the wheel."
          : `Storm award VIPs are an officer vouch that this member won Top ${vipRule.role === "capture" ? "capture points" : "MVP"} from Team ${vipRule.team}.`,
      );
    }
    case "thp_week_pct_gain":
    case "storm_top": {
      const pick =
        vipRule.kind === "thp_week_pct_gain"
          ? await (async () => {
              const { board } = await loadThpWeekPctGainBoardForTrainDate({
                allianceId: input.allianceId,
                trainDate: input.date,
              });
              const { awayMemberIds } = await loadTimeOffAvailability(
                input.allianceId,
                input.date,
              );
              const { available } = selectThpPctTopN({
                board,
                topN: vipRule.topN,
                excludeMemberId: record.conductorMemberId,
                awayMemberIds,
              });
              if (available.length === 0) {
                throwNoWheelCandidates(
                  "thp",
                  "No THP percentage gain besides the conductor. Pick the VIP manually.",
                );
              }
              if (vipRule.topN === 1) {
                return {
                  winner: available[0]!,
                  automatic: true,
                };
              }
              return {
                winner: available[Math.floor(Math.random() * available.length)]!,
                automatic: false,
                wheelCandidates: available,
              };
            })()
          : {
              winner: (
                await rollFromStormTop({
                  allianceId: input.allianceId,
                  date: input.date,
                  rule: vipRule,
                  mechanism,
                  excludeMemberId: record.conductorMemberId,
                })
              ),
              automatic: true as const,
            };
      const stormPick =
        vipRule.kind === "storm_top"
          ? {
              winner: pick.winner,
              automatic: true,
            }
          : pick;
      return persistRolledVip({
        allianceId: input.allianceId,
        date: input.date,
        seasonKey,
        track: input.track,
        locked: Boolean(record.lockedAt),
        pick: stormPick,
        mechanism,
        storedVipRule: dayConfig.vipRule,
        effectiveVipRule: vipRule,
        dayConfigId: dayConfig.dayConfigId,
      });
    }
    case "vs_top_n":
    case "vs_min_score": {
      const leadDays = await loadAllianceTrainLeadTimeDays(input.allianceId);
      const scoreDate = vsScoreReferenceDate(input.date, leadDays);
      const board = await fetchVsTopScorersForTrainDateResolved({
        hqAllianceId: input.allianceId,
        trainDate: input.date,
        limit: VIP_VS_BOARD_LIMIT,
        leadDays,
      });
      const { awayMemberIds } = await loadTimeOffAvailability(
        input.allianceId,
        input.date,
      );
      const { scoped, available } = selectVipVsCandidates({
        board,
        rule: vipRule,
        conductorMemberId: record.conductorMemberId,
        awayMemberIds,
      });
      if (scoped.length === 0) {
        throwNoWheelCandidates(
          "vs",
          vipRule.kind === "vs_min_score"
            ? "No one besides the conductor scored above the VS threshold."
            : "No VS scores found for the VIP wheel.",
          { scoreDate, leadDays },
        );
      }
      if (available.length === 0) throwPoolUnavailable();
      const automatic = vipRule.kind === "vs_top_n" && vipRule.topN === 1;
      const winner = automatic
        ? available[0]!
        : available[Math.floor(Math.random() * available.length)]!;
      result = {
        ...winner,
        mechanism,
        isAutomatic: automatic,
        ...(automatic ? {} : { wheelCandidates: available }),
      };
      const rankEvent = await getMemberRankAsOf(
        input.allianceId,
        winner.memberId,
        input.date,
      );
      const vipWrite = {
        allianceId: input.allianceId,
        date: input.date,
        seasonKey,
        vipMemberId: winner.memberId,
        vipMemberName: winner.memberName,
        vipRankEventId: rankEvent?.id ?? null,
        vipMechanism: mechanism,
        vipRule: dayConfig.vipRule,
        dayConfigId: dayConfig.dayConfigId,
        track: input.track,
      };
      if (record.lockedAt) {
        await assignVipOnLockedConductor(vipWrite);
      } else {
        await upsertConductorDraft(vipWrite);
      }
      result.draftPersisted = true;
      return { ...result, rule: vipRule };
    }
    case "event_top_x": {
      throw new TrainRollError(
        "Legacy event rules no longer spin — configure a reviewed event.",
        { code: "EVENT_NOT_SELECTED" },
      );
    }
    default:
      throw new Error(`VIP mechanism "${mechanism}" is not rollable yet.`);
  }

  await recheckAutomaticDutyAvailability({ ...input, result });
  const rolledPoolType = result.poolType;
  const poolRefreshed =
    rolledPoolType != null
      ? await refreshExhaustedPoolIfNeeded({
          allianceId: input.allianceId,
          poolType: rolledPoolType as PoolType,
          date: input.date,
          eventTopN: 10,
        })
      : null;
  const out: RollResult = { ...result, rule: vipRule };
  if (poolRefreshed) out.poolRefreshed = poolRefreshed as PoolRefreshedInfo;
  return out;
}

export async function reseedPool(input: {
  allianceId: string;
  poolType: PoolType;
  date: string;
  useSequence?: boolean;
  eventTopN?: number;
  rule?: ConductorRule | null;
  respectConductorMinimums?: boolean;
}): Promise<{ generation: number; count: number }> {
  const respectConductorMinimums =
    input.respectConductorMinimums ??
    (await resolvePoolRespectsConductorMinimums({
      allianceId: input.allianceId,
      poolType: input.poolType,
      rule: input.rule,
    }));
  const candidates = await buildPoolCandidates({
    hqAllianceId: input.allianceId,
    poolType: input.poolType,
    date: input.date,
    eventTopN: input.eventTopN,
    rule: input.rule,
    respectConductorMinimums,
  });
  if (candidates.length === 0) {
    throwPoolEmpty(input.poolType);
  }
  return startNewPoolGeneration(input.allianceId, input.poolType, candidates);
}

/** After the last pool pick, start the next generation so future rolls keep working. */
export async function refreshExhaustedPoolIfNeeded(
  input: Parameters<typeof reseedPool>[0],
): Promise<PoolRefreshedInfo | null> {
  const summary = await getPoolSummary(input.allianceId, input.poolType);
  if (!summary.exhausted) return null;
  try {
    const refreshed = await reseedPool(input);
    return {
      poolType: input.poolType,
      generation: refreshed.generation,
      memberCount: refreshed.count,
    };
  } catch {
    return null;
  }
}

export async function refreshExhaustedPoolsForDay(input: {
  allianceId: string;
  date: string;
  seasonKey: string;
}): Promise<PoolRefreshedInfo[]> {
  const dayConfig = await resolveRollDayConfig(
    input.allianceId,
    input.date,
    input.seasonKey,
  );
  const refreshed: PoolRefreshedInfo[] = [];
  const base = {
    allianceId: input.allianceId,
    date: input.date,
  };

  const conductorPool = conductorRulePoolType(dayConfig.conductorRule);
  // Legacy event pools are display-only — never auto-reseed them.
  if (conductorPool && conductorPool !== "event_top_x") {
    const next = await refreshExhaustedPoolIfNeeded({
      ...base,
      poolType: conductorPool,
      rule: dayConfig.conductorRule,
    });
    if (next) refreshed.push(next);
  }

  const vipPool = vipRulePoolType(dayConfig.vipRule);
  // Legacy event pools are display-only — never auto-reseed them.
  if (vipPool && vipPool !== "event_top_x") {
    const next = await refreshExhaustedPoolIfNeeded({
      ...base,
      poolType: vipPool,
      eventTopN: 10,
    });
    if (next) refreshed.push(next);
  }

  return refreshed;
}

export type ConductorHistoryImportRowInput = {
  date: string;
  memberId: string;
  memberName: string;
};

export type ConductorHistoryImportRowResult = {
  date: string;
  status: "imported" | "skipped" | "conflict" | "error";
  message?: string;
};

/**
 * Backfill past locked conductors from a reviewed import.
 * Does not announce to Discord and does not mutate depleting pools — import
 * has no reliable historical mechanism (VS Push vs Economy Week, etc.).
 */
export async function importConductorHistory(input: {
  allianceId: string;
  rows: ConductorHistoryImportRowInput[];
  lockedByHqUserId?: string | null;
}): Promise<{
  imported: number;
  skipped: number;
  conflicts: number;
  results: ConductorHistoryImportRowResult[];
}> {
  const today = getServerCalendarDate();
  const seasonKey = await resolveTrainSeasonKey(input.allianceId);
  const { loadAllianceGameRoster } = await import("@/lib/members/game-roster");
  const roster = await loadAllianceGameRoster({ allianceId: input.allianceId });
  const rosterById = new Map(roster.map((member) => [member.id, member]));

  const results: ConductorHistoryImportRowResult[] = [];
  let imported = 0;
  let skipped = 0;
  let conflicts = 0;

  // Newest→oldest paste is fine; process oldest→newest so train spawn order is stable.
  const sorted = [...input.rows].sort((a, b) => a.date.localeCompare(b.date));

  for (const row of sorted) {
    const date = row.date.trim();
    const memberId = row.memberId.trim();
    const memberName = row.memberName.trim();

    if (!date || !memberId || !memberName) {
      results.push({
        date,
        status: "error",
        message: "date, memberId, and memberName are required.",
      });
      continue;
    }

    if (date >= today) {
      results.push({
        date,
        status: "error",
        message: "Import is limited to past days.",
      });
      continue;
    }

    if (!rosterById.has(memberId)) {
      results.push({
        date,
        status: "error",
        message: "Member is not on the alliance roster.",
      });
      continue;
    }

    try {
      const existing = await getConductorRecord(
        input.allianceId,
        date,
        seasonKey,
      );

      if (existing?.lockedAt) {
        if (existing.conductorMemberId === memberId) {
          skipped += 1;
          results.push({ date, status: "skipped" });
          continue;
        }
        conflicts += 1;
        results.push({
          date,
          status: "conflict",
          message: existing.conductorMemberName
            ? `Locked to ${existing.conductorMemberName}.`
            : "Locked to a different conductor.",
        });
        continue;
      }

      const rankEvent = await getMemberRankAsOf(
        input.allianceId,
        memberId,
        date,
      );
      const draft = existing?.conductorMemberId === memberId ? existing : await upsertConductorDraft({
        allianceId: input.allianceId,
        date,
        seasonKey,
        conductorMemberId: memberId,
        conductorMemberName: memberName,
        conductorRankEventId: rankEvent?.id ?? null,
      });
      await lockConductorRecord(
        draft.id,
        input.allianceId,
        input.lockedByHqUserId,
      );
      imported += 1;
      results.push({ date, status: "imported" });
    } catch (error) {
      results.push({
        date,
        status: "error",
        message: error instanceof Error ? error.message : "Import failed.",
      });
    }
  }

  return { imported, skipped, conflicts, results };
}

export async function listConductorSnapshotsForDateRange(input: {
  allianceId: string;
  rangeStart: string;
  rangeEnd: string;
}): Promise<
  Array<{
    date: string;
    conductorMemberId: string | null;
    conductorMemberName: string | null;
    lockedAt: string | null;
  }>
> {
  const seasonKey = await resolveTrainSeasonKey(input.allianceId);
  const rows = await listConductorRecordsInRange(
    input.allianceId,
    input.rangeStart,
    input.rangeEnd,
    seasonKey,
  );
  return rows.map((row) => ({
    date: row.date,
    conductorMemberId: row.conductorMemberId,
    conductorMemberName: row.conductorMemberName,
    lockedAt: row.lockedAt?.toISOString() ?? null,
  }));
}

export async function lockConductorsForDates(input: {
  allianceId: string;
  dates: string[];
  lockedByHqUserId?: string | null;
  track?: TrainTrack;
}): Promise<{
  records: Awaited<ReturnType<typeof lockConductorRecord>>[];
  poolsRefreshed: PoolRefreshedInfo[];
}> {
  const seasonKey = await resolveTrainSeasonKey(input.allianceId);
  const uniqueDates = [...new Set(input.dates)].sort();
  const pendingRecordIds: string[] = [];
  const poolsRefreshed: PoolRefreshedInfo[] = [];

  for (const date of uniqueDates) {
    const record = await getConductorRecord(input.allianceId, date, seasonKey, undefined, input.track);
    if (!record) {
      throw new Error(`Roll a conductor for ${date} before locking.`);
    }
    if (record.lockedAt) {
      continue;
    }
    if (!record.conductorMemberId || !record.conductorMemberName) {
      throw new Error(`Select a conductor for ${date} before locking.`);
    }

    const leadTime = await loadAllianceTrainLeadTimeSettings(
      input.allianceId,
      false,
    );
    if (
      conductorLockBlockedByPendingConfirmation(
        leadTime.trainConductorConfirmationEnabled,
        record.conductorNominationStatus,
      )
    ) {
      throw new Error(
        `Confirm the nominated conductor for ${date} before locking.`,
      );
    }

    pendingRecordIds.push(record.id);
  }
  const { lockConductorsWithBoarding } = await import("./boarding.server");
  const records = await lockConductorsWithBoarding(pendingRecordIds, input.allianceId, input.lockedByHqUserId);
  for (const locked of records) {
    const date = locked.date;
    await syncDepletingPoolSelectionForConductorDay({
      allianceId: input.allianceId,
      date,
      seasonKey,
      memberId: locked.conductorMemberId,
    });
    const refreshed = await refreshExhaustedPoolsForDay({
      allianceId: input.allianceId,
      date,
      seasonKey,
    });
    poolsRefreshed.push(...refreshed);
  }

  return { records, poolsRefreshed };
}

/**
 * Stamp (or refresh) depleting-pool selection for a day's conductor when the
 * day uses a depleting mechanism. No-op for TPIF with-replacement / non-pool days.
 */
export async function syncDepletingPoolSelectionForConductorDay(input: {
  allianceId: string;
  date: string;
  seasonKey: string;
  memberId: string | null | undefined;
}): Promise<void> {
  if (!input.memberId) return;
  const dayConfig = await resolveRollDayConfig(
    input.allianceId,
    input.date,
    input.seasonKey,
  );
  if (conductorRuleUsesPriceIsFreightRoll(dayConfig.conductorRule)) return;
  const poolType = conductorRulePoolType(dayConfig.conductorRule);
  if (!poolType) return;
  await markPoolMemberSelectedForDate(
    input.allianceId,
    poolType,
    input.memberId,
    input.date,
  );
}

export { swapConductorDrafts as swapConductors } from "./swap-coverage.server";

export { getServerCalendarDate };
export { getWeekStartMonday } from "@/lib/trains/game-time";
