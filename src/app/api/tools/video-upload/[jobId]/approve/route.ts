import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";

import { writeAuditLog } from "@/lib/bff/audit";
import { emitVideoJobStatus } from "@/lib/events/video-jobs";
import { videoJobStatusOwnerFields } from "@/lib/video/video-job-access.shared";
import { getDb, schema } from "@/lib/db";
import { assignRosterOcrExperiment } from "@/lib/members/roster-ocr/assign-roster-config";
import { getAshedConnection, requireApiSession } from "@/lib/session";
import { loadAllianceVideoOcrContext } from "@/lib/video/alliance-ocr-settings.server";
import { sessionCanProcessVideo } from "@/lib/video/processor-slots.server";
import {
  resolveVideoOcrEngineForJob,
  engineRequiresAshed,
} from "@/lib/video/ocr-provider.shared";
import { dispatchVideoProcessing } from "@/lib/video/trigger-processing";
import {
  isMemberRosterVideoTarget,
  isNativeOnlyVideoTarget,
} from "@/lib/video/score-targets";
import { isOfficerChatVideoTarget } from "@/lib/video/chat-video.shared";
import {
  isVideoJobAccessibleViaSession,
  isVideoJobOwningHqUser,
} from "@/lib/video/video-job-access.shared";

type Props = {
  params: Promise<{ jobId: string }>;
};

/**
 * A video processor approves a pending job to run OCR. Binds the approver's
 * Ashed credential to the job (processingSessionId) and dispatches processing.
 * Returns 409 ashed_not_connected (not 500) when the processor has no live
 * Ashed credential, leaving the job pending so they can connect and retry.
 */
export async function POST(_request: Request, { params }: Props) {
  try {
    const sessionOrError = await requireApiSession();

    if (sessionOrError instanceof NextResponse) return sessionOrError;

    const session = sessionOrError;
    const { jobId } = await params;

    const db = getDb();
    const [job] = await db
      .select()
      .from(schema.videoJobs)
      .where(eq(schema.videoJobs.id, jobId))
      .limit(1);

    if (!job) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }

    const scoreTargetId = job.scoreTarget ?? job.category ?? "desert-storm";
    const chatVideo = isOfficerChatVideoTarget(scoreTargetId);
    const ownsChatJob =
      isVideoJobOwningHqUser(session.hqUserId, job) ||
      isVideoJobAccessibleViaSession(session.id, session.hqUserId, job);

    if (chatVideo) {
      if (!ownsChatJob) {
        return NextResponse.json({ error: "Job not found" }, { status: 404 });
      }
    } else if (!(await sessionCanProcessVideo(session.id))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Tenant isolation: only process jobs uploaded within the current alliance.
    if (
      session.currentAllianceId &&
      job.allianceId &&
      job.allianceId !== session.currentAllianceId
    ) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }

    if (
      scoreTargetId === "vs-performance" &&
      !job.recordedDate?.trim()
    ) {
      return NextResponse.json(
        { error: "Choose a VS day before processing this video.", code: "vs_day_required" },
        { status: 409 },
      );
    }

    if (job.status !== "pending_approval") {
      return NextResponse.json(
        { error: "Only pending jobs can be approved." },
        { status: 409 },
      );
    }

    const allianceId = job.allianceId ?? session.currentAllianceId;

    let nativeConfigPatch: {
      passKey?: string | null;
      extractionConfigJson?: unknown;
    } = {};
    if (!chatVideo) {
      const ocrContext = await loadAllianceVideoOcrContext(allianceId);
      const ocrEngine = resolveVideoOcrEngineForJob(
        scoreTargetId,
        isMemberRosterVideoTarget(scoreTargetId),
        ocrContext,
        { forceNative: isNativeOnlyVideoTarget(scoreTargetId) },
      );

      if (engineRequiresAshed(ocrEngine)) {
        const connection = await getAshedConnection(session.id);
        if (!connection) {
          return NextResponse.json(
            {
              error: "Connect Ashed to process videos.",
              code: "ashed_not_connected",
              connectUrl: `/connect?next=${encodeURIComponent("/tools/video-upload/queue")}`,
            },
            { status: 409 },
          );
        }
      }

      // For native engine (local/mock primary mode) on roster targets, stamp the
      // experiment-assigned passKey + config onto the job row so the OCR pass
      // uses the tunable config and the job detail shows which knobs ran.
      if (
        (ocrEngine === "native" || ocrEngine === "mock") &&
        isMemberRosterVideoTarget(scoreTargetId) &&
        !job.passKey
      ) {
        const assignment = await assignRosterOcrExperiment();
        nativeConfigPatch = {
          passKey: assignment.passKey ?? null,
          extractionConfigJson: assignment.config,
        };
      }
    }

    const now = new Date();
    // CAS: only pending_approval → queued. Concurrent reject (or a second
    // approve) must not be overwritten by an id-only update after the status
    // check above. Worker claim still serializes OCR; this closes the
    // approve↔reject wipe of discarded/queued state.
    const [approved] = await db
      .update(schema.videoJobs)
      .set({
        status: "queued",
        processingSessionId: session.id,
        approvedByHqUserId: session.hqUserId,
        approvedAt: now,
        errorMessage: null,
        updatedAt: now,
        ...nativeConfigPatch,
      })
      .where(
        and(
          eq(schema.videoJobs.id, jobId),
          eq(schema.videoJobs.status, "pending_approval"),
        ),
      )
      .returning({ id: schema.videoJobs.id });

    if (!approved) {
      return NextResponse.json(
        { error: "Only pending jobs can be approved." },
        { status: 409 },
      );
    }

    await writeAuditLog({
      sessionId: session.id,
      allianceId: job.allianceId,
      action: "video.approve",
      resourceType: "video_job",
      resourceName: job.scoreTarget ?? job.category,
      resourceId: jobId,
      metadata: { enqueuedByHqUserId: job.enqueuedByHqUserId },
    });

    // Notify the uploader's live session that processing has started.
    await emitVideoJobStatus({
      ...videoJobStatusOwnerFields(job),
      jobId,
      status: "queued",
      fileName: job.fileName,
      scoreTarget: job.scoreTarget ?? job.category,
      frameCount: null,
      uploadedFrameCount: 0,
      errorMessage: null,
    });

    dispatchVideoProcessing(jobId, { source: "approve" });
    if (scoreTargetId === "vs-performance") {
      const { dispatchVsVideoEvidence } = await import(
        "@/lib/vs-performance/video-evidence-dispatch.server"
      );
      void dispatchVsVideoEvidence(jobId);
    }

    return NextResponse.json({ ok: true, jobId, status: "queued" });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Approve failed" },
      { status: 500 },
    );
  }
}
