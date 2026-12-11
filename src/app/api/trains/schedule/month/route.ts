import { NextResponse } from "next/server";

import { loadMonthSchedulePage } from "@/lib/trains/load-dashboard";
import { parseTrainTrack } from "@/lib/trains/track.shared";
import { requireApiSession } from "@/lib/session";
import { requireSessionPermission } from "@/lib/rbac/require-permission";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const sessionOrError = await requireApiSession();

  if (sessionOrError instanceof NextResponse) return sessionOrError;

  const session = sessionOrError;
  const denied = await requireSessionPermission(session.id, "scores:read");
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const monthParam = searchParams.get("month")?.trim();
  if (!monthParam || !/^\d{4}-\d{2}$/.test(monthParam)) {
    return NextResponse.json(
      { error: "month query parameter must be YYYY-MM." },
      { status: 400 },
    );
  }

  const payload = await loadMonthSchedulePage(
    session.id,
    monthParam,
    parseTrainTrack(searchParams.get("track")),
  );
  if (!payload) {
    return NextResponse.json(
      { error: "Could not load month schedule." },
      { status: 400 },
    );
  }

  return NextResponse.json(payload);
}
