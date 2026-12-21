import { NextResponse } from "next/server";

import { writeTrainsOfficerAudit } from "@/lib/bff/officer-action-audit.server";
import { resolveTrainRequestContext } from "@/lib/trains/api-context";
import { lockConductorsForDates } from "@/lib/trains/service";
import { requireApiSession } from "@/lib/session";
import { requireTrainOfficer } from "@/lib/rbac/require-permission";
import { resolveTrainActorHqUserId } from "@/lib/trains/train-ownership.server";
import { parseTrainTrack } from "@/lib/trains/track.shared";

export const dynamic = "force-dynamic";

import { withTrainCoverage } from "@/lib/time-off/train-coverage-route.server";
export const POST = withTrainCoverage(post);

async function post(request: Request) {
  const sessionOrError = await requireApiSession();

  if (sessionOrError instanceof NextResponse) return sessionOrError;

  const session = sessionOrError;
  const denied = await requireTrainOfficer(session.id);
  if (denied) return denied;

  const ctx = await resolveTrainRequestContext();
  if (ctx instanceof NextResponse) return ctx;

  const body = (await request.json()) as { dates?: string[]; track?: unknown };
  const dates = Array.isArray(body.dates)
    ? body.dates.filter((date) => typeof date === "string" && date.trim())
    : [];

  if (dates.length === 0) {
    return NextResponse.json({ error: "No dates to lock." }, { status: 400 });
  }

  try {
    const { records, poolsRefreshed } = await lockConductorsForDates({
      allianceId: ctx.allianceId,
      dates,
      lockedByHqUserId: await resolveTrainActorHqUserId(session.id),
      track: parseTrainTrack(body.track),
    });
    await writeTrainsOfficerAudit({
      sessionId: session.id,
      allianceId: ctx.allianceId,
      hqUserId: session.hqUserId,
      action: "trains.conductor_lock_batch",
      severity: "routine",
      resourceType: "train_conductor_record",
      resourceId: `${ctx.allianceId}:batch`,
      metadata: {
        dates,
        lockedCount: records.length,
      },
    });
    return NextResponse.json({ records, poolsRefreshed });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Lock failed.";
    const status = message.includes("already locked") ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
