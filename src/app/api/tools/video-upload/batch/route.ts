import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { getDb, schema } from "@/lib/db";
import { requireSessionPermission } from "@/lib/rbac/require-permission";
import { VIDEO_ENQUEUE_PERMISSION } from "@/lib/rbac/constants";
import { requireApiSession } from "@/lib/session";
import { resolveVideoJobAccess } from "@/lib/video/video-job-access.server";
import {
  recordedDateForWeekDay,
  validateUniqueDayNumbers,
  vsDayPreviewJpeg,
  vsDayProbeForClient,
  type StoredVsDayProbe,
} from "@/lib/video/vs-week-batch.shared";
import { vsWeekStartSchema } from "@/lib/vs-performance/weekly-plan.shared";
import { initializeVsVideoEvidence } from "@/lib/vs-performance/video-evidence.server";
import type { VsWeekDayNumber } from "@/lib/trains/vs-week-days.shared";

export const dynamic = "force-dynamic";

const assignSchema = z
  .object({
    weekStart: vsWeekStartSchema,
    assignments: z
      .array(
        z
          .object({
            jobId: z.string().min(1).max(64),
            dayNumber: z.number().int().min(1).max(6),
          })
          .strict(),
      )
      .min(1)
      .max(6),
  })
  .strict();

export async function GET(request: Request) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;
  const session = sessionOrError;
  const denied = await requireSessionPermission(session.id, VIDEO_ENQUEUE_PERMISSION);
  if (denied) return denied;

  const ids = [...new Set(
    (new URL(request.url).searchParams.get("jobIds") ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  )].slice(0, 6);
  if (ids.length === 0) {
    return NextResponse.json({ error: "invalid", code: "invalid" }, { status: 400 });
  }

  const jobs = [];
  for (const jobId of ids) {
    const access = await resolveVideoJobAccess(jobId, session.id, "mutate");
    if (!access.ok) {
      return NextResponse.json({ error: "Job not found" }, { status: access.status });
    }
    const job = access.job;
    if ((job.scoreTarget ?? job.category) !== "vs-performance") {
      return NextResponse.json({ error: "invalid", code: "invalid" }, { status: 400 });
    }
    const stored = (job.vsDayProbe as StoredVsDayProbe | null) ?? null;
    jobs.push({
      jobId: job.id,
      fileName: job.fileName,
      status: job.status,
      recordedDate: job.recordedDate,
      probe: vsDayProbeForClient(stored),
      preview: vsDayPreviewJpeg(stored),
    });
  }
  return NextResponse.json({ jobs });
}

export async function POST(request: Request) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;
  const session = sessionOrError;
  const denied = await requireSessionPermission(session.id, VIDEO_ENQUEUE_PERMISSION);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid", code: "invalid" }, { status: 400 });
  }
  const parsed = assignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid", code: "invalid" }, { status: 400 });
  }
  const dayCheck = validateUniqueDayNumbers(parsed.data.assignments.map((row) => row.dayNumber));
  if (dayCheck !== "ok") {
    return NextResponse.json({ error: dayCheck, code: dayCheck }, { status: 400 });
  }

  const rows: Array<{ jobId: string; dayNumber: VsWeekDayNumber }> = [];
  for (const assignment of parsed.data.assignments) {
    const access = await resolveVideoJobAccess(assignment.jobId, session.id, "mutate");
    if (!access.ok) {
      return NextResponse.json({ error: "Job not found" }, { status: access.status });
    }
    const job = access.job;
    if ((job.scoreTarget ?? job.category) !== "vs-performance" || job.status !== "pending_approval") {
      return NextResponse.json({ error: "invalid", code: "invalid" }, { status: 400 });
    }
    rows.push({ jobId: job.id, dayNumber: assignment.dayNumber as VsWeekDayNumber });
  }

  const db = getDb();
  const now = new Date();
  await db.transaction(async (tx) => {
    for (const row of rows) {
      const recordedDate = recordedDateForWeekDay(parsed.data.weekStart, row.dayNumber);
      await tx
        .update(schema.videoJobs)
        .set({ recordedDate, updatedAt: now })
        .where(
          and(
            eq(schema.videoJobs.id, row.jobId),
            inArray(schema.videoJobs.status, ["pending_approval"]),
          ),
        );
    }
  });

  for (const row of rows) {
    const recordedDate = recordedDateForWeekDay(parsed.data.weekStart, row.dayNumber);
    await initializeVsVideoEvidence(row.jobId, session.id, {
      recordedDate,
      period: "daily",
    });
  }

  return NextResponse.json({
    ok: true,
    jobs: rows.map((row) => ({
      jobId: row.jobId,
      recordedDate: recordedDateForWeekDay(parsed.data.weekStart, row.dayNumber),
    })),
  });
}
