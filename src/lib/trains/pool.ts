import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { getDb, schema } from "@/lib/db";
import {
  DEFAULT_TRAIN_TRACK,
  type TrainTrack,
} from "@/lib/trains/track.shared";
import { omitPermanentlySkippedCandidates, sequencePositionsAfterMax } from "@/lib/trains/pool-skip.shared";
import { getServerCalendarDate } from "@/lib/trains/game-time";
import { isRankEligibilityPoolType } from "@/lib/trains/pool-rank-eligibility.shared";
import { POOL_TYPES, type PoolType, type RollCandidate } from "@/lib/trains/types";

/** Only R4+ officer pools advance in fixed sequence; lottery pools draw randomly. */
export function poolTypeUsesSequence(poolType: PoolType): boolean {
  return poolType === "r4_plus";
}

type PoolGenerationEntry = {
  generation: number;
  selectedForDate: string | null;
};

/**
 * Prefer the live wheel when claiming a pool slot. Past-day trains still
 * consume a current-generation unselected row so the member is not next in
 * sequence. Fall back to the date's generation when that is the current one.
 */
export function poolGenerationsToClaim(input: {
  currentGeneration: number;
  historicalGeneration: number;
  useHistorical: boolean;
}): number[] {
  if (
    input.useHistorical &&
    input.historicalGeneration !== input.currentGeneration
  ) {
    return [input.currentGeneration, input.historicalGeneration];
  }
  return [input.currentGeneration];
}

/**
 * Lock/sync must not stamp a leftover historical row after the live slot is
 * already taken (Start new rotation leftovers).
 */
export function resolveLockPoolClaim(input: {
  date: string;
  currentGeneration: number;
  historicalGeneration: number;
  hasCurrentRow: boolean;
  currentSelectedForDate: string | null | undefined;
}): { generation: number | null; alreadyClaimed: boolean } {
  if (input.hasCurrentRow) {
    if (input.currentSelectedForDate == null) {
      return {
        generation: input.currentGeneration,
        alreadyClaimed: false,
      };
    }
    return {
      generation: null,
      alreadyClaimed: input.currentSelectedForDate === input.date,
    };
  }
  if (input.historicalGeneration !== input.currentGeneration) {
    return {
      generation: input.historicalGeneration,
      alreadyClaimed: false,
    };
  }
  return { generation: null, alreadyClaimed: false };
}

/** Pure helper — first generation not fully selected before date. */
export function activePoolGenerationForDate(
  generationNumbers: number[],
  entries: PoolGenerationEntry[],
  date: string,
): number {
  if (generationNumbers.length === 0) return 1;

  const sorted = [...generationNumbers].sort((a, b) => a - b);
  for (const gen of sorted) {
    const genEntries = entries.filter((entry) => entry.generation === gen);
    if (genEntries.length === 0) continue;
    const exhaustedBeforeDate = genEntries.every(
      (entry) =>
        entry.selectedForDate != null && entry.selectedForDate < date,
    );
    if (!exhaustedBeforeDate) return gen;
  }

  return sorted[sorted.length - 1]!;
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

export async function getCurrentPoolGeneration(
  allianceId: string,
  poolType: PoolType,
): Promise<number> {
  const db = getDb();
  const [row] = await db
    .select({
      maxGen: sql<number>`coalesce(max(${schema.conductorPoolEntries.generation}), 0)`,
    })
    .from(schema.conductorPoolEntries)
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, allianceId),
        eq(schema.conductorPoolEntries.poolType, poolType),
      ),
    );
  const maxGen = Number(row?.maxGen ?? 0);
  return maxGen > 0 ? maxGen : 1;
}

export async function seedPool(
  allianceId: string,
  poolType: PoolType,
  candidates: RollCandidate[],
): Promise<{ generation: number; count: number }> {
  const db = getDb();
  const generation = await getCurrentPoolGeneration(allianceId, poolType);
  const shuffled = shuffle(
    omitPermanentlySkippedCandidates(
      candidates,
      await listPermanentPoolSkipMemberIds(allianceId, poolType),
    ),
  );

  for (let i = 0; i < shuffled.length; i += 1) {
    const c = shuffled[i]!;
    await db
      .insert(schema.conductorPoolEntries)
      .values({
        id: nanoid(),
        allianceId,
        poolType,
        generation,
        memberId: c.memberId,
        memberName: c.memberName,
        allianceRank: c.allianceRank ?? null,
        sequencePosition: i + 1,
        ticketCount: c.ticketCount ?? null,
        priorDayVsScore: c.priorDayVsScore ?? null,
      })
      .onConflictDoNothing();
  }

  return { generation, count: shuffled.length };
}

export async function startNewPoolGeneration(
  allianceId: string,
  poolType: PoolType,
  candidates: RollCandidate[],
): Promise<{ generation: number; count: number }> {
  const nextGen = (await getCurrentPoolGeneration(allianceId, poolType)) + 1;
  const db = getDb();
  const shuffled = shuffle(
    omitPermanentlySkippedCandidates(
      candidates,
      await listPermanentPoolSkipMemberIds(allianceId, poolType),
    ),
  );

  for (let i = 0; i < shuffled.length; i += 1) {
    const c = shuffled[i]!;
    await db.insert(schema.conductorPoolEntries).values({
      id: nanoid(),
      allianceId,
      poolType,
      generation: nextGen,
      memberId: c.memberId,
      memberName: c.memberName,
      allianceRank: c.allianceRank ?? null,
      sequencePosition: i + 1,
      ticketCount: c.ticketCount ?? null,
      priorDayVsScore: c.priorDayVsScore ?? null,
    });
  }

  return { generation: nextGen, count: shuffled.length };
}

async function reconcileCurrentGenerationEligibility(
  allianceId: string,
  poolType: PoolType,
): Promise<void> {
  await pruneFormerUnselectedPoolEntries(allianceId, poolType);
  if (!isRankEligibilityPoolType(poolType)) return;
  const { syncRankEligibilityForCurrentGeneration } = await import(
    "@/lib/trains/pool-rank-eligibility.server"
  );
  await syncRankEligibilityForCurrentGeneration(allianceId, poolType);
}

export async function peekNextPoolEntry(
  allianceId: string,
  poolType: PoolType,
): Promise<(typeof schema.conductorPoolEntries.$inferSelect) | null> {
  await reconcileCurrentGenerationEligibility(allianceId, poolType);
  const db = getDb();
  const generation = await getCurrentPoolGeneration(allianceId, poolType);

  const [next] = await db
    .select()
    .from(schema.conductorPoolEntries)
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, allianceId),
        eq(schema.conductorPoolEntries.poolType, poolType),
        eq(schema.conductorPoolEntries.generation, generation),
        isNull(schema.conductorPoolEntries.selectedAt),
      ),
    )
    .orderBy(asc(schema.conductorPoolEntries.sequencePosition))
    .limit(1);

  return next ?? null;
}

export async function pickNextPoolEntry(
  allianceId: string,
  poolType: PoolType,
): Promise<(typeof schema.conductorPoolEntries.$inferSelect) | null> {
  return peekNextPoolEntry(allianceId, poolType);
}

export async function listUnselectedPoolEntries(
  allianceId: string,
  poolType: PoolType,
): Promise<Array<(typeof schema.conductorPoolEntries.$inferSelect)>> {
  await reconcileCurrentGenerationEligibility(allianceId, poolType);
  const db = getDb();
  const generation = await getCurrentPoolGeneration(allianceId, poolType);

  return db
    .select()
    .from(schema.conductorPoolEntries)
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, allianceId),
        eq(schema.conductorPoolEntries.poolType, poolType),
        eq(schema.conductorPoolEntries.generation, generation),
        isNull(schema.conductorPoolEntries.selectedAt),
      ),
    )
    .orderBy(asc(schema.conductorPoolEntries.sequencePosition));
}

/**
 * Drop unselected depleting-pool slots for members who are `former` or gone.
 * Does not touch already-selected generation history.
 */
export async function pruneFormerUnselectedPoolEntries(
  allianceId: string,
  poolType?: PoolType,
): Promise<number> {
  const db = getDb();
  const poolTypes = poolType ? [poolType] : [...POOL_TYPES];
  let pruned = 0;

  for (const type of poolTypes) {
    const generation = await getCurrentPoolGeneration(allianceId, type);
    const unselected = await db
      .select({
        id: schema.conductorPoolEntries.id,
        memberId: schema.conductorPoolEntries.memberId,
      })
      .from(schema.conductorPoolEntries)
      .where(
        and(
          eq(schema.conductorPoolEntries.allianceId, allianceId),
          eq(schema.conductorPoolEntries.poolType, type),
          eq(schema.conductorPoolEntries.generation, generation),
          isNull(schema.conductorPoolEntries.selectedAt),
        ),
      );

    if (unselected.length === 0) continue;

    const memberIds = [...new Set(unselected.map((row) => row.memberId))];
    const activeRows = await db
      .select({ ashedMemberId: schema.allianceMembers.ashedMemberId })
      .from(schema.allianceMembers)
      .where(
        and(
          eq(schema.allianceMembers.allianceId, allianceId),
          inArray(schema.allianceMembers.ashedMemberId, memberIds),
          sql`${schema.allianceMembers.status} IS DISTINCT FROM 'former'`,
        ),
      );
    const activeIds = new Set(activeRows.map((row) => row.ashedMemberId));
    const toDelete = unselected
      .filter((row) => !activeIds.has(row.memberId))
      .map((row) => row.id);

    if (toDelete.length === 0) continue;

    await db
      .delete(schema.conductorPoolEntries)
      .where(inArray(schema.conductorPoolEntries.id, toDelete));
    pruned += toDelete.length;
  }

  return pruned;
}

/** Prune all depleting pool types after roster members become former. */
export async function pruneFormerMembersFromOpenPools(
  allianceId: string,
): Promise<number> {
  return pruneFormerUnselectedPoolEntries(allianceId);
}

export async function pickRandomPoolEntry(
  allianceId: string,
  poolType: PoolType,
): Promise<(typeof schema.conductorPoolEntries.$inferSelect) | null> {
  const rows = await listUnselectedPoolEntries(allianceId, poolType);
  if (rows.length === 0) return null;
  return pickUniformPoolEntry(rows);
}

export function pickWeightedPoolEntryFromRows<
  T extends { ticketCount: number | null },
>(rows: T[]): T | null {
  if (rows.length === 0) return null;

  if (rows.some((row) => row.ticketCount == null)) {
    return pickUniformPoolEntry(rows);
  }

  const weightedRows = rows.filter((row) => row.ticketCount != null && row.ticketCount > 0);
  if (weightedRows.length === 0) return null;

  const totalWeight = weightedRows.reduce(
    (sum, row) => sum + (row.ticketCount ?? 0),
    0,
  );
  if (totalWeight <= 0) {
    return pickUniformPoolEntry(rows);
  }

  let roll = Math.random() * totalWeight;
  for (const row of weightedRows) {
    roll -= row.ticketCount ?? 0;
    if (roll <= 0) return row;
  }
  return weightedRows[weightedRows.length - 1] ?? null;
}

export function pickUniformPoolEntry<T>(rows: T[]): T | null {
  if (rows.length === 0) return null;
  return rows[Math.floor(Math.random() * rows.length)] ?? null;
}

export async function pickWeightedRandomPoolEntry(
  allianceId: string,
  poolType: PoolType,
): Promise<(typeof schema.conductorPoolEntries.$inferSelect) | null> {
  const rows = await listUnselectedPoolEntries(allianceId, poolType);
  return pickWeightedPoolEntryFromRows(rows);
}

/**
 * Atomically claim a pool entry for `date`.
 * Returns true only when this caller won the claim (`selected_at` was null).
 * Concurrent rolls must treat false as "already taken — pick again".
 */
export async function markPoolEntrySelected(
  entryId: string,
  date: string,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<boolean> {
  const db = getDb();
  const claimed = await db
    .update(schema.conductorPoolEntries)
    .set({
      selectedAt: new Date(),
      selectedForDate: date,
      selectedForTrack: track,
    })
    .where(
      and(
        eq(schema.conductorPoolEntries.id, entryId),
        isNull(schema.conductorPoolEntries.selectedAt),
      ),
    )
    .returning({ id: schema.conductorPoolEntries.id });
  return claimed.length > 0;
}

export async function updateCurrentPoolEntryTicketWeights(
  allianceId: string,
  poolType: PoolType,
  weights: Array<{
    memberId: string;
    ticketCount: number;
    priorDayVsScore: number | null;
  }>,
): Promise<void> {
  const db = getDb();
  const generation = await getCurrentPoolGeneration(allianceId, poolType);
  const weightByMember = new Map(
    weights.map((weight) => [weight.memberId, weight]),
  );
  const rows = await db
    .select({
      id: schema.conductorPoolEntries.id,
      memberId: schema.conductorPoolEntries.memberId,
    })
    .from(schema.conductorPoolEntries)
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, allianceId),
        eq(schema.conductorPoolEntries.poolType, poolType),
        eq(schema.conductorPoolEntries.generation, generation),
      ),
    );

  for (const row of rows) {
    const weight = weightByMember.get(row.memberId);
    await db
      .update(schema.conductorPoolEntries)
      .set({
        ticketCount: weight?.ticketCount ?? 0,
        priorDayVsScore: weight?.priorDayVsScore ?? null,
      })
      .where(eq(schema.conductorPoolEntries.id, row.id));
  }
}

export async function resolvePoolGenerationForDate(
  allianceId: string,
  poolType: PoolType,
  date: string,
): Promise<number> {
  const today = getServerCalendarDate();
  const currentGeneration = await getCurrentPoolGeneration(allianceId, poolType);
  if (date >= today) return currentGeneration;
  return resolvePoolGenerationForHistoricalDate(allianceId, poolType, date);
}

export async function listPoolEntriesInGeneration(
  allianceId: string,
  poolType: PoolType,
  generation: number,
  options?: { unselectedOnly?: boolean },
): Promise<Array<(typeof schema.conductorPoolEntries.$inferSelect)>> {
  const currentGeneration = await getCurrentPoolGeneration(allianceId, poolType);
  if (generation === currentGeneration) {
    await reconcileCurrentGenerationEligibility(allianceId, poolType);
  }
  const db = getDb();
  const filters = [
    eq(schema.conductorPoolEntries.allianceId, allianceId),
    eq(schema.conductorPoolEntries.poolType, poolType),
    eq(schema.conductorPoolEntries.generation, generation),
  ];
  if (options?.unselectedOnly) {
    filters.push(isNull(schema.conductorPoolEntries.selectedAt));
  }
  return db
    .select()
    .from(schema.conductorPoolEntries)
    .where(and(...filters))
    .orderBy(asc(schema.conductorPoolEntries.sequencePosition));
}

export async function resolvePoolGenerationForHistoricalDate(
  allianceId: string,
  poolType: PoolType,
  date: string,
): Promise<number> {
  const db = getDb();
  const rows = await db
    .select({
      generation: schema.conductorPoolEntries.generation,
      selectedForDate: schema.conductorPoolEntries.selectedForDate,
    })
    .from(schema.conductorPoolEntries)
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, allianceId),
        eq(schema.conductorPoolEntries.poolType, poolType),
      ),
    );

  const generationNumbers = [
    ...new Set(rows.map((row) => row.generation)),
  ].sort((a, b) => a - b);

  return activePoolGenerationForDate(generationNumbers, rows, date);
}

/**
 * Claim the live generation when the member still has an open row there.
 * If they are already selected on the live generation, do not stamp a
 * leftover historical row. Only claim the date's generation when they have
 * no current-generation row at all.
 */
export async function markPoolMemberSelectedForDate(
  allianceId: string,
  poolType: PoolType,
  memberId: string,
  date: string,
): Promise<boolean> {
  const today = getServerCalendarDate();
  const currentGeneration = await getCurrentPoolGeneration(allianceId, poolType);
  const historicalGeneration =
    date < today
      ? await resolvePoolGenerationForHistoricalDate(allianceId, poolType, date)
      : currentGeneration;
  const db = getDb();
  const [currentRow] = await db
    .select({
      id: schema.conductorPoolEntries.id,
      selectedForDate: schema.conductorPoolEntries.selectedForDate,
    })
    .from(schema.conductorPoolEntries)
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, allianceId),
        eq(schema.conductorPoolEntries.poolType, poolType),
        eq(schema.conductorPoolEntries.generation, currentGeneration),
        eq(schema.conductorPoolEntries.memberId, memberId),
      ),
    )
    .limit(1);
  const plan = resolveLockPoolClaim({
    date,
    currentGeneration,
    historicalGeneration,
    hasCurrentRow: Boolean(currentRow),
    currentSelectedForDate: currentRow?.selectedForDate,
  });
  if (plan.alreadyClaimed) return true;
  if (plan.generation == null) return false;
  const [entry] = await db
    .select({ id: schema.conductorPoolEntries.id })
    .from(schema.conductorPoolEntries)
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, allianceId),
        eq(schema.conductorPoolEntries.poolType, poolType),
        eq(schema.conductorPoolEntries.generation, plan.generation),
        eq(schema.conductorPoolEntries.memberId, memberId),
        isNull(schema.conductorPoolEntries.selectedAt),
      ),
    )
    .limit(1);
  if (!entry) return false;
  return markPoolEntrySelected(entry.id, date);
}

/**
 * Clear a depleting-pool mark for a member+date (re-roll replace, clear
 * assignment, VIP clear). Unlock alone must not call this while the member
 * remains assigned — otherwise they stay on the day and can win another day.
 */
export async function releasePoolSelectionForDate(
  allianceId: string,
  date: string,
  memberId: string,
  db: ReturnType<typeof getDb> | import("@/lib/time-off/availability.server").AvailabilityTransaction = getDb(),
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<void> {
  await db
    .update(schema.conductorPoolEntries)
    .set({
      selectedAt: null,
      selectedForDate: null,
      selectedForTrack: null,
    })
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, allianceId),
        eq(schema.conductorPoolEntries.selectedForDate, date),
        eq(schema.conductorPoolEntries.selectedForTrack, track),
        eq(schema.conductorPoolEntries.memberId, memberId),
        isNull(schema.conductorPoolEntries.skippedAt),
      ),
    );
}

/**
 * Keep a depleting-pool consumption when a conductor moves between dates
 * (e.g. swap to an open day). No-ops when no matching selection exists.
 */
export async function movePoolSelectionForDate(
  allianceId: string,
  memberId: string,
  fromDate: string,
  toDate: string,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<void> {
  if (fromDate === toDate) return;
  const db = getDb();
  await db
    .update(schema.conductorPoolEntries)
    .set({
      selectedForDate: toDate,
      selectedAt: new Date(),
      selectedForTrack: track,
    })
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, allianceId),
        eq(schema.conductorPoolEntries.selectedForDate, fromDate),
        eq(schema.conductorPoolEntries.selectedForTrack, track),
        eq(schema.conductorPoolEntries.memberId, memberId),
        isNull(schema.conductorPoolEntries.skippedAt),
      ),
    );
}

export async function getPoolSummary(
  allianceId: string,
  poolType: PoolType,
): Promise<{
  generation: number;
  total: number;
  remaining: number;
  skipped: number;
  exhausted: boolean;
  nextInSequence: { memberId: string; memberName: string } | null;
}> {
  await reconcileCurrentGenerationEligibility(allianceId, poolType);
  const db = getDb();
  const generation = await getCurrentPoolGeneration(allianceId, poolType);

  const rows = await db
    .select()
    .from(schema.conductorPoolEntries)
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, allianceId),
        eq(schema.conductorPoolEntries.poolType, poolType),
        eq(schema.conductorPoolEntries.generation, generation),
      ),
    );

  const remaining = rows.filter((r) => !r.selectedAt).length;
  const skipped = rows.filter((r) => r.skippedAt).length;
  const nextEntry = poolTypeUsesSequence(poolType)
    ? await peekNextPoolEntry(allianceId, poolType)
    : null;
  return {
    generation,
    total: rows.length,
    remaining,
    skipped,
    exhausted: rows.length > 0 && remaining === 0,
    nextInSequence: nextEntry
      ? { memberId: nextEntry.memberId, memberName: nextEntry.memberName }
      : null,
  };
}

export type PriorPoolGenerationSnapshot = {
  generation: number;
  total: number;
  picked: number;
  remaining: number;
  exhausted: boolean;
  unpickedMemberNames: string[];
};

/** Summaries for superseded generations (current max gen excluded). */
export async function listPriorPoolGenerationSnapshots(
  allianceId: string,
  poolType: PoolType,
): Promise<PriorPoolGenerationSnapshot[]> {
  const db = getDb();
  const currentGeneration = await getCurrentPoolGeneration(allianceId, poolType);
  if (currentGeneration <= 1) {
    return [];
  }

  const rows = await db
    .select()
    .from(schema.conductorPoolEntries)
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, allianceId),
        eq(schema.conductorPoolEntries.poolType, poolType),
      ),
    )
    .orderBy(
      asc(schema.conductorPoolEntries.generation),
      asc(schema.conductorPoolEntries.sequencePosition),
    );

  const byGeneration = new Map<
    number,
    Array<(typeof schema.conductorPoolEntries.$inferSelect)>
  >();
  for (const row of rows) {
    if (row.generation >= currentGeneration) continue;
    const list = byGeneration.get(row.generation) ?? [];
    list.push(row);
    byGeneration.set(row.generation, list);
  }

  return [...byGeneration.entries()]
    .sort(([a], [b]) => b - a)
    .map(([generation, genRows]) => {
      const unpicked = genRows.filter((row) => !row.selectedAt);
      return {
        generation,
        total: genRows.length,
        picked: genRows.length - unpicked.length,
        remaining: unpicked.length,
        exhausted: genRows.length > 0 && unpicked.length === 0,
        unpickedMemberNames: unpicked.map((row) => row.memberName),
      };
    });
}

export async function listPoolEntries(
  allianceId: string,
  poolType: PoolType,
): Promise<Array<(typeof schema.conductorPoolEntries.$inferSelect)>> {
  await reconcileCurrentGenerationEligibility(allianceId, poolType);
  const db = getDb();
  const generation = await getCurrentPoolGeneration(allianceId, poolType);
  return db
    .select()
    .from(schema.conductorPoolEntries)
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, allianceId),
        eq(schema.conductorPoolEntries.poolType, poolType),
        eq(schema.conductorPoolEntries.generation, generation),
      ),
    )
    .orderBy(asc(schema.conductorPoolEntries.sequencePosition));
}

export async function poolHasEntries(
  allianceId: string,
  poolType: PoolType,
): Promise<boolean> {
  const summary = await getPoolSummary(allianceId, poolType);
  return summary.total > 0;
}

/**
 * Forfeit current-generation slots. Pending conductors pass `selectedForDate`
 * so the stamp records which train they missed. Pool-list skips leave the
 * date null. Does not open the next generation.
 */
export async function skipPoolMembers(input: {
  allianceId: string;
  poolType: PoolType;
  memberIds: string[];
  selectedForDate?: string | null;
  track?: TrainTrack | null;
}): Promise<{ skipped: string[] }> {
  const ids = [...new Set(input.memberIds)];
  if (ids.length === 0) return { skipped: [] };
  const db = getDb();
  const generation = await getCurrentPoolGeneration(input.allianceId, input.poolType);
  const now = new Date();
  const skipped: string[] = [];
  for (const memberId of ids) {
    const [row] = await db
      .update(schema.conductorPoolEntries)
      .set({
        selectedAt: now,
        skippedAt: now,
        selectedForDate: input.selectedForDate ?? null,
        selectedForTrack: input.track ?? null,
      })
      .where(
        and(
          eq(schema.conductorPoolEntries.allianceId, input.allianceId),
          eq(schema.conductorPoolEntries.poolType, input.poolType),
          eq(schema.conductorPoolEntries.generation, generation),
          eq(schema.conductorPoolEntries.memberId, memberId),
          isNull(schema.conductorPoolEntries.skippedAt),
        ),
      )
      .returning({ memberId: schema.conductorPoolEntries.memberId });
    if (row) skipped.push(row.memberId);
  }
  return { skipped };
}

/** Put skipped members back at the end of the current generation. */
export async function unskipPoolMembers(input: {
  allianceId: string;
  poolType: PoolType;
  memberIds: string[];
}): Promise<{ unskipped: string[] }> {
  const ids = [...new Set(input.memberIds)];
  if (ids.length === 0) return { unskipped: [] };
  const db = getDb();
  const generation = await getCurrentPoolGeneration(input.allianceId, input.poolType);
  const generationRows = await db
    .select({
      id: schema.conductorPoolEntries.id,
      memberId: schema.conductorPoolEntries.memberId,
      sequencePosition: schema.conductorPoolEntries.sequencePosition,
      skippedAt: schema.conductorPoolEntries.skippedAt,
    })
    .from(schema.conductorPoolEntries)
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, input.allianceId),
        eq(schema.conductorPoolEntries.poolType, input.poolType),
        eq(schema.conductorPoolEntries.generation, generation),
      ),
    );
  const permanentIds = await listPermanentPoolSkipMemberIds(
    input.allianceId,
    input.poolType,
  );
  const wanted = new Set(ids);
  const skippedRows = generationRows.filter(
    (row) =>
      row.skippedAt &&
      wanted.has(row.memberId) &&
      !permanentIds.has(row.memberId),
  );
  const maxSequence = generationRows.reduce(
    (max, row) => Math.max(max, row.sequencePosition ?? 0),
    0,
  );
  const positions = sequencePositionsAfterMax(maxSequence, skippedRows.length);
  const unskipped: string[] = [];
  for (let index = 0; index < skippedRows.length; index += 1) {
    const row = skippedRows[index]!;
    await db
      .update(schema.conductorPoolEntries)
      .set({
        selectedAt: null,
        skippedAt: null,
        selectedForDate: null,
        selectedForTrack: null,
        sequencePosition: positions[index]!,
      })
      .where(eq(schema.conductorPoolEntries.id, row.id));
    unskipped.push(row.memberId);
  }
  return { unskipped };
}

export async function listPermanentPoolSkips(
  allianceId: string,
  poolType: PoolType,
): Promise<Array<{ memberId: string; memberName: string }>> {
  return getDb()
    .select({
      memberId: schema.conductorPoolPermanentSkips.memberId,
      memberName: schema.conductorPoolPermanentSkips.memberName,
    })
    .from(schema.conductorPoolPermanentSkips)
    .where(
      and(
        eq(schema.conductorPoolPermanentSkips.allianceId, allianceId),
        eq(schema.conductorPoolPermanentSkips.poolType, poolType),
      ),
    );
}

export async function listPermanentPoolSkipMemberIds(
  allianceId: string,
  poolType: PoolType,
): Promise<Set<string>> {
  const rows = await listPermanentPoolSkips(allianceId, poolType);
  return new Set(rows.map((row) => row.memberId));
}

/**
 * Keep these members out of the current generation and every later reseed
 * until an officer releases the skip.
 */
export async function permanentlySkipPoolMembers(input: {
  allianceId: string;
  poolType: PoolType;
  members: Array<{ memberId: string; memberName: string }>;
  createdByHqUserId?: string | null;
  selectedForDate?: string | null;
  track?: TrainTrack | null;
}): Promise<{ skipped: string[] }> {
  const members = [
    ...new Map(input.members.map((member) => [member.memberId, member])).values(),
  ];
  if (members.length === 0) return { skipped: [] };
  const db = getDb();
  for (const member of members) {
    await db
      .insert(schema.conductorPoolPermanentSkips)
      .values({
        id: nanoid(),
        allianceId: input.allianceId,
        poolType: input.poolType,
        memberId: member.memberId,
        memberName: member.memberName,
        createdByHqUserId: input.createdByHqUserId ?? null,
      })
      .onConflictDoUpdate({
        target: [
          schema.conductorPoolPermanentSkips.allianceId,
          schema.conductorPoolPermanentSkips.poolType,
          schema.conductorPoolPermanentSkips.memberId,
        ],
        set: { memberName: member.memberName },
      });
  }
  return skipPoolMembers({
    allianceId: input.allianceId,
    poolType: input.poolType,
    memberIds: members.map((member) => member.memberId),
    selectedForDate: input.selectedForDate,
    track: input.track,
  });
}

/** Drop the durable skip and put the member at the end of an open generation. */
export async function releasePermanentPoolSkips(input: {
  allianceId: string;
  poolType: PoolType;
  memberIds: string[];
}): Promise<{ released: string[] }> {
  const ids = [...new Set(input.memberIds)];
  if (ids.length === 0) return { released: [] };
  const db = getDb();
  const existing = await db
    .select({
      memberId: schema.conductorPoolPermanentSkips.memberId,
      memberName: schema.conductorPoolPermanentSkips.memberName,
    })
    .from(schema.conductorPoolPermanentSkips)
    .where(
      and(
        eq(schema.conductorPoolPermanentSkips.allianceId, input.allianceId),
        eq(schema.conductorPoolPermanentSkips.poolType, input.poolType),
        inArray(schema.conductorPoolPermanentSkips.memberId, ids),
      ),
    );
  if (existing.length === 0) return { released: [] };

  await db
    .delete(schema.conductorPoolPermanentSkips)
    .where(
      and(
        eq(schema.conductorPoolPermanentSkips.allianceId, input.allianceId),
        eq(schema.conductorPoolPermanentSkips.poolType, input.poolType),
        inArray(
          schema.conductorPoolPermanentSkips.memberId,
          existing.map((row) => row.memberId),
        ),
      ),
    );

  await unskipPoolMembers({
    allianceId: input.allianceId,
    poolType: input.poolType,
    memberIds: existing.map((row) => row.memberId),
  });

  const generation = await getCurrentPoolGeneration(input.allianceId, input.poolType);
  const generationRows = await db
    .select({
      memberId: schema.conductorPoolEntries.memberId,
      sequencePosition: schema.conductorPoolEntries.sequencePosition,
    })
    .from(schema.conductorPoolEntries)
    .where(
      and(
        eq(schema.conductorPoolEntries.allianceId, input.allianceId),
        eq(schema.conductorPoolEntries.poolType, input.poolType),
        eq(schema.conductorPoolEntries.generation, generation),
      ),
    );
  if (generationRows.length === 0) {
    return { released: existing.map((row) => row.memberId) };
  }
  const present = new Set(generationRows.map((row) => row.memberId));
  const missing = existing.filter((row) => !present.has(row.memberId));
  const maxSequence = generationRows.reduce(
    (max, row) => Math.max(max, row.sequencePosition ?? 0),
    0,
  );
  const positions = sequencePositionsAfterMax(maxSequence, missing.length);
  for (let index = 0; index < missing.length; index += 1) {
    const member = missing[index]!;
    await db.insert(schema.conductorPoolEntries).values({
      id: nanoid(),
      allianceId: input.allianceId,
      poolType: input.poolType,
      generation,
      memberId: member.memberId,
      memberName: member.memberName,
      sequencePosition: positions[index]!,
    });
  }
  return { released: existing.map((row) => row.memberId) };
}
