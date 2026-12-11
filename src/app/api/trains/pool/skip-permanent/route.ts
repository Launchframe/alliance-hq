import { NextResponse } from "next/server";

import { writeTrainsOfficerAudit } from "@/lib/bff/officer-action-audit.server";
import { resolveTrainRequestContext } from "@/lib/trains/api-context";
import { isRankPoolSkipType } from "@/lib/trains/pool-skip.shared";
import { permanentlySkipPoolMembers } from "@/lib/trains/pool";
import {
  clearConductorAssignment,
  getConductorRecord,
} from "@/lib/trains/repository";
import { resolveTrainSeasonKey } from "@/lib/trains/service";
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
    members?: Array<{ memberId?: string; memberName?: string }>;
    date?: string;
    track?: unknown;
  };
  const poolType = body.poolType;
  const members = (body.members ?? [])
    .map((member) => ({
      memberId: member.memberId?.trim() ?? "",
      memberName: member.memberName?.trim() ?? "",
    }))
    .filter((member) => member.memberId && member.memberName);
  if (!poolType || !isRankPoolSkipType(poolType) || members.length === 0) {
    return NextResponse.json(
      { error: "Permanent skip applies to a rank-pool member." },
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
  const pending = pendingId
    ? members.filter((member) => member.memberId === pendingId)
    : [];
  const rest = members.filter((member) => member.memberId !== pendingId);

  if (pending.length > 0 && date) {
    await clearConductorAssignment(ctx.allianceId, date, seasonKey, {
      releasePool: false,
      track,
    });
    await permanentlySkipPoolMembers({
      allianceId: ctx.allianceId,
      poolType,
      members: pending,
      createdByHqUserId: session.hqUserId,
      selectedForDate: date,
      track,
    });
  }
  if (rest.length > 0) {
    await permanentlySkipPoolMembers({
      allianceId: ctx.allianceId,
      poolType,
      members: rest,
      createdByHqUserId: session.hqUserId,
      selectedForDate: null,
      track: null,
    });
  }

  await writeTrainsOfficerAudit({
    sessionId: session.id,
    allianceId: ctx.allianceId,
    hqUserId: session.hqUserId,
    action: "trains.pool_skip_permanent",
    severity: "update",
    resourceType: "conductor_pool",
    resourceId: `${ctx.allianceId}:${poolType}`,
    metadata: {
      poolType,
      memberIds: members.map((member) => member.memberId),
    },
  });

  return NextResponse.json({
    skipped: members.map((member) => member.memberId),
  });
}
