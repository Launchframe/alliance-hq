import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, eq, isNull } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import { requireSessionPermission } from "@/lib/rbac/require-permission";
import { VIDEO_ENQUEUE_PERMISSION } from "@/lib/rbac/constants";
import { requireApiSession } from "@/lib/session";
import { getObject } from "@/lib/storage";
import { cropJpegTopQuarter, extractMedianFrameJpeg } from "@/lib/video/frame-extractor";
import { detectDailyRankDay } from "@/lib/video/vs-daily-rank-day.server";
import { resolveJobVideoStorageKey } from "@/lib/video/resolve-job-video-storage";
import { resolveVideoJobAccess } from "@/lib/video/video-job-access.server";
import {
  attachVsDayPreview,
  vsDayPreviewJpeg,
  vsDayProbeForClient,
  type StoredVsDayProbe,
  type VsDayProbe,
} from "@/lib/video/vs-week-batch.shared";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ jobId: string }> };

export async function POST(_request: Request, { params }: Props) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;
  const session = sessionOrError;
  const denied = await requireSessionPermission(session.id, VIDEO_ENQUEUE_PERMISSION);
  if (denied) return denied;

  const { jobId } = await params;
  const access = await resolveVideoJobAccess(jobId, session.id, "mutate");
  if (!access.ok) {
    return NextResponse.json({ error: "Job not found" }, { status: access.status });
  }
  const job = access.job;
  if ((job.scoreTarget ?? job.category) !== "vs-performance" || job.status !== "pending_approval") {
    return NextResponse.json({ error: "invalid", code: "invalid" }, { status: 400 });
  }
  if (job.vsDayProbe) {
    const stored = job.vsDayProbe as StoredVsDayProbe;
    return NextResponse.json({
      probe: vsDayProbeForClient(stored),
      preview: vsDayPreviewJpeg(stored),
    });
  }

  const db = getDb();
  const claimPlaceholder = attachVsDayPreview(
    {
      status: "undetected",
      dayNumber: null,
      frameIndex: null,
      timestampSeconds: null,
    },
    null,
  );
  const [claimed] = await db
    .update(schema.videoJobs)
    .set({ vsDayProbe: claimPlaceholder, updatedAt: new Date() })
    .where(
      and(eq(schema.videoJobs.id, job.id), isNull(schema.videoJobs.vsDayProbe)),
    )
    .returning({ id: schema.videoJobs.id });

  if (!claimed) {
    const [existing] = await db
      .select({ vsDayProbe: schema.videoJobs.vsDayProbe })
      .from(schema.videoJobs)
      .where(eq(schema.videoJobs.id, job.id))
      .limit(1);
    const stored = existing?.vsDayProbe as StoredVsDayProbe | null | undefined;
    if (stored) {
      return NextResponse.json({
        probe: vsDayProbeForClient(stored),
        preview: vsDayPreviewJpeg(stored),
      });
    }
    return NextResponse.json({ error: "busy", code: "busy" }, { status: 409 });
  }

  const storageKey = await resolveJobVideoStorageKey(job);
  if (!storageKey) {
    return NextResponse.json({ error: "invalid", code: "invalid" }, { status: 400 });
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "hq-vs-day-"));
  const videoPath = path.join(tmpDir, "source.mp4");
  let probe: VsDayProbe = {
    status: "undetected",
    dayNumber: null,
    frameIndex: null,
    timestampSeconds: null,
  };
  let preview: string | null = null;
  try {
    await fs.writeFile(videoPath, await getObject(storageKey));
    const frame = await extractMedianFrameJpeg(videoPath);
    if (frame) {
      const classification = await detectDailyRankDay(frame.jpeg);
      probe = {
        status: classification.status,
        dayNumber: classification.status === "detected" ? classification.dayNumber : null,
        frameIndex: frame.frameIndex,
        timestampSeconds: frame.timestampSeconds,
      };
      const cropped = await cropJpegTopQuarter(frame.jpeg);
      if (cropped && cropped.length <= 250_000) preview = cropped.toString("base64");
    }
  } catch {
    probe = { status: "undetected", dayNumber: null, frameIndex: null, timestampSeconds: null };
    preview = null;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  await db
    .update(schema.videoJobs)
    .set({ vsDayProbe: attachVsDayPreview(probe, preview), updatedAt: new Date() })
    .where(eq(schema.videoJobs.id, job.id));

  return NextResponse.json({ probe, preview });
}
