import "server-only";

import { writeTrainsOfficerAudit } from "@/lib/bff/officer-action-audit.server";
import { getEffectiveSeasonForAlliance } from "@/lib/game-season/sync";
import { withConductorPoolClaimLock } from "@/lib/trains/conductor-pool-claim-lock.server";
import { resolveRollDayConfig } from "@/lib/trains/day-config-resolve.server";
import {
  ManualPickEligibilityError,
  depletingManualPickErrorMessage,
  evaluateDepletingManualPick,
  officerConfirmedManualPickOverride,
  rankIneligibleManualPickMessage,
  shouldReleasePriorPoolSelection,
} from "@/lib/trains/depleting-manual-pick.shared";
import {
  getCurrentPoolGeneration,
  listPoolEntriesInGeneration,
  movePoolSelectionForDate,
  releasePoolSelectionForDate,
  resolvePoolGenerationForDate,
} from "@/lib/trains/pool";
import {
  getMemberRankAsOf,
  memberIdsEligibleForPoolType,
} from "@/lib/trains/rank-history";
import type { PoolType } from "@/lib/trains/types";
import { normalizeTrainRecognitionNote } from "@/lib/trains/recognition-commendation.shared";
import {
  getConductorRecord,
  upsertConductorDraft,
  upsertTrainRecognitionCommendation,
} from "@/lib/trains/repository";
import { resolveRuleBranchesForDate } from "@/lib/trains/rules/resolve-context.server";
import { ensureConductorPoolSeeded } from "@/lib/trains/service";
import { conductorRulePoolType } from "@/lib/trains/rules/derive.shared";
import {
  encodeLegacyConductorMechanism,
  encodeLegacyVipMechanism,
} from "@/lib/trains/rules/encode.shared";

/**
 * Shared path for HQ web manual pick and Discord `/set-conductor`.
 * Depleting lottery/sequence days must consume (and gate) pool slots the same
 * way — Discord previously drafted without marking the pool, so the wheel could
 * re-draw the same conductor in the same generation.
 */
export async function applyManualConductorDraft(input: {
  allianceId: string;
  date: string;
  memberId: string;
  memberName: string;
  /** Officer confirmed assigning a member outside this day's eligibility. */
  allowEligibilityOverride?: boolean;
  /** @deprecated alias of allowEligibilityOverride */
  allowSameGenerationReuse?: boolean;
  /**
   * Optional officer note stored on the Recognition commendation when the
   * day's rule is Recognition. Ignored for every other rule.
   */
  recognitionNote?: string | null;
  hqUserId?: string | null;
  sessionId?: string | null;
  track?: import("@/lib/trains/track.shared").TrainTrack;
}): Promise<typeof import("@/lib/db/schema").trainConductorRecords.$inferSelect> {
  const seasonKey = (await getEffectiveSeasonForAlliance(input.allianceId))
    .seasonKey;
  const existing = await getConductorRecord(
    input.allianceId,
    input.date,
    seasonKey,
    undefined,
    input.track,
  );
  if (existing?.lockedAt) {
    throw new Error("Conductor is already locked for this day.");
  }

  const dayConfig = await resolveRollDayConfig(
    input.allianceId,
    input.date,
    seasonKey,
    { track: input.track },
  );
  // Week-role / season-phase branches resolve to the leaf that governs pool
  // handling and the legacy mechanism. An unresolved branch (unmarked previous
  // week) leaves `rule` null: a manual pick is exactly what that day wants.
  const { conductorRule: rule } = await resolveRuleBranchesForDate({
    allianceId: input.allianceId,
    date: input.date,
    track: input.track,
    conductorRule: dayConfig.conductorRule,
    vipRule: null,
  });
  const mechanism = encodeLegacyConductorMechanism(rule);

  // Price Is Freight draws with replacement, so a manual pick there must not
  // consume a depleting slot.
  const depletingPool = Boolean(conductorRulePoolType(rule));

  const rankEvent = await getMemberRankAsOf(
    input.allianceId,
    input.memberId,
    input.date,
  );

  const poolType: PoolType | null = depletingPool
    ? conductorRulePoolType(rule)
    : null;
  const overrideConfirmed = officerConfirmedManualPickOverride(input);

  // Depleting R3/R4+ pools and Recognition (R3 award) share the same rank band.
  const rankGatePool: "r3" | "r4_plus" | null =
    poolType === "r3" || poolType === "r4_plus"
      ? poolType
      : rule?.kind === "recognition"
        ? "r3"
        : null;
  if (rankGatePool) {
    const eligible = await memberIdsEligibleForPoolType(
      input.allianceId,
      rankGatePool,
      input.date,
      [input.memberId],
    );
    if (!eligible.has(input.memberId) && !overrideConfirmed) {
      throw new ManualPickEligibilityError(
        "rank_ineligible",
        rankIneligibleManualPickMessage(rankGatePool),
      );
    }
  }
  const priorConductorMemberId = existing?.conductorMemberId ?? null;
  const replacingSameMember = priorConductorMemberId === input.memberId;
  let claimPool = false;
  let transferredPoolStamp = false;
  let poolClaimGeneration: number | undefined;
  if (poolType) {
    if (!replacingSameMember) {
      await ensureConductorPoolSeeded({
        hqAllianceId: input.allianceId,
        poolType,
        date: input.date,
        useSequence: rule?.kind === "rank_pool" && rule.pool === "r4_plus",
        rule,
        respectConductorMinimums: false,
      });
      await withConductorPoolClaimLock(
        { allianceId: input.allianceId, poolType },
        async () => {
          const dateGeneration = await resolvePoolGenerationForDate(
            input.allianceId,
            poolType,
            input.date,
          );
          const currentGeneration = await getCurrentPoolGeneration(
            input.allianceId,
            poolType,
          );
          const [dateUnselected, datePool] = await Promise.all([
            listPoolEntriesInGeneration(
              input.allianceId,
              poolType,
              dateGeneration,
              { unselectedOnly: true },
            ),
            listPoolEntriesInGeneration(
              input.allianceId,
              poolType,
              dateGeneration,
            ),
          ]);
          const liveUnselected =
            dateGeneration === currentGeneration
              ? dateUnselected
              : await listPoolEntriesInGeneration(
                  input.allianceId,
                  poolType,
                  currentGeneration,
                  { unselectedOnly: true },
                );
          const gate = evaluateDepletingManualPick({
            memberId: input.memberId,
            unselectedMemberIds: dateUnselected.map((row) => row.memberId),
            poolMemberIds: datePool.map((row) => row.memberId),
          });
          const hasLiveSlot = liveUnselected.some(
            (row) => row.memberId === input.memberId,
          );
          if (hasLiveSlot) {
            // Real assignment consumes the wheel even on a past date /
            // confirm-anyway. Stale "already awarded" in an older
            // generation is not a live spend.
            claimPool = true;
            poolClaimGeneration = currentGeneration;
          } else if (gate.ok) {
            claimPool = true;
            poolClaimGeneration = dateGeneration;
          } else if (
            overrideConfirmed &&
            gate.reason === "already_awarded"
          ) {
            // Already spent this generation on another date: move the stamp
            // so one generation turn cannot cover two conductor days.
            const livePool =
              dateGeneration === currentGeneration
                ? datePool
                : await listPoolEntriesInGeneration(
                    input.allianceId,
                    poolType,
                    currentGeneration,
                  );
            const stamped =
              livePool.find(
                (row) =>
                  row.memberId === input.memberId &&
                  row.selectedForDate != null &&
                  row.selectedForDate !== input.date,
              ) ??
              datePool.find(
                (row) =>
                  row.memberId === input.memberId &&
                  row.selectedForDate != null &&
                  row.selectedForDate !== input.date,
              );
            if (stamped?.selectedForDate) {
              await movePoolSelectionForDate(
                input.allianceId,
                input.memberId,
                stamped.selectedForDate,
                input.date,
                input.track,
              );
              transferredPoolStamp = true;
            }
          } else if (overrideConfirmed) {
            // Not in this generation: draft without inserting them onto the wheel.
          } else {
            throw new ManualPickEligibilityError(
              gate.reason,
              depletingManualPickErrorMessage(gate.reason),
            );
          }
        },
      );
    }
  }

  const eligibilityOverridden =
    overrideConfirmed &&
    !replacingSameMember &&
    !claimPool &&
    !transferredPoolStamp;
  const overrideAt = eligibilityOverridden ? new Date() : null;
  const overrideBy = eligibilityOverridden
    ? (input.hqUserId?.trim() || null)
    : null;

  const record = await upsertConductorDraft({
    poolClaim: claimPool && poolType ? poolType : undefined,
    poolClaimGeneration,
    allianceId: input.allianceId,
    date: input.date,
    seasonKey,
    conductorMemberId: input.memberId,
    conductorMemberName: input.memberName,
    conductorRankEventId: rankEvent?.id ?? null,
    conductorMechanism: mechanism,
    vipMechanism: encodeLegacyVipMechanism(dayConfig.vipRule) ?? null,
    // Snapshot today's painted rule so GET /schedule does not treat a
    // successful pick as a ghost leftover from the previous paint.
    conductorRule: dayConfig.conductorRule,
    vipRule: dayConfig.vipRule,
    dayConfigId: dayConfig.dayConfigId,
    conductorEligibilityOverridden: eligibilityOverridden ? 1 : 0,
    conductorEligibilityOverriddenAt: overrideAt,
    conductorEligibilityOverriddenByHqUserId: overrideBy,
    track: input.track,
  });

  const awardedRecognition = rule?.kind === "recognition";
  if (awardedRecognition) {
    await upsertTrainRecognitionCommendation({
      allianceId: input.allianceId,
      recordId: record.id,
      ashedMemberId: input.memberId,
      memberName: input.memberName,
      recordedDate: input.date,
      // A new conductor must not inherit the previous person's note.
      notes:
        normalizeTrainRecognitionNote(input.recognitionNote) ??
        (replacingSameMember ? undefined : null),
    });
  }

  if (eligibilityOverridden) {
    await writeTrainsOfficerAudit({
      sessionId: input.sessionId,
      allianceId: input.allianceId,
      hqUserId: overrideBy,
      action: "trains.conductor_eligibility_override",
      severity: "override",
      resourceType: "train_conductor_record",
      resourceId: record.id,
      resourceName: input.memberName,
      metadata: {
        date: input.date,
        memberId: input.memberId,
        previousMemberId: priorConductorMemberId,
        previousMemberName: existing?.conductorMemberName ?? null,
        overwritten: Boolean(
          priorConductorMemberId && priorConductorMemberId !== input.memberId,
        ),
        source: "manual",
        ...(awardedRecognition ? { recognition: true } : {}),
      },
    });
  } else {
    await writeTrainsOfficerAudit({
      sessionId: input.sessionId,
      allianceId: input.allianceId,
      hqUserId: input.hqUserId,
      action: "trains.conductor_pick",
      severity:
        priorConductorMemberId && priorConductorMemberId !== input.memberId
          ? "update"
          : "routine",
      resourceType: "train_conductor_record",
      resourceId: record.id,
      resourceName: input.memberName,
      metadata: {
        date: input.date,
        memberId: input.memberId,
        previousMemberId: priorConductorMemberId,
        previousMemberName: existing?.conductorMemberName ?? null,
        overwritten: Boolean(
          priorConductorMemberId && priorConductorMemberId !== input.memberId,
        ),
        source: "manual",
        ...(awardedRecognition ? { recognition: true } : {}),
      },
    });
  }

  if (
    poolType &&
    shouldReleasePriorPoolSelection({
      previousMemberId: priorConductorMemberId,
      nextMemberId: input.memberId,
    })
  ) {
    await releasePoolSelectionForDate(
      input.allianceId,
      input.date,
      priorConductorMemberId!,
    );
  }

  return record;
}
