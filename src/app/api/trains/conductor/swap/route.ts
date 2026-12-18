import { NextResponse } from "next/server";

import { writeTrainsOfficerAudit } from "@/lib/bff/officer-action-audit.server";
import { resolveTrainRequestContext } from "@/lib/trains/api-context";
import { swapConductors } from "@/lib/trains/service";
import { requireApiSession } from "@/lib/session";
import { requireTrainOfficer } from "@/lib/rbac/require-permission";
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

  const body = (await request.json()) as {
    dateA?: string;
    dateB?: string;
    track?: unknown;
  };
  const dateA = body.dateA?.trim();
  const dateB = body.dateB?.trim();

  if (!dateA || !dateB) {
    return NextResponse.json(
      { error: "Both dateA and dateB are required." },
      { status: 400 },
    );
  }

  try {
    const { records } = await swapConductors({
      allianceId: ctx.allianceId,
      dateA,
      dateB,
      track: parseTrainTrack(body.track),
    });
    await writeTrainsOfficerAudit({
      sessionId: session.id,
      allianceId: ctx.allianceId,
      hqUserId: session.hqUserId,
      action: "trains.conductor_swap",
      severity: "update",
      resourceType: "train_conductor_record",
      resourceId: `${ctx.allianceId}:${dateA}:${dateB}`,
      metadata: {
        dateA,
        dateB,
        records: records.map((record) => ({
          date: record.date,
          conductorMemberId: record.conductorMemberId,
          conductorMemberName: record.conductorMemberName,
        })),
      },
    });
    return NextResponse.json({ records });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Swap failed.";
    const status = message.includes("already locked") ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
