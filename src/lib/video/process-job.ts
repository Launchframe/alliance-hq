import { eq, and, notInArray } from "drizzle-orm";
import { isLearningTarget } from "@/lib/ocr/learning/observations.shared";
import { recordPipelineRun } from "@/lib/ocr/learning/recording.server";
import { hashVideoInput } from "@/lib/ocr/learning/media-hash.server";
import { getMaxVideoUploadBytes } from "@/lib/video/upload-limit";
import type { OcrEntry } from "@/lib/video/normalize-rows";

import { resolveSessionAllianceId, getSessionAllianceTag } from "@/lib/alliance/session-alliance";
import {
  trackVideoPipelineFailure,
  trackVideoPipelineTimings,
  type VideoProcessTimings,
} from "@/lib/analytics/video-pipeline";
import { writeAuditLog } from "@/lib/bff/audit";
import { base44ListMembers } from "@/lib/base44/fetch";
import type { ParsedConnection } from "@/lib/connectionString";
import { resolveHqAllianceIdFromSession } from "@/lib/members/resolve-hq-alliance";
import { loadMembersForApiContext } from "@/lib/members/members-api-context";
import { isValidRosterOcrConfig } from "@/lib/members/roster-ocr/roster-ocr-config";
import {
  allianceMemberRowToAshedMember,
  countAllianceMembers,
  listAllianceMembers,
  resolveHqAllianceId,
} from "@/lib/members/roster.server";
import { getDb, schema } from "@/lib/db";
import { loadAshedConnectionForAllianceCapability } from "@/lib/ashed/load-ashed-connection.server";
import { getAshedConnection } from "@/lib/session";
import { loadAllianceVideoOcrContext } from "@/lib/video/alliance-ocr-settings.server";
import { resolveHqAllianceIdFromStoredAllianceId } from "@/lib/video/video-job-alliance.server";
import { putObject, frameStorageKey, prefersLocalStorage, r2Configured, streamObjectToFile } from "@/lib/storage";
import { logPipelineStep } from "@/lib/video/pipeline-step-log";
import { collapseTrivialListFrames } from "@/lib/video/collapse-trivial-list-frames.server";
import {
  cleanupFrameTempDir,
  extractLeaderboardFrames,
} from "@/lib/video/frame-extractor";
import { bufferShowsLeaderboardMenu } from "@/lib/video/opening-menu-title.server";
import {
  buildMemberIndex,
  matchMemberName,
  type AshedMember,
} from "@/lib/video/member-matcher";
import { ocrAllFrames, defaultAshFrameConcurrency } from "@/lib/video/ocr-pipeline";
import { collapseEntriesBySanitizedName } from "@/lib/video/normalize-rows";
import { dedupeMatchedParseEntries } from "@/lib/video/parse-row-dedup";
import { stripUnmatchedScoreGhostEntries } from "@/lib/video/score-ghost-clusters.shared";
import { dedupeSameScoreOcrTwins } from "@/lib/video/score-ocr-twin-dedupe.shared";
import { PipelineTimer } from "@/lib/video/pipeline-timer";
import {
  getScoreTargetOrThrow,
  isBankDepositSlipHistoryTarget,
  isDesertStormVideoTarget,
  isEventScoreNativeTarget,
  isMemberRosterVideoTarget,
  isNativeOnlyVideoTarget,
  isFrontlineBreakthroughVideoTarget,
} from "@/lib/video/score-targets";
import { isOfficerChatVideoTarget } from "@/lib/video/chat-video.shared";
import { emitVideoJobStatus } from "@/lib/events/video-jobs";
import { videoJobStatusOwnerFields } from "@/lib/video/video-job-access.shared";
import {
  defaultStageForJobStatus,
  type VideoJobStage,
} from "@/lib/video/video-job-stage.shared";
import { createThrottledOcrProgressEmitter } from "@/lib/video/video-ocr-progress-emit.shared";
import { maybeEnqueueShadowPass, maybeEnqueueShadowPassEarly } from "@/lib/video/enqueue-shadow-pass";
import { isVideoForceExtractionShadowEnabled } from "@/lib/video/early-shadow-dev.shared";
import {
  expectedVsRowCount,
  shouldEnqueueEarlyExtractionShadow,
} from "@/lib/video/early-shadow-eligibility.shared";
import {
  AshedNotConnectedError,
  isAshedNotConnectedError,
} from "@/lib/video/errors";
import { dispatchVideoArchive } from "@/lib/video/trigger-archive";
import { computePassComparison } from "@/lib/video/compare-pass-results";
import { mergeGroupComparisons } from "@/lib/video/group-comparisons.shared";
import { mockOcrScoreFrames } from "@/lib/video/ocr-mock";
import {
  runDepositSlipOcrPhase,
  shouldSkipDepositSlipExtract,
} from "@/lib/video/run-deposit-slip-ocr-phase.server";
import {
  engineRequiresAshed,
  isNativeAllianceScoreTarget,
  resolveVideoJobAshedConnection,
  resolveVideoOcrEngineForJob,
  shouldEnqueueAshedOcrShadowPasses,
} from "@/lib/video/ocr-provider.shared";
import {
  collapseFrontlineEntries,
  dedupeFrontlineMatchedEntries,
} from "@/lib/video/frontline-breakthrough.shared";
import { resolveJobVideoStorageKey } from "@/lib/video/resolve-job-video-storage";
import {
  isWarzoneEvidenceTarget,
  type WarzoneEvidenceTargetId,
  type WarzoneFrameResult,
} from "@/lib/video/warzone-evidence.shared";
import { getObject } from "@/lib/storage";
import type { ExtractionConfig } from "@/lib/video/pass-definitions";
import { VIDEO_JOB_FAIL_PROTECTED_STATUSES } from "@/lib/video/video-lifecycle.shared";
import { claimVideoJobForProcessing } from "@/lib/video/claim-video-job-for-processing.server";
import { beginFrameParsing } from "@/lib/video/score-target-change.server";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { nanoid } from "nanoid";

export type { VideoProcessTimings } from "@/lib/analytics/video-pipeline";
export { resetVideoJobForReprocess } from "@/lib/video/reset-video-job-for-reprocess";

export async function processVideoJob(
  jobId: string,
  options?: { analyticsSource?: "api" | "worker" },
): Promise<VideoProcessTimings> {
  const timer = new PipelineTimer();
  const db = getDb();
  const [job] = await db
    .select()
    .from(schema.videoJobs)
    .where(eq(schema.videoJobs.id, jobId))
    .limit(1);

  if (!job) {
    throw new Error(`Job not found: ${jobId}`);
  }

  if (job.passRole === "tesseract_shadow") {
    const { processTesseractShadowRosterJob } = await import(
      "@/lib/video/process-tesseract-shadow-roster-job"
    );
    return processTesseractShadowRosterJob(jobId, options);
  }

  if (isOfficerChatVideoTarget(job.scoreTarget ?? job.category)) {
    const { processChatVideoJob } = await import(
      "@/lib/video/process-chat-video-job.server"
    );
    return processChatVideoJob(jobId);
  }

  if (job.passRole === "deposit_slip_fingerprint_shadow") {
    const { processDepositSlipFingerprintShadowJob } = await import(
      "@/lib/video/process-deposit-slip-fingerprint-shadow-job"
    );
    return processDepositSlipFingerprintShadowJob(jobId, options);
  }

  const scoreTargetId = job.scoreTarget ?? job.category ?? "desert-storm";
  const isRosterTarget = isMemberRosterVideoTarget(scoreTargetId);
  const isDepositSlipTarget = isBankDepositSlipHistoryTarget(scoreTargetId);
  const isExtractionShadow = job.passRole === "shadow";
  const jobHqAllianceId = await resolveHqAllianceIdFromStoredAllianceId(
    job.allianceId,
  );
  const ocrContext = await loadAllianceVideoOcrContext(jobHqAllianceId);
  const isFrontline = isFrontlineBreakthroughVideoTarget(scoreTargetId);
  const nativeScoreTarget = isNativeAllianceScoreTarget(scoreTargetId, ocrContext);
  const loadJobAllianceTag = async () => {
    if (!nativeScoreTarget || !jobHqAllianceId) return getSessionAllianceTag(job.sessionId);
    const [alliance] = await db.select({ tag: schema.alliances.tag })
      .from(schema.alliances)
      .where(eq(schema.alliances.id, jobHqAllianceId)).limit(1);
    return alliance?.tag ?? null;
  };
  const ocrEngine = resolveVideoOcrEngineForJob(
    scoreTargetId,
    // Warzone evidence targets also use the native engine on local deploys —
    // the mock engine never produces usable evidence rows for them.
    isRosterTarget || isWarzoneEvidenceTarget(scoreTargetId),
    ocrContext,
    { forceNative: isNativeOnlyVideoTarget(scoreTargetId) },
  );
  const now = new Date();

  /**
   * OCR runs against the approving processor's Ashed credential. Legacy jobs
   * predating the enqueue/process split fall back to the uploader session.
   */
  const processingSessionId = job.processingSessionId ?? job.sessionId;

  // Mutable mirrors of the last values written for this run — `job` is a
  // start-of-process snapshot and must not be used for SSE frameCount after
  // the parsing kickoff (progress emits only pass uploadedFrameCount).
  let liveFrameCount: number | null = job.frameCount ?? null;
  let liveUploadedFrameCount: number | null = job.uploadedFrameCount ?? null;

  const emptyExtractionTimings = (): VideoProcessTimings => ({
    jobId,
    scoreTarget: scoreTargetId,
    fileSizeBytes: job.fileSizeBytes,
    frameCount: job.frameCount ?? 0,
    rowCount: 0,
    matchedCount: 0,
    totalMs: 0,
    phases: {},
    ocrFrameMs: [],
    ocrFrameAvgMs: null,
    ocrConcurrency: 1,
    ashedUploadTotalMs: null,
    ashedExtractTotalMs: null,
    videoDurationSeconds: null,
    denseFrameCount: null,
    framesSkipped: null,
    totalRawOcrRows: null,
  });

  // Primary approve dispatches fire-and-forget while the minute cron also
  // drains `queued` (shadows share the same race). Claim queued|failed →
  // extracting before any OCR so a duplicate worker cannot race setStatus
  // (unguarded) and wipe a successful `review` on failure.
  if (
    job.status === "review" ||
    job.status === "complete" ||
    job.status === "submitting"
  ) {
    if (
      job.timingsJson &&
      typeof job.timingsJson === "object" &&
      "totalMs" in job.timingsJson &&
      typeof (job.timingsJson as { totalMs?: unknown }).totalMs === "number"
    ) {
      return job.timingsJson as VideoProcessTimings;
    }
    return emptyExtractionTimings();
  }

  const claim = await claimVideoJobForProcessing(jobId);
  if (claim === "lost_race") {
    return emptyExtractionTimings();
  }

  await emitVideoJobStatus({
    ...videoJobStatusOwnerFields(job),
    jobId,
    status: "extracting",
    fileName: job.fileName,
    scoreTarget: scoreTargetId,
    frameCount: liveFrameCount,
    uploadedFrameCount: liveUploadedFrameCount,
    errorMessage: null,
    stage: "extracting_frames",
    ocrEngine,
    updatedAt: new Date().toISOString(),
  });

  const setStatus = async (
    status: string,
    extra: Partial<typeof schema.videoJobs.$inferInsert> = {},
    meta?: { rowCount?: number; matchedCount?: number },
    stage?: VideoJobStage,
  ) => {
    if (extra.frameCount !== undefined) {
      liveFrameCount = extra.frameCount as number | null;
    }
    if (extra.uploadedFrameCount !== undefined) {
      liveUploadedFrameCount = extra.uploadedFrameCount as number | null;
    }
    const resolvedStage =
      stage ?? defaultStageForJobStatus(status) ?? undefined;
    const updatedAt = new Date();
    await db
      .update(schema.videoJobs)
      .set({ status, updatedAt, ...extra })
      .where(eq(schema.videoJobs.id, jobId));

    await emitVideoJobStatus({
      ...videoJobStatusOwnerFields(job),
      jobId,
      status,
      fileName: job.fileName,
      scoreTarget: scoreTargetId,
      frameCount: liveFrameCount,
      uploadedFrameCount: liveUploadedFrameCount,
      rowCount: meta?.rowCount,
      matchedCount: meta?.matchedCount,
      errorMessage:
        typeof extra.errorMessage === "string"
          ? extra.errorMessage
          : job.errorMessage,
      stage: resolvedStage,
      ocrEngine,
      updatedAt: updatedAt.toISOString(),
    });
  };

  /**
   * Live per-frame progress during the OCR pass — the usually-longest
   * phase — for the waiting-page progress bar. Throttled so a fast OCR
   * engine (or high concurrency) doesn't hammer the DB with one write per
   * frame; the final frame always emits so the bar reaches 100% of the
   * ocr_running band before the pipeline moves on. Serialized via a promise
   * chain so concurrent Ashed workers cannot reorder uploadedFrameCount
   * writes; OCR pipelines await each callback so the chain drains before
   * the subsequent "finalizing_rows" setStatus call.
   */
  const emitOcrFrameProgress = createThrottledOcrProgressEmitter({
    minIntervalMs: 1_200,
    emit: async (completed) => {
      await setStatus(
        "parsing",
        { uploadedFrameCount: completed },
        undefined,
        "ocr_running",
      );
    },
  });

  let frameCount = 0;
  let rowCount = 0;
  let matchedCount = 0;
  let ocrFrameMs: number[] = [];
  let ocrConcurrency = 0;
  let ashedUploadTotalMs: number | null = null;
  let ashedExtractTotalMs: number | null = null;
  let videoDurationSeconds: number | null = null;
  let denseFrameCount: number | null = null;
  let framesSkipped: number | null = null;
  let totalRawOcrRows: number | null = null;
  let tagFilteredRows: number | null = null;
  let ownTagObserved: boolean | null = null;
  let learningEntries: OcrEntry[] = [];
  let learningSourceSha256: string | null = null;
  let learningSourceKind: "original_video" | "playback_archive" | "unknown" = "unknown";

  try {
    const videoStorageKey = await resolveJobVideoStorageKey(job);
    if (!videoStorageKey) {
      throw new Error("Job has no stored video.");
    }

    const connection = (await resolveVideoJobAshedConnection({
      engine: ocrEngine,
      loadConnection: () =>
        jobHqAllianceId
          ? loadAshedConnectionForAllianceCapability({
              sessionId: processingSessionId,
              allianceId: jobHqAllianceId,
              capability: "video:process",
              delegatedAction: "video.process",
            })
          : getAshedConnection(processingSessionId),
    })) as ParsedConnection | null;

    if (engineRequiresAshed(ocrEngine) && !connection) {
      // Extraction shadows are never shown on the primary approval queue and
      // cannot be re-approved; fail closed so withhold does not stick forever.
      if (isExtractionShadow) {
        await setStatus("failed", {
          errorMessage: "awaiting_ashed_connection",
        });
        throw new Error("Extraction shadow requires an Ashed connection");
      }

      // Recoverable: revert to pending so a connected processor can re-approve.
      await db
        .update(schema.videoJobs)
        .set({
          status: "pending_approval",
          processingSessionId: null,
          approvedByHqUserId: null,
          approvedAt: null,
          errorMessage: "awaiting_ashed_connection",
          updatedAt: new Date(),
        })
        .where(eq(schema.videoJobs.id, jobId));
      await emitVideoJobStatus({
        ...videoJobStatusOwnerFields(job),
        jobId,
        status: "pending_approval",
        fileName: job.fileName,
        scoreTarget: scoreTargetId,
        frameCount: null,
        uploadedFrameCount: 0,
        errorMessage: "awaiting_ashed_connection",
        stage: "awaiting_approval",
        ocrEngine,
      });
      throw new AshedNotConnectedError();
    }

    const target = getScoreTargetOrThrow(scoreTargetId);

    const skipDepositExtract =
      isDepositSlipTarget && (await shouldSkipDepositSlipExtract(jobId));

    let frames: import("@/lib/video/frame-extractor").ExtractedFrame[] = [];
    let totalFrameBytes = 0;

    if (!skipDepositExtract) {
      await setStatus("extracting");
      await writeAuditLog({
        sessionId: job.sessionId,
        allianceId: jobHqAllianceId ?? job.allianceId,
        action: "video.extract_start",
        resourceType: "video_job",
        resourceName: scoreTargetId,
        resourceId: jobId,
        metadata: { fileName: job.fileName },
      });

      const isImageIngest = job.ingestMethod === "image";
      if (isImageIngest) {
        // Image ingest: one normalized frame, null timestamp/duration — no
        // ffmpeg, no archive, no scroll sampling.
        const normalized = await timer.measureStep(
          "image.normalize",
          async () => {
            const { normalizeEventImage } = await import(
              "@/lib/video/image-media.server"
            );
            return normalizeEventImage(await getObject(videoStorageKey));
          },
        );
        frames = [
          {
            index: 0,
            filePath: "",
            buffer: normalized.buffer,
            videoTimestampSeconds: null,
          },
        ];
      } else {
      const tmpVideo = path.join(
        os.tmpdir(),
        `hq-video-${jobId}${path.extname(job.fileName ?? ".mp4")}`,
      );
      const videoBytes = await timer.measureStep("storage.load_video", () =>
        streamObjectToFile(videoStorageKey, tmpVideo),
        (bytes) => ({ bytes }),
      );
      logPipelineStep("storage.temp_video_ready", 0, {
        bytes: videoBytes,
        jobId,
      });

      const extractionConfig =
        (job.extractionConfigJson as ExtractionConfig | null) ?? undefined;

      try {
        if (isLearningTarget(scoreTargetId)) {
          try {
            learningSourceSha256 = await hashVideoInput(tmpVideo, getMaxVideoUploadBytes());
            learningSourceKind = videoStorageKey.endsWith("/archive.mp4") ? "playback_archive" : videoStorageKey === job.storageKey ? "original_video" : "unknown";
          } catch (err) {
            console.error("[ocr-learning] hashVideoInput failed; continuing without source hash", err);
          }
        }
        const extractResult = await timer.measureStep("ffmpeg.extract", () =>
          extractLeaderboardFrames(tmpVideo, extractionConfig, {
            openingFrameShowsMenu:
              scoreTargetId === "vs-performance"
                ? bufferShowsLeaderboardMenu
                : undefined,
          }),
          (result) => ({ frameCount: result.frames.length }),
        );
        frames = extractResult.frames;
        videoDurationSeconds = extractResult.videoDurationSeconds;
        denseFrameCount = extractResult.denseFrameCount;
        framesSkipped = extractResult.framesSkipped;
      } finally {
        await timer.measureStep("storage.delete_temp_video", () =>
          fs.unlink(tmpVideo).catch(() => undefined),
        );
      }
      }

      // Drop pause / 1–2px scroll-jitter frames before storage + Ashed upload.
      // Ashed-only: native/mock keep every extracted frame for evidence fidelity.
      // Deposit-slip OCR resumes by frame index — do not collapse that path.
      if (
        engineRequiresAshed(ocrEngine) &&
        !isDepositSlipTarget &&
        frames.length > 1
      ) {
        const collapse = await timer.measureStep(
          "frames.collapse_trivial",
          () => collapseTrivialListFrames(frames),
          (result) => ({
            inputCount: result.inputCount,
            keptCount: result.keptCount,
            droppedCount: result.dropped.length,
            droppedIndexes: result.dropped.map((d) => d.originalIndex),
            dropReasons: result.dropped.map((d) => ({
              index: d.originalIndex,
              reason: d.reason,
              wholeDistance: d.wholeDistance,
              maxStripDistance: d.maxStripDistance,
              stripDistances: d.stripDistances,
              replacedPrevious: d.replacedPrevious,
            })),
            jobId,
          }),
        );
        frames = collapse.frames;
      }

      frameCount = frames.length;
      totalFrameBytes = frames.reduce(
        (sum, frame) => sum + frame.buffer.length,
        0,
      );
      const avgFrameBytes =
        frames.length > 0 ? Math.round(totalFrameBytes / frames.length) : 0;

      logPipelineStep("frames.summary", 0, {
        frameCount: frames.length,
        totalBytes: totalFrameBytes,
        avgBytes: avgFrameBytes,
        concurrency: defaultAshFrameConcurrency(),
        jobId,
      });

      for (const frame of frames) {
        await timer.measureStep(
          "storage.put_frame",
          async () => {
            const key = frameStorageKey(jobId, frame.index);
            await putObject(key, frame.buffer);
            await db.insert(schema.videoFrames).values({
              id: nanoid(16),
              jobId,
              frameIndex: frame.index,
              storageKey: key,
              videoTimestampSeconds: frame.videoTimestampSeconds,
              createdAt: now,
            });
          },
          { frameIndex: frame.index, bytes: frame.buffer.length },
        );
      }

      const storageBucket = prefersLocalStorage()
        ? "local .data/uploads"
        : "R2 hq-videos";
      logPipelineStep("storage.frames_written", 0, {
        frameCount: frames.length,
        totalBytes: totalFrameBytes,
        bucket: storageBucket,
        jobId,
      });
      if (prefersLocalStorage()) {
        logPipelineStep("storage.frames_local", 0, {
          path: path.join(
            process.cwd(),
            ".data",
            "uploads",
            "videos",
            jobId,
            "frames",
          ),
          jobId,
        });
      } else if (r2Configured()) {
        logPipelineStep("storage.frames_local", 0, {
          path: `r2://${process.env.R2_BUCKET ?? "hq-videos"}/videos/${jobId}/frames/`,
          jobId,
        });
      }

      // Early / forced denser extraction shadow before OCR (overlaps with primary OCR).
      if (
        shouldEnqueueAshedOcrShadowPasses(ocrEngine) &&
        !isRosterTarget &&
        !isDepositSlipTarget &&
        job.ingestMethod !== "image"
      ) {
        try {
          const earlyShadowJob = {
            id: job.id,
            sessionId: job.sessionId,
            processingSessionId: job.processingSessionId ?? null,
            allianceId: jobHqAllianceId ?? job.allianceId ?? null,
            scoreTarget: job.scoreTarget ?? null,
            category: job.category ?? null,
            storageKey: job.storageKey ?? null,
            boardKey: job.boardKey ?? null,
            hqEventId: job.hqEventId ?? null,
            groupId: job.groupId ?? null,
            passRole: job.passRole ?? null,
            frameCount: frames.length,
            hqUserId: job.hqUserId ?? null,
          };

          if (isVideoForceExtractionShadowEnabled()) {
            await maybeEnqueueShadowPassEarly({
              job: earlyShadowJob,
              reason: "dev_force",
            });
          } else if (
            scoreTargetId === "vs-performance" &&
            job.passRole === "primary"
          ) {
            const [survey] = await db
              .select({
                rowCountEstimate: schema.videoJobSurveys.rowCountEstimate,
              })
              .from(schema.videoJobSurveys)
              .where(eq(schema.videoJobSurveys.jobId, jobId))
              .limit(1);
            const rosterSize = jobHqAllianceId
              ? await countAllianceMembers(jobHqAllianceId)
              : 0;
            const expectedRows = expectedVsRowCount({
              rosterSize,
              surveyRowCountEstimate: survey?.rowCountEstimate ?? null,
            });
            if (
              shouldEnqueueEarlyExtractionShadow({
                scoreTargetId,
                passRole: job.passRole,
                frameCount: frames.length,
                denseFrameCount,
                expectedRows,
              })
            ) {
              await maybeEnqueueShadowPassEarly({
                job: earlyShadowJob,
                reason: "early_undersample",
              });
            }
          }
        } catch (err) {
          // Early shadow failure must not fail primary job
          console.error("[shadow-pass] early enqueue failed", err);
        }
      }

      const parsing = await beginFrameParsing({
        jobId,
        startedScoreTarget: scoreTargetId,
        frameCount: frames.length,
        uploadedFrameCount: 0,
      });
      if (parsing === "released") {
        if (frames.length > 0) {
          await cleanupFrameTempDir(frames);
        }
        return emptyExtractionTimings();
      }
      await setStatus(
        "parsing",
        {
          frameCount: frames.length,
          uploadedFrameCount: 0,
        },
        undefined,
        "ocr_running",
      );
    } else {
      // Continuation chunk: frames already in storage from the first pass.
      const [frameCountRow] = await db
        .select({ frameCount: schema.videoJobs.frameCount })
        .from(schema.videoJobs)
        .where(eq(schema.videoJobs.id, jobId))
        .limit(1);
      frameCount = frameCountRow?.frameCount ?? job.frameCount ?? 0;
      const parsing = await beginFrameParsing({
        jobId,
        startedScoreTarget: scoreTargetId,
        frameCount,
        uploadedFrameCount: job.uploadedFrameCount ?? 0,
      });
      if (parsing === "released") {
        return emptyExtractionTimings();
      }
      await setStatus(
        "parsing",
        {
          frameCount,
          uploadedFrameCount: job.uploadedFrameCount ?? 0,
        },
        undefined,
        "ocr_running",
      );
    }

    let allianceId: string;
    let parseSessionId: string;
    let unresolvedConflicts: string[] = [];
    let depositSlipAwaitingNextChunk = false;

    if (isRosterTarget) {
      const rosterConfig = isValidRosterOcrConfig(job.extractionConfigJson)
        ? job.extractionConfigJson
        : undefined;
      const { processRosterVideoParse } = await import("@/lib/video/process-roster-job");
      const rosterResult = await processRosterVideoParse({
        jobId,
        sessionId: processingSessionId,
        scoreTargetId,
        target,
        connection: engineRequiresAshed(ocrEngine) ? connection : null,
        engine: ocrEngine,
        rosterConfig,
        rosterPassKey: job.passKey,
        frames: frames.map((f) => ({ index: f.index, buffer: f.buffer })),
        timer,
        now,
        onOcrProgress: emitOcrFrameProgress,
      });

      allianceId = rosterResult.hqAllianceId;
      parseSessionId = rosterResult.parseSessionId;
      rowCount = rosterResult.rowCount;
      matchedCount = rosterResult.matchedCount;
      ocrFrameMs = rosterResult.ocrFrameMs;
      ocrConcurrency = rosterResult.ocrConcurrency;
      ashedUploadTotalMs = rosterResult.ashedUploadTotalMs;
      ashedExtractTotalMs = rosterResult.ashedExtractTotalMs;
      totalRawOcrRows = rosterResult.totalRawOcrRows;

      await timer.measureStep("storage.cleanup_frame_temp", () =>
        cleanupFrameTempDir(frames),
        { frameCount: frames.length },
      );

      await setStatus(
        "parsing",
        { uploadedFrameCount: frames.length },
        undefined,
        "finalizing_rows",
      );
    } else if (isDepositSlipTarget) {
      const slipPhase = await runDepositSlipOcrPhase({
        jobId,
        sessionId: processingSessionId,
        scoreTargetId,
        target,
        engine: ocrEngine,
        extractedFrames: frames,
        timingsJson: job.timingsJson,
        timer,
        now,
        onOcrProgress: emitOcrFrameProgress,
        setChunkProgress: async ({ totalFrames, completedThrough }) => {
          frameCount = totalFrames;
          await setStatus(
            "parsing",
            {
              frameCount: totalFrames,
              uploadedFrameCount: completedThrough,
            },
            undefined,
            "ocr_running",
          );
        },
        setContinueChunk: async ({
          totalFrames,
          nextFrameOffset,
          timingsJson,
        }) => {
          frameCount = totalFrames;
          await setStatus(
            "queued",
            {
              frameCount: totalFrames,
              uploadedFrameCount: nextFrameOffset,
              timingsJson,
            },
            undefined,
            "ocr_running",
          );
        },
      });

      allianceId = slipPhase.hqAllianceId;
      ocrFrameMs = slipPhase.ocrFrameMs;
      ocrConcurrency = slipPhase.ocrConcurrency;
      ashedUploadTotalMs = 0;
      ashedExtractTotalMs = 0;
      totalRawOcrRows = slipPhase.totalRawOcrRows;
      frameCount = slipPhase.totalFrames;

      if (slipPhase.kind === "lost_claim") {
        timer.log(`job ${jobId} deposit-slip OCR chunk lost claim; no-op`, {
          scoreTarget: scoreTargetId,
          frameCount: slipPhase.totalFrames,
        });
        return {
          jobId,
          scoreTarget: scoreTargetId,
          fileSizeBytes: job.fileSizeBytes,
          frameCount: slipPhase.totalFrames,
          rowCount: 0,
          matchedCount: 0,
          totalMs: timer.getTotalMs(),
          phases: timer.getPhases(),
          ocrFrameMs: [],
          ocrFrameAvgMs: null,
          ocrConcurrency: 0,
          ashedUploadTotalMs: null,
          ashedExtractTotalMs: null,
          videoDurationSeconds: null,
          denseFrameCount: null,
          framesSkipped: null,
          totalRawOcrRows: null,
        };
      }

      if (slipPhase.kind === "continue") {
        depositSlipAwaitingNextChunk = true;
        parseSessionId = "";
        rowCount = 0;
        matchedCount = 0;
      } else {
        parseSessionId = slipPhase.parseSessionId;
        rowCount = slipPhase.rowCount;
        matchedCount = slipPhase.matchedCount;
        await setStatus(
          "parsing",
          { uploadedFrameCount: slipPhase.totalFrames },
          undefined,
          "finalizing_rows",
        );
      }

      if (frames.length > 0) {
        await timer.measureStep("storage.cleanup_frame_temp", () =>
          cleanupFrameTempDir(frames),
          { frameCount: frames.length },
        );
      }
    } else if (isWarzoneEvidenceTarget(scoreTargetId)) {
      // Warzone event evidence: typed frame contract + evidence-aware dedup —
      // the generic seasonal merge/twin-collapse never touches these rows.
      allianceId = await timer.measureStep("alliance.resolve_hq", async () => {
        const fromJob = await resolveHqAllianceIdFromStoredAllianceId(
          job.allianceId,
        );
        if (fromJob) return fromJob;
        return resolveHqAllianceIdFromSession(processingSessionId);
      });
      const allianceTag = await timer.measureStep("alliance.load_tag", () =>
        loadJobAllianceTag(),
      );

      let warzoneFrames: WarzoneFrameResult[];
      if (ocrEngine === "mock") {
        // No production mock fallback for evidence targets — the review
        // page shows unsupportedLayout and offers manual entry.
        warzoneFrames = frames.map((frame) => ({
          frameIndex: frame.index,
          videoTimestampSeconds: frame.videoTimestampSeconds ?? null,
          frame: { kind: "unknown" as const, reason: "ocr_unavailable" },
          safeCrop: null,
          formatMismatch: false,
        }));
      } else if (ocrEngine === "native") {
        const { ocrWarzoneNativeFrames } = await import(
          "@/lib/video/ocr-warzone-native"
        );
        const result = await timer.measureStep("native.ocr_total", () =>
          ocrWarzoneNativeFrames(frames, {
            targetId: scoreTargetId as WarzoneEvidenceTargetId,
            ownAllianceTag: allianceTag,
            onProgress: emitOcrFrameProgress,
          }),
        );
        warzoneFrames = result.warzoneFrames;
        ocrFrameMs = result.frameTimings.map((f) => f.ms);
        ocrConcurrency = result.concurrency;
        ashedUploadTotalMs = 0;
        ashedExtractTotalMs = 0;
        totalRawOcrRows = result.entries.length;
        await Promise.all(
          result.frameTimings.map((timing) =>
            db
              .update(schema.videoFrames)
              .set({
                uploadMs: timing.uploadMs,
                extractMs: timing.extractMs,
                ocrEntryCount: timing.entryCount,
                ocrError: timing.error,
                ocrRawJson: timing.rawResult ?? null,
              })
              .where(
                and(
                  eq(schema.videoFrames.jobId, jobId),
                  eq(schema.videoFrames.frameIndex, timing.frameIndex),
                ),
              ),
          ),
        );
      } else {
        const ashedResult = await timer.measureStep(
          "ashed.ocr_total",
          () =>
            ocrAllFrames(
              connection!,
              target,
              frames.map((f) => ({ index: f.index, buffer: f.buffer })),
              { timer, jobId, onProgress: emitOcrFrameProgress },
            ),
          (r) => ({ frameCount: frames.length, rowCount: r.entries.length }),
        );
        const { parseWarzoneExtractResult } = await import(
          "@/lib/video/ocr-warzone-native"
        );
        warzoneFrames = ashedResult.frameTimings.map((timing) => ({
          frameIndex: timing.frameIndex,
          videoTimestampSeconds:
            frames.find((f) => f.index === timing.frameIndex)
              ?.videoTimestampSeconds ?? null,
          frame: parseWarzoneExtractResult(timing.rawResult),
          safeCrop: null,
          formatMismatch: false,
        }));
        ocrFrameMs = ashedResult.frameTimings.map((f) => f.ms);
        ocrConcurrency = ashedResult.concurrency;
        ashedUploadTotalMs = ashedResult.frameTimings.reduce(
          (sum, f) => sum + f.uploadMs,
          0,
        );
        ashedExtractTotalMs = ashedResult.frameTimings.reduce(
          (sum, f) => sum + f.extractMs,
          0,
        );
        totalRawOcrRows = ashedResult.frameTimings.reduce(
          (sum, f) => sum + (f.entryCount ?? 0),
          0,
        );
        await Promise.all(
          ashedResult.frameTimings.map((timing) =>
            db
              .update(schema.videoFrames)
              .set({
                uploadMs: timing.uploadMs,
                extractMs: timing.extractMs,
                ocrEntryCount: timing.entryCount,
                ocrError: timing.error,
                ocrRawJson: timing.rawResult ?? null,
              })
              .where(
                and(
                  eq(schema.videoFrames.jobId, jobId),
                  eq(schema.videoFrames.frameIndex, timing.frameIndex),
                ),
              ),
          ),
        );
      }

      const { dedupeWarzoneEvidence } = await import(
        "@/lib/video/event-evidence-dedup.shared"
      );
      const deduped = dedupeWarzoneEvidence(warzoneFrames, { allianceTag });
      rowCount = deduped.rows.length;
      tagFilteredRows = deduped.tagFilteredRows;
      ownTagObserved = deduped.ownTagObserved;
      unresolvedConflicts = [
        ...deduped.conflicts,
        ...deduped.pollConflicts,
        ...deduped.reviewFlags,
      ];

      const members = await timer.measureStep("hq.list_members", () =>
        loadMembersForApiContext({
          operatingMode: "native",
          hqAllianceId: allianceId,
          ashedAllianceId: allianceId,
          connection: null,
        }),
      );

      await timer.measureStep("storage.cleanup_frame_temp", () =>
        cleanupFrameTempDir(frames),
        { frameCount: frames.length },
      );

      await setStatus(
        "parsing",
        { uploadedFrameCount: frames.length },
        undefined,
        "finalizing_rows",
      );

      parseSessionId = nanoid(16);
      await timer.measureStep("db.create_parse_session", async () => {
        await db.insert(schema.parseSessions).values({
          id: parseSessionId,
          jobId,
          sessionId: job.sessionId,
          scoreTarget: scoreTargetId,
          allianceId,
          rowCount,
          matchedCount: 0,
          status: "open",
          createdAt: now,
          updatedAt: now,
        });
      });

      const { sanitizedNameKey } = await import("@/lib/video/normalize-rows");
      const conflictKeys = new Set([
        ...deduped.conflicts,
        ...deduped.pollConflicts,
      ]);
      const memberIndex = members.length ? buildMemberIndex(members) : null;
      await timer.measureStep("parse.match_and_persist", async () => {
        matchedCount = 0;
        for (const row of deduped.rows) {
          const match = memberIndex
            ? matchMemberName(row.ocrName, memberIndex, { allianceTag })
            : {
                ocrName: row.ocrName,
                memberId: null,
                memberName: null,
                confidence: 0,
                matchMethod: "none" as const,
              };
          if (match.memberId) matchedCount++;
          await db.insert(schema.parsedRows).values({
            id: nanoid(16),
            parseSessionId,
            ocrName: row.ocrName,
            score: row.realScore,
            rank: row.observedRank,
            memberId: match.memberId,
            memberName: match.memberName,
            matchConfidence: match.confidence,
            matchMethod: match.matchMethod,
            scoreConflict:
              row.needsReview ||
              conflictKeys.has(sanitizedNameKey(row.ocrName, allianceTag))
                ? 1
                : 0,
            frameIndex: row.frameIndex,
            eventEvidence: {
              kind: row.kind,
              pollOption: row.pollOption,
              crop: row.crop,
              frameIndex: row.frameIndex,
              videoTimestampSeconds: row.videoTimestampSeconds,
              formatMismatch: row.formatMismatch,
              unresolvedOption: row.unresolvedOption,
              reviewReason: row.reviewReason,
            },
            deleted: 0,
            edited: 0,
            createdAt: now,
            updatedAt: now,
          });
        }
      });

      await timer.measureStep("db.update_parse_session", async () => {
        await db
          .update(schema.parseSessions)
          .set({ matchedCount, rowCount, updatedAt: new Date() })
          .where(eq(schema.parseSessions.id, parseSessionId));
      });
    } else {
      const firstFrameBuffer = frames[0]?.buffer
        ? Buffer.from(frames[0].buffer)
        : undefined;
      if (ocrEngine === "mock") {
        allianceId = await timer.measureStep("alliance.resolve_hq", () =>
          nativeScoreTarget && jobHqAllianceId
            ? Promise.resolve(jobHqAllianceId)
            : resolveHqAllianceIdFromSession(processingSessionId),
        );

        const rawEntries = await timer.measureStep(
          "mock.ocr_total",
          () =>
            mockOcrScoreFrames(
              scoreTargetId,
              frames.map((f) => ({ index: f.index })),
              { allianceId },
            ),
          (entries) => ({ rowCount: entries.length }),
        );

        for (let i = 0; i < frames.length; i += 1) {
          await emitOcrFrameProgress(i + 1, frames.length);
        }

        ocrFrameMs = frames.map(() => 1);
        ocrConcurrency = 1;
        ashedUploadTotalMs = 0;
        ashedExtractTotalMs = 0;
        totalRawOcrRows = rawEntries.length;

        const allianceTag = await timer.measureStep("alliance.load_tag", () =>
          loadJobAllianceTag(),
        );
        const { entries, unresolvedConflicts: collapsedConflicts } =
          await timer.measureStep(
            "parse.collapse_rows",
            async () =>
              isFrontline
                ? collapseFrontlineEntries(rawEntries, allianceTag)
                : collapseEntriesBySanitizedName(rawEntries, allianceTag),
            (result) => ({
              inputRows: rawEntries.length,
              outputRows: result.entries.length,
              conflicts: result.unresolvedConflicts,
            }),
          );
        unresolvedConflicts = collapsedConflicts;
        rowCount = entries.length;

        const hqMembers = await listAllianceMembers(allianceId);
        const members = hqMembers.map(allianceMemberRowToAshedMember);

        const desertStormRawExtract = isDesertStormVideoTarget(scoreTargetId)
          ? await timer.measureStep(
              "ocr.desert_storm_match_header",
              async () => {
                const { desertStormMatchRawExtractJson } = await import(
                  "@/lib/video/parse-desert-storm-match-header-image.server"
                );
                return desertStormMatchRawExtractJson({
                  scoreTargetId,
                  firstFrame: firstFrameBuffer,
                  hqAllianceId: allianceId,
                  jobId,
                });
              },
            )
          : undefined;

        await timer.measureStep("storage.cleanup_frame_temp", () =>
          cleanupFrameTempDir(frames),
          { frameCount: frames.length },
        );

        await setStatus(
          "parsing",
          { uploadedFrameCount: frames.length },
          undefined,
          "finalizing_rows",
        );

        parseSessionId = nanoid(16);
        await timer.measureStep("db.create_parse_session", async () => {
          await db.insert(schema.parseSessions).values({
            id: parseSessionId,
            jobId,
            sessionId: job.sessionId,
            scoreTarget: scoreTargetId,
            allianceId,
            rowCount: entries.length,
            matchedCount: 0,
            status: "open",
            rawExtractJson: desertStormRawExtract,
            createdAt: now,
            updatedAt: now,
          });
        }, { rowCount: entries.length });

        const memberIndex = members.length ? buildMemberIndex(members) : null;

        await timer.measureStep(
          "parse.match_and_persist",
          async () => {
            const matchedRows = entries.map((entry) => ({
              entry,
              match: memberIndex
                ? matchMemberName(entry.name, memberIndex, { allianceTag })
                : {
                    ocrName: entry.name,
                    memberId: null,
                    memberName: null,
                    confidence: 0,
                    matchMethod: "none" as const,
                  },
            }));

            const dedupedRows = isFrontline
              ? dedupeFrontlineMatchedEntries(matchedRows, allianceTag)
              : stripUnmatchedScoreGhostEntries(
                  dedupeMatchedParseEntries(
                    dedupeSameScoreOcrTwins(matchedRows, allianceTag),
                    allianceTag,
                  ),
                );
            rowCount = dedupedRows.length;
            matchedCount = 0;

            for (const { entry, match } of dedupedRows) {
              if (match.memberId) matchedCount++;

              await db.insert(schema.parsedRows).values({
                id: nanoid(16),
                parseSessionId,
                ocrName: entry.name,
                score: String(entry.score),
                rank: entry.rank ?? null,
                frontlineStage: entry.frontlineStage ?? null,
                memberId: match.memberId,
                memberName: match.memberName,
                matchConfidence: match.confidence,
                matchMethod: match.matchMethod,
                scoreConflict: entry.scoreConflict ? 1 : 0,
                frameIndex: entry._sourceFrameIndex ?? null,
                deleted: 0,
                edited: 0,
                createdAt: now,
                updatedAt: now,
              });
            }
            return matchedCount;
          },
          (count) => ({ matchedCount: count, rowCount }),
        );

        await timer.measureStep("db.update_parse_session", async () => {
          await db
            .update(schema.parseSessions)
            .set({ matchedCount, rowCount, updatedAt: new Date() })
            .where(eq(schema.parseSessions.id, parseSessionId));
        });
      } else {
      const ashedAllianceId = ocrEngine === "native"
        ? null
        : await timer.measureStep("alliance.resolve_ashed", () =>
            resolveSessionAllianceId(processingSessionId, connection!),
          );
      allianceId = await timer.measureStep("alliance.resolve_hq", async () => {
        const fromJob = await resolveHqAllianceIdFromStoredAllianceId(
          job.allianceId,
        );
        if (fromJob) return fromJob;
        try {
          return await resolveHqAllianceIdFromSession(processingSessionId);
        } catch (error) {
          if (!ashedAllianceId) throw error;
          return resolveHqAllianceId(null, ashedAllianceId);
        }
      });

    const { entries: rawEntries, observations, frameTimings, concurrency } =
      await timer.measureStep(
        ocrEngine === "native" ? "native.ocr_total" : "ashed.ocr_total",
        async () => {
          if (ocrEngine === "native") {
            if (isFrontline) {
              const { ocrFrontlineNativeFrames } = await import(
                "@/lib/video/ocr-frontline-native"
              );
              return ocrFrontlineNativeFrames(frames, {
                onProgress: emitOcrFrameProgress,
              });
            }
            if (isEventScoreNativeTarget(scoreTargetId)) {
              const { ocrEventScoreNativeFrames } = await import(
                "@/lib/video/ocr-event-score-native"
              );
              return ocrEventScoreNativeFrames(frames, {
                onProgress: emitOcrFrameProgress,
              });
            }
            const { ocrVsNativeFrames } = await import("@/lib/video/ocr-vs-native");
            return ocrVsNativeFrames(frames, { onProgress: emitOcrFrameProgress });
          }
          return ocrAllFrames(
            connection!,
            target,
            frames.map((f) => ({ index: f.index, buffer: f.buffer })),
            { timer, jobId, onProgress: emitOcrFrameProgress },
          );
        },
        (result) => ({
          frameCount: frames.length,
          concurrency: result.concurrency,
          rowCount: result.entries.length,
        }),
      );
    learningEntries = observations ?? rawEntries;
    ocrFrameMs = frameTimings.map((f) => f.ms);
    ocrConcurrency = concurrency;
    ashedUploadTotalMs = frameTimings.reduce((sum, f) => sum + f.uploadMs, 0);
    ashedExtractTotalMs = ocrEngine === "native" ? 0 : frameTimings.reduce((sum, f) => sum + f.extractMs, 0);
    totalRawOcrRows = frameTimings.reduce((sum, f) => sum + (f.entryCount ?? 0), 0);

    await Promise.all(
      frameTimings.map((timing) =>
        db
          .update(schema.videoFrames)
          .set({
            uploadMs: timing.uploadMs,
            extractMs: timing.extractMs,
            ocrEntryCount: timing.entryCount,
            ocrError: timing.error,
            ocrRawJson: timing.rawResult ?? null,
          })
          .where(
            and(
              eq(schema.videoFrames.jobId, jobId),
              eq(schema.videoFrames.frameIndex, timing.frameIndex),
            ),
          ),
      ),
    );

    const allianceTag = await timer.measureStep("alliance.load_tag", () =>
      loadJobAllianceTag(),
    );
    const { entries, unresolvedConflicts: collapsedConflicts } =
      await timer.measureStep(
      "parse.collapse_rows",
      async () =>
        isFrontline
          ? collapseFrontlineEntries(rawEntries, allianceTag)
          : collapseEntriesBySanitizedName(rawEntries, allianceTag),
      (result) => ({
        inputRows: rawEntries.length,
        outputRows: result.entries.length,
        conflicts: result.unresolvedConflicts,
      }),
    );
    unresolvedConflicts = collapsedConflicts;
    rowCount = entries.length;

    const desertStormRawExtract = isDesertStormVideoTarget(scoreTargetId)
      ? await timer.measureStep(
          "ocr.desert_storm_match_header",
          async () => {
            const { desertStormMatchRawExtractJson } = await import(
              "@/lib/video/parse-desert-storm-match-header-image.server"
            );
            return desertStormMatchRawExtractJson({
              scoreTargetId,
              firstFrame: firstFrameBuffer,
              hqAllianceId: allianceId,
              jobId,
            });
          },
        )
      : undefined;

    await timer.measureStep("storage.cleanup_frame_temp", () =>
      cleanupFrameTempDir(frames),
      { frameCount: frames.length },
    );

    await setStatus(
      "parsing",
      { uploadedFrameCount: frames.length },
      undefined,
      "finalizing_rows",
    );

    let members: AshedMember[] = [];
    if (ocrEngine === "native") {
      members = await timer.measureStep("hq.list_members", () =>
        loadMembersForApiContext({
          operatingMode: "native",
          hqAllianceId: allianceId,
          ashedAllianceId: allianceId,
          connection: null,
        }),
      );
    } else {
      try {
        members = await timer.measureStep(
          "ashed.list_members",
          () => base44ListMembers(connection!, ashedAllianceId!),
          (result) => ({ count: result.length }),
        );
      } catch {
        members = [];
      }
    }

    parseSessionId = nanoid(16);
    await timer.measureStep("db.create_parse_session", async () => {
      await db.insert(schema.parseSessions).values({
        id: parseSessionId,
        jobId,
        sessionId: job.sessionId,
        scoreTarget: scoreTargetId,
        allianceId,
        rowCount: entries.length,
        matchedCount: 0,
        status: "open",
        rawExtractJson: desertStormRawExtract,
        createdAt: now,
        updatedAt: now,
      });
    }, { rowCount: entries.length });

    const memberIndex = members.length ? buildMemberIndex(members) : null;

    await timer.measureStep(
      "parse.match_and_persist",
      async () => {
        const matchedRows = entries.map((entry) => ({
          entry,
          match: memberIndex
            ? matchMemberName(entry.name, memberIndex, { allianceTag })
            : {
                ocrName: entry.name,
                memberId: null,
                memberName: null,
                confidence: 0,
                matchMethod: "none" as const,
              },
        }));

        const dedupedRows = isFrontline
          ? dedupeFrontlineMatchedEntries(matchedRows, allianceTag)
          : stripUnmatchedScoreGhostEntries(
              dedupeMatchedParseEntries(
                dedupeSameScoreOcrTwins(matchedRows, allianceTag),
                allianceTag,
              ),
            );
        rowCount = dedupedRows.length;
        matchedCount = 0;

        for (const { entry, match } of dedupedRows) {
          if (match.memberId) matchedCount++;

          await db.insert(schema.parsedRows).values({
            id: nanoid(16),
            parseSessionId,
            ocrName: entry.name,
            score: String(entry.score),
            rank: entry.rank ?? null,
            frontlineStage: entry.frontlineStage ?? null,
            memberId: match.memberId,
            memberName: match.memberName,
            matchConfidence: match.confidence,
            matchMethod: match.matchMethod,
            scoreConflict: entry.scoreConflict ? 1 : 0,
            frameIndex: entry._sourceFrameIndex ?? null,
            deleted: 0,
            edited: 0,
            createdAt: now,
            updatedAt: now,
          });
        }
        return matchedCount;
      },
      (count) => ({ matchedCount: count, rowCount }),
    );

    await timer.measureStep("db.update_parse_session", async () => {
      await db
        .update(schema.parseSessions)
        .set({ matchedCount, rowCount, updatedAt: new Date() })
        .where(eq(schema.parseSessions.id, parseSessionId));
    });
      }
    }

    const phases = timer.getPhases();
    const ocrFrameAvgMs =
      ocrFrameMs.length > 0
        ? ocrFrameMs.reduce((sum, ms) => sum + ms, 0) / ocrFrameMs.length
        : null;

    const timings: VideoProcessTimings = {
      jobId,
      scoreTarget: scoreTargetId,
      fileSizeBytes: job.fileSizeBytes,
      frameCount,
      rowCount,
      matchedCount,
      totalMs: timer.getTotalMs(),
      phases,
      ocrFrameMs,
      ocrFrameAvgMs,
      ocrConcurrency,
      ashedUploadTotalMs,
      ashedExtractTotalMs,
      videoDurationSeconds: videoDurationSeconds ?? null,
      denseFrameCount: denseFrameCount ?? null,
      framesSkipped: framesSkipped ?? null,
      totalRawOcrRows,
      tagFilteredRows,
      ownTagObserved,
    };

    // More deposit-slip OCR chunks remain — requeued for cron; next slice resumes
    // from timingsJson.depositSlipOcrChunk (no same-deployment HTTP chain).
    if (depositSlipAwaitingNextChunk) {
      timer.log(`job ${jobId} deposit-slip OCR chunk complete; continuing`, {
        scoreTarget: scoreTargetId,
        frameCount,
        uploadedFrameCount: liveUploadedFrameCount,
        ocrConcurrency,
      });
      return timings;
    }

    if (isLearningTarget(scoreTargetId)) {
      try {
        await recordPipelineRun({ jobId, parseSessionId, allianceId, scoreTarget: scoreTargetId, engine: ocrEngine, sourceSha256: learningSourceSha256, sourceKind: learningSourceKind, extractionConfig: job.extractionConfigJson, frames, entries: learningEntries });
      } catch (err) {
        console.error("[ocr-learning] recordPipelineRun failed; continuing", err);
      }
    }

    // Persist parseSessionId on the job before comparison sync —
    // computePassComparison loads rows via video_jobs.parseSessionId.
    await setStatus(
      "review",
      {
        parseSessionId,
        allianceId,
        timingsJson: timings,
        totalFileSizeBytes: totalFrameBytes || job.totalFileSizeBytes,
      },
      { rowCount, matchedCount },
    );

    // Sync extraction-shadow comparison after review so shadow-first finish
    // recomputes against the primary's now-persisted parse session (not an
    // empty baseline that permanently recommends the shadow pass).
    if (job.groupId) {
      try {
        if (job.passRole === "primary") {
          const [shadowSibling] = await db
            .select({
              id: schema.videoJobs.id,
              status: schema.videoJobs.status,
            })
            .from(schema.videoJobs)
            .where(
              and(
                eq(schema.videoJobs.groupId, job.groupId),
                eq(schema.videoJobs.passRole, "shadow"),
              ),
            )
            .limit(1);
          if (
            shadowSibling &&
            (shadowSibling.status === "review" ||
              shadowSibling.status === "complete" ||
              shadowSibling.status === "submitting")
          ) {
            const [group] = await db
              .select({
                primaryJobId: schema.videoUploadGroups.primaryJobId,
                comparisonJson: schema.videoUploadGroups.comparisonJson,
              })
              .from(schema.videoUploadGroups)
              .where(eq(schema.videoUploadGroups.id, job.groupId))
              .limit(1);
            if (group?.primaryJobId === job.id) {
              const comparison = await computePassComparison(
                job.id,
                shadowSibling.id,
              );
              await db
                .update(schema.videoUploadGroups)
                .set({
                  comparisonJson: mergeGroupComparisons(group.comparisonJson, {
                    extraction_shadow: comparison,
                  }),
                  updatedAt: new Date(),
                })
                .where(eq(schema.videoUploadGroups.id, job.groupId));
            }
          }
        } else if (job.passRole === "shadow") {
          const [group] = await db
            .select({
              primaryJobId: schema.videoUploadGroups.primaryJobId,
              comparisonJson: schema.videoUploadGroups.comparisonJson,
            })
            .from(schema.videoUploadGroups)
            .where(eq(schema.videoUploadGroups.id, job.groupId))
            .limit(1);

          if (group?.primaryJobId) {
            const [primaryJob] = await db
              .select({ parseSessionId: schema.videoJobs.parseSessionId })
              .from(schema.videoJobs)
              .where(eq(schema.videoJobs.id, group.primaryJobId))
              .limit(1);
            if (primaryJob?.parseSessionId) {
              const comparison = await computePassComparison(
                group.primaryJobId,
                job.id,
              );
              await db
                .update(schema.videoUploadGroups)
                .set({
                  comparisonJson: mergeGroupComparisons(group.comparisonJson, {
                    extraction_shadow: comparison,
                  }),
                  updatedAt: new Date(),
                })
                .where(eq(schema.videoUploadGroups.id, job.groupId));
            }
          }
        }
      } catch (err) {
        console.error("[shadow-pass] post-review comparison sync failed", err);
      }
    }

    if (allianceId) {
      const { notifyEurVideoEvidence } = await import("@/lib/eur/satisfaction");
      void notifyEurVideoEvidence(allianceId).catch(() => {});
    }

    if (job.ingestMethod !== "image") {
      void dispatchVideoArchive(jobId);
    }

    timer.log(`job ${jobId} complete`, {
      scoreTarget: scoreTargetId,
      frameCount,
      rowCount,
      matchedCount,
      ocrConcurrency,
      ashedUploadTotalMs,
      ashedExtractTotalMs,
      ocrFrameMs,
    });

    await writeAuditLog({
      sessionId: job.sessionId,
      allianceId,
      action: "video.parse_complete",
      resourceType: "parse_session",
      resourceName: scoreTargetId,
      resourceId: parseSessionId,
      metadata: {
        jobId,
        frameCount,
        rowCount,
        matchedCount,
        unresolvedScoreConflicts: unresolvedConflicts,
        timings: {
          totalMs: timings.totalMs,
          phases,
          ocrFrameAvgMs,
          ocrConcurrency,
          ashedUploadTotalMs,
          ashedExtractTotalMs,
        },
      },
    });

    void trackVideoPipelineTimings(timings, {
      jobId,
      scoreTarget: scoreTargetId,
      source: options?.analyticsSource ?? "api",
    });

    // Shadow pass enqueue (primary jobs only, fire-and-forget)
    const shadowEnqueueJob = {
      id: job.id,
      sessionId: job.sessionId,
      processingSessionId: job.processingSessionId ?? null,
      allianceId: allianceId ?? jobHqAllianceId ?? job.allianceId ?? null,
      scoreTarget: job.scoreTarget ?? null,
      category: job.category ?? null,
      storageKey: job.storageKey ?? null,
      boardKey: job.boardKey ?? null,
      hqEventId: job.hqEventId ?? null,
      groupId: job.groupId ?? null,
      passRole: job.passRole ?? null,
      frameCount: job.frameCount ?? null,
      hqUserId: job.hqUserId ?? null,
    };

    try {
      if (
        shouldEnqueueAshedOcrShadowPasses(ocrEngine) &&
        job.ingestMethod !== "image"
      ) {
        await maybeEnqueueShadowPass({
          job: shadowEnqueueJob,
          totalMs: timings.totalMs,
          frameCount,
        });
      }
    } catch {
      // Shadow pass failure must not fail primary job
    }

    if (isRosterTarget && shouldEnqueueAshedOcrShadowPasses(ocrEngine)) {
      try {
        const { maybeEnqueueTesseractShadowPass } = await import(
          "@/lib/video/enqueue-tesseract-shadow-pass"
        );
        await maybeEnqueueTesseractShadowPass({ job: shadowEnqueueJob });
      } catch {
        // Tesseract shadow failure must not fail primary job
      }
    }

    // Row-fingerprint shadow pass for deposit slips. Reached only after the
    // chunked OCR early-return above, so all frames are done and the primary
    // is already at "review". Enqueue is insert + dispatch only — never waits
    // on the shadow job itself. See enqueue-deposit-slip-fingerprint-shadow-pass.ts.
    if (isDepositSlipTarget) {
      try {
        const { maybeEnqueueDepositSlipFingerprintShadowPass } = await import(
          "@/lib/video/enqueue-deposit-slip-fingerprint-shadow-pass"
        );
        await maybeEnqueueDepositSlipFingerprintShadowPass({
          job: shadowEnqueueJob,
          ocrEngine,
        });
      } catch {
        // Fingerprint shadow failure must not fail primary job
      }
    }

    return timings;
  } catch (error) {
    // Missing Ashed credential is recoverable — the job was already reverted to
    // pending_approval above. Do not mark it failed or record a pipeline failure.
    if (isAshedNotConnectedError(error)) {
      throw error;
    }
    const message =
      error instanceof Error ? error.message : "Video processing failed";
    // Do not let a losing duplicate worker overwrite review/complete.
    const updatedAt = new Date();
    const [failedRow] = await db
      .update(schema.videoJobs)
      .set({ status: "failed", errorMessage: message, updatedAt })
      .where(
        and(
          eq(schema.videoJobs.id, jobId),
          notInArray(schema.videoJobs.status, [
            ...VIDEO_JOB_FAIL_PROTECTED_STATUSES,
          ]),
        ),
      )
      .returning({ id: schema.videoJobs.id });
    if (failedRow) {
      await emitVideoJobStatus({
        ...videoJobStatusOwnerFields(job),
        jobId,
        status: "failed",
        fileName: job.fileName,
        scoreTarget: scoreTargetId,
        frameCount: liveFrameCount,
        uploadedFrameCount: liveUploadedFrameCount,
        errorMessage: message,
        stage: "failed",
        ocrEngine,
        updatedAt: updatedAt.toISOString(),
      });
      timer.log(`job ${jobId} failed`, { error: message });
      void trackVideoPipelineFailure(
        jobId,
        scoreTargetId,
        message,
        timer.getTotalMs(),
      );
      await writeAuditLog({
        sessionId: job.sessionId,
        allianceId: jobHqAllianceId ?? job.allianceId,
        action: "video.failed",
        resourceType: "video_job",
        resourceId: jobId,
        metadata: {
          error: message,
          totalMs: timer.getTotalMs(),
          phases: timer.getPhases(),
        },
      });
    } else {
      timer.log(`job ${jobId} failed after protected status; left unchanged`, {
        error: message,
      });
    }
    throw error;
  }
}
