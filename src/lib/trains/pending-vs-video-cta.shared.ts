/**
 * Prefer an in-flight / ready-to-review VS video over "Upload scores" on trains.
 * Client-safe.
 */

import {
  buildTrainsAutoSpinReturnPath,
  buildTrainsScoresReadyReturnPath,
} from "@/lib/trains/guided-video-upload.shared";
import { addCalendarDays } from "@/lib/trains/game-time";
import { dayCoverageJobHref } from "@/lib/video/day-coverage.shared";
import { parseVideoUploadReturnToParam } from "@/lib/video/score-target-nav";
import {
  videoJobLifecycleStage,
  type VideoJobLifecycleStage,
} from "@/lib/video/video-lifecycle.shared";

export type TrainsPendingVsVideo = {
  scoreDate: string;
  jobId: string;
  status: string;
  /** Lifecycle stage for CTA branching. */
  stage: VideoJobLifecycleStage;
  /** Day-coverage job href (review or inspect); trains processing CTA uses the queue. */
  href: string;
};

export type PendingVsVideoCtaKind = "finalize" | "processing" | "upload";

export type PendingVsVideoCta = {
  kind: PendingVsVideoCtaKind;
  href: string;
};

export type PendingVsVideoReturnMode = "autoSpin" | "scoresReady";

/** Stages that open the review UI (Finalize scores). */
export function pendingVsVideoIsReadyToFinalize(
  stage: VideoJobLifecycleStage | null | undefined,
): boolean {
  return stage === "ready_to_review" || stage === "submitting";
}

/** Stages that open the job status page (View video job). */
export function pendingVsVideoIsProcessing(
  stage: VideoJobLifecycleStage | null | undefined,
): boolean {
  return (
    stage === "processing" ||
    stage === "needs_approval" ||
    stage === "needs_upload"
  );
}

export function toTrainsPendingVsVideo(input: {
  scoreDate: string;
  jobId: string;
  status: string;
  href?: string;
}): TrainsPendingVsVideo | null {
  const stage = videoJobLifecycleStage(input.status);
  if (!stage) return null;
  if (
    !pendingVsVideoIsReadyToFinalize(stage) &&
    !pendingVsVideoIsProcessing(stage)
  ) {
    return null;
  }
  return {
    scoreDate: input.scoreDate,
    jobId: input.jobId,
    status: input.status,
    stage,
    href: input.href ?? dayCoverageJobHref(input.status, input.jobId),
  };
}

export function appendReturnToQuery(
  href: string,
  returnTo: string | null | undefined,
): string {
  const safe = parseVideoUploadReturnToParam(returnTo);
  if (!safe) return href;
  const hashIndex = href.indexOf("#");
  const pathAndQuery = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : "";
  const sep = pathAndQuery.includes("?") ? "&" : "?";
  return `${pathAndQuery}${sep}returnTo=${encodeURIComponent(safe)}${hash}`;
}

/**
 * Build the missing-scores primary CTA when a pending VS job exists.
 * Spin / wheel-blocked entry uses autoSpin; banner / guided uses scoresReady.
 */
export function buildPendingVsVideoCta(input: {
  pending: TrainsPendingVsVideo | null | undefined;
  trainDate: string;
  /** How the officer entered the funnel. */
  returnMode: PendingVsVideoReturnMode;
  /** Fallback upload href when there is no pending job. */
  uploadHref: string;
}): PendingVsVideoCta {
  const pending = input.pending;
  if (!pending) {
    return { kind: "upload", href: input.uploadHref };
  }

  const returnTo =
    input.returnMode === "autoSpin"
      ? buildTrainsAutoSpinReturnPath(input.trainDate)
      : buildTrainsScoresReadyReturnPath(input.trainDate);

  if (pendingVsVideoIsReadyToFinalize(pending.stage)) {
    return {
      kind: "finalize",
      href: appendReturnToQuery(pending.href, returnTo),
    };
  }

  if (pendingVsVideoIsProcessing(pending.stage)) {
    return {
      kind: "processing",
      href: buildVideoQueueFocusHref({
        jobId: pending.jobId,
        returnTo,
      }),
    };
  }

  return { kind: "upload", href: input.uploadHref };
}

const QUEUE_FOCUS_JOB_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Safe video job id from a queue `?job=` query (blocks open paths / junk). */
export function parseVideoQueueFocusJobId(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim();
  if (!trimmed || !QUEUE_FOCUS_JOB_ID.test(trimmed)) return null;
  return trimmed;
}

/**
 * Trains processing CTA: Video Queue with this job in context, not the
 * inspect-only `/tools/video-jobs/{id}` console (no approve/process actions).
 */
export function buildVideoQueueFocusHref(input: {
  jobId: string;
  returnTo?: string | null;
}): string {
  const jobId = parseVideoQueueFocusJobId(input.jobId);
  const params = new URLSearchParams();
  if (jobId) params.set("job", jobId);
  const returnTo = parseVideoUploadReturnToParam(input.returnTo);
  if (returnTo) params.set("returnTo", returnTo);
  const query = params.toString();
  return query
    ? `/tools/video-upload/queue?${query}`
    : "/tools/video-upload/queue";
}

/**
 * Video Queue → review URL. Preserves inbound returnTo (including autoSpin);
 * invents scoresReady for vs-performance when a recorded date is known.
 */
export function buildVideoQueueReviewHref(input: {
  jobId: string;
  scoreTarget?: string | null;
  recordedDate?: string | null;
  inboundReturnTo?: string | null;
}): string {
  const base = `/tools/video-upload/${input.jobId}/review`;
  const inbound = parseVideoUploadReturnToParam(input.inboundReturnTo);
  if (inbound) {
    return appendReturnToQuery(base, inbound);
  }
  if (
    input.scoreTarget === "vs-performance" &&
    input.recordedDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(input.recordedDate)
  ) {
    // Lightweight invent: first train calendar day that can use these scores
    // (matches resolveScoreUploadSpinDate firstCandidate when leadDays ≥ 0).
    const trainDate = addCalendarDays(input.recordedDate, 1);
    return appendReturnToQuery(
      base,
      buildTrainsScoresReadyReturnPath(trainDate),
    );
  }
  return base;
}
