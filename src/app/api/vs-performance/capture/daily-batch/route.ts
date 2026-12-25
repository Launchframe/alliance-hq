import { NextResponse } from "next/server";

import { requireSessionPermission } from "@/lib/rbac/require-permission";
import { requireApiSession } from "@/lib/session";
import { MAX_SCREENSHOT_UPLOAD_BYTES } from "@/lib/ocr/screenshot-upload.shared";
import { VsPerformanceError } from "@/lib/vs-performance/weekly-plan.shared";
import { parseDailyTotalsForBatch } from "@/lib/vs-performance/vs-capture-ocr.server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;
  const session = sessionOrError;
  const denied = await requireSessionPermission(session.id, "scores:write");
  if (denied) return denied;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "invalid", code: "invalid" }, { status: 400 });
  }
  const file = form.get("image");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "invalid", code: "invalid" }, { status: 400 });
  }
  if (file.size <= 0 || file.size > MAX_SCREENSHOT_UPLOAD_BYTES) {
    return NextResponse.json({ error: "invalid", code: "invalid_file_size" }, { status: 400 });
  }
  if (file.type !== "image/png" && file.type !== "image/jpeg") {
    return NextResponse.json({ error: "invalid", code: "invalid_file_type" }, { status: 400 });
  }

  try {
    const parsed = await parseDailyTotalsForBatch(Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({
      candidate: parsed.candidate,
      leftLabel: parsed.leftLabel,
      rightLabel: parsed.rightLabel,
    });
  } catch (error) {
    if (error instanceof VsPerformanceError) {
      const code = error.code === "capture_failed" || error.code === "capture_kind_unknown"
        ? "not_duel_themes"
        : error.code;
      return NextResponse.json({ error: code, code }, { status: error.status });
    }
    return NextResponse.json({ error: "invalid", code: "invalid" }, { status: 500 });
  }
}
