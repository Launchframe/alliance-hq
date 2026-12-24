import { NextResponse } from "next/server";
import { z } from "zod";

import { writeAuditLog } from "@/lib/bff/audit";
import { requireApiSession } from "@/lib/session";
import {
  requireAlliancePermission,
  requireSessionPermission,
} from "@/lib/rbac/require-permission";
import { resolveTrainRequestContext } from "@/lib/trains/api-context";
import {
  loadAllianceTrackDepartMinutes,
  saveAllianceTrackDepartMinutes,
} from "@/lib/trains/alliance-track-depart.server";
import {
  formatTrackDepartTime,
  parseTrackDepartTimeInput,
} from "@/lib/trains/track.shared";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  track1: z.string(),
  track2: z.string(),
});

export async function GET() {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;

  const denied = await requireSessionPermission(
    sessionOrError.id,
    "scores:read",
  );
  if (denied) return denied;

  const ctx = await resolveTrainRequestContext();
  if (ctx instanceof NextResponse) return ctx;

  const writeDenied = await requireSessionPermission(
    sessionOrError.id,
    "trains:write",
  );
  const minutes = await loadAllianceTrackDepartMinutes(ctx.allianceId);
  return NextResponse.json({
    track1: formatTrackDepartTime(minutes[1]),
    track2: formatTrackDepartTime(minutes[2]),
    canManage: writeDenied == null,
  });
}

export async function PATCH(request: Request) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;

  const ctx = await resolveTrainRequestContext();
  if (ctx instanceof NextResponse) return ctx;

  const denied = await requireAlliancePermission(
    sessionOrError.id,
    ctx.allianceId,
    "trains:write",
  );
  if (denied) return denied;

  const body = patchSchema.safeParse(await request.json());
  const track1 = body.success
    ? parseTrackDepartTimeInput(body.data.track1)
    : null;
  const track2 = body.success
    ? parseTrackDepartTimeInput(body.data.track2)
    : null;
  if (track1 == null || track2 == null) {
    return NextResponse.json({ error: "invalid_track_time" }, { status: 400 });
  }

  const before = await loadAllianceTrackDepartMinutes(ctx.allianceId);
  const saved = await saveAllianceTrackDepartMinutes(ctx.allianceId, {
    1: track1,
    2: track2,
  });
  if (before[1] !== saved[1] || before[2] !== saved[2]) {
    await writeAuditLog({
      sessionId: sessionOrError.id,
      allianceId: ctx.allianceId,
      hqUserId: sessionOrError.hqUserId ?? undefined,
      action: "trains.alliance_track_depart_time_update",
      severity: "update",
      resourceType: "alliance",
      resourceId: ctx.allianceId,
      metadata: {
        before: {
          track1: formatTrackDepartTime(before[1]),
          track2: formatTrackDepartTime(before[2]),
        },
        after: {
          track1: formatTrackDepartTime(saved[1]),
          track2: formatTrackDepartTime(saved[2]),
        },
      },
    });
  }

  return NextResponse.json({
    track1: formatTrackDepartTime(saved[1]),
    track2: formatTrackDepartTime(saved[2]),
    canManage: true,
  });
}
