import { NextResponse } from "next/server";

import { runInboundScoreSyncPass } from "@/lib/scores/inbound-sync.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ code: "forbidden" }, { status: 403 });
  }
  try {
    const result = await runInboundScoreSyncPass();
    return NextResponse.json({ ok: result.failed === 0, ...result });
  } catch {
    return NextResponse.json({ ok: false, code: "failed" }, { status: 503 });
  }
}
