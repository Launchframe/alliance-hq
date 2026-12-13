import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { writeAuditLog } from "@/lib/bff/audit";
import { emitVideoJobStatus } from "@/lib/events/video-jobs";
import { getDb, schema } from "@/lib/db";
import type { VideoJob } from "@/lib/db/schema";
import { resolvePrimaryExtractionForUpload } from "@/lib/video/experiment-assignment";
import {
  planScoreTargetChange,
  VIDEO_JOB_SCORE_TARGET_EDITABLE_STATUSES,
} from "@/lib/video/score-target-change.shared";
import { videoJobStatusOwnerFields } from "@/lib/video/video-job-access.shared";
import { resolveAdaptedPrimaryExtraction } from "@/lib/video/video-hygiene-adapt.server";
import { dispatchVideoProcessing } from "@/lib/video/trigger-processing";

export type ScoreTargetChangeResult =
  | {
      ok: true;
      scoreTarget: string;
      boardKey: string | null;
      status: string;
    }
  | {
      ok: false;
      status: number;
      code: "locked" | "not_primary" | "unavailable" | "event_required";
    };

export async function changeVideoJobScoreTarget(input: {
  job: VideoJob;
  scoreTarget: string;
  sessionId: string;
}): Promise<ScoreTargetChangeResult> {
  const plan = planScoreTargetChange({
    status: input.job.status,
    passRole: input.job.passRole,
    currentScoreTarget: input.job.scoreTarget,
    currentCategory: input.job.category,
    nextScoreTarget: input.scoreTarget,
    boardKey: input.job.boardKey,
    team: input.job.team,
    bankId: input.job.bankId,
    hqEventId: input.job.hqEventId,
    eventContext: input.job.eventContext,
  });

  if (!plan.ok) {
    if (plan.code === "unchanged") {
      return {
        ok: true,
        scoreTarget: input.job.scoreTarget ?? input.job.category ?? input.scoreTarget,
        boardKey: input.job.boardKey,
        status: input.job.status,
      };
    }
    const status = plan.code === "locked" ? 409 : 400;
    return { ok: false, status, code: plan.code };
  }

  const primary = await resolvePrimaryExtractionForUpload({
    scoreTarget: plan.scoreTarget,
    boardKey: plan.boardKey,
  });
  const adapted = await resolveAdaptedPrimaryExtraction({
    hqUserId: input.job.enqueuedByHqUserId ?? input.job.hqUserId,
    scoreTarget: plan.scoreTarget,
    allianceId: input.job.allianceId,
    jobId: input.job.id,
    primary: {
      passKey: primary.passKey,
      configJson: primary.configJson,
    },
  });

  const db = getDb();
  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(schema.videoJobs)
      .set({
        scoreTarget: plan.scoreTarget,
        category: plan.scoreTarget,
        boardKey: plan.boardKey,
        recordedDate: plan.recordedDate,
        team: plan.team,
        bankId: plan.bankId,
        hqEventId: plan.hqEventId,
        eventContext: plan.eventContext,
        vsDayProbe: null,
        passKey: adapted.passKey,
        extractionConfigJson: adapted.configJson,
        updatedAt: now,
      })
      .where(
        and(
          eq(schema.videoJobs.id, input.job.id),
          inArray(schema.videoJobs.status, [
            ...VIDEO_JOB_SCORE_TARGET_EDITABLE_STATUSES,
          ]),
        ),
      )
      .returning({
        id: schema.videoJobs.id,
        status: schema.videoJobs.status,
      });

    if (!row) return null;

    if (input.job.groupId) {
      await tx
        .update(schema.videoUploadGroups)
        .set({
          scoreTarget: plan.scoreTarget,
          boardKey: plan.boardKey,
          hqEventId: plan.hqEventId,
          eventContext: plan.eventContext,
          experimentCampaignId: primary.experimentCampaignId,
          experimentArmId: primary.experimentArmId,
          updatedAt: now,
        })
        .where(eq(schema.videoUploadGroups.id, input.job.groupId));
    }

    if (plan.clearVsEvidence) {
      await tx
        .delete(schema.videoVsEvidence)
        .where(eq(schema.videoVsEvidence.jobId, input.job.id));
    }

    return row;
  });

  if (!updated) {
    return { ok: false, status: 409, code: "locked" };
  }

  await writeAuditLog({
    sessionId: input.sessionId,
    allianceId: input.job.allianceId,
    action: "video.score_target_change",
    resourceType: "video_job",
    resourceName: plan.scoreTarget,
    resourceId: input.job.id,
    metadata: {
      from: input.job.scoreTarget ?? input.job.category,
      to: plan.scoreTarget,
    },
  });

  await emitVideoJobStatus({
    ...videoJobStatusOwnerFields(input.job),
    jobId: input.job.id,
    status: updated.status,
    fileName: input.job.fileName,
    scoreTarget: plan.scoreTarget,
    frameCount: input.job.frameCount,
    uploadedFrameCount: input.job.uploadedFrameCount,
    errorMessage: input.job.errorMessage,
    updatedAt: now.toISOString(),
  });

  return {
    ok: true,
    scoreTarget: plan.scoreTarget,
    boardKey: plan.boardKey,
    status: updated.status,
  };
}

/**
 * CAS extracting → parsing only while the leaderboard is still the one this
 * worker loaded. A correction during extraction requeues the job so the next
 * run parses the new leaderboard instead of the one already in memory.
 */
export async function beginFrameParsing(input: {
  jobId: string;
  startedScoreTarget: string;
  frameCount: number;
  uploadedFrameCount: number;
}): Promise<"started" | "released"> {
  const db = getDb();
  const now = new Date();
  const [claimed] = await db
    .update(schema.videoJobs)
    .set({
      status: "parsing",
      frameCount: input.frameCount,
      uploadedFrameCount: input.uploadedFrameCount,
      updatedAt: now,
    })
    .where(
      and(
        eq(schema.videoJobs.id, input.jobId),
        eq(schema.videoJobs.status, "extracting"),
        eq(schema.videoJobs.scoreTarget, input.startedScoreTarget),
      ),
    )
    .returning({ id: schema.videoJobs.id });

  if (claimed) return "started";

  const [row] = await db
    .select({
      status: schema.videoJobs.status,
      scoreTarget: schema.videoJobs.scoreTarget,
      category: schema.videoJobs.category,
      fileName: schema.videoJobs.fileName,
      frameCount: schema.videoJobs.frameCount,
      uploadedFrameCount: schema.videoJobs.uploadedFrameCount,
      errorMessage: schema.videoJobs.errorMessage,
      sessionId: schema.videoJobs.sessionId,
      hqUserId: schema.videoJobs.hqUserId,
      enqueuedByHqUserId: schema.videoJobs.enqueuedByHqUserId,
      allianceId: schema.videoJobs.allianceId,
    })
    .from(schema.videoJobs)
    .where(eq(schema.videoJobs.id, input.jobId))
    .limit(1);

  if (!row) return "released";
  const current = row.scoreTarget ?? row.category;
  if (row.status === "parsing" && current === input.startedScoreTarget) {
    return "started";
  }
  if (row.status !== "extracting" || current === input.startedScoreTarget) {
    return "released";
  }

  const releasedAt = new Date();
  const [requeued] = await db
    .update(schema.videoJobs)
    .set({ status: "queued", updatedAt: releasedAt })
    .where(
      and(
        eq(schema.videoJobs.id, input.jobId),
        eq(schema.videoJobs.status, "extracting"),
      ),
    )
    .returning({ id: schema.videoJobs.id });

  if (!requeued) return "released";

  await emitVideoJobStatus({
    ...videoJobStatusOwnerFields(row),
    jobId: input.jobId,
    status: "queued",
    fileName: row.fileName,
    scoreTarget: current,
    frameCount: row.frameCount,
    uploadedFrameCount: row.uploadedFrameCount,
    errorMessage: row.errorMessage,
    updatedAt: releasedAt.toISOString(),
  });
  await dispatchVideoProcessing(input.jobId, { source: "score-target-change" });
  return "released";
}
