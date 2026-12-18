import { NextResponse } from "next/server";
import { z } from "zod";

import { CONDUCTOR_MECHANISMS } from "@/lib/trains/types";
import { resolveTrainRequestContext } from "@/lib/trains/api-context";
import { getConductorStats } from "@/lib/trains/repository";
import { confirmConductorMinimumOverride } from "@/lib/trains/service";
import { requireApiSession } from "@/lib/session";
import { requireTrainOfficer } from "@/lib/rbac/require-permission";
import { parseTrainTrack } from "@/lib/trains/track.shared";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  date: z.string().trim().min(1),
  memberId: z.string().trim().min(1),
  memberName: z.string().trim().min(1),
  mechanism: z.enum(CONDUCTOR_MECHANISMS),
  overrideReason: z.string().trim().max(500).optional(),
  track: z.union([z.literal(1), z.literal(2)]).optional(),
});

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

  const parsed = bodySchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid override payload." }, { status: 400 });
  }

  try {
    const result = await confirmConductorMinimumOverride({
      allianceId: ctx.allianceId,
      date: parsed.data.date,
      memberId: parsed.data.memberId,
      memberName: parsed.data.memberName,
      mechanism: parsed.data.mechanism,
      overrideReason: parsed.data.overrideReason,
      sessionId: session.id,
      hqUserId: session.hqUserId,
      track: parseTrainTrack(parsed.data.track),
    });

    const stats = await getConductorStats(ctx.allianceId, result.memberId, {
      beforeDate: parsed.data.date,
    });

    return NextResponse.json({ result, stats });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Override failed.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
