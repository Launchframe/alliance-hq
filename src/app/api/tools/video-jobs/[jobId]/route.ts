import { NextResponse } from "next/server";

import { getAshedConnection, readSessionId } from "@/lib/session";
import {
  isAllianceVideoJobOpsDenied,
  loadAllianceScopedVideoJob,
  requireAllianceVideoJobOps,
} from "@/lib/video/alliance-video-jobs-access.server";
import { loadVideoJobDetail } from "@/lib/video/video-job-detail.server";
import { buildVideoProcessPreview } from "@/lib/video/video-process-preview.server";

type RouteParams = { params: Promise<{ jobId: string }> };

export async function GET(_request: Request, { params }: RouteParams) {
  const sessionId = await readSessionId();
  const ops = await requireAllianceVideoJobOps(sessionId);
  if (isAllianceVideoJobOpsDenied(ops)) return ops;

  const { jobId } = await params;
  const access = await loadAllianceScopedVideoJob(jobId, ops.allianceId);
  if (!access.ok) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const [payload, preview, connection] = await Promise.all([
    loadVideoJobDetail(jobId),
    buildVideoProcessPreview({ job: access.job, sessionId: ops.sessionId }),
    getAshedConnection(ops.sessionId),
  ]);
  if (!payload) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  return NextResponse.json({
    ...payload,
    lifecycle: {
      canProcess: preview.canProcess,
      ashedConnected: Boolean(connection),
      requiresAshedConnection: preview.requiresAshedConnection,
    },
  });
}
