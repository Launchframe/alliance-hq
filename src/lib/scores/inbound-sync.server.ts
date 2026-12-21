import "server-only";

import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";

import { getDb, schema } from "@/lib/db";
import {
  donationDateHasHqScores,
  parseDonationAmount,
  replaceDonationScoresForDate,
} from "@/lib/donation-scores/repository.server";
import { addCalendarDays, getServerCalendarDate } from "@/lib/trains/game-time";
import {
  resolveVsAshedConnection,
  VsSyncError,
  type VsAshedConnection,
} from "@/lib/vs-scores/ashed-transport.server";
import { validateVsPeriod, type VsPeriod } from "@/lib/vs-scores/evidence.shared";
import { lockAlliance } from "@/lib/vs-scores/repository.server";
import { fetchRemoteVsScope } from "@/lib/vs-scores/sync.server";
import { appApiUrl, authHeaders } from "@/lib/base44/fetch";
import type { InboundScoreSyncStatus } from "@/lib/scores/inbound-sync.shared";

const LOOKBACK_DAYS = 14;

export type InboundSyncResult = {
  allianceId: string;
  status: InboundScoreSyncStatus;
  vsDates: number;
  donationDates: number;
};

export type InboundScoreSyncState = {
  status: InboundScoreSyncStatus;
  syncedAt: Date;
};

async function recordInboundSyncResult(result: InboundSyncResult): Promise<void> {
  const syncedAt = new Date();
  await getDb()
    .insert(schema.inboundScoreSyncState)
    .values({
      allianceId: result.allianceId,
      status: result.status,
      syncedAt,
    })
    .onConflictDoUpdate({
      target: schema.inboundScoreSyncState.allianceId,
      set: {
        status: result.status,
        syncedAt,
      },
    });
}

export async function readInboundScoreSyncState(
  allianceId: string,
): Promise<InboundScoreSyncState | null> {
  const [row] = await getDb()
    .select({
      status: schema.inboundScoreSyncState.status,
      syncedAt: schema.inboundScoreSyncState.syncedAt,
    })
    .from(schema.inboundScoreSyncState)
    .where(eq(schema.inboundScoreSyncState.allianceId, allianceId))
    .limit(1);
  return row ?? null;
}

type RemoteDonation = { memberId: string; memberName: string; amount: number };

function lookbackDates(today = getServerCalendarDate()): string[] {
  return Array.from({ length: LOOKBACK_DAYS }, (_, index) =>
    addCalendarDays(today, -(index + 1)),
  );
}

function vsScopesForDate(recordedDate: string): Array<{ recordedDate: string; period: VsPeriod }> {
  if (validateVsPeriod(recordedDate, "weekly")) {
    return [{ recordedDate, period: "weekly" }];
  }
  if (validateVsPeriod(recordedDate, "daily")) {
    return [{ recordedDate, period: "daily" }];
  }
  return [];
}

async function fetchRemoteDonations(
  context: VsAshedConnection,
  recordedDate: string,
): Promise<RemoteDonation[]> {
  const result: RemoteDonation[] = [];
  const seen = new Set<string>();
  let skip = 0;
  for (let page = 0; page < 50; page++) {
    const params = new URLSearchParams({
      q: JSON.stringify({
        alliance_id: context.allianceId,
        recorded_date: recordedDate,
      }),
      sort: "id",
      limit: "200",
      skip: String(skip),
    });
    const response = await fetch(
      appApiUrl(context.connection, `/entities/Donation?${params}`),
      {
        method: "GET",
        headers: {
          ...authHeaders(context.connection),
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      },
    );
    if (response.status === 401 || response.status === 403) {
      throw new VsSyncError("credentials_required");
    }
    if (!response.ok) throw new VsSyncError("failed");
    const body: unknown = await response.json();
    if (!Array.isArray(body)) throw new VsSyncError("invalid_snapshot");
    if (!body.length) return result;
    skip += body.length;
    for (const value of body) {
      if (!value || typeof value !== "object") throw new VsSyncError("invalid_snapshot");
      const row = value as Record<string, unknown>;
      const id = typeof row.id === "string" ? row.id : null;
      const memberId =
        typeof row.member_id === "string"
          ? row.member_id
          : typeof row.memberId === "string"
            ? row.memberId
            : null;
      const recorded =
        typeof row.recorded_date === "string" ? row.recorded_date.slice(0, 10) : "";
      if (!id || seen.has(id)) throw new VsSyncError("invalid_snapshot");
      seen.add(id);
      if (!memberId) continue;
      if (recorded && recorded !== recordedDate) throw new VsSyncError("invalid_snapshot");
      const memberName =
        typeof row.member_name === "string" && row.member_name.trim()
          ? row.member_name.trim()
          : typeof row.memberName === "string" && row.memberName.trim()
            ? row.memberName.trim()
            : memberId;
      result.push({
        memberId,
        memberName,
        amount: parseDonationAmount(row.amount ?? row.score ?? row.points ?? row.total ?? 0),
      });
    }
  }
  throw new VsSyncError("invalid_snapshot");
}

async function rosterNames(allianceId: string): Promise<Map<string, string>> {
  const rows = await getDb()
    .select({
      id: schema.allianceMembers.ashedMemberId,
      name: schema.allianceMembers.currentName,
    })
    .from(schema.allianceMembers)
    .where(eq(schema.allianceMembers.allianceId, allianceId));
  return new Map(rows.map((row) => [row.id, row.name]));
}

async function importRemoteVsScope(
  allianceId: string,
  recordedDate: string,
  period: VsPeriod,
  remote: Array<{ memberId: string; score: number }>,
  names: Map<string, string>,
): Promise<void> {
  const db = getDb();
  await db.transaction(async (tx) => {
    await lockAlliance(tx, allianceId);
    const heads = await tx
      .select()
      .from(schema.vsScoreHeads)
      .where(
        and(
          eq(schema.vsScoreHeads.allianceId, allianceId),
          eq(schema.vsScoreHeads.recordedDate, recordedDate),
          eq(schema.vsScoreHeads.period, period),
        ),
      );
    const byMember = new Map(heads.map((head) => [head.memberId, head]));
    const remoteMembers = new Set(remote.map((row) => row.memberId));
    const now = new Date();

    for (const row of remote) {
      const existing = byMember.get(row.memberId);
      if (existing && existing.origin !== "ashed") continue;
      if (existing && existing.score === row.score && existing.origin === "ashed") continue;
      const memberName = names.get(row.memberId) ?? existing?.memberName ?? row.memberId;
      const next = {
        id: existing?.id ?? nanoid(),
        allianceId,
        memberId: row.memberId,
        memberName,
        recordedDate,
        period,
        score: row.score,
        origin: "ashed" as const,
        version: (existing?.version ?? 0) + 1,
        batchId: null,
        sourceJobId: null,
        basis: [] as Array<{ id: string; version: number }>,
        updatedAt: now,
      };
      await tx
        .insert(schema.vsScoreHeads)
        .values(next)
        .onConflictDoUpdate({
          target: [
            schema.vsScoreHeads.allianceId,
            schema.vsScoreHeads.memberId,
            schema.vsScoreHeads.period,
            schema.vsScoreHeads.recordedDate,
          ],
          set: {
            score: next.score,
            origin: next.origin,
            version: next.version,
            memberName: next.memberName,
            batchId: null,
            sourceJobId: null,
            basis: [],
            updatedAt: now,
          },
        });
      await tx.insert(schema.vsScoreRevisions).values({
        id: nanoid(),
        headId: next.id,
        allianceId,
        version: next.version,
        score: next.score,
        origin: "ashed",
        batchId: null,
        sourceJobId: null,
        basis: [],
        recordedByHqUserId: null,
        recordedAt: now,
      });
    }

    for (const head of heads) {
      if (head.origin !== "ashed" || remoteMembers.has(head.memberId) || head.score == null) {
        continue;
      }
      const version = head.version + 1;
      await tx
        .update(schema.vsScoreHeads)
        .set({ score: null, version, updatedAt: now })
        .where(eq(schema.vsScoreHeads.id, head.id));
      await tx.insert(schema.vsScoreRevisions).values({
        id: nanoid(),
        headId: head.id,
        allianceId,
        version,
        score: null,
        origin: "ashed",
        batchId: null,
        sourceJobId: null,
        basis: [],
        recordedByHqUserId: null,
        recordedAt: now,
      });
    }
  });
}

async function pullInboundScoresForAlliance(
  allianceId: string,
  today: string,
): Promise<InboundSyncResult> {
  let context: VsAshedConnection | null;
  try {
    context = await resolveVsAshedConnection(allianceId);
  } catch (error) {
    return {
      allianceId,
      status:
        error instanceof VsSyncError && error.code === "credentials_required"
          ? "credentials_required"
          : "failed",
      vsDates: 0,
      donationDates: 0,
    };
  }
  if (!context) {
    return { allianceId, status: "skipped", vsDates: 0, donationDates: 0 };
  }

  const names = await rosterNames(allianceId);
  let vsDates = 0;
  let donationDates = 0;
  try {
    for (const recordedDate of lookbackDates(today)) {
      for (const scope of vsScopesForDate(recordedDate)) {
        const remote = await fetchRemoteVsScope(context, scope.recordedDate, scope.period);
        await importRemoteVsScope(
          allianceId,
          scope.recordedDate,
          scope.period,
          remote,
          names,
        );
        vsDates += 1;
      }
      if (!(await donationDateHasHqScores(allianceId, recordedDate))) {
        const remote = await fetchRemoteDonations(context, recordedDate);
        await replaceDonationScoresForDate({
          allianceId,
          recordedDate,
          origin: "ashed",
          rows: remote.map((row) => ({
            memberId: row.memberId,
            memberName: names.get(row.memberId) ?? row.memberName,
            amount: row.amount,
          })),
        });
        donationDates += 1;
      }
    }
    return { allianceId, status: "synced", vsDates, donationDates };
  } catch (error) {
    return {
      allianceId,
      status:
        error instanceof VsSyncError && error.code === "credentials_required"
          ? "credentials_required"
          : "failed",
      vsDates,
      donationDates,
    };
  }
}

export async function syncInboundScoresForAlliance(
  allianceId: string,
  today = getServerCalendarDate(),
): Promise<InboundSyncResult> {
  const result = await pullInboundScoresForAlliance(allianceId, today);
  await recordInboundSyncResult(result);
  return result;
}

export async function runInboundScoreSyncPass(
  today = getServerCalendarDate(),
): Promise<{ alliances: number; failed: number }> {
  const alliances = await getDb()
    .select({ id: schema.alliances.id, mode: schema.alliances.operatingMode })
    .from(schema.alliances);
  let failed = 0;
  let count = 0;
  const deadline = Date.now() + 240_000;
  for (const alliance of alliances) {
    if (alliance.mode !== "ashed") continue;
    if (Date.now() >= deadline) {
      failed += 1;
      break;
    }
    const result = await syncInboundScoresForAlliance(alliance.id, today);
    count += 1;
    if (result.status === "failed" || result.status === "credentials_required") {
      failed += 1;
    }
  }
  return { alliances: count, failed };
}
