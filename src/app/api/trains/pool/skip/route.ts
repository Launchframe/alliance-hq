import { NextResponse } from "next/server";

import { writeTrainsOfficerAudit } from "@/lib/bff/officer-action-audit.server";
import { resolveTrainRequestContext } from "@/lib/trains/api-context";
import { isRankPoolSkipType } from "@/lib/trains/pool-skip.shared";
import { skipPoolMembers } from "@/lib/trains/pool";
import {
  clearConductorAssignment,
  getConductorRecord,
} from "@/lib/trains/repository";
import { getServerCalendarDate, resolveTrainSeasonKey } from "@/lib/trains/service";
import { parseTrainTrack } from "@/lib/trains/track.shared";
import type { PoolType } from "@/lib/trains/types";
import { requireApiSession } from "@/lib/session";
import { requireTrainOfficer } from "@/lib/rbac/require-permission";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;

  const session = sessionOrError;
  const denied = await requireTrainOfficer(session.id);
  if (denied) return denied;

  const ctx = await resolveTrainRequestContext();
  if (ctx instanceof NextResponse) return ctx;

  const body = (await request.json()) as {
    poolType?: PoolType;
    memberIds?: string[];
    date?: string;
    track?: unknown;
  };
  const poolType = body.poolType;
  const memberIds = [...new Set(body.memberIds ?? [])].filter(Boolean);
  if (!poolType || !isRankPoolSkipType(poolType) || memberIds.length === 0) {
    return NextResponse.json(
      { error: "Skip applies to a rank-pool member." },
      { status: 400 },
    );
  }

  const date = body.date?.trim() || null;
  const track = parseTrainTrack(body.track);
  const seasonKey = await resolveTrainSeasonKey(ctx.allianceId);
  const record = date
    ? await getConductorRecord(ctx.allianceId, date, seasonKey, undefined, track)
    : null;
  const pendingId =
    record && !record.lockedAt && record.conductorMemberId
      ? record.conductorMemberId
      : null;
  const pendingIds = pendingId
    ? memberIds.filter((id) => id === pendingId)
    : [];
  const poolIds = memberIds.filter((id) => id !== pendingId);

  if (pendingIds.length > 0 && date) {
    await clearConductorAssignment(ctx.allianceId, date, seasonKey, {
      releasePool: false,
      track,
    });
    await skipPoolMembers({
      allianceId: ctx.allianceId,
      poolType,
      memberIds: pendingIds,
      selectedForDate: date,
      track,
    });
  }
  const poolSkipped =
    poolIds.length > 0
      ? await skipPoolMembers({
          allianceId: ctx.allianceId,
          poolType,
          memberIds: poolIds,
          selectedForDate: null,
          track: null,
        })
      : { skipped: [] };

  await writeTrainsOfficerAudit({
    sessionId: session.id,
    allianceId: ctx.allianceId,
    hqUserId: session.hqUserId,
    action: "trains.pool_skip",
    severity: "update",
    resourceType: "conductor_pool",
    resourceId: `${ctx.allianceId}:${poolType}`,
    metadata: {
      poolType,
      date: date ?? getServerCalendarDate(),
      track,
      memberIds,
    },
  });

  return NextResponse.json({
    skipped: [...pendingIds, ...poolSkipped.skipped],
  });
}
