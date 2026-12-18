import { NextResponse } from "next/server";
import { z } from "zod";

import {
  allianceRouteErrorResponse,
  requireAllianceRoutePermission,
  resolveAllianceRouteForSession,
} from "@/lib/alliance/alliance-route-context.server";
import { writeAuditLog } from "@/lib/bff/audit";
import { sessionHasPermissionForAlliance } from "@/lib/rbac/context";
import { requireApiSession } from "@/lib/session";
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

type RouteContext = { params: Promise<{ tag: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const sessionOrError = await requireApiSession();
    if (sessionOrError instanceof NextResponse) return sessionOrError;

    const session = sessionOrError;
    const { tag } = await context.params;
    const alliance = await resolveAllianceRouteForSession(session.id, tag);
    const denied = await requireAllianceRoutePermission(
      session.id,
      alliance.allianceId,
      "scores:read",
    );
    if (denied) return denied;

    const [isAdmin, canWriteTrains] = await Promise.all([
      sessionHasPermissionForAlliance(
        session.id,
        alliance.allianceId,
        "alliance:admin",
      ),
      sessionHasPermissionForAlliance(
        session.id,
        alliance.allianceId,
        "trains:write",
      ),
    ]);
    const canManage = isAdmin || canWriteTrains;
    const minutes = await loadAllianceTrackDepartMinutes(alliance.allianceId);
    return NextResponse.json({
      allianceTag: alliance.tag,
      track1: formatTrackDepartTime(minutes[1]),
      track2: formatTrackDepartTime(minutes[2]),
      canManage,
    });
  } catch (error) {
    return allianceRouteErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const sessionOrError = await requireApiSession();
    if (sessionOrError instanceof NextResponse) return sessionOrError;

    const session = sessionOrError;
    const { tag } = await context.params;
    const alliance = await resolveAllianceRouteForSession(session.id, tag);
    const [isAdmin, canWriteTrains] = await Promise.all([
      sessionHasPermissionForAlliance(
        session.id,
        alliance.allianceId,
        "alliance:admin",
      ),
      sessionHasPermissionForAlliance(
        session.id,
        alliance.allianceId,
        "trains:write",
      ),
    ]);
    if (!isAdmin && !canWriteTrains) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = patchSchema.safeParse(await request.json());
    const track1 = body.success ? parseTrackDepartTimeInput(body.data.track1) : null;
    const track2 = body.success ? parseTrackDepartTimeInput(body.data.track2) : null;
    if (track1 == null || track2 == null) {
      return NextResponse.json({ error: "invalid_track_time" }, { status: 400 });
    }

    const before = await loadAllianceTrackDepartMinutes(alliance.allianceId);
    const saved = await saveAllianceTrackDepartMinutes(alliance.allianceId, {
      1: track1,
      2: track2,
    });
    if (before[1] !== saved[1] || before[2] !== saved[2]) {
      await writeAuditLog({
        sessionId: session.id,
        allianceId: alliance.allianceId,
        hqUserId: session.hqUserId ?? undefined,
        action: "trains.alliance_track_depart_time_update",
        severity: "update",
        resourceType: "alliance",
        resourceId: alliance.allianceId,
        resourceName: alliance.name,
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
      allianceTag: alliance.tag,
      track1: formatTrackDepartTime(saved[1]),
      track2: formatTrackDepartTime(saved[2]),
      canManage: true,
    });
  } catch (error) {
    return allianceRouteErrorResponse(error);
  }
}
