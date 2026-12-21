import "server-only";

import { after, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import type { VideoJob } from "@/lib/db/schema";
import { requireAlliancePermission } from "@/lib/rbac/require-permission";
import { resolveHqAllianceIdFromStoredAllianceId } from "@/lib/video/video-job-alliance.server";
import { emitVideoJobStatus } from "@/lib/events/video-jobs";
import { videoJobStatusOwnerFields } from "@/lib/video/video-job-access.shared";
import { commitReviewedVsScores, type VsReviewRow } from "./repository.server";
import { resolveVsVideoAccess, loadVsVideoEvidence } from "@/lib/vs-performance/video-evidence.server";
import { commitVsVideoSubmission } from "@/lib/vs-performance/video-evidence-submit.server";
import { vsErrorResponse } from "@/lib/vs-performance/api-helpers.server";
import { VsPerformanceError } from "@/lib/vs-performance/weekly-plan.shared";
import { VsEvidenceError } from "./evidence.shared";
import { syncVsScoresForAlliance } from "./sync.server";
import { getSolicitedEligibility } from "@/lib/feedback/solicited-eligibility";
import { notifyEurVideoEvidence } from "@/lib/eur/satisfaction";
import { announcePriceIsRightLeaderboardAfterVsUpload } from "@/lib/trains/price-is-right-leaderboard-discord.server";
import { maybeNominateConductorAfterVsUpload } from "@/lib/trains/conductor-confirmation.server";

import { resolveScoreUploadSpinDate } from "@/lib/trains/score-upload-spin-prompt.server";
import { backfillNumberedSpinsForScoreSource } from "@/lib/trains/numbered-spin-backfill.server";

import { vsEvidenceErrorResponse } from "./errors.server";
export { vsEvidenceErrorResponse } from "./errors.server";

/** Never fails the save: the spin hand-off is a convenience. */
async function backfillNumberedSpinsAfterVsSave(
  allianceId: string,
  period: "daily" | "weekly",
  recordedDate: string | undefined,
  replayed: boolean,
): Promise<void> {
  if (replayed || period !== "daily" || !recordedDate) return;
  await backfillNumberedSpinsForScoreSource({
    allianceId,
    source: "vs",
    vsRecordedDate: recordedDate,
  }).catch((error) => {
    console.error("[train-numbered-spin] vs backfill failed", error);
  });
}

async function trainSpinDateAfterSave(
  sessionId: string,
  allianceId: string,
  period: "daily" | "weekly",
  recordedDate: string | undefined,
): Promise<string | null> {
  if (period !== "daily" || !recordedDate) return null;
  return resolveScoreUploadSpinDate({ sessionId, allianceId, vsRecordedDate: recordedDate }).catch(() => null);
}

export async function submitVsReview(input: {
  sessionId: string; hqUserId: string | null; job: VideoJob;
  automaticDeletedIds?: readonly string[];
  body: { recordedDate?: string; vsPeriod?: string; vsRevision?: number; requestId?: string; ocrFeedbackVersion?: number; vsMatchReview?: unknown; rows: VsReviewRow[] };
}) {
  const period: "daily" | "weekly" = input.body.vsPeriod === "weekly" ? "weekly" : "daily";
  try {
    if (!input.hqUserId) throw new VsEvidenceError("forbidden", 403);
    if (input.body.vsPeriod != null && input.body.vsPeriod !== "daily" && input.body.vsPeriod !== "weekly") throw new VsEvidenceError("invalid_period");
    const allianceId = await resolveHqAllianceIdFromStoredAllianceId(input.job.allianceId);
    if (!allianceId) throw new VsEvidenceError("forbidden", 403);
    const denied = await requireAlliancePermission(input.sessionId, allianceId, "scores:write");
    if (denied) return denied;
    const requestId = input.body.requestId ?? createHash("sha256").update(JSON.stringify([input.job.id, input.body.vsRevision ?? 0, input.body])).digest("hex");
    const scoreInput = {
      allianceId, hqUserId: input.hqUserId, jobId: input.job.id, parseSessionId: input.job.parseSessionId,
      recordedDate: input.body.recordedDate ?? "", period, rows: input.body.rows,
      expectedRevision: input.body.vsRevision, requestId, automaticDeletedIds: input.automaticDeletedIds, humanDeletesKnown: input.body.ocrFeedbackVersion === 1,
    };
    if (input.body.vsMatchReview !== undefined) {
      const access = await resolveVsVideoAccess(input.sessionId, input.job.id, "review");
      const { matchResult, ...scoreResult } = await commitVsVideoSubmission({
        access,
        score: scoreInput,
        match: input.body.vsMatchReview,
      });
      after(async () => {
        await Promise.allSettled([
          ...(scoreResult.replayed
            ? []
            : [
                emitVideoJobStatus({ ...videoJobStatusOwnerFields(input.job), jobId: input.job.id, status: "complete", fileName: input.job.fileName, scoreTarget: "vs-performance", errorMessage: null }),
                notifyEurVideoEvidence(allianceId),
                announcePriceIsRightLeaderboardAfterVsUpload({ allianceId, vsRecordedDate: input.body.recordedDate! }),
                maybeNominateConductorAfterVsUpload({ allianceId, vsRecordedDate: input.body.recordedDate! }),
                syncVsScoresForAlliance(allianceId),
              ]),
          ...(matchResult.replayed
            ? []
            : [import("@/lib/vs-performance/matchup-sync.server").then((mod) => mod.attemptVsOpponentSync(access.actor, matchResult.weekStart))]),
        ]);
      });
      const vsEvidence = await loadVsVideoEvidence(access);
      const matchSyncStatus = !vsEvidence.ashedLinked
        ? "local"
        : ((vsEvidence.matchup as { sync?: { status?: string } } | null)?.sync?.status ?? "idle");
      const feedback = await getSolicitedEligibility({ hqUserId: input.hqUserId, videoJobId: input.job.id }).catch(() => ({ showSolicitedFeedback: false, completedUploadCount: 0 }));
      await backfillNumberedSpinsAfterVsSave(
        allianceId,
        period,
        input.body.recordedDate,
        scoreResult.replayed === true,
      );
      const trainSpinDate = await trainSpinDateAfterSave(input.sessionId, allianceId, period, input.body.recordedDate);
      return NextResponse.json({ ok: true, ...scoreResult, storage: "hq", vsEvidence, matchResultsSaved: true, matchSyncStatus, trainSpinDate, ...feedback });
    }
    const result = await commitReviewedVsScores({
      allianceId, hqUserId: input.hqUserId, jobId: input.job.id, parseSessionId: input.job.parseSessionId,
      recordedDate: input.body.recordedDate ?? "", period, rows: input.body.rows,
      expectedRevision: input.body.vsRevision, requestId, automaticDeletedIds: input.automaticDeletedIds, humanDeletesKnown: input.body.ocrFeedbackVersion === 1,
    });
    after(async () => {
      await Promise.allSettled([
        emitVideoJobStatus({ ...videoJobStatusOwnerFields(input.job), jobId: input.job.id, status: "complete", fileName: input.job.fileName, scoreTarget: "vs-performance", errorMessage: null }),
        notifyEurVideoEvidence(allianceId),
        announcePriceIsRightLeaderboardAfterVsUpload({ allianceId, vsRecordedDate: input.body.recordedDate! }),
        maybeNominateConductorAfterVsUpload({ allianceId, vsRecordedDate: input.body.recordedDate! }),
        syncVsScoresForAlliance(allianceId),
      ]);
    });
    const feedback = await getSolicitedEligibility({ hqUserId: input.hqUserId, videoJobId: input.job.id }).catch(() => ({ showSolicitedFeedback: false, completedUploadCount: 0 }));
    await backfillNumberedSpinsAfterVsSave(
      allianceId,
      period,
      input.body.recordedDate,
      result.replayed === true,
    );
    const trainSpinDate = await trainSpinDateAfterSave(input.sessionId, allianceId, period, input.body.recordedDate);
    return NextResponse.json({ ok: true, ...result, storage: "hq", trainSpinDate, ...feedback });
  } catch (error) {
    if (error instanceof VsPerformanceError) return vsErrorResponse(error);
    return vsEvidenceErrorResponse(error, period);
  }
}
