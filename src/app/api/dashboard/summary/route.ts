import { NextResponse } from "next/server";

import {
  loadDashboardSummary,
  MissingDashboardAllianceError,
} from "@/lib/analytics/dashboard-summary.server";
import { collectDatabaseErrorText } from "@/lib/db/error-message";
import { requireSessionPermission } from "@/lib/rbac/require-permission";
import { requireApiSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const sessionOrError = await requireApiSession();

  if (sessionOrError instanceof NextResponse) return sessionOrError;

  const session = sessionOrError;
  const denied = await requireSessionPermission(session.id, "members:read");
  if (denied) return denied;

  try {
    const payload = await loadDashboardSummary(session.id);
    return NextResponse.json(payload);
  } catch (error) {
    if (error instanceof MissingDashboardAllianceError) {
      return NextResponse.json({ needsAlliance: true });
    }
    console.error("[api/dashboard/summary]", collectDatabaseErrorText(error));
    return NextResponse.json({ error: "Failed to load dashboard" }, { status: 500 });
  }
}
