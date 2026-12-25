import { NextResponse } from "next/server";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { writeAuditLog } from "@/lib/bff/audit";
import { buildConnectHref } from "@/lib/connect/connect-return-path.shared";
import { emitVideoJobStatus } from "@/lib/events/video-jobs";
import { videoJobStatusOwnerFields } from "@/lib/video/video-job-access.shared";
import { getDb, schema } from "@/lib/db";
import {
  resolveAshedEventId,
  upsertHqEventMemberMetadata,
} from "@/lib/hq-events/provision-ashed";
import {
  AllianceNotAshedLinkedError,
  assertAllianceAshedLinked,
} from "@/lib/alliance/ashed-write-guard";
import { getAshedConnection, requireApiSession } from "@/lib/session";
import {
  resolveVideoJobAccess,
  videoJobAccessErrorResponse,
} from "@/lib/video/video-job-access.server";
import { recoverStaleSubmittingVideoJob } from "@/lib/video/recover-stale-submitting-video-job.server";
import { resolveHqAllianceIdFromStoredAllianceId } from "@/lib/video/video-job-alliance.server";
import { commitRosterFromVideoJob } from "@/lib/members/roster-video-commit";
import {
  commitAllianceKillsFromVideoSubmit,
  listPriorAllianceKillsVideoMembers,
} from "@/lib/kills/alliance-kills-video-commit.server";
import { commitDepositSlipsFromVideoJob } from "@/lib/banks/deposit-slip-ocr/deposit-slip-video-commit.server";
import { resolveDepositSlipUploadBankId } from "@/lib/banks/resolve-deposit-slip-upload-bank-id.server";
import { buildReviewOutcomePatch } from "@/lib/video/video-hygiene-instrumentation.shared";
import { computeQualityScore } from "@/lib/video/quality-score";
import {
  mergeDepositSlipReviewRowsForSubmit,
  validateDepositSlipReviewRows,
} from "@/lib/banks/deposit-slip-review-validation.shared";
import { listAllianceMembers } from "@/lib/members/roster.server";
import {
  computeProjectedRosterRankCounts,
  validateRosterRankQuota,
} from "@/lib/members/roster-rank-quota.shared";
import { formatHeroPowerMForStorage } from "@/lib/video/roster-video-review.shared";
import { parseVideoUploadRecordedDateParam } from "@/lib/video/score-target-nav";
import { getRbacContext } from "@/lib/rbac/context";
import { BANK_WRITE_PERMISSION } from "@/lib/rbac/constants";
import { requireAlliancePermission } from "@/lib/rbac/require-permission";
import { findDuplicateMemberAssignments } from "@/lib/video/review-validation";
import {
  findScoreGhostClusters,
  scoreGhostRowIdsToDiscard,
} from "@/lib/video/score-ghost-clusters.shared";
import {
  getScoreTargetOrThrow,
  isAllianceKillsVideoTarget,
  isBankDepositSlipHistoryTarget,
  isFrontlineBreakthroughVideoTarget,
  isMemberRosterVideoTarget,
  usesHqEventStore,
} from "@/lib/video/score-targets";
import { isWarzoneEvidenceTarget } from "@/lib/video/warzone-evidence.shared";
import { isOfficerChatVideoTarget } from "@/lib/video/chat-video.shared";
import { getAllianceOperatingMode } from "@/lib/native-alliance/operating-mode";
import {
  normalizeFrontlineScore,
} from "@/lib/video/frontline-breakthrough.shared";
import {
  FrontlineReviewError,
  validateFrontlineReview,
} from "@/lib/video/frontline-results.server";
import {
  frontlineErrorResponse,
  submitFrontlineReview,
} from "@/lib/video/frontline-submit.server";
import {
  getSolicitedEligibility,
} from "@/lib/feedback/solicited-eligibility";
import { dispatchScoreSubmit } from "@/lib/video/submit-dispatch";
import {
  parseDonationAmount,
  replaceDonationScoresForDate,
} from "@/lib/donation-scores/repository.server";
import { notifyEurVideoEvidence } from "@/lib/eur/satisfaction";
import { announcePriceIsRightLeaderboardAfterVsUpload } from "@/lib/trains/price-is-right-leaderboard-discord.server";
import { maybeNominateConductorAfterVsUpload } from "@/lib/trains/conductor-confirmation.server";
import { resolveConductorSpinOfferAfterVsUpload } from "@/lib/trains/conductor-spin-after-vs-scores.server";
import {
  replaceAshedScoresForContext,
  resolveOrCreateAshedEvent,
} from "@/lib/video/ashed-event-provision.server";
import { shouldReplaceAshedScoresOnSubmit } from "@/lib/video/ashed-score-replace.shared";
import { withAshedScoreReplaceLock } from "@/lib/video/ashed-score-replace-lock.server";
import {
  buildSubmitPayloads,
  validateSubmitContext,
  type SubmitContext,
} from "@/lib/video/submit-schemas";
import { isValidVsPerformanceRecordedDate, vsSaturdayForWeeklySunday } from "@/lib/video/vs-recorded-date.shared";
import { interpolateVsDay6SubmitPayloads } from "@/lib/video/vs-day6-derivation.shared";
import { fetchAllianceVsDay1To5CoverageForDay6 } from "@/lib/trains/vs-scores.server";
import {
  isVideoJobReadyForSubmit,
  resolveVideoSubmitRollbackStatus,
  VIDEO_SUBMIT_IN_PROGRESS_ERROR,
  VIDEO_SUBMIT_READY_STATUSES,
  videoSubmitClaimLostError,
  videoSubmitNotReadyError,
} from "@/lib/video/submit-job-ready.shared";
import {
  markMatchingDataBatchesDeleted,
  recordDataUploadBatch,
} from "@/lib/data-management/batch-ledger.server";
import { isDedupeReport } from "@/lib/video/dedupe/merge-report.shared";
import { maybeCompareDepositSlipFingerprintShadow } from "@/lib/banks/deposit-slip-ocr/deposit-slip-shadow-comparison.server";
import { isDesertStormVideoTarget } from "@/lib/video/score-targets";
import { readStormCategoryFromRawExtract } from "@/lib/video/desert-storm-category.shared";
import { isStormTopCategory } from "@/lib/trains/storm-categories.shared";
import { parseDesertStormMatchSubmitFields } from "@/lib/video/desert-storm-match-header.shared";
import { updateAshedDesertStormMatch } from "@/lib/video/ashed-desert-storm-match.server";
import { submitVsReview, vsEvidenceErrorResponse } from "@/lib/vs-scores/submit.server";
import { rosterMismatchMemberNames, memberIdsAllowedForScoreSave } from "@/lib/vs-scores/invalid-member.shared";
import {
  commitScoreRowsToEventLedger,
  eventEvidenceSubmitErrorResponse,
  submitEventEvidenceFromVideoJob,
} from "@/lib/hq-events/evidence-submit.server";
import {
  syncEventResults,
  type EventSyncSummary,
} from "@/lib/hq-events/ashed-sync.server";
import { upsertHqEventStormTeamMatch } from "@/lib/hq-events/storm-team-match.server";
import { VsEvidenceError, parseVsScore } from "@/lib/vs-scores/evidence.shared";
import { base44ListMembers } from "@/lib/base44/fetch";
import { prepareReviewFeedback, confirmReviewFeedback } from "@/lib/ocr/learning/feedback.server";
import { OcrLearningError } from "@/lib/ocr/benchmark/types.shared";

export const maxDuration = 180;

type Props = {
  params: Promise<{ jobId: string }>;
};

type SubmitRow = {
  id: string;
  memberId?: string | null;
  memberName?: string | null;
  score?: string;
  rank?: number | null;
  frontlineStage?: number | null;
  allianceRank?: number | null;
  heroPowerM?: number | null;
  memberLevel?: number | null;
  profession?: string | null;
  ocrName?: string | null;
  powerLevel?: string | null;
  allianceRankTitle?: string | null;
  rosterRankRaw?: string | null;
  frameIndex?: number | null;
  matchConfidence?: number | null;
  matchMethod?: string | null;
  deleted?: boolean;
};

type SubmitBody = {
  eventId?: string;
  team?: "A" | "B";
  recordedDate?: string;
  hqEventId?: string;
  boardKey?: string;
  commendationId?: string;
  bankId?: string;
  vsPeriod?: "daily" | "weekly";
  vsRevision?: number;
  requestId?: string;
  ocrFeedbackVersion?: number;
  vsMatchReview?: unknown;
  matchOutcome?: "pending" | "win" | "loss";
  opponentServer?: string;
  opponentTag?: string;
  opponentName?: string;
  oursTotal?: number | string | null;
  theirsTotal?: number | string | null;
  stormCategory?: "total" | "capture" | "gathering" | "kills";
  rows: SubmitRow[];
};

type ClaimVideoJobForSubmitResult =
  | { ok: true }
  | {
      ok: false;
      httpStatus: 400 | 409;
      error: string;
      jobStatus: string;
      parseSessionChanged?: boolean;
    };

function normalizeDeletedFlag(row: SubmitRow) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return;
  const raw = (row as { deleted?: unknown }).deleted;
  if (raw === 0 || raw === 1 || raw === "0" || raw === "1") {
    row.deleted = raw === 1 || raw === "1";
  }
}

/** Atomically claim review/complete → submitting so two devices cannot double-submit. */
async function claimVideoJobForSubmit(
  db: ReturnType<typeof getDb>,
  jobId: string,
  currentStatus: string,
  expectedParseSessionId?: string | null,
): Promise<ClaimVideoJobForSubmitResult> {
  if (currentStatus === "submitting") {
    return {
      ok: false,
      httpStatus: 409,
      error: VIDEO_SUBMIT_IN_PROGRESS_ERROR,
      jobStatus: currentStatus,
    };
  }
  if (!isVideoJobReadyForSubmit(currentStatus)) {
    return {
      ok: false,
      httpStatus: 400,
      error: videoSubmitNotReadyError(currentStatus),
      jobStatus: currentStatus,
    };
  }

  const [claimed] = await db
    .update(schema.videoJobs)
    .set({ status: "submitting", updatedAt: new Date() })
    .where(
      and(
        eq(schema.videoJobs.id, jobId),
        inArray(schema.videoJobs.status, [...VIDEO_SUBMIT_READY_STATUSES]),
        ...(expectedParseSessionId === undefined
          ? []
          : expectedParseSessionId === null
            ? [isNull(schema.videoJobs.parseSessionId)]
            : [eq(schema.videoJobs.parseSessionId, expectedParseSessionId)]),
      ),
    )
    .returning({ id: schema.videoJobs.id });

  if (!claimed) {
    const [fresh] = await db
      .select({
        status: schema.videoJobs.status,
        parseSessionId: schema.videoJobs.parseSessionId,
      })
      .from(schema.videoJobs)
      .where(eq(schema.videoJobs.id, jobId))
      .limit(1);
    const jobStatus = fresh?.status ?? "unknown";
    return {
      ok: false,
      httpStatus: 409,
      error: videoSubmitClaimLostError(jobStatus),
      jobStatus,
      parseSessionChanged:
        expectedParseSessionId !== undefined &&
        fresh != null &&
        fresh.parseSessionId !== expectedParseSessionId &&
        isVideoJobReadyForSubmit(jobStatus),
    };
  }

  return { ok: true };
}

export async function POST(request: Request, { params }: Props) {
  const sessionOrError = await requireApiSession();

  if (sessionOrError instanceof NextResponse) return sessionOrError;

  const session = sessionOrError;
  const { jobId } = await params;
  let advancedToSubmitting = false;
  let ocrFeedbackReceiptId: string | null = null;
  /** True only after bulkDeleteByDate succeeded — insert may still fail. */
  let clearedPriorAshedScores = false;
  let jobSnapshot: {
    fileName: string | null;
    scoreTarget: string | null;
    category: string | null;
    /** Status before we wrote "submitting" — used for rollback when Ashed was not wiped. */
    originalStatus: string;
    uploaderSessionId: string;
    enqueuedByHqUserId: string | null;
    hqUserId: string | null;
  } | null = null;

  try {
    let body = (await request.json()) as SubmitBody;

    const db = getDb();
    const access = await resolveVideoJobAccess(jobId, session.id, "mutate");
    if (!access.ok) {
      return videoJobAccessErrorResponse(access);
    }
    let job = access.job;

    if (job.status === "submitting") {
      const recovered = await recoverStaleSubmittingVideoJob(jobId);
      if (recovered.recovered) {
        job = { ...job, status: "review" };
      }
    }

    if (!isVideoJobReadyForSubmit(job.status)) {
      if (job.status === "submitting") {
        return NextResponse.json(
          {
            error: VIDEO_SUBMIT_IN_PROGRESS_ERROR,
            status: job.status,
          },
          { status: 409 },
        );
      }
      return NextResponse.json(
        {
          error: videoSubmitNotReadyError(job.status),
          status: job.status,
        },
        { status: 400 },
      );
    }

    jobSnapshot = {
      fileName: job.fileName,
      scoreTarget: job.scoreTarget,
      category: job.category,
      originalStatus: job.status,
      uploaderSessionId: job.sessionId,
      enqueuedByHqUserId: job.enqueuedByHqUserId,
      hqUserId: job.hqUserId,
    };

    const scoreTargetId = job.scoreTarget ?? job.category ?? "desert-storm";
    if (isOfficerChatVideoTarget(scoreTargetId)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const target = getScoreTargetOrThrow(scoreTargetId);
    const isFrontlineTarget = isFrontlineBreakthroughVideoTarget(scoreTargetId);
    const automaticDeletedIds: string[] = [];

    if (isFrontlineTarget && (!body || !Array.isArray(body.rows) || body.rows.length > 2000 || body.rows.some((row) => !row || typeof row.id !== "string" || (row.deleted != null && typeof row.deleted !== "boolean")))) {
      return frontlineErrorResponse(new FrontlineReviewError("frontlineInvalidRows"));
    }

    if (Array.isArray(body?.rows)) {
      for (const row of body.rows) {
        normalizeDeletedFlag(row);
      }
    }

    if ((scoreTargetId === "vs-performance" || isAllianceKillsVideoTarget(scoreTargetId)) && (!body || !Array.isArray(body.rows) || body.rows.length > 2000 || body.rows.some((row) => !row || typeof row.id !== "string" || (row.deleted != null && typeof row.deleted !== "boolean")))) return vsEvidenceErrorResponse(new VsEvidenceError("invalid_rows"));

    if (
      !isMemberRosterVideoTarget(scoreTargetId) &&
      !isBankDepositSlipHistoryTarget(scoreTargetId) &&
      !isFrontlineTarget &&
      !isWarzoneEvidenceTarget(scoreTargetId)
    ) {
      const scoreGhostDiscardIds = scoreGhostRowIdsToDiscard(
        findScoreGhostClusters(
          body.rows.map((row) => ({
            id: row.id,
            ocrName: row.ocrName ?? row.memberName ?? "",
            score: row.score ?? null,
            memberId: row.memberId ?? null,
            memberName: row.memberName ?? null,
            frameIndex: row.frameIndex ?? null,
            deleted: row.deleted,
          })),
        ),
      );
      if (scoreGhostDiscardIds.size > 0) {
        automaticDeletedIds.push(...body.rows.filter((row) => !row.deleted && scoreGhostDiscardIds.has(row.id)).map((row) => row.id));
        body = {
          ...body,
          rows: body.rows.map((row) =>
            scoreGhostDiscardIds.has(row.id) ? { ...row, deleted: true } : row,
          ),
        };
      }
    }

    if (body.vsMatchReview !== undefined && scoreTargetId !== "vs-performance") {
      return NextResponse.json(
        { error: "invalid", code: "invalid" },
        { status: 400 },
      );
    }

    if (scoreTargetId === "vs-performance") return submitVsReview({ sessionId: session.id, hqUserId: session.hqUserId ?? null, job, body, automaticDeletedIds });

    if (isWarzoneEvidenceTarget(scoreTargetId)) {
      const claim = await claimVideoJobForSubmit(db, jobId, job.status);
      if (!claim.ok) {
        return NextResponse.json(
          { error: claim.error, status: claim.jobStatus },
          { status: claim.httpStatus },
        );
      }
      advancedToSubmitting = true;
      await emitVideoJobStatus({
        ...videoJobStatusOwnerFields(job),
        jobId,
        status: "submitting",
        fileName: job.fileName,
        scoreTarget: scoreTargetId,
        errorMessage: null,
      });
      try {
        const { receipt, rowCount, sync } = await submitEventEvidenceFromVideoJob(
          {
            session,
            job,
            body,
          },
        );
        return NextResponse.json({
          ok: true,
          submitted: rowCount,
          eventEvidence: receipt,
          sync,
        });
      } catch (error) {
        const mapped = eventEvidenceSubmitErrorResponse(error);
        if (mapped) return mapped;
        throw error;
      }
    }

    if (isMemberRosterVideoTarget(scoreTargetId)) {
      const ctx = await getRbacContext(session.id);
      if (!ctx) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      if (!ctx.isPlatformMaintainer && !ctx.permissions.has("members:write")) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (!ctx.hqUserId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }

      const allianceId = await resolveHqAllianceIdFromStoredAllianceId(
        job.allianceId,
      );
      if (!allianceId) {
        return NextResponse.json(
          { error: "Alliance context missing on job." },
          { status: 400 },
        );
      }
      if (!job.parseSessionId) {
        return NextResponse.json(
          { error: "Parse session missing on job." },
          { status: 400 },
        );
      }

      const activeRows = body.rows.filter((r) => !r.deleted);
      if (activeRows.length === 0) {
        return NextResponse.json(
          { error: "No rows to submit." },
          { status: 400 },
        );
      }

      const duplicateMembers = findDuplicateMemberAssignments(
        activeRows
          .filter((row) => row.memberId && row.memberName)
          .map((row) => ({
            id: row.id,
            memberId: row.memberId!,
            memberName: row.memberName!,
            ocrName: row.memberName!,
          })),
      );
      if (duplicateMembers.length > 0) {
        const names = duplicateMembers.map((issue) => issue.memberName).join(", ");
        return NextResponse.json(
          {
            error: `Each member can only appear once on the roster. Multiple rows map to: ${names}. Delete duplicate or incorrect rows and try again.`,
            duplicateMembers,
          },
          { status: 400 },
        );
      }

      const rowsMissingRank = activeRows.some(
        (row) =>
          row.allianceRank == null ||
          row.allianceRank < 1 ||
          row.allianceRank > 5,
      );
      if (rowsMissingRank) {
        return NextResponse.json(
          { error: "Every roster row needs an alliance rank (R1–R5)." },
          { status: 400 },
        );
      }

      const hqMembers = await listAllianceMembers(allianceId);
      const quotaCounts = computeProjectedRosterRankCounts(
        hqMembers.map((member) => ({
          ashedMemberId: member.ashedMemberId,
          allianceRank: member.allianceRank,
          status: member.status,
        })),
        activeRows.map((row) => ({
          matchMemberId: row.memberId ?? null,
          allianceRank: row.allianceRank!,
        })),
      );
      const quotaErrors = validateRosterRankQuota(quotaCounts);
      if (quotaErrors.length > 0) {
        return NextResponse.json(
          {
            error: `Roster rank limits not satisfied: ${quotaErrors.join(", ")}.`,
            quotaErrors,
          },
          { status: 400 },
        );
      }

      const claim = await claimVideoJobForSubmit(db, jobId, job.status);
      if (!claim.ok) {
        return NextResponse.json(
          { error: claim.error, status: claim.jobStatus },
          { status: claim.httpStatus },
        );
      }
      advancedToSubmitting = true;

      await emitVideoJobStatus({
        ...videoJobStatusOwnerFields(job),
        jobId,
        status: "submitting",
        fileName: job.fileName,
        scoreTarget: scoreTargetId,
        errorMessage: null,
      });

      for (const row of body.rows) {
        const heroPowerM =
          row.heroPowerM != null && Number.isFinite(row.heroPowerM)
            ? row.heroPowerM
            : null;
        const memberLevel =
          row.memberLevel != null &&
          Number.isFinite(row.memberLevel) &&
          row.memberLevel > 0
            ? Math.round(row.memberLevel)
            : null;
        // Profession is not shown on the Members list; titles are deferred.
        // Power + HQ level from Members-page frames are trusted when present.
        await db
          .update(schema.parsedRows)
          .set({
            memberId: row.memberId ?? null,
            memberName: row.memberName ?? null,
            allianceRank: row.allianceRank ?? null,
            allianceRankTitle: null,
            memberLevel,
            profession: null,
            powerLevel: formatHeroPowerMForStorage(heroPowerM),
            deleted: row.deleted ? 1 : 0,
            edited: row.deleted ? 0 : 1,
            updatedAt: new Date(),
          })
          .where(eq(schema.parsedRows.id, row.id));
      }

      const result = await commitRosterFromVideoJob({
        allianceId,
        sessionId: session.id,
        hqUserId: ctx.hqUserId,
        parseSessionId: job.parseSessionId,
        recordedDate: parseVideoUploadRecordedDateParam(body.recordedDate),
        ashedConnection: await getAshedConnection(session.id),
      });

      const endedAt = new Date();
      const reviewPatch = buildReviewOutcomePatch({
        reviewOpenedAt: job.reviewOpenedAt,
        endedAt,
      });

      await db
        .update(schema.videoJobs)
        .set({ status: "complete", updatedAt: endedAt, ...reviewPatch })
        .where(eq(schema.videoJobs.id, jobId));

      await emitVideoJobStatus({
        ...videoJobStatusOwnerFields(job),
        jobId,
        status: "complete",
        fileName: job.fileName,
        scoreTarget: scoreTargetId,
        errorMessage: null,
      });

      await db
        .update(schema.parseSessions)
        .set({ status: "submitted", updatedAt: new Date() })
        .where(eq(schema.parseSessions.id, job.parseSessionId));

      await writeAuditLog({
        sessionId: session.id,
        allianceId,
        action: "video.submit",
        resourceType: "alliance_members",
        resourceName: scoreTargetId,
        resourceId: jobId,
        metadata: {
          rowCount: activeRows.length,
          scoreTarget: scoreTargetId,
          created: result.created,
          updated: result.updated,
          inactivated: result.inactivated,
        },
      });

      void notifyEurVideoEvidence(allianceId).catch(() => {});

      return NextResponse.json({
        ok: true,
        submitted: activeRows.length,
        ...result,
        showSolicitedFeedback: false,
        completedUploadCount: 0,
      });
    }

    if (isBankDepositSlipHistoryTarget(scoreTargetId)) {
      const allianceId = await resolveHqAllianceIdFromStoredAllianceId(
        job.allianceId,
      );
      if (!allianceId) {
        return NextResponse.json(
          { error: "Alliance context missing on job." },
          { status: 400 },
        );
      }

      const denied = await requireAlliancePermission(
        session.id,
        allianceId,
        BANK_WRITE_PERMISSION,
      );
      if (denied) return denied;
      if (!job.parseSessionId) {
        return NextResponse.json(
          { error: "Parse session missing on job." },
          { status: 400 },
        );
      }

      const bankId = body.bankId?.trim();
      if (!bankId) {
        return NextResponse.json(
          { error: "bankId is required." },
          { status: 400 },
        );
      }

      const resolvedBankId = await resolveDepositSlipUploadBankId(
        allianceId,
        scoreTargetId,
        bankId,
      );
      if (!resolvedBankId) {
        return NextResponse.json(
          { error: "bankId is invalid for this alliance." },
          { status: 400 },
        );
      }

      await db
        .update(schema.videoJobs)
        .set({ bankId: resolvedBankId, updatedAt: new Date() })
        .where(eq(schema.videoJobs.id, jobId));

      const [parseSessionForReview] = await db
        .select({
          dedupeReportJson: schema.parseSessions.dedupeReportJson,
        })
        .from(schema.parseSessions)
        .where(eq(schema.parseSessions.id, job.parseSessionId))
        .limit(1);
      const parsedRowsForReview = await db
        .select({
          id: schema.parsedRows.id,
          ocrName: schema.parsedRows.ocrName,
          score: schema.parsedRows.score,
          powerLevel: schema.parsedRows.powerLevel,
          memberLevel: schema.parsedRows.memberLevel,
          profession: schema.parsedRows.profession,
          allianceRankTitle: schema.parsedRows.allianceRankTitle,
          rosterRankRaw: schema.parsedRows.rosterRankRaw,
          memberId: schema.parsedRows.memberId,
          memberName: schema.parsedRows.memberName,
          matchConfidence: schema.parsedRows.matchConfidence,
          matchMethod: schema.parsedRows.matchMethod,
          // Scratchpad for CrystalGold outcome (green/orange); see draft-row.shared.
          rank: schema.parsedRows.rank,
          frameIndex: schema.parsedRows.frameIndex,
          dedupeClusterId: schema.parsedRows.dedupeClusterId,
          deleted: schema.parsedRows.deleted,
        })
        .from(schema.parsedRows)
        .where(eq(schema.parsedRows.parseSessionId, job.parseSessionId));
      if (parsedRowsForReview.length === 0) {
        return NextResponse.json(
          { error: "No rows to submit." },
          { status: 400 },
        );
      }

      const reviewRowsForSubmit = mergeDepositSlipReviewRowsForSubmit(
        parsedRowsForReview,
        body.rows.map((row) => ({
          id: row.id,
          ocrName: row.ocrName ?? null,
          memberId: row.memberId ?? null,
          memberName: row.memberName ?? null,
          matchConfidence: row.matchConfidence ?? null,
          matchMethod: row.matchMethod ?? null,
          score: row.score ?? null,
          powerLevel: row.powerLevel ?? null,
          memberLevel: row.memberLevel ?? null,
          profession: row.profession ?? null,
          allianceRankTitle: row.allianceRankTitle ?? null,
          rosterRankRaw: row.rosterRankRaw ?? null,
          frameIndex: row.frameIndex ?? null,
          deleted: row.deleted === true,
        })),
      );
      if (
        reviewRowsForSubmit.unknownRowIds.size > 0 ||
        reviewRowsForSubmit.duplicateRowIds.size > 0
      ) {
        return NextResponse.json({ error: "Submit failed" }, { status: 400 });
      }

      const reviewRows = reviewRowsForSubmit.rows;
      const activeRows = reviewRows.filter((row) => !row.deleted);
      if (activeRows.length === 0) {
        return NextResponse.json(
          { error: "No rows to submit." },
          { status: 400 },
        );
      }

      const dedupeReportJson = parseSessionForReview?.dedupeReportJson;
      const reviewValidation = validateDepositSlipReviewRows(
        reviewRows,
        isDedupeReport(dedupeReportJson) ? dedupeReportJson : null,
      );
      if (reviewValidation.incompleteRowIds.size > 0) {
        return NextResponse.json(
          { error: "Fill every incomplete row before saving." },
          { status: 400 },
        );
      }

      const claim = await claimVideoJobForSubmit(db, jobId, job.status);
      if (!claim.ok) {
        return NextResponse.json(
          { error: claim.error, status: claim.jobStatus },
          { status: claim.httpStatus },
        );
      }
      advancedToSubmitting = true;

      await emitVideoJobStatus({
        ...videoJobStatusOwnerFields(job),
        jobId,
        status: "submitting",
        fileName: job.fileName,
        scoreTarget: scoreTargetId,
        errorMessage: null,
      });

      for (const row of reviewRows) {
        await db
          .update(schema.parsedRows)
          .set({
            ocrName: row.ocrName.trim(),
            memberId: row.memberId ?? null,
            memberName: row.memberName ?? null,
            matchConfidence: row.matchConfidence ?? null,
            matchMethod: row.matchMethod ?? null,
            score: row.score ?? null,
            powerLevel: row.powerLevel ?? null,
            memberLevel:
              row.memberLevel != null && row.memberLevel >= 1
                ? Math.round(row.memberLevel)
                : null,
            profession: row.profession ?? null,
            allianceRankTitle: row.allianceRankTitle ?? null,
            rosterRankRaw: row.rosterRankRaw ?? null,
            deleted: row.deleted ? 1 : 0,
            edited: row.deleted ? 0 : 1,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(schema.parsedRows.id, row.id),
              eq(schema.parsedRows.parseSessionId, job.parseSessionId),
            ),
          );
      }

      const result = await commitDepositSlipsFromVideoJob({
        allianceId,
        bankId: resolvedBankId,
        parseSessionId: job.parseSessionId,
        rows: reviewRows.map((row) => ({
          id: row.id,
          ocrName: row.ocrName.trim(),
          score: row.score ?? null,
          powerLevel: row.powerLevel ?? null,
          memberLevel: row.memberLevel ?? null,
          profession: row.profession ?? null,
          allianceRankTitle: row.allianceRankTitle ?? null,
          rosterRankRaw: row.rosterRankRaw ?? null,
          rank: row.rank ?? null,
          frameIndex: row.frameIndex ?? null,
          deleted: Boolean(row.deleted),
        })),
      });

      await db
        .update(schema.videoJobs)
        .set({
          status: "complete",
          updatedAt: new Date(),
          ...buildReviewOutcomePatch({
            reviewOpenedAt: job.reviewOpenedAt,
          }),
        })
        .where(eq(schema.videoJobs.id, jobId));

      await emitVideoJobStatus({
        ...videoJobStatusOwnerFields(job),
        jobId,
        status: "complete",
        fileName: job.fileName,
        scoreTarget: scoreTargetId,
        errorMessage: null,
      });

      await db
        .update(schema.parseSessions)
        .set({ status: "submitted", updatedAt: new Date() })
        .where(eq(schema.parseSessions.id, job.parseSessionId));

      // Fire-and-forget: compare against the row-fingerprint shadow pass (if
      // one exists and has already finished) for the admin OCR eval
      // dashboard. Never blocks or fails the officer's submit.
      if (job.groupId) {
        const groupIdForComparison = job.groupId;
        void maybeCompareDepositSlipFingerprintShadow({
          groupId: groupIdForComparison,
        }).catch((err: unknown) => {
          console.error(
            "[deposit-slip-fingerprint-shadow] comparison-on-submit failed",
            err,
          );
        });
      }

      await writeAuditLog({
        sessionId: session.id,
        allianceId,
        action: "video.submit",
        resourceType: "bank_deposit_slips",
        resourceName: scoreTargetId,
        resourceId: jobId,
        metadata: {
          rowCount: activeRows.length,
          scoreTarget: scoreTargetId,
          bankId: resolvedBankId,
          createdCount: result.createdCount,
          skippedCount: result.skippedCount,
          skippedDuplicateCount: result.skippedDuplicateCount,
          updatedCount: result.updatedCount,
        },
      });

      return NextResponse.json({
        ok: true,
        submitted: result.createdCount + result.updatedCount,
        createdCount: result.createdCount,
        skippedCount: result.skippedCount,
        skippedDuplicateCount: result.skippedDuplicateCount,
        updatedCount: result.updatedCount,
        errors: result.errors,
        showSolicitedFeedback: false,
        completedUploadCount: 0,
      });
    }

    if (!isFrontlineTarget && !body.recordedDate) {
      return NextResponse.json(
        { error: "recordedDate is required." },
        { status: 400 },
      );
    }

    const hqAllianceId = await resolveHqAllianceIdFromStoredAllianceId(
      job.allianceId,
    );
    if (!hqAllianceId) {
      return NextResponse.json(
        { error: "Alliance context missing on job." },
        { status: 400 },
      );
    }
    // Processors may review OCR via processor slots / hq:video:*, but Ashed
    // score replace+insert (and HQ kills dual-write) still require scores:write —
    // same gate as the BFF VSScore/KillScore catalog.
    const scoresDenied = await requireAlliancePermission(
      session.id,
      hqAllianceId,
      "scores:write",
    );
    if (scoresDenied) return scoresDenied;

    if (isFrontlineTarget) {
      const operatingMode = await getAllianceOperatingMode(hqAllianceId);
      if (operatingMode === "native") {
        return await submitFrontlineReview({
          sessionId: session.id,
          hqUserId: session.hqUserId ?? null,
          job,
          body,
        });
      }
      try {
        const validated = await validateFrontlineReview({
          job,
          allianceId: hqAllianceId,
          body,
        });
        body = {
          ...body,
          hqEventId: validated.eventId,
          recordedDate: validated.recordedDate,
          rows: validated.rows,
        };
      } catch (error) {
        return frontlineErrorResponse(error);
      }
    }

    const recordedDate = body.recordedDate;
    if (!recordedDate) {
      return NextResponse.json(
        { error: "recordedDate is required." },
        { status: 400 },
      );
    }

    const connection = await getAshedConnection(session.id);
    if (!connection) {
      const reviewPath = `/tools/video-upload/${jobId}/review`;
      return NextResponse.json(
        {
          error: "Ashed not connected for this session.",
          code: "ashed_not_connected",
          connectUrl: buildConnectHref(reviewPath),
        },
        { status: 409 },
      );
    }

    const { ashedAllianceId } = await assertAllianceAshedLinked(hqAllianceId);
    const allianceId = hqAllianceId;

    const activeRows = body.rows.filter(
      (
        r,
      ): r is SubmitRow & {
        memberId: string;
        memberName: string;
      } => !r.deleted && Boolean(r.memberId) && Boolean(r.memberName),
    );
    if (activeRows.length === 0) {
      return NextResponse.json(
        { error: "No rows to submit." },
        { status: 400 },
      );
    }

    let submitContext: SubmitContext = {
      eventId: body.eventId,
      team: body.team,
      recordedDate,
      hqEventId: body.hqEventId ?? job.hqEventId ?? undefined,
      boardKey: body.boardKey ?? job.boardKey ?? undefined,
      commendationId: body.commendationId ?? job.commendationId ?? undefined,
      vsPeriod:
        scoreTargetId === "vs-performance"
          ? body.vsPeriod === "weekly"
            ? "weekly"
            : "daily"
          : undefined,
    };

    // Resolve-or-create Ashed event (alliance + date). Prefer an existing event
    // for that day so re-uploads never create duplicates — even if the client
    // sent a stale or empty eventId.
    if (target.eventEntity && !usesHqEventStore(target)) {
      const resolved = await resolveOrCreateAshedEvent({
        connection,
        eventEntity: target.eventEntity,
        ashedAllianceId,
        recordedDate: submitContext.recordedDate,
      });
      submitContext = { ...submitContext, eventId: resolved.eventId };
    }

    const contextError = validateSubmitContext(
      target,
      submitContext,
      activeRows.length,
    );
    if (contextError) {
      return NextResponse.json({ error: contextError }, { status: 400 });
    }

    if (
      scoreTargetId === "vs-performance" &&
      !isValidVsPerformanceRecordedDate(
        submitContext.recordedDate,
        submitContext.vsPeriod ?? "daily",
      )
    ) {
      return NextResponse.json(
        {
          error:
            submitContext.vsPeriod === "weekly"
              ? "Weekly VS totals use Sunday. Pick a Sunday recorded date."
              : "VS has no Sunday match day. Pick a Monday–Saturday recorded date.",
        },
        { status: 400 },
      );
    }

    const duplicateMembers = findDuplicateMemberAssignments(
      activeRows.map((row) => ({
        id: row.id,
        memberId: row.memberId,
        memberName: row.memberName,
      })),
    );
    if (duplicateMembers.length > 0) {
      const names = duplicateMembers.map((issue) => issue.memberName).join(", ");
      return NextResponse.json(
        {
          error: `Each member can only appear once on the leaderboard. Multiple rows map to: ${names}. Delete duplicate or incorrect rows and try again.`,
          duplicateMembers,
        },
        { status: 400 },
      );
    }

    let ashedEventId = submitContext.eventId;
    if (usesHqEventStore(target)) {
      if (!submitContext.hqEventId) {
        return NextResponse.json(
          { error: "hqEventId is required for this score target." },
          { status: 400 },
        );
      }
      const provisioned = await resolveAshedEventId(connection, {
        allianceId,
        scoreTargetId: target.id,
        hqEventId: submitContext.hqEventId,
        boardKey: submitContext.boardKey,
        commendationId: submitContext.commendationId,
        recordedDate: submitContext.recordedDate,
      });
      ashedEventId = provisioned.ashedEventId;
    }

    const originalRows = job.parseSessionId
      ? await db
          .select({
            id: schema.parsedRows.id,
            ocrName: schema.parsedRows.ocrName,
            score: schema.parsedRows.score,
            rank: schema.parsedRows.rank,
            frontlineStage: schema.parsedRows.frontlineStage,
            memberId: schema.parsedRows.memberId,
            memberName: schema.parsedRows.memberName,
            manuallyAdded: schema.parsedRows.manuallyAdded,
            frameIndex: schema.parsedRows.frameIndex,
            deleted: schema.parsedRows.deleted,
          })
          .from(schema.parsedRows)
          .where(eq(schema.parsedRows.parseSessionId, job.parseSessionId))
      : [];
    const originalRowById = new Map(originalRows.map((row) => [row.id, row]));
    if (isAllianceKillsVideoTarget(scoreTargetId)) {
      if (!job.parseSessionId || body.rows.length > 2000 || new Set(body.rows.map((row) => row.id)).size !== body.rows.length || body.rows.some((row) => !originalRowById.has(row.id))) {
        return vsEvidenceErrorResponse(new VsEvidenceError("invalid_rows"));
      }
      let liveMemberIds: string[] | null = null;
      try {
        const roster = await base44ListMembers(connection, ashedAllianceId);
        liveMemberIds = roster
          .filter((member) => !member.alliance_id || member.alliance_id === ashedAllianceId)
          .map((member) => member.id);
      } catch (rosterError) {
        console.error("[kills-submit] base44ListMembers failed; using the local roster", rosterError);
      }
      const localRoster = await listAllianceMembers(allianceId);
      const allowedMemberIds = memberIdsAllowedForScoreSave({
        local: localRoster.map((member) => ({
          id: member.ashedMemberId,
          name: member.currentName,
          status: member.status,
        })),
        liveIds: liveMemberIds,
      });
      if (activeRows.some((row) => !allowedMemberIds.has(row.memberId))) {
        return vsEvidenceErrorResponse(
          new VsEvidenceError(
            "invalid_member",
            400,
            rosterMismatchMemberNames(activeRows, allowedMemberIds),
          ),
        );
      }
      try {
        for (const row of activeRows) row.score = String(parseVsScore(row.score));
        ocrFeedbackReceiptId = await prepareReviewFeedback({
          allianceId, jobId, parseSessionId: job.parseSessionId, scoreTarget: "alliance-kills-video", hqUserId: session.hqUserId ?? null,
          requestId: body.requestId, currentRows: originalRows, submittedRows: body.rows, automaticDeletedIds, humanDeletesKnown: body.ocrFeedbackVersion === 1, recordedDate: submitContext.recordedDate,
        });
      } catch (error) {
        return vsEvidenceErrorResponse(error instanceof VsEvidenceError ? error : new VsEvidenceError("invalid_rows", error instanceof OcrLearningError ? error.status : 500));
      }
    }

    const rowsEdited = activeRows.filter((row) => {
      const original = originalRowById.get(row.id);
      if (!original || original.manuallyAdded === 1) return false;
      return (
        original.score !== row.score ||
        original.rank !== (row.rank ?? null) ||
        original.frontlineStage !== (row.frontlineStage ?? null) ||
        original.memberId !== row.memberId ||
        original.memberName !== row.memberName
      );
    }).length;
    const rowsDeleted = body.rows.filter(
      (row) => row.deleted && originalRowById.has(row.id),
    ).length;
    const rowsSaved = activeRows.length;
    const rowsAdded = activeRows.filter((row) => {
      const original = originalRowById.get(row.id);
      return original?.manuallyAdded === 1;
    }).length;

    const payloads = buildSubmitPayloads(
      target,
      ashedAllianceId,
      submitContext,
      activeRows.map((row) => ({
        memberId: row.memberId,
        memberName: row.memberName,
        score: row.score ?? "",
        rank: row.rank,
      })),
      ashedEventId,
    );

    const claim = await claimVideoJobForSubmit(
      db,
      jobId,
      job.status,
      isFrontlineTarget ? job.parseSessionId : undefined,
    );
    if (!claim.ok) {
      if (isFrontlineTarget && claim.parseSessionChanged) {
        return frontlineErrorResponse(
          new FrontlineReviewError("frontlineSaveFailed", 409),
        );
      }
      return NextResponse.json(
        { error: claim.error, status: claim.jobStatus },
        { status: claim.httpStatus },
      );
    }
    advancedToSubmitting = true;

    await emitVideoJobStatus({
      ...videoJobStatusOwnerFields(job),
      jobId,
      status: "submitting",
      fileName: job.fileName,
      scoreTarget: scoreTargetId,
      errorMessage: null,
    });

    // Date-keyed bulk targets still delete-before-insert; team-scoped storm
    // uploads bulk-insert only (native Ashed parity). Use Data Management to
    // bulk-delete a date/team when officers need a clean slate.
    const replaceScores = shouldReplaceAshedScoresOnSubmit(target, {
      eventId: submitContext.eventId,
      team: submitContext.team ?? null,
    });
    const priorAllianceKillsMembers =
      replaceScores && isAllianceKillsVideoTarget(target.id)
        ? await listPriorAllianceKillsVideoMembers({
            allianceId,
            recordedDate: submitContext.recordedDate,
          })
        : [];
    const allianceSizeAtRecord = (await listAllianceMembers(allianceId)).length;
    const desertStormMatchHeader =
      isDesertStormVideoTarget(target.id) &&
      (submitContext.team === "A" || submitContext.team === "B")
        ? parseDesertStormMatchSubmitFields({
            matchOutcome: body.matchOutcome,
            opponentServer: body.opponentServer,
            opponentTag: body.opponentTag,
            opponentName: body.opponentName,
            oursTotal: body.oursTotal,
            theirsTotal: body.theirsTotal,
          })
        : null;

    let eventSyncResult:
      | EventSyncSummary
      | { status: "error"; message: string }
      | null = null;

    const runReplaceAndInsert = async () => {
      if (replaceScores) {
        await replaceAshedScoresForContext({
          connection,
          target,
          ashedAllianceId,
          recordedDate: submitContext.recordedDate,
          context: {
            eventId: submitContext.eventId,
            team: submitContext.team,
            boardKey: submitContext.boardKey,
            hqEventId: submitContext.hqEventId,
            commendationId: submitContext.commendationId,
          },
        });
        clearedPriorAshedScores = true;
      }
      if (
        isDesertStormVideoTarget(target.id) &&
        ashedEventId &&
        desertStormMatchHeader &&
        submitContext.team
      ) {
        await updateAshedDesertStormMatch({
          connection,
          eventId: ashedEventId,
          team: submitContext.team,
          header: desertStormMatchHeader,
        });
      }
      await dispatchScoreSubmit(connection, target, payloads, {
        submitContext,
        allianceSizeAtRecord,
      });
      if (
        scoreTargetId === "vs-performance" &&
        submitContext.vsPeriod === "weekly"
      ) {
        const saturday = vsSaturdayForWeeklySunday(submitContext.recordedDate);
        if (saturday) {
          const coverage = await fetchAllianceVsDay1To5CoverageForDay6(
            allianceId,
            saturday,
          );
          const day6Payloads = interpolateVsDay6SubmitPayloads(
            payloads,
            coverage,
          );
          if (day6Payloads.length > 0) {
            await dispatchScoreSubmit(connection, target, day6Payloads, {
              submitContext: {
                ...submitContext,
                recordedDate: saturday,
                vsPeriod: "daily",
              },
              allianceSizeAtRecord,
            });
          }
        }
      }
    };

    let ledgerBoardId: string | null = null;
    let ledgerReplayed = false;
    if (
      submitContext.hqEventId &&
      (isFrontlineTarget ||
        scoreTargetId === "seasonal" ||
        isDesertStormVideoTarget(scoreTargetId) ||
        scoreTargetId === "canyon-storm")
    ) {
      let stormCategory = isStormTopCategory(body.stormCategory)
        ? body.stormCategory
        : null;
      if (
        !stormCategory &&
        job.parseSessionId &&
        (isDesertStormVideoTarget(scoreTargetId) ||
          scoreTargetId === "canyon-storm")
      ) {
        const [parseSession] = await db
          .select({ rawExtractJson: schema.parseSessions.rawExtractJson })
          .from(schema.parseSessions)
          .where(eq(schema.parseSessions.id, job.parseSessionId))
          .limit(1);
        stormCategory = readStormCategoryFromRawExtract(
          parseSession?.rawExtractJson,
        );
      }
      try {
        const ledger = await commitScoreRowsToEventLedger({
          actor: {
            allianceId,
            hqUserId: session.hqUserId ?? null,
            sessionId: session.id,
          },
          job: { id: jobId },
          eventId: submitContext.hqEventId,
          boardKey: submitContext.boardKey ?? null,
          team: submitContext.team ?? null,
          category:
            isDesertStormVideoTarget(scoreTargetId) ||
            scoreTargetId === "canyon-storm"
              ? stormCategory
              : null,
          scoreTargetId,
          rows: activeRows.map((row) => ({
            id: row.id,
            memberId: row.memberId,
            memberName: row.memberName,
            score: row.score ?? null,
            rank: row.rank ?? null,
            frontlineStage: row.frontlineStage ?? null,
            frameIndex:
              originalRowById.get(row.id)?.frameIndex ?? row.frameIndex ?? null,
          })),
        });
        if (ledger) {
          ledgerBoardId = ledger.boardId;
          ledgerReplayed = ledger.receipt.replayed;
        }
      } catch (error) {
        const mapped = eventEvidenceSubmitErrorResponse(error);
        if (mapped) return mapped;
        throw error;
      }
    }

    if (
      submitContext.hqEventId &&
      desertStormMatchHeader &&
      (submitContext.team === "A" || submitContext.team === "B")
    ) {
      await upsertHqEventStormTeamMatch({
        allianceId,
        hqEventId: submitContext.hqEventId,
        team: submitContext.team,
        header: desertStormMatchHeader,
      });
    }

    if (replaceScores) {
      await withAshedScoreReplaceLock(
        {
          allianceId,
          scoreTarget: target.id,
          recordedDate: submitContext.recordedDate,
          eventId: submitContext.eventId ?? null,
          team: submitContext.team ?? null,
          boardKey: submitContext.boardKey ?? null,
        },
        runReplaceAndInsert,
      );
      await markMatchingDataBatchesDeleted({
        allianceId,
        scoreTarget: target.id,
        recordedDate: submitContext.recordedDate,
        eventId: submitContext.eventId,
        team: submitContext.team ?? null,
      });
    } else {
      await runReplaceAndInsert();
    }

    if (target.id === "donations" && submitContext.recordedDate) {
      await replaceDonationScoresForDate({
        allianceId,
        recordedDate: submitContext.recordedDate,
        origin: "hq",
        sourceJobId: jobId,
        rows: activeRows.map((row) => ({
          memberId: row.memberId!,
          memberName: row.memberName!,
          amount: parseDonationAmount(row.score ?? 0),
        })),
      });
    }

    if (isAllianceKillsVideoTarget(target.id)) {
      await commitAllianceKillsFromVideoSubmit({
        allianceId,
        hqUserId: session.hqUserId ?? job.enqueuedByHqUserId ?? null,
        recordedDate: submitContext.recordedDate,
        previousMembers: priorAllianceKillsMembers,
        rows: activeRows.map((row) => ({
          memberId: row.memberId,
          memberName: row.memberName,
          score: row.score ?? "",
        })),
      });
    }

    if (submitContext.hqEventId) {
      for (const row of activeRows) {
        await upsertHqEventMemberMetadata(submitContext.hqEventId, row.memberId, {
          score: isFrontlineTarget
            ? Number(normalizeFrontlineScore(row.score))
            : (row.score ?? ""),
          rank: row.rank ?? null,
          ...(isFrontlineTarget
            ? { frontlineStage: row.frontlineStage ?? null }
            : {}),
          recordedDate: submitContext.recordedDate,
          boardKey: submitContext.boardKey ?? null,
          commendationId: submitContext.commendationId ?? null,
          submittedAt: new Date().toISOString(),
        });
      }
    }

    if (
      submitContext.hqEventId &&
      ledgerBoardId &&
      !ledgerReplayed
    ) {
      try {
        eventSyncResult = await syncEventResults(
          {
            allianceId,
            hqUserId: session.hqUserId ?? null,
            sessionId: session.id,
          },
          {
            eventId: submitContext.hqEventId,
            boardIds: [ledgerBoardId],
          },
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "event_sync_failed";
        console.error("[video-submit] event sync after save failed", {
          jobId,
          eventId: submitContext.hqEventId,
          message,
        });
        eventSyncResult = { status: "error", message };
      }
    }

    for (const row of body.rows) {
      const original = originalRowById.get(row.id);
      const rowEdited =
        !row.deleted &&
        original != null &&
        original.manuallyAdded !== 1 &&
        (original.score !== row.score ||
          original.rank !== (row.rank ?? null) ||
          original.frontlineStage !== (row.frontlineStage ?? null) ||
          original.memberId !== (row.memberId ?? null) ||
          original.memberName !== (row.memberName ?? null));

      await db
        .update(schema.parsedRows)
        .set({
          memberId: row.memberId ?? null,
          memberName: row.memberName ?? null,
          score: row.score ?? "",
          rank: row.rank ?? null,
          ...(isFrontlineTarget
            ? { frontlineStage: row.frontlineStage ?? null }
            : {}),
          deleted: row.deleted ? 1 : 0,
          edited: rowEdited ? 1 : 0,
          updatedAt: new Date(),
        })
        .where(
          isFrontlineTarget
            ? and(
                eq(schema.parsedRows.id, row.id),
                eq(schema.parsedRows.parseSessionId, job.parseSessionId!),
              )
            : eq(schema.parsedRows.id, row.id),
        );
    }

    const endedAt = new Date();
    const quality = job.parseSessionId
      ? computeQualityScore({
          rowsSaved,
          rowsEdited,
          rowsDeleted,
          rowsAdded,
          status: "complete",
        })
      : null;

    await db
      .update(schema.videoJobs)
      .set({
        status: "complete",
        ocrFeedbackReceiptId,
        team: submitContext.team ?? null,
        recordedDate: submitContext.recordedDate,
        updatedAt: endedAt,
        ...buildReviewOutcomePatch({
          reviewOpenedAt: job.reviewOpenedAt,
          endedAt,
          ...(quality
            ? {
                rowsSaved,
                rowsEdited,
                rowsDeleted,
                rowsAdded,
                qualityScore: quality.qualityScore,
                qualityBucket: quality.qualityBucket,
              }
            : {}),
        }),
      })
      .where(eq(schema.videoJobs.id, jobId));

    await emitVideoJobStatus({
      ...videoJobStatusOwnerFields(job),
      jobId,
      status: "complete",
      fileName: job.fileName,
      scoreTarget: scoreTargetId,
      errorMessage: null,
    });

    if (job.parseSessionId) {
      await db
        .update(schema.parseSessions)
        .set({ status: "submitted", updatedAt: endedAt })
        .where(eq(schema.parseSessions.id, job.parseSessionId));
    }

    // Record the batch only after local submit bookkeeping succeeds. Upstream
    // (Ashed) is already written by dispatchScoreSubmit; a later failure still
    // rolls the job back to review — idempotent sourceJobId avoids duplicate
    // ledger rows on retry after a successful complete.
    await recordDataUploadBatch({
      allianceId,
      target,
      submitContext: {
        ...submitContext,
        eventId: ashedEventId,
      },
      rowCount: activeRows.length,
      sourceJobId: jobId,
      parseSessionId: job.parseSessionId,
      createdByHqUserId: job.enqueuedByHqUserId ?? session.hqUserId ?? null,
    });

    await writeAuditLog({
      sessionId: session.id,
      hqUserId: session.hqUserId ?? null,
      allianceId,
      action: "video.submit",
      resourceType: "entity",
      resourceName: target.submitEntity,
      resourceId: jobId,
      metadata: {
        rowCount: activeRows.length,
        scoreTarget: scoreTargetId,
        ocrFeedbackReceiptId,
        eventId: ashedEventId,
        hqEventId: submitContext.hqEventId,
        team: submitContext.team ?? null,
        recordedDate: submitContext.recordedDate,
      },
    });

    let solicitedPayload: {
      showSolicitedFeedback: boolean;
      solicitedSource?: string;
      completedUploadCount: number;
    } = {
      showSolicitedFeedback: false,
      completedUploadCount: 0,
    };

    if (session.hqUserId) {
      solicitedPayload = await getSolicitedEligibility({
        hqUserId: session.hqUserId,
        videoJobId: jobId,
      });
    }

    void notifyEurVideoEvidence(allianceId).catch(() => {});

    let conductorSpin: Awaited<
      ReturnType<typeof resolveConductorSpinOfferAfterVsUpload>
    > = null;

    if (scoreTargetId === "vs-performance" && allianceId && submitContext.recordedDate) {
      void announcePriceIsRightLeaderboardAfterVsUpload({
        allianceId,
        vsRecordedDate: submitContext.recordedDate,
      }).catch((error) => {
        console.error("[train-pir-leaderboard] post-submit announce failed", error);
      });
      try {
        await maybeNominateConductorAfterVsUpload({
          allianceId,
          vsRecordedDate: submitContext.recordedDate,
        });
        conductorSpin = await resolveConductorSpinOfferAfterVsUpload({
          sessionId: session.id,
          allianceId,
          vsRecordedDate: submitContext.recordedDate,
          vsPeriod: submitContext.vsPeriod ?? "daily",
        });
      } catch (error) {
        console.error("[train-nomination] post-submit nominate failed", error);
      }
    }

    if (ocrFeedbackReceiptId) {
      try {
        await confirmReviewFeedback(allianceId, ocrFeedbackReceiptId);
      } catch {
        console.warn("[ocr-learning] feedback_confirmation_deferred", { jobId, receiptId: ocrFeedbackReceiptId });
      }
    }
    return NextResponse.json({
      ok: true,
      submitted: activeRows.length,
      ...solicitedPayload,
      conductorSpin,
      ...(eventSyncResult ? { eventSync: eventSyncResult } : {}),
    });
  } catch (error) {
    if (advancedToSubmitting && jobSnapshot) {
      try {
        const db = getDb();
        const rollbackStatus = resolveVideoSubmitRollbackStatus({
          originalStatus: jobSnapshot.originalStatus,
          clearedPriorAshedScores,
        });
        // CAS: only roll back while still submitting. Stale recovery (or a
        // concurrent successful retry after recovery) can advance past
        // submitting; an id-only update would wipe review/complete.
        await db
          .update(schema.videoJobs)
          .set({ status: rollbackStatus, updatedAt: new Date() })
          .where(
            and(
              eq(schema.videoJobs.id, jobId),
              eq(schema.videoJobs.status, "submitting"),
            ),
          );
        await emitVideoJobStatus({
          ...videoJobStatusOwnerFields({
            sessionId: jobSnapshot.uploaderSessionId,
            enqueuedByHqUserId: jobSnapshot.enqueuedByHqUserId,
            hqUserId: jobSnapshot.hqUserId,
          }),
          jobId,
          status: rollbackStatus,
          fileName: jobSnapshot.fileName ?? null,
          scoreTarget:
            jobSnapshot.scoreTarget ?? jobSnapshot.category ?? null,
          errorMessage: null,
        });
      } catch {
        // Best-effort rollback so the user can retry submit.
      }
    }
    if (error instanceof FrontlineReviewError) {
      return frontlineErrorResponse(error);
    }
    if (
      jobSnapshot &&
      isFrontlineBreakthroughVideoTarget(
        jobSnapshot.scoreTarget ?? jobSnapshot.category ?? "",
      )
    ) {
      console.error("[frontline-submit] submit failed", error);
      return frontlineErrorResponse(
        new FrontlineReviewError("frontlineSaveFailed", 500),
      );
    }
    if (error instanceof AllianceNotAshedLinkedError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 409 },
      );
    }
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Submit failed",
      },
      { status: 500 },
    );
  }
}
