import { NextResponse } from "next/server";
import { z } from "zod";

import { requireApiSession } from "@/lib/session";
import { vsActorForSession } from "@/lib/vs-performance/api-helpers.server";
import {
  getVsReportDeliveryPrefs,
  setVsReportDeliveryPrefs,
} from "@/lib/vs-performance/report-delivery.server";
import {
  requireAlliancePermission,
  requireSessionPermission,
} from "@/lib/rbac/require-permission";

export const dynamic = "force-dynamic";

const putSchema = z
  .object({
    daily: z.boolean(),
    weekly: z.boolean(),
  })
  .strict();

export async function GET() {
  try {
    const session = await requireApiSession();
    if (session instanceof NextResponse) return session;
    const actor = vsActorForSession(session);
    if (actor instanceof NextResponse) return actor;
    const denied = await requireSessionPermission(session.id, "scores:read");
    if (denied) return denied;
    const prefs = await getVsReportDeliveryPrefs(actor.allianceId);
    return NextResponse.json(prefs);
  } catch {
    return NextResponse.json({ error: "load_failed" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const session = await requireApiSession();
    if (session instanceof NextResponse) return session;
    const actor = vsActorForSession(session);
    if (actor instanceof NextResponse) return actor;

    const denied = await requireAlliancePermission(
      session.id,
      actor.allianceId,
      "trains:write",
    );
    if (denied) return denied;

    const body = putSchema.safeParse(await request.json());
    if (!body.success) {
      return NextResponse.json({ error: "invalid" }, { status: 400 });
    }
    await setVsReportDeliveryPrefs(actor.allianceId, body.data);
    return NextResponse.json(body.data);
  } catch {
    return NextResponse.json({ error: "save_failed" }, { status: 500 });
  }
}
