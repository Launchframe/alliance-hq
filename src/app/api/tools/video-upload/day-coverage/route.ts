import { NextResponse } from "next/server";

import { resolveSessionAllianceId } from "@/lib/alliance/session-memberships";
import { getAshedAllianceIdIfLinked } from "@/lib/alliance/ashed-write-guard";
import { getAshedConnection, requireApiSession } from "@/lib/session";
import { sessionCanReadAllianceVideoQueue } from "@/lib/video/processor-slots.server";
import { findDayCoverage } from "@/lib/video/day-coverage.server";
import { recordedDateForWeekDay } from "@/lib/video/vs-week-batch.shared";
import { vsWeekStartSchema } from "@/lib/vs-performance/weekly-plan.shared";
import type { VsWeekDayNumber } from "@/lib/trains/vs-week-days.shared";

export const dynamic = "force-dynamic";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/tools/video-upload/day-coverage
 * ?scoreTarget=&recordedDate= | &weekStart= | &hqEventId=&boardId=
 * Optional team, eventId (Ashed storm event), excludeJobId.
 */
export async function GET(request: Request) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;
  const session = sessionOrError;
  const allowed = await sessionCanReadAllianceVideoQueue(session.id, session);
  if (!allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const allianceId = resolveSessionAllianceId(session);
  if (!allianceId) {
    return NextResponse.json({ days: {} });
  }

  const params = new URL(request.url).searchParams;
  const scoreTarget = params.get("scoreTarget")?.trim() ?? "";
  if (!scoreTarget || scoreTarget.length > 64) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const weekStart = params.get("weekStart")?.trim() ?? "";
  const recordedDate = params.get("recordedDate")?.trim() ?? "";
  const hqEventId = params.get("hqEventId")?.trim() || null;
  const boardId = params.get("boardId")?.trim() || null;
  const teamParam = params.get("team");
  const team = teamParam === "A" || teamParam === "B" ? teamParam : null;

  let recordedDates: string[] = [];
  if (weekStart) {
    const parsed = vsWeekStartSchema.safeParse(weekStart);
    if (!parsed.success) {
      return NextResponse.json({ error: "invalid" }, { status: 400 });
    }
    recordedDates = ([1, 2, 3, 4, 5, 6] as const).map((day) =>
      recordedDateForWeekDay(parsed.data, day as VsWeekDayNumber),
    );
  } else if (recordedDate) {
    if (!DATE_PATTERN.test(recordedDate)) {
      return NextResponse.json({ error: "invalid" }, { status: 400 });
    }
    recordedDates = [recordedDate];
  } else if (!hqEventId || !boardId) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }

  const connection = await getAshedConnection(session.id);
  const ashedAllianceId = await getAshedAllianceIdIfLinked(allianceId);
  const days = await findDayCoverage({
    allianceId,
    scoreTarget,
    recordedDates,
    team,
    eventId: params.get("eventId")?.trim() || null,
    hqEventId,
    boardId,
    excludeJobId: params.get("excludeJobId")?.trim() || null,
    connection,
    ashedAllianceId,
  });
  return NextResponse.json({ days });
}
