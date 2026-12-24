import { NextResponse } from "next/server";

import { processVsReportDeliveries } from "@/lib/vs-performance/report-delivery.server";

/**
 * VS report delivery cron — email + Discord when daily/weekly scores settle.
 * Scheduled after typical post-reset score entry (separate from the
 * “tomorrow’s VS day” preview at 50 1 * * *).
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function authorize(request: Request): boolean {
  const auth = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET?.trim();
  return Boolean(cronSecret && auth === `Bearer ${cronSecret}`);
}

export async function GET(request: Request) {
  if (!authorize(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const result = await processVsReportDeliveries();
  return NextResponse.json({ ok: true, ...result });
}
