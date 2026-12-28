import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { getDb, schema } from "@/lib/db";
import { TrainRollError } from "@/lib/trains/roll-errors.server";
import { lockAllianceAvailability, type AvailabilityTransaction } from "@/lib/time-off/availability.server";
import { assertDutyCoverage, CoverageConflictError, findCoverageConflicts, recordAppliedTrainCoverage, trainCoverageDuties } from "@/lib/time-off/coverage.server";
import { resolveConductorLastConductedDate } from "@/lib/trains/conductor-stats.shared";
import { getServerCalendarDate } from "@/lib/trains/game-time";
import { releasePoolSelectionForDate } from "@/lib/trains/pool";
import type {
  ConductorRule,
  VipRule,
} from "@/lib/trains/rules/catalog.shared";
import {
  encodeLegacyConductorMechanism,
  encodeLegacyVipMechanism,
} from "@/lib/trains/rules/encode.shared";
import {
  TRAIN_RECOGNITION_COMMENDATION_TYPE,
  trainRecognitionCommendationId,
} from "@/lib/trains/recognition-commendation.shared";
import {
  weekRoleForPresetKey,
  type TrainWeekRole,
} from "@/lib/trains/rules/resolve.shared";
import { scheduleWeekStart } from "@/lib/trains/train-week-calendar.shared";
import {
  DEFAULT_TRAIN_TRACK,
  type TrainTrack,
} from "@/lib/trains/track.shared";
import type { DayConfigInput } from "@/lib/trains/types";

const TRAIN_CAR_COUNT = 5;
const SLOTS_PER_CAR = 6;

export type TrainsDb = ReturnType<typeof getDb> | AvailabilityTransaction;

/**
 * Week role a template stamps on its week: `push` for competition / VS push
 * presets, `economy` for save / economy presets, `null` for everything else
 * (custom, alliance-authored copies, no template).
 */
async function weekRoleForTemplateId(
  db: TrainsDb,
  templateId: string | null,
): Promise<TrainWeekRole | null> {
  if (!templateId) return null;
  const [row] = await db
    .select({ presetKey: schema.trainRuleTemplates.presetKey })
    .from(schema.trainRuleTemplates)
    .where(eq(schema.trainRuleTemplates.id, templateId))
    .limit(1);
  return weekRoleForPresetKey(row?.presetKey);
}

export async function withTrainScheduleWriteLock<T>(
  allianceId: string,
  db: AvailabilityTransaction | undefined,
  fn: (tx: AvailabilityTransaction) => Promise<T>,
): Promise<T> {
  if (db) return fn(db);
  return getDb().transaction(async (tx) => {
    await lockAllianceAvailability(tx, allianceId);
    return fn(tx);
  });
}

export function isAvailabilityTransaction(
  db: TrainsDb,
): db is AvailabilityTransaction {
  return typeof (db as AvailabilityTransaction).rollback === "function";
}

/**
 * Week schedule rows are keyed by the **Monday** calendar week.
 *
 * `trainWeekStartDow` is a display preference, so callers pass whatever week
 * start they render with and the key is normalized here. Changing the
 * preference must never repoint an alliance at a different schedule row.
 */
export async function getWeekSchedule(
  allianceId: string,
  weekStart: string,
  seasonKey?: string | null,
  options?: { db?: TrainsDb; updateSeason?: boolean; track?: TrainTrack },
): Promise<(typeof schema.trainWeekSchedules.$inferSelect) | null> {
  const db = options?.db ?? getDb();
  const track = options?.track ?? DEFAULT_TRAIN_TRACK;
  const [row] = await db
    .select()
    .from(schema.trainWeekSchedules)
    .where(
      and(
        eq(schema.trainWeekSchedules.allianceId, allianceId),
        eq(
          schema.trainWeekSchedules.weekStart,
          scheduleWeekStart(weekStart),
        ),
        eq(schema.trainWeekSchedules.track, track),
      ),
    )
    .limit(1);

  if (!row) return null;

  if (
    options?.updateSeason !== false &&
    seasonKey &&
    row.seasonKey &&
    row.seasonKey !== seasonKey
  ) {
    await db
      .update(schema.trainWeekSchedules)
      .set({ seasonKey, updatedAt: new Date() })
      .where(eq(schema.trainWeekSchedules.id, row.id));
    return { ...row, seasonKey };
  }

  return row;
}

/** Deletes day configs in `[weekStart, weekEnd]` and the week schedule row. */
export async function deleteWeekScheduleAndDayConfigs(
  allianceId: string,
  weekStart: string,
  weekEnd: string,
  db?: AvailabilityTransaction,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<{ deletedSchedule: boolean; deletedDayConfigs: number }> {
  return withTrainScheduleWriteLock(allianceId, db, async (tx) => {
  const deletedDayConfigs = await tx
    .delete(schema.trainDayConfigs)
    .where(
      and(
        eq(schema.trainDayConfigs.allianceId, allianceId),
        eq(schema.trainDayConfigs.track, track),
        gte(schema.trainDayConfigs.date, weekStart),
        lte(schema.trainDayConfigs.date, weekEnd),
      ),
    )
    .returning({ id: schema.trainDayConfigs.id });

  const deletedSchedules = await tx
    .delete(schema.trainWeekSchedules)
    .where(
      and(
        eq(schema.trainWeekSchedules.allianceId, allianceId),
        eq(
          schema.trainWeekSchedules.weekStart,
          scheduleWeekStart(weekStart),
        ),
        eq(schema.trainWeekSchedules.track, track),
      ),
    )
    .returning({ id: schema.trainWeekSchedules.id });

  return {
    deletedSchedule: deletedSchedules.length > 0,
    deletedDayConfigs: deletedDayConfigs.length,
  };
  });
}

export async function upsertWeekSchedule(input: {
  allianceId: string;
  weekStart: string;
  /** Week template row applied to this week; null when painted ad hoc. */
  templateId: string | null;
  seasonKey?: string | null;
  notes?: string | null;
  isPivot?: boolean;
  /**
   * Week role for next week's `week_role_branch` rules. Omit to stamp it from
   * the applied preset (`weekRoleForPresetKey`) when the template changes and
   * keep the stored value otherwise; pass `null` to clear it.
   */
  weekRole?: TrainWeekRole | null;
  track?: TrainTrack;
  db?: AvailabilityTransaction;
}): Promise<(typeof schema.trainWeekSchedules.$inferSelect)> {
  return withTrainScheduleWriteLock(input.allianceId, input.db, async (tx) => {
  const track = input.track ?? DEFAULT_TRAIN_TRACK;
  const existing = await getWeekSchedule(
    input.allianceId,
    input.weekStart,
    input.seasonKey,
    { db: tx, track },
  );

  // A changed (or first) template re-stamps the role from its preset key; an
  // unchanged template keeps whatever is stored, including a manual value.
  const templateChanged = !existing || existing.templateId !== input.templateId;
  const weekRole: TrainWeekRole | null | undefined =
    input.weekRole !== undefined
      ? input.weekRole
      : templateChanged
        ? await weekRoleForTemplateId(tx, input.templateId)
        : undefined;

  if (existing) {
    await tx
      .update(schema.trainWeekSchedules)
      .set({
        templateId: input.templateId,
        notes: input.notes ?? null,
        isPivot: input.isPivot ? 1 : 0,
        ...(weekRole !== undefined ? { weekRole } : {}),
        ...(input.seasonKey ? { seasonKey: input.seasonKey } : {}),
        updatedAt: new Date(),
      })
      .where(eq(schema.trainWeekSchedules.id, existing.id));
    return {
      ...existing,
      templateId: input.templateId,
      ...(weekRole !== undefined ? { weekRole } : {}),
    };
  }

  const id = nanoid();
  await tx.insert(schema.trainWeekSchedules).values({
    id,
    allianceId: input.allianceId,
    weekStart: scheduleWeekStart(input.weekStart),
    track,
    seasonKey: input.seasonKey ?? null,
    templateId: input.templateId,
    notes: input.notes ?? null,
    isPivot: input.isPivot ? 1 : 0,
    weekRole: weekRole ?? null,
  });

  const [row] = await tx
    .select()
    .from(schema.trainWeekSchedules)
    .where(eq(schema.trainWeekSchedules.id, id))
    .limit(1);
  return row!;
  });
}

export async function replaceDayConfigs(
  allianceId: string,
  weekScheduleId: string,
  configs: DayConfigInput[],
  db?: AvailabilityTransaction,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<void> {
  return withTrainScheduleWriteLock(allianceId, db, async (tx) => {
  for (const config of configs) {
    await tx
      .insert(schema.trainDayConfigs)
      .values({
        id: nanoid(),
        weekScheduleId,
        allianceId,
        date: config.date,
        track,
        conductorRule: config.conductorRule,
        vipRule: config.vipRule,
        sourceTemplateId: config.sourceTemplateId ?? null,
      })
      .onConflictDoUpdate({
        target: [
          schema.trainDayConfigs.allianceId,
          schema.trainDayConfigs.date,
          schema.trainDayConfigs.track,
        ],
        set: {
          weekScheduleId,
          conductorRule: config.conductorRule,
          vipRule: config.vipRule,
          sourceTemplateId: config.sourceTemplateId ?? null,
          isOverride: 0,
        },
      });
  }
  });
}

export async function getDayConfig(
  allianceId: string,
  date: string,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<(typeof schema.trainDayConfigs.$inferSelect) | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.trainDayConfigs)
    .where(
      and(
        eq(schema.trainDayConfigs.allianceId, allianceId),
        eq(schema.trainDayConfigs.date, date),
        eq(schema.trainDayConfigs.track, track),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function listDayConfigsForWeek(
  allianceId: string,
  weekStart: string,
  weekEnd: string,
  db: TrainsDb = getDb(),
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<Array<(typeof schema.trainDayConfigs.$inferSelect)>> {
  return listDayConfigsInRange(allianceId, weekStart, weekEnd, db, track);
}

export async function listDayConfigsInRange(
  allianceId: string,
  rangeStart: string,
  rangeEnd: string,
  db: TrainsDb = getDb(),
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<Array<(typeof schema.trainDayConfigs.$inferSelect)>> {
  return db
    .select()
    .from(schema.trainDayConfigs)
    .where(
      and(
        eq(schema.trainDayConfigs.allianceId, allianceId),
        eq(schema.trainDayConfigs.track, track),
        gte(schema.trainDayConfigs.date, rangeStart),
        lte(schema.trainDayConfigs.date, rangeEnd),
      ),
    )
    .orderBy(schema.trainDayConfigs.date);
}

export async function upsertDayConfigOverride(
  allianceId: string,
  weekScheduleId: string,
  config: DayConfigInput,
  isOverride: boolean,
  db?: AvailabilityTransaction,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<void> {
  return withTrainScheduleWriteLock(allianceId, db, async (tx) => {
  await tx
    .insert(schema.trainDayConfigs)
    .values({
      id: nanoid(),
      weekScheduleId,
      allianceId,
      date: config.date,
      track,
      conductorRule: config.conductorRule,
      vipRule: config.vipRule,
      sourceTemplateId: config.sourceTemplateId ?? null,
      isOverride: isOverride ? 1 : 0,
    })
    .onConflictDoUpdate({
      target: [
        schema.trainDayConfigs.allianceId,
        schema.trainDayConfigs.date,
        schema.trainDayConfigs.track,
      ],
      set: {
        weekScheduleId,
        conductorRule: config.conductorRule,
        vipRule: config.vipRule,
        sourceTemplateId: config.sourceTemplateId ?? null,
        isOverride: isOverride ? 1 : 0,
      },
    });
  });
}

export async function getConductorRecord(
  allianceId: string,
  date: string,
  seasonKey?: string | null,
  db: TrainsDb = getDb(),
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<(typeof schema.trainConductorRecords.$inferSelect) | null> {
  // One row per alliance+date+track; seasonKey is metadata, not a lookup filter.
  void seasonKey;
  const [row] = await db
    .select()
    .from(schema.trainConductorRecords)
    .where(
      and(
        eq(schema.trainConductorRecords.allianceId, allianceId),
        eq(schema.trainConductorRecords.date, date),
        eq(schema.trainConductorRecords.track, track),
      ),
    )
    .limit(1);

  if (!row) return null;
  return row;
}

export async function listConductorRecordsForWeek(
  allianceId: string,
  weekStart: string,
  weekEnd: string,
  seasonKey?: string | null,
  db: TrainsDb = getDb(),
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<Array<(typeof schema.trainConductorRecords.$inferSelect)>> {
  return listConductorRecordsInRange(
    allianceId,
    weekStart,
    weekEnd,
    seasonKey,
    db,
    track,
  );
}

export async function listConductorRecordsInRange(
  allianceId: string,
  rangeStart: string,
  rangeEnd: string,
  seasonKey?: string | null,
  db: TrainsDb = getDb(),
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<Array<(typeof schema.trainConductorRecords.$inferSelect)>> {
  const rows = await db
    .select()
    .from(schema.trainConductorRecords)
    .where(
      and(
        eq(schema.trainConductorRecords.allianceId, allianceId),
        eq(schema.trainConductorRecords.track, track),
        gte(schema.trainConductorRecords.date, rangeStart),
        lte(schema.trainConductorRecords.date, rangeEnd),
      ),
    )
    .orderBy(schema.trainConductorRecords.date);

  if (!seasonKey) return rows;
  return rows.filter((row) => !row.seasonKey || row.seasonKey === seasonKey);
}

export type LockedConductorHistoryQuery = {
  allianceId: string;
  /**
   * Inclusive upper bound — typically server today. Excludes future-locked rows.
   * Season is intentionally omitted: locked conductor history is a permanent
   * alliance audit trail across seasons. Current-season VR belongs only to
   * Top VR / VR-board selection rules.
   */
  maxDate: string;
  dateFrom?: string;
  dateTo?: string;
  /** Matches conductor or VIP on the locked day. */
  memberId?: string;
  allianceRank?: number;
  offset?: number;
  limit?: number;
};

function lockedConductorHistoryWhere(
  input: LockedConductorHistoryQuery,
) {
  const conditions = [
    eq(schema.trainConductorRecords.allianceId, input.allianceId),
    isNotNull(schema.trainConductorRecords.lockedAt),
    lte(schema.trainConductorRecords.date, input.maxDate),
  ];

  if (input.dateFrom) {
    conditions.push(gte(schema.trainConductorRecords.date, input.dateFrom));
  }
  if (input.dateTo) {
    conditions.push(lte(schema.trainConductorRecords.date, input.dateTo));
  }
  if (input.memberId) {
    conditions.push(
      or(
        eq(schema.trainConductorRecords.conductorMemberId, input.memberId),
        eq(schema.trainConductorRecords.giftedToMemberId, input.memberId),
        eq(schema.trainConductorRecords.vipMemberId, input.memberId),
      )!,
    );
  }
  if (input.allianceRank != null) {
    conditions.push(
      sql`(
        EXISTS (
          SELECT 1 FROM ${schema.memberAllianceRankEvents} re
          WHERE re.id = ${schema.trainConductorRecords.conductorRankEventId}
            AND re.alliance_rank = ${input.allianceRank}
        )
        OR EXISTS (
          SELECT 1 FROM ${schema.allianceMembers} am
          WHERE am.alliance_id = ${input.allianceId}
            AND am.ashed_member_id = ${schema.trainConductorRecords.conductorMemberId}
            AND am.alliance_rank = ${input.allianceRank}
        )
      )`,
    );
  }

  return and(...conditions);
}

export async function listLockedConductorHistory(
  input: LockedConductorHistoryQuery,
): Promise<{
  rows: Array<(typeof schema.trainConductorRecords.$inferSelect)>;
  total: number;
}> {
  const db = getDb();
  const where = lockedConductorHistoryWhere(input);
  const offset = Math.max(0, input.offset ?? 0);
  const limit = Math.max(1, input.limit ?? 30);

  const [totalRow] = await db
    .select({ total: count() })
    .from(schema.trainConductorRecords)
    .where(where);

  const rows = await db
    .select()
    .from(schema.trainConductorRecords)
    .where(where)
    .orderBy(desc(schema.trainConductorRecords.date))
    .offset(offset)
    .limit(limit);

  return { rows, total: Number(totalRow?.total ?? 0) };
}

export async function upsertConductorDraft(input: {
  allianceId: string;
  date: string;
  seasonKey?: string | null;
  conductorMemberId?: string | null;
  conductorMemberName?: string | null;
  conductorRankEventId?: string | null;
  vipMemberId?: string | null;
  vipMemberName?: string | null;
  vipRankEventId?: string | null;
  conductorNumberedRank?: number | null;
  conductorNumberedPoolSize?: number | null;
  vipNumberedRank?: number | null;
  vipNumberedPoolSize?: number | null;
  conductorMechanism?: string | null;
  vipMechanism?: string | null;
  conductorRule?: ConductorRule | null;
  vipRule?: VipRule | null;
  dayConfigId?: string | null;
  guardianIsVip?: number | null;
  substituteForMemberId?: string | null;
  substituteForMemberName?: string | null;
  poolClaim?: string;
  poolClaimGeneration?: number;
  automaticDuty?: boolean;
  conductorEligibilityOverridden?: number;
  conductorEligibilityOverriddenAt?: Date | null;
  conductorEligibilityOverriddenByHqUserId?: string | null;
  conductorEventDrawId?: string | null;
  vipEventDrawId?: string | null;
  track?: TrainTrack;
  /** Caller-owned transaction; when set the caller holds the schedule lock. */
  tx?: AvailabilityTransaction;
}): Promise<(typeof schema.trainConductorRecords.$inferSelect)> {
  const track = input.track ?? DEFAULT_TRAIN_TRACK;
  const run = async (db: AvailabilityTransaction) => {
  if (!input.tx) await lockAllianceAvailability(db, input.allianceId);
  const [snapshot] = await db.select({ row: schema.trainConductorRecords, version: sql<string>`${schema.trainConductorRecords}.xmin::text` })
    .from(schema.trainConductorRecords).where(and(eq(schema.trainConductorRecords.allianceId, input.allianceId), eq(schema.trainConductorRecords.date, input.date), eq(schema.trainConductorRecords.track, track))).for("update");
  const existing = snapshot?.row;
  if (input.automaticDuty && existing) {
    const conflicts = await findCoverageConflicts(db, input.allianceId, trainCoverageDuties(existing, snapshot!.version));
    if (conflicts.length) throw new CoverageConflictError(conflicts);
  }
  await assertDutyCoverage(db, input.allianceId, (["conductor", "vip"] as const).flatMap((dutyRole) => {
    const memberId = dutyRole === "conductor" ? input.conductorMemberId : input.vipMemberId;
    const memberName = dutyRole === "conductor" ? input.conductorMemberName : input.vipMemberName;
    return memberId ? [{ assignmentId: existing?.id ?? `train:${input.date}`, assignmentVersion: snapshot?.version ?? "unassigned", dutyDate: input.date, dutyRole, memberId, memberName: memberName ?? "", lockedAt: existing?.lockedAt?.toISOString() ?? null }] : [];
  }));

  if (existing?.lockedAt) {
    throw new Error("Conductor is already locked for this day.");
  }
  if (input.poolClaim && input.conductorMemberId) {
    const generation =
      input.poolClaimGeneration ??
      (await (
        await import("@/lib/trains/pool")
      ).resolvePoolGenerationForDate(
        input.allianceId,
        input.poolClaim as import("@/lib/trains/types").PoolType,
        input.date,
      ));
    const [claimed] = await db.update(schema.conductorPoolEntries).set({ selectedAt: new Date(), selectedForDate: input.date, selectedForTrack: track })
      .where(and(eq(schema.conductorPoolEntries.allianceId, input.allianceId), eq(schema.conductorPoolEntries.poolType, input.poolClaim), eq(schema.conductorPoolEntries.memberId, input.conductorMemberId), isNull(schema.conductorPoolEntries.selectedAt),
        eq(schema.conductorPoolEntries.generation, generation))).returning({ id: schema.conductorPoolEntries.id });
    if (!claimed) throw new Error("This member was already selected from the current pool generation.");
  }

  if (existing) {
    const nextConductorMemberId =
      input.conductorMemberId ?? existing.conductorMemberId;
    const replacingConductor = Boolean(
      existing.conductorMemberId &&
        nextConductorMemberId &&
        existing.conductorMemberId !== nextConductorMemberId,
    );
    const nextVipMemberId =
      input.vipMemberId !== undefined
        ? input.vipMemberId
        : existing.vipMemberId;
    const assigningVip = Boolean(nextVipMemberId);
    const updated = await db
      .update(schema.trainConductorRecords)
      .set({
        seasonKey: input.seasonKey ?? existing.seasonKey,
        conductorMemberId: nextConductorMemberId,
        conductorMemberName:
          input.conductorMemberName ?? existing.conductorMemberName,
        conductorRankEventId:
          input.conductorRankEventId ?? existing.conductorRankEventId,
        vipMemberId: nextVipMemberId,
        vipMemberName: input.vipMemberName ?? existing.vipMemberName,
        vipRankEventId: input.vipRankEventId ?? existing.vipRankEventId,
        conductorNumberedRank:
          input.conductorNumberedRank !== undefined
            ? input.conductorNumberedRank
            : input.conductorMemberId
              ? null
              : existing.conductorNumberedRank,
        conductorNumberedPoolSize:
          input.conductorNumberedPoolSize !== undefined
            ? input.conductorNumberedPoolSize
            : input.conductorMemberId
              ? null
              : existing.conductorNumberedPoolSize,
        vipNumberedRank:
          input.vipNumberedRank !== undefined
            ? input.vipNumberedRank
            : input.vipMemberId
              ? null
              : existing.vipNumberedRank,
        vipNumberedPoolSize:
          input.vipNumberedPoolSize !== undefined
            ? input.vipNumberedPoolSize
            : input.vipMemberId
              ? null
              : existing.vipNumberedPoolSize,
        ...(assigningVip ? { noVip: 0 } : {}),
        conductorMechanism:
          input.conductorMechanism ?? existing.conductorMechanism,
        vipMechanism: input.vipMechanism ?? existing.vipMechanism,
        conductorRule:
          input.conductorRule !== undefined
            ? input.conductorRule
            : existing.conductorRule,
        vipRule:
          input.vipRule !== undefined ? input.vipRule : existing.vipRule,
        dayConfigId: input.dayConfigId ?? existing.dayConfigId,
        guardianIsVip:
          input.guardianIsVip != null
            ? input.guardianIsVip
            : existing.guardianIsVip,
        substituteForMemberId:
          input.substituteForMemberId !== undefined
            ? input.substituteForMemberId
            : existing.substituteForMemberId,
        substituteForMemberName:
          input.substituteForMemberName !== undefined
            ? input.substituteForMemberName
            : existing.substituteForMemberName,
        ...(replacingConductor
          ? {
              giftedToMemberId: null,
              giftedToMemberName: null,
              giftedAt: null,
              giftedByHqUserId: null,
              giftedVia: null,
            }
          : {}),
        conductorEligibilityOverridden:
          input.conductorEligibilityOverridden ??
          existing.conductorEligibilityOverridden,
        conductorEligibilityOverriddenAt:
          input.conductorEligibilityOverriddenAt !== undefined
            ? input.conductorEligibilityOverriddenAt
            : existing.conductorEligibilityOverriddenAt,
        conductorEligibilityOverriddenByHqUserId:
          input.conductorEligibilityOverriddenByHqUserId !== undefined
            ? input.conductorEligibilityOverriddenByHqUserId
            : existing.conductorEligibilityOverriddenByHqUserId,
        conductorEventDrawId:
          input.conductorEventDrawId !== undefined
            ? input.conductorEventDrawId
            : existing.conductorEventDrawId,
        vipEventDrawId:
          input.vipEventDrawId !== undefined
            ? input.vipEventDrawId
            : existing.vipEventDrawId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.trainConductorRecords.id, existing.id),
          isNull(schema.trainConductorRecords.lockedAt),
        ),
      )
      .returning({ id: schema.trainConductorRecords.id });

    if (updated.length === 0) {
      throw new Error("Conductor is already locked for this day.");
    }

    // Concurrent depleting-pool rolls claim under a separate advisory lock,
    // then persist here under the alliance availability lock. The losing
    // spin's claim would otherwise stay selectedForDate with no conductor
    // seat — permanently removing that member from the generation. Release
    // the displaced member from the FOR UPDATE snapshot in this same tx.
    const displacedMemberId = existing.conductorMemberId;
    if (
      displacedMemberId &&
      nextConductorMemberId &&
      displacedMemberId !== nextConductorMemberId
    ) {
      await releasePoolSelectionForDate(
        input.allianceId,
        input.date,
        displacedMemberId,
        db,
        track,
      );
    }

    const [row] = await db
      .select()
      .from(schema.trainConductorRecords)
      .where(eq(schema.trainConductorRecords.id, existing.id))
      .limit(1);
    if (assigningVip) {
      await expungeTrainNoVipViolation(db, existing.id);
    }
    await recordAppliedTrainCoverage(db, input.allianceId, existing.id);
    return row!;
  }

  const id = nanoid();
  await db.insert(schema.trainConductorRecords).values({
    id,
    allianceId: input.allianceId,
    date: input.date,
    track,
    seasonKey: input.seasonKey ?? null,
    conductorMemberId: input.conductorMemberId ?? null,
    conductorMemberName: input.conductorMemberName ?? null,
    conductorRankEventId: input.conductorRankEventId ?? null,
    vipMemberId: input.vipMemberId ?? null,
    vipMemberName: input.vipMemberName ?? null,
    vipRankEventId: input.vipRankEventId ?? null,
    conductorNumberedRank: input.conductorNumberedRank ?? null,
    conductorNumberedPoolSize: input.conductorNumberedPoolSize ?? null,
    vipNumberedRank: input.vipNumberedRank ?? null,
    vipNumberedPoolSize: input.vipNumberedPoolSize ?? null,
    conductorMechanism: input.conductorMechanism ?? null,
    vipMechanism: input.vipMechanism ?? null,
    conductorRule: input.conductorRule ?? null,
    vipRule: input.vipRule ?? null,
    dayConfigId: input.dayConfigId ?? null,
    guardianIsVip: input.guardianIsVip ?? 0,
    substituteForMemberId: input.substituteForMemberId ?? null,
    substituteForMemberName: input.substituteForMemberName ?? null,
    conductorEligibilityOverridden: input.conductorEligibilityOverridden ?? 0,
    conductorEligibilityOverriddenAt:
      input.conductorEligibilityOverriddenAt ?? null,
    conductorEligibilityOverriddenByHqUserId:
      input.conductorEligibilityOverriddenByHqUserId ?? null,
    conductorEventDrawId: input.conductorEventDrawId ?? null,
    vipEventDrawId: input.vipEventDrawId ?? null,
  });

  const [row] = await db
    .select()
    .from(schema.trainConductorRecords)
    .where(eq(schema.trainConductorRecords.id, id))
    .limit(1);
  await recordAppliedTrainCoverage(db, input.allianceId, id);
  return row!;
  };
  return input.tx ? run(input.tx) : getDb().transaction(run);
}

export async function clearConductorAssignment(
  allianceId: string,
  date: string,
  seasonKey?: string | null,
  options?: { releasePool?: boolean; db?: AvailabilityTransaction; track?: TrainTrack },
): Promise<(typeof schema.trainConductorRecords.$inferSelect) | null> {
  const track = options?.track ?? DEFAULT_TRAIN_TRACK;
  return withTrainScheduleWriteLock(allianceId, options?.db, async (db) => {
  const existing = await getConductorRecord(allianceId, date, seasonKey, db, track);
  if (!existing) return null;
  if (existing.lockedAt) {
    throw new Error("Conductor is already locked for this day.");
  }

  const releasePool = options?.releasePool !== false;
  const memberIdToRelease =
    releasePool && existing.conductorMemberId
      ? existing.conductorMemberId
      : null;

  // CAS: refuse the clear if a concurrent lock won the race.
  const vipRule = (existing.vipRule ?? null) as VipRule | null;
  const cleared = await db
    .update(schema.trainConductorRecords)
    .set({
      conductorMemberId: null,
      conductorMemberName: null,
      conductorRankEventId: null,
      substituteForMemberId: null,
      substituteForMemberName: null,
      giftedToMemberId: null,
      giftedToMemberName: null,
      giftedAt: null,
      giftedByHqUserId: null,
      giftedVia: null,
      conductorEligibilityOverridden: 0,
      conductorEligibilityOverriddenAt: null,
      conductorEligibilityOverriddenByHqUserId: null,
      vipMemberId: null,
      vipMemberName: null,
      vipRankEventId: null,
      conductorNumberedRank: null,
      conductorNumberedPoolSize: null,
      vipNumberedRank: null,
      vipNumberedPoolSize: null,
      guardianIsVip: 0,
      noVip: 0,
      vipMechanism: encodeLegacyVipMechanism(vipRule),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.trainConductorRecords.id, existing.id),
        isNull(schema.trainConductorRecords.lockedAt),
      ),
    )
    .returning();

  if (cleared.length === 0) {
    throw new Error("Conductor is already locked for this day.");
  }

  await expungeTrainNoVipViolation(db, existing.id);
  await removeTrainRecognitionCommendation(db, existing.id);

  if (memberIdToRelease) {
    await releasePoolSelectionForDate(allianceId, date, memberIdToRelease, db, track);
  }

  return cleared[0] ?? null;
  });
}

/**
 * Re-stamp the rule a kept conductor now runs under after a repaint.
 * Also refreshes the legacy mechanism columns, which stay as history.
 */
export async function restampConductorRules(input: {
  allianceId: string;
  date: string;
  seasonKey?: string | null;
  conductorRule: ConductorRule | null;
  vipRule: VipRule | null;
  dayConfigId?: string | null;
  track?: TrainTrack;
  db?: AvailabilityTransaction;
}): Promise<(typeof schema.trainConductorRecords.$inferSelect) | null> {
  const track = input.track ?? DEFAULT_TRAIN_TRACK;
  return withTrainScheduleWriteLock(input.allianceId, input.db, async (db) => {
  const existing = await getConductorRecord(
    input.allianceId,
    input.date,
    input.seasonKey,
    db,
    track,
  );
  if (!existing) return null;
  await db
    .update(schema.trainConductorRecords)
    .set({
      conductorRule: input.conductorRule,
      vipRule: input.vipRule,
      conductorMechanism: encodeLegacyConductorMechanism(input.conductorRule),
      vipMechanism: encodeLegacyVipMechanism(input.vipRule),
      dayConfigId:
        input.dayConfigId !== undefined
          ? input.dayConfigId
          : existing.dayConfigId,
      updatedAt: new Date(),
    })
    .where(eq(schema.trainConductorRecords.id, existing.id));

  const [row] = await db
    .select()
    .from(schema.trainConductorRecords)
    .where(eq(schema.trainConductorRecords.id, existing.id))
    .limit(1);
  return row ?? null;
  });
}

/**
 * Assign or replace VIP on a locked conductor day. Unlocked pending VIP
 * uses `upsertConductorDraft` instead; this path boards VIP after lock/spawn.
 */
export async function assignVipOnLockedConductor(input: {
  allianceId: string;
  date: string;
  seasonKey?: string | null;
  vipMemberId: string;
  vipMemberName: string;
  vipRankEventId?: string | null;
  vipMechanism?: string | null;
  vipRule?: VipRule | null;
  dayConfigId?: string | null;
  guardianIsVip?: number | null;
  automaticDuty?: boolean;
  vipEventDrawId?: string | null;
  track?: TrainTrack;
  /** Caller-owned transaction; when set the caller holds the schedule lock. */
  tx?: AvailabilityTransaction;
}): Promise<(typeof schema.trainConductorRecords.$inferSelect)> {
  const track = input.track ?? DEFAULT_TRAIN_TRACK;
  const run = async (db: AvailabilityTransaction) => {
  if (!input.tx) await lockAllianceAvailability(db, input.allianceId);
  const [snapshot] = await db.select({ row: schema.trainConductorRecords, version: sql<string>`${schema.trainConductorRecords}.xmin::text` })
    .from(schema.trainConductorRecords).where(and(eq(schema.trainConductorRecords.allianceId, input.allianceId), eq(schema.trainConductorRecords.date, input.date), eq(schema.trainConductorRecords.track, track))).for("update");
  const existing = snapshot?.row;
  if (!existing?.lockedAt) {
    throw new Error("Lock the conductor before assigning VIP.");
  }
  if (!existing.conductorMemberId) {
    throw new Error("No conductor set for this day.");
  }
  if (input.automaticDuty) {
    const conflicts = await findCoverageConflicts(db, input.allianceId, trainCoverageDuties(existing, snapshot!.version).filter((duty) => duty.dutyRole === "vip"));
    if (conflicts.length) throw new CoverageConflictError(conflicts);
  }
  await assertDutyCoverage(db, input.allianceId, trainCoverageDuties({ ...existing, vipMemberId: input.vipMemberId, vipMemberName: input.vipMemberName }, snapshot!.version).filter((duty) => duty.dutyRole === "vip"));

  const updated = await db
    .update(schema.trainConductorRecords)
    .set({
      vipMemberId: input.vipMemberId,
      vipMemberName: input.vipMemberName,
      vipNumberedRank: null,
      vipNumberedPoolSize: null,
      noVip: 0,
      vipRankEventId: input.vipRankEventId ?? null,
      vipMechanism: input.vipMechanism ?? existing.vipMechanism,
      vipRule: input.vipRule !== undefined ? input.vipRule : existing.vipRule,
      dayConfigId: input.dayConfigId ?? existing.dayConfigId,
      guardianIsVip:
        input.guardianIsVip != null
          ? input.guardianIsVip
          : existing.guardianIsVip,
      vipEventDrawId:
        input.vipEventDrawId !== undefined
          ? input.vipEventDrawId
          : existing.vipEventDrawId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.trainConductorRecords.id, existing.id),
        isNotNull(schema.trainConductorRecords.lockedAt),
      ),
    )
    .returning();

  if (updated.length === 0) {
    throw new Error("Lock the conductor before assigning VIP.");
  }

  await expungeTrainNoVipViolation(db, existing.id);
  await recordAppliedTrainCoverage(db, input.allianceId, existing.id);
  return updated[0]!;
  };
  return input.tx ? run(input.tx) : getDb().transaction(run);
}

/** Stable member-violation id for "this train departed with no VIP". */
export function trainNoVipViolationId(recordId: string): string {
  return `train-no-vip:${recordId}`;
}

async function expungeTrainNoVipViolation(
  db: AvailabilityTransaction,
  recordId: string,
): Promise<void> {
  await db
    .update(schema.memberViolations)
    .set({ expungedAt: new Date(), updatedAt: new Date() })
    .where(eq(schema.memberViolations.id, trainNoVipViolationId(recordId)));
}

/**
 * Record (or move) the commendation for a Recognition conductor. One row per
 * conductor record, so re-picking the day updates it in place. `notes`:
 * `undefined` keeps the stored note, `null` clears it.
 */
export async function upsertTrainRecognitionCommendation(input: {
  allianceId: string;
  recordId: string;
  ashedMemberId: string;
  memberName: string;
  recordedDate: string;
  notes?: string | null;
  db?: TrainsDb;
}): Promise<void> {
  const db = input.db ?? getDb();
  const memberName = input.memberName.trim() || input.ashedMemberId;
  await db
    .insert(schema.memberCommendations)
    .values({
      id: trainRecognitionCommendationId(input.recordId),
      allianceId: input.allianceId,
      ashedMemberId: input.ashedMemberId,
      memberName,
      commendationType: TRAIN_RECOGNITION_COMMENDATION_TYPE,
      notes: input.notes ?? null,
      recordedDate: input.recordedDate,
    })
    .onConflictDoUpdate({
      target: schema.memberCommendations.id,
      set: {
        ashedMemberId: input.ashedMemberId,
        memberName,
        recordedDate: input.recordedDate,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        updatedAt: new Date(),
      },
    });
}

/**
 * Drop the Recognition commendation tied to a conductor record. Commendations
 * have no expunge state, and this row only exists because of the assignment, so
 * clearing the conductor removes it.
 */
export async function removeTrainRecognitionCommendation(
  db: TrainsDb,
  recordId: string,
): Promise<void> {
  await db
    .delete(schema.memberCommendations)
    .where(
      eq(
        schema.memberCommendations.id,
        trainRecognitionCommendationId(recordId),
      ),
    );
}

/**
 * Record that this train has no VIP. Clears any assigned VIP member and
 * files a violation against the conductor (a wasted VIP seat).
 */
export async function markConductorNoVip(input: {
  allianceId: string;
  date: string;
  seasonKey?: string | null;
  track?: TrainTrack;
}): Promise<(typeof schema.trainConductorRecords.$inferSelect)> {
  return getDb().transaction(async (db) => {
    await lockAllianceAvailability(db, input.allianceId);
    const existing = await getConductorRecord(
      input.allianceId,
      input.date,
      input.seasonKey,
      db,
      input.track,
    );
    if (!existing?.conductorMemberId) {
      throw new Error("No conductor set for this day.");
    }

    const [updated] = await db
      .update(schema.trainConductorRecords)
      .set({
        vipMemberId: null,
        vipMemberName: null,
        vipRankEventId: null,
        vipNumberedRank: null,
        vipNumberedPoolSize: null,
        guardianIsVip: 0,
        noVip: 1,
        updatedAt: new Date(),
      })
      .where(eq(schema.trainConductorRecords.id, existing.id))
      .returning();

    if (!updated) {
      throw new Error("No conductor set for this day.");
    }

    const violationId = trainNoVipViolationId(existing.id);
    await db
      .insert(schema.memberViolations)
      .values({
        id: violationId,
        allianceId: input.allianceId,
        ashedMemberId: existing.conductorMemberId,
        memberName: existing.conductorMemberName?.trim() || existing.conductorMemberId,
        violationType: "train_no_vip",
        notes: null,
        recordedDate: input.date,
        expungedAt: null,
      })
      .onConflictDoUpdate({
        target: schema.memberViolations.id,
        set: {
          ashedMemberId: existing.conductorMemberId,
          memberName:
            existing.conductorMemberName?.trim() || existing.conductorMemberId,
          recordedDate: input.date,
          expungedAt: null,
          updatedAt: new Date(),
        },
      });

    await recordAppliedTrainCoverage(db, input.allianceId, existing.id);
    return updated;
  });
}

export async function clearVipAssignment(
  allianceId: string,
  date: string,
  seasonKey?: string | null,
  db?: AvailabilityTransaction,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<(typeof schema.trainConductorRecords.$inferSelect) | null> {
  return withTrainScheduleWriteLock(allianceId, db, async (db) => {
  const existing = await getConductorRecord(allianceId, date, seasonKey, db, track);
  if (!existing) return null;
  if (existing.lockedAt) {
    throw new Error("Conductor is already locked for this day.");
  }

  const vipToRelease = existing.vipMemberId;

  const cleared = await db
    .update(schema.trainConductorRecords)
    .set({
      vipMemberId: null,
      vipMemberName: null,
      vipRankEventId: null,
      noVip: 0,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.trainConductorRecords.id, existing.id),
        isNull(schema.trainConductorRecords.lockedAt),
      ),
    )
    .returning();

  if (cleared.length === 0) {
    throw new Error("Conductor is already locked for this day.");
  }

  await expungeTrainNoVipViolation(db, existing.id);

  if (vipToRelease) {
    await releasePoolSelectionForDate(allianceId, date, vipToRelease, db, track);
  }

  return cleared[0] ?? null;
  });
}

/**
 * Atomically swap or open-move two unlocked conductor drafts.
 *
 * Multi-step upsert/clear/pool-move without a transaction can lose a conductor
 * (crash after writing day A but before day B) or double-assign on open-move
 * (crash after writing the target before clearing the source). Concurrent
 * officers can also interleave partial updates.
 *
 * Locks both day rows FOR UPDATE (ordered by date), CAS-checks the expected
 * member ids, then applies record + depleting-pool updates in one transaction.
 */
export async function swapConductorAssignmentsAtomic(input: {
  allianceId: string;
  dateA: string;
  dateB: string;
  seasonKey: string;
  expectedMemberA: { id: string; name: string };
  /** null = open target (no conductor on dateB). */
  expectedMemberB: { id: string; name: string } | null;
  rankEventIdForA: string | null;
  rankEventIdForB: string | null;
  track?: TrainTrack;
}): Promise<{
  recordA: typeof schema.trainConductorRecords.$inferSelect;
  recordB: typeof schema.trainConductorRecords.$inferSelect;
}> {
  const db = getDb();
  const track = input.track ?? DEFAULT_TRAIN_TRACK;

  return db.transaction(async (tx) => {
    const ensureRow = async (date: string) => {
      const [existing] = await tx
        .select({ id: schema.trainConductorRecords.id })
        .from(schema.trainConductorRecords)
        .where(
          and(
            eq(schema.trainConductorRecords.allianceId, input.allianceId),
            eq(schema.trainConductorRecords.date, date),
            eq(schema.trainConductorRecords.track, track),
          ),
        )
        .limit(1);
      if (existing) return;
      try {
        await tx.insert(schema.trainConductorRecords).values({
          id: nanoid(),
          allianceId: input.allianceId,
          date,
          track,
          seasonKey: input.seasonKey,
        });
      } catch (error) {
        const code =
          error && typeof error === "object" && "code" in error
            ? String((error as { code: unknown }).code)
            : "";
        if (code !== "23505") throw error;
      }
    };

    const dates = [input.dateA, input.dateB].sort();
    for (const date of dates) {
      await ensureRow(date);
    }

    const lockedRows = await tx
      .select()
      .from(schema.trainConductorRecords)
      .where(
        and(
          eq(schema.trainConductorRecords.allianceId, input.allianceId),
          eq(schema.trainConductorRecords.track, track),
          or(
            eq(schema.trainConductorRecords.date, input.dateA),
            eq(schema.trainConductorRecords.date, input.dateB),
          ),
        ),
      )
      .orderBy(asc(schema.trainConductorRecords.date))
      .for("update");

    const rowA = lockedRows.find((row) => row.date === input.dateA);
    const rowB = lockedRows.find((row) => row.date === input.dateB);
    if (!rowA || !rowB) {
      throw new Error("Swap failed to load conductor days for update.");
    }

    if (rowA.lockedAt || rowB.lockedAt) {
      throw new Error("Unlock conductor days before swapping.");
    }

    if (rowA.conductorMemberId !== input.expectedMemberA.id) {
      throw new Error(
        "Conductor on the source day changed during swap. Try again.",
      );
    }

    if (input.expectedMemberB) {
      if (rowB.conductorMemberId !== input.expectedMemberB.id) {
        throw new Error(
          "Conductor on the target day changed during swap. Try again.",
        );
      }
    } else if (rowB.conductorMemberId) {
      throw new Error(
        "Target day gained a conductor during swap. Try again.",
      );
    }

    const now = new Date();
    const movePool = async (
      memberId: string,
      fromDate: string,
      toDate: string,
    ) => {
      if (fromDate === toDate) return;
      await tx
        .update(schema.conductorPoolEntries)
        .set({
          selectedForDate: toDate,
          selectedAt: now,
        })
        .where(
          and(
            eq(schema.conductorPoolEntries.allianceId, input.allianceId),
            eq(schema.conductorPoolEntries.selectedForDate, fromDate),
            eq(schema.conductorPoolEntries.selectedForTrack, track),
            eq(schema.conductorPoolEntries.memberId, memberId),
            isNull(schema.conductorPoolEntries.skippedAt),
          ),
        );
    };

    const releasePool = async (date: string, memberId: string) => {
      await tx
        .update(schema.conductorPoolEntries)
        .set({
          selectedAt: null,
          selectedForDate: null,
          selectedForTrack: null,
        })
        .where(
          and(
            eq(schema.conductorPoolEntries.allianceId, input.allianceId),
            eq(schema.conductorPoolEntries.selectedForDate, date),
            eq(schema.conductorPoolEntries.selectedForTrack, track),
            eq(schema.conductorPoolEntries.memberId, memberId),
            isNull(schema.conductorPoolEntries.skippedAt),
          ),
        );
    };

    if (input.expectedMemberB) {
      await tx
        .update(schema.trainConductorRecords)
        .set({
          seasonKey: input.seasonKey,
          conductorMemberId: input.expectedMemberB.id,
          conductorMemberName: input.expectedMemberB.name,
          conductorRankEventId: input.rankEventIdForA,
          substituteForMemberId: input.expectedMemberA.id,
          substituteForMemberName: input.expectedMemberA.name,
          giftedToMemberId: null,
          giftedToMemberName: null,
          giftedAt: null,
          giftedByHqUserId: null,
          giftedVia: null,
          updatedAt: now,
        })
        .where(eq(schema.trainConductorRecords.id, rowA.id));

      await tx
        .update(schema.trainConductorRecords)
        .set({
          seasonKey: input.seasonKey,
          conductorMemberId: input.expectedMemberA.id,
          conductorMemberName: input.expectedMemberA.name,
          conductorRankEventId: input.rankEventIdForB,
          substituteForMemberId: input.expectedMemberB.id,
          substituteForMemberName: input.expectedMemberB.name,
          giftedToMemberId: null,
          giftedToMemberName: null,
          giftedAt: null,
          giftedByHqUserId: null,
          giftedVia: null,
          updatedAt: now,
        })
        .where(eq(schema.trainConductorRecords.id, rowB.id));

      await movePool(input.expectedMemberA.id, input.dateA, input.dateB);
      await movePool(input.expectedMemberB.id, input.dateB, input.dateA);
    } else {
      await tx
        .update(schema.trainConductorRecords)
        .set({
          seasonKey: input.seasonKey,
          conductorMemberId: input.expectedMemberA.id,
          conductorMemberName: input.expectedMemberA.name,
          conductorRankEventId: input.rankEventIdForB,
          substituteForMemberId: null,
          substituteForMemberName: null,
          giftedToMemberId: null,
          giftedToMemberName: null,
          giftedAt: null,
          giftedByHqUserId: null,
          giftedVia: null,
          updatedAt: now,
        })
        .where(eq(schema.trainConductorRecords.id, rowB.id));

      await tx
        .update(schema.trainConductorRecords)
        .set({
          conductorMemberId: null,
          conductorMemberName: null,
          conductorRankEventId: null,
          substituteForMemberId: null,
          substituteForMemberName: null,
          giftedToMemberId: null,
          giftedToMemberName: null,
          giftedAt: null,
          giftedByHqUserId: null,
          giftedVia: null,
          updatedAt: now,
        })
        .where(eq(schema.trainConductorRecords.id, rowA.id));

      await movePool(input.expectedMemberA.id, input.dateA, input.dateB);

      if (rowA.vipMemberId) {
        await releasePool(input.dateA, rowA.vipMemberId);
        await tx
          .update(schema.trainConductorRecords)
          .set({
            vipMemberId: null,
            vipMemberName: null,
            vipRankEventId: null,
            updatedAt: now,
          })
          .where(eq(schema.trainConductorRecords.id, rowA.id));
      }
    }

    const [recordA] = await tx
      .select()
      .from(schema.trainConductorRecords)
      .where(eq(schema.trainConductorRecords.id, rowA.id))
      .limit(1);
    const [recordB] = await tx
      .select()
      .from(schema.trainConductorRecords)
      .where(eq(schema.trainConductorRecords.id, rowB.id))
      .limit(1);

    if (!recordA || !recordB?.conductorMemberId || !recordB.conductorMemberName) {
      throw new Error("Swap failed to persist conductor assignment.");
    }

    return { recordA, recordB };
  });
}


export async function lockConductorRecord(
  recordId: string,
  allianceId: string,
  lockedByHqUserId?: string | null,
  transaction?: AvailabilityTransaction,
): Promise<(typeof schema.trainConductorRecords.$inferSelect)> {
  const lock = async (db: AvailabilityTransaction) => {
  await lockAllianceAvailability(db, allianceId);
  const [snapshot] = await db.select({ row: schema.trainConductorRecords, version: sql<string>`${schema.trainConductorRecords}.xmin::text` })
    .from(schema.trainConductorRecords).where(and(eq(schema.trainConductorRecords.id, recordId), eq(schema.trainConductorRecords.allianceId, allianceId))).for("update");
  const existing = snapshot?.row;

  if (!existing || existing.allianceId !== allianceId) {
    throw new Error("Conductor record not found.");
  }
  if (existing.lockedAt) {
    throw new Error("Conductor is already locked.");
  }
  if (!existing.conductorMemberId || !existing.conductorMemberName) {
    throw new Error("Select a conductor before locking.");
  }

  // A draft produced by an event draw must not lock once the bound boards'
  // confirmed readiness moved on — evidence changed under the draft.
  if (
    existing.conductorEventDrawId &&
    existing.conductorEligibilityOverridden !== 1
  ) {
    const [draw] = await db
      .select()
      .from(schema.trainEventDraws)
      .where(
        and(
          eq(schema.trainEventDraws.id, existing.conductorEventDrawId),
          eq(schema.trainEventDraws.allianceId, allianceId),
        ),
      )
      .limit(1);
    const revisions = (draw?.boardRevisions ?? []) as {
      boardId: string;
      evidenceVersion?: number;
      readyVersion: number | null;
    }[];
    if (revisions.length > 0) {
      const boards = await db
        .select({
          id: schema.hqEventBoards.id,
          evidenceVersion: schema.hqEventBoards.evidenceVersion,
          readyVersion: schema.hqEventBoards.readyVersion,
        })
        .from(schema.hqEventBoards)
        .where(
          and(
            eq(schema.hqEventBoards.allianceId, allianceId),
            inArray(
              schema.hqEventBoards.id,
              revisions.map((rev) => rev.boardId),
            ),
          ),
        );
      const current = new Map(boards.map((b) => [b.id, b]));
      const stale = revisions.some((rev) => {
        const board = current.get(rev.boardId);
        return (
          !board ||
          board.readyVersion !== rev.readyVersion ||
          (rev.evidenceVersion != null &&
            board.evidenceVersion !== rev.evidenceVersion)
        );
      });
      if (stale || boards.length !== revisions.length) {
        throw new TrainRollError(
          "Event evidence changed after this draw — re-spin before locking.",
          { code: "READINESS_INVALIDATED" },
        );
      }
    }
  }

  await assertDutyCoverage(db, allianceId, trainCoverageDuties(existing, snapshot!.version));
  const lockedAt = new Date();
  const locked = await db
    .update(schema.trainConductorRecords)
    .set({
      lockedAt,
      lockedByHqUserId: lockedByHqUserId ?? null,
      updatedAt: lockedAt,
    })
    .where(
      and(
        eq(schema.trainConductorRecords.id, recordId),
        eq(schema.trainConductorRecords.allianceId, allianceId),
        isNull(schema.trainConductorRecords.lockedAt),
      ),
    )
    .returning();

  if (locked.length === 0) {
    throw new Error("Conductor is already locked.");
  }

  await spawnEmptyTrain(recordId, db);
  await recordAppliedTrainCoverage(db, allianceId, recordId);
  return locked[0]!;
  };
  return transaction ? lock(transaction) : getDb().transaction(lock);
}

export async function lockConductorRecords(recordIds: string[], allianceId: string, actorId?: string | null) {
  return getDb().transaction(async (tx) => {
    await lockAllianceAvailability(tx, allianceId);
    const records = [];
    for (const id of [...new Set(recordIds)].sort()) records.push(await lockConductorRecord(id, allianceId, actorId, tx));
    return records;
  });
}

export async function markConductorDepartingSoonAnnounced(
  recordId: string,
  allianceId: string,
): Promise<void> {
  const db = getDb();
  const now = new Date();
  await db
    .update(schema.trainConductorRecords)
    .set({ discordDepartingSoonAt: now, updatedAt: now })
    .where(
      and(
        eq(schema.trainConductorRecords.id, recordId),
        eq(schema.trainConductorRecords.allianceId, allianceId),
      ),
    );
}

/** CAS claim before Discord post. Returns false if already claimed. */
export async function claimConductorDepartingSoonAnnounced(
  recordId: string,
  allianceId: string,
): Promise<boolean> {
  const db = getDb();
  const now = new Date();
  const updated = await db
    .update(schema.trainConductorRecords)
    .set({ discordDepartingSoonAt: now, updatedAt: now })
    .where(
      and(
        eq(schema.trainConductorRecords.id, recordId),
        eq(schema.trainConductorRecords.allianceId, allianceId),
        isNull(schema.trainConductorRecords.discordDepartingSoonAt),
      ),
    )
    .returning({ id: schema.trainConductorRecords.id });
  return updated.length > 0;
}

export async function clearConductorDepartingSoonAnnounced(
  recordId: string,
  allianceId: string,
): Promise<void> {
  const db = getDb();
  const now = new Date();
  await db
    .update(schema.trainConductorRecords)
    .set({ discordDepartingSoonAt: null, updatedAt: now })
    .where(
      and(
        eq(schema.trainConductorRecords.id, recordId),
        eq(schema.trainConductorRecords.allianceId, allianceId),
      ),
    );
}

export class ConductorUnlockForbiddenError extends Error {
  constructor() {
    super("Conductor unlock is not permitted for this actor.");
    this.name = "ConductorUnlockForbiddenError";
  }
}

export async function unlockConductorRecord(
  recordId: string,
  allianceId: string,
  options?: {
    /**
     * Runs on the row read under the schedule lock + FOR UPDATE, so ownership
     * is checked against the lock state actually being undone. Return false to
     * abort with `ConductorUnlockForbiddenError`. Must not perform I/O.
     */
    authorize?: (
      existing: typeof schema.trainConductorRecords.$inferSelect,
    ) => boolean;
  },
): Promise<(typeof schema.trainConductorRecords.$inferSelect)> {
  // Hold the alliance schedule lock + row FOR UPDATE for the whole unlock.
  // A prior CAS-then-delete outside the lock let a concurrent re-lock spawn a
  // train that this delete then wiped while lockedAt stayed set.
  return withTrainScheduleWriteLock(allianceId, undefined, async (db) => {
    const [existing] = await db
      .select()
      .from(schema.trainConductorRecords)
      .where(
        and(
          eq(schema.trainConductorRecords.id, recordId),
          eq(schema.trainConductorRecords.allianceId, allianceId),
        ),
      )
      .for("update");

    if (!existing || existing.allianceId !== allianceId) {
      throw new Error("Conductor record not found.");
    }
    if (!existing.lockedAt) {
      throw new Error("Conductor is not locked.");
    }
    if (options?.authorize && !options.authorize(existing)) {
      throw new ConductorUnlockForbiddenError();
    }

    // Keep depleting-pool consumption while the conductor assignment remains.
    // Re-roll / clear / open-target swap release or remaps the slot only when the
    // member is no longer assigned for this date (see roll/pick replace paths).
    const updatedAt = new Date();
    const unlocked = await db
      .update(schema.trainConductorRecords)
      .set({
        lockedAt: null,
        lockedByHqUserId: null,
        discordDepartingSoonAt: null,
        updatedAt,
      })
      .where(
        and(
          eq(schema.trainConductorRecords.id, recordId),
          eq(schema.trainConductorRecords.allianceId, allianceId),
          isNotNull(schema.trainConductorRecords.lockedAt),
        ),
      )
      .returning();

    if (unlocked.length === 0) {
      throw new Error("Conductor is not locked.");
    }

    // Still holding the alliance + row lock: concurrent lockConductorRecord
    // cannot spawn until this transaction commits, so this delete cannot wipe
    // a freshly re-locked train.
    await db
      .delete(schema.trains)
      .where(eq(schema.trains.conductorRecordId, recordId));

    return unlocked[0]!;
  });
}

export async function spawnEmptyTrain(
  conductorRecordId: string,
  db: ReturnType<typeof getDb> | AvailabilityTransaction = getDb(),
): Promise<(typeof schema.trains.$inferSelect)> {
  const trainId = nanoid();
  await db.insert(schema.trains).values({
    id: trainId,
    conductorRecordId,
  });

  for (let car = 1; car <= TRAIN_CAR_COUNT; car += 1) {
    const carId = nanoid();
    await db.insert(schema.trainCars).values({
      id: carId,
      trainId,
      carNumber: car,
    });
    for (let slot = 1; slot <= SLOTS_PER_CAR; slot += 1) {
      await db.insert(schema.trainCarCargoItems).values({
        id: nanoid(),
        trainCarId: carId,
        slotNumber: slot,
        quantity: 0,
      });
    }
  }

  const [row] = await db
    .select()
    .from(schema.trains)
    .where(eq(schema.trains.id, trainId))
    .limit(1);
  return row!;
}

export async function getConductorStats(
  allianceId: string,
  memberId: string,
  options?: { beforeDate?: string | null },
): Promise<{ lastConductedDate: string | null; conductsThisYear: number }> {
  const db = getDb();
  const year = getServerCalendarDate().slice(0, 4);
  const rows = await db
    .select()
    .from(schema.trainConductorRecords)
    .where(
      and(
        eq(schema.trainConductorRecords.allianceId, allianceId),
        or(
          eq(schema.trainConductorRecords.conductorMemberId, memberId),
          eq(schema.trainConductorRecords.giftedToMemberId, memberId),
        ),
      ),
    )
    .orderBy(desc(schema.trainConductorRecords.date));

  const locked = rows.filter(
    (r) => r.lockedAt && (r.giftedToMemberId ?? r.conductorMemberId) === memberId,
  );
  const lastConductedDate = resolveConductorLastConductedDate(
    locked.map((r) => r.date),
    options?.beforeDate,
  );
  const conductsThisYear = locked.filter((r) =>
    r.date.startsWith(year),
  ).length;

  return { lastConductedDate, conductsThisYear };
}

export type MemberTrainDutyStats = {
  allTimeConducted: number;
  allTimeVip: number;
  lastConductedDate: string | null;
  lastVipDate: string | null;
};

/** Locked-day duty counts for history search (conductor + VIP). */
export async function getMemberTrainDutyStats(
  allianceId: string,
  memberId: string,
  options?: { maxDate?: string },
): Promise<MemberTrainDutyStats> {
  const db = getDb();
  const maxDate = options?.maxDate ?? getServerCalendarDate();
  const effectiveConductor = sql`coalesce(${schema.trainConductorRecords.giftedToMemberId}, ${schema.trainConductorRecords.conductorMemberId})`;
  const [row] = await db
    .select({
      allTimeConducted: sql<number>`count(*) filter (
        where ${effectiveConductor} = ${memberId}
          and ${schema.trainConductorRecords.lockedAt} is not null
      )::int`,
      allTimeVip: sql<number>`count(*) filter (
        where ${schema.trainConductorRecords.vipMemberId} = ${memberId}
          and ${schema.trainConductorRecords.lockedAt} is not null
      )::int`,
      lastConductedDate: sql<string | null>`max(${schema.trainConductorRecords.date}) filter (
        where ${effectiveConductor} = ${memberId}
          and ${schema.trainConductorRecords.lockedAt} is not null
      )`,
      lastVipDate: sql<string | null>`max(${schema.trainConductorRecords.date}) filter (
        where ${schema.trainConductorRecords.vipMemberId} = ${memberId}
          and ${schema.trainConductorRecords.lockedAt} is not null
      )`,
    })
    .from(schema.trainConductorRecords)
    .where(
      and(
        eq(schema.trainConductorRecords.allianceId, allianceId),
        lte(schema.trainConductorRecords.date, maxDate),
        or(
          eq(schema.trainConductorRecords.conductorMemberId, memberId),
          eq(schema.trainConductorRecords.giftedToMemberId, memberId),
          eq(schema.trainConductorRecords.vipMemberId, memberId),
        ),
      ),
    );

  return {
    allTimeConducted: row?.allTimeConducted ?? 0,
    allTimeVip: row?.allTimeVip ?? 0,
    lastConductedDate: row?.lastConductedDate ?? null,
    lastVipDate: row?.lastVipDate ?? null,
  };
}

export type MemberLastLockedConductorSummary = {
  memberId: string;
  date: string;
  conductorMechanism: string | null;
};

/** Latest locked conduct per member strictly before `beforeDate`. */
export async function listMemberLastLockedConducts(
  allianceId: string,
  beforeDate: string,
): Promise<MemberLastLockedConductorSummary[]> {
  const db = getDb();
  const effectiveCol = sql`COALESCE(${schema.trainConductorRecords.giftedToMemberId}, ${schema.trainConductorRecords.conductorMemberId})`;
  const result = await db.execute<{
    member_id: string;
    date: string;
    conductor_mechanism: string | null;
  }>(sql`
    SELECT DISTINCT ON (${effectiveCol})
      ${effectiveCol} AS member_id,
      ${schema.trainConductorRecords.date} AS date,
      ${schema.trainConductorRecords.conductorMechanism} AS conductor_mechanism
    FROM ${schema.trainConductorRecords}
    WHERE ${schema.trainConductorRecords.allianceId} = ${allianceId}
      AND ${schema.trainConductorRecords.lockedAt} IS NOT NULL
      AND ${effectiveCol} IS NOT NULL
      AND ${schema.trainConductorRecords.date} < ${beforeDate}
    ORDER BY ${effectiveCol},
             ${schema.trainConductorRecords.date} DESC
  `);

  return result.map((row) => ({
    memberId: row.member_id,
    date: row.date,
    conductorMechanism: row.conductor_mechanism,
  }));
}

export async function listInventoryItems(): Promise<
  Array<(typeof schema.inventoryItems.$inferSelect)>
> {
  const db = getDb();
  return db.select().from(schema.inventoryItems).orderBy(schema.inventoryItems.name);
}
