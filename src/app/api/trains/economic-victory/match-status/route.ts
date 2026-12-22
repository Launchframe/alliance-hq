import { NextResponse } from "next/server";

import { requireApiSession } from "@/lib/session";
import { requireSessionPermission } from "@/lib/rbac/require-permission";
import { resolveTrainRequestContext } from "@/lib/trains/api-context";
import { loadAllianceTrainLeadTimeDays } from "@/lib/trains/alliance-train-lead-time.server";
import { loadEconomicVictoryMatchTotals } from "@/lib/trains/economic-victory-report.server";
import { vsScoreReferenceDate } from "@/lib/trains/vs-week-days.shared";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;

  const denied = await requireSessionPermission(
    sessionOrError.id,
    "scores:read",
  );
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
  const scoreDate = vsScoreReferenceDate(trainDate, leadDays);
  let totals: Awaited<ReturnType<typeof loadEconomicVictoryMatchTotals>> = null;
  try {
    totals = await loadEconomicVictoryMatchTotals(ctx.allianceId, scoreDate);
  } catch {
    totals = null;
  }
  const opponentPresent =
    totals?.opponentScore != null && totals.opponentScore.trim() !== "";

  return NextResponse.json({
    scoreDate,
    opponentPresent,
    ourScorePresent:
      totals?.ourScore != null && totals.ourScore.trim() !== "",
  });
}
