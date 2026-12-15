import { NextResponse } from "next/server";

import { loadAllianceTrainLeadTimeDays } from "@/lib/trains/alliance-train-lead-time.server";
import { resolveTrainRequestContext } from "@/lib/trains/api-context";
import { prepareEconomicVictoryDraw } from "@/lib/trains/economic-victory-report.server";
import { requireApiSession } from "@/lib/session";
import { requireSessionPermission } from "@/lib/rbac/require-permission";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;

  const denied = await requireSessionPermission(sessionOrError.id, "scores:read");
  if (denied) return denied;

  const ctx = await resolveTrainRequestContext();
  if (ctx instanceof NextResponse) return ctx;

  const trainDate = new URL(request.url).searchParams.get("date")?.trim();
  if (!trainDate || !/^\d{4}-\d{2}-\d{2}$/.test(trainDate)) {
    return NextResponse.json(
      { error: "date query parameter (YYYY-MM-DD) is required." },
      { status: 400 },
    );
  }

  const leadDays = await loadAllianceTrainLeadTimeDays(ctx.allianceId);
  const draw = await prepareEconomicVictoryDraw({
    allianceId: ctx.allianceId,
    trainDate,
    leadDays,
  });
  if (draw.status !== "ok") {
    return NextResponse.json(
      { error: "Economic Victory has no report for this day.", status: draw.status },
      { status: 400 },
    );
  }

  return NextResponse.json({
    report: draw.report,
    pool: draw.pool.map((candidate) => ({
      memberId: candidate.memberId,
      memberName: candidate.memberName,
      priorDayVsScore: candidate.priorDayVsScore ?? 0,
      ticketCount: 1,
    })),
  });
}
