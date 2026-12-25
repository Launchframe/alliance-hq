import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import {
  allianceMemberRowToAshedMember,
  listAllianceMembers,
} from "@/lib/members/roster.server";
import { requireApiSession } from "@/lib/session";
import {
  sessionHasPermission,
  sessionHasPermissionForAlliance,
} from "@/lib/rbac/context";
import type { VideoProcessTimings } from "@/lib/analytics/video-pipeline";
import type { AshedMember } from "@/lib/video/member-matcher";
import {
  resolveVideoJobAccess,
  videoJobAccessErrorResponse,
} from "@/lib/video/video-job-access.server";
import { getAshedAllianceIdIfLinked } from "@/lib/alliance/ashed-write-guard";
import { loadVsJobContext } from "@/lib/vs-scores/repository.server";
import { recoverStaleSubmittingVideoJob } from "@/lib/video/recover-stale-submitting-video-job.server";
import {
  resolveHqAllianceIdFromStoredAllianceId,
} from "@/lib/video/video-job-alliance.server";
import {
  isVideoJobAllianceStale,
  VIDEO_JOB_ALLIANCE_UNRESOLVED_CODE,
  VIDEO_JOB_ALLIANCE_UNRESOLVED_ERROR,
} from "@/lib/video/video-job-alliance.shared";
import { isVideoProcessTimings } from "@/lib/video/pipeline-stats-display";
import { resolveJobVideoStorageKey } from "@/lib/video/resolve-job-video-storage";
import { getObjectSize } from "@/lib/storage";
import { sortParsedRowsForInitialReview } from "@/lib/video/parsed-row-review-order";
import {
  getScoreTarget,
  isBankDepositSlipHistoryTarget,
  isFrontlineBreakthroughVideoTarget,
  isMemberRosterVideoTarget,
  toScoreTargetClientMeta,
} from "@/lib/video/score-targets";
import { isWarzoneEvidenceTarget } from "@/lib/video/warzone-evidence.shared";
import { getAllianceOperatingMode } from "@/lib/native-alliance/operating-mode";
import { BANK_READ_PERMISSION } from "@/lib/rbac/constants";
import { requireAlliancePermission } from "@/lib/rbac/require-permission";
import { readDetectedBankContextFromRawExtract } from "@/lib/banks/bank-context-ocr/merge-bank-context.shared";
import {
  readDesertStormDetectedEventDateFromRawExtract,
  readDesertStormMatchFromRawExtract,
} from "@/lib/video/desert-storm-match-header.shared";
import { readStormCategoryFromRawExtract } from "@/lib/video/desert-storm-category.shared";
import type { DetectedBankContext } from "@/lib/banks/bank-context-ocr/merge-bank-context.shared";
import { sessionCanProcessVideo } from "@/lib/video/processor-slots.server";
import {
  expectedVsRowCount,
  isShadowPassTerminalStatus,
} from "@/lib/video/early-shadow-eligibility.shared";
import {
  isVideoDevShadowWithholdUxEnabled,
  resolveShadowWithholdEscapeMs,
} from "@/lib/video/early-shadow-dev.shared";
import {
  canOfferScoreboardMemberActionsForAlliance,
  loadScoreboardReviewPreferences,
} from "@/lib/video/scoreboard-review-preferences.server";
import { DEFAULT_SCOREBOARD_REVIEW_PREFERENCES } from "@/lib/video/scoreboard-review-preferences.shared";
import {
  loadVsVideoEvidence,
  vsVideoScopeKey,
} from "@/lib/vs-performance/video-evidence.server";
import { loadVsMatchup } from "@/lib/vs-performance/match-results.repository.server";
import { getWeekStartMonday } from "@/lib/trains/game-time";
import { isVsCalendarDate } from "@/lib/vs-performance/weekly-plan.shared";

type Props = {
  params: Promise<{ jobId: string }>;
};

export async function GET(_request: Request, { params }: Props) {
  try {
    const sessionOrError = await requireApiSession();

    if (sessionOrError instanceof NextResponse) return sessionOrError;

    const session = sessionOrError;
    const { jobId } = await params;
    const access = await resolveVideoJobAccess(jobId, session.id, "read");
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
    const db = getDb();

    const scoreTargetId = job.scoreTarget ?? job.category ?? "desert-storm";
    const target = getScoreTarget(scoreTargetId);

    let parseSession = null;
    let parseSessionIdForRows: string | null = null;
    let detectedBankContext: DetectedBankContext | null = null;
    let rows: Array<{
      id: string;
      ocrName: string;
      score: string | null;
      rank: number | null;
      frontlineStage: number | null;
      rosterRankRaw: string | null;
      allianceRank: number | null;
      allianceRankTitle: string | null;
      powerLevel: string | null;
      memberLevel: number | null;
      profession: string | null;
      frameIndex: number | null;
      memberId: string | null;
      memberName: string | null;
      matchConfidence: number | null;
      matchMethod: string | null;
      scoreConflict: number;
      dedupeClusterId: string | null;
      dedupeFlag: boolean;
      deleted: number;
      manuallyAdded: number;
      /** Warzone event-evidence review contract (kind/option/crop/frame). */
      eventEvidence: unknown;
    }> = [];

    if (job.parseSessionId) {
      const [ps] = await db
        .select()
        .from(schema.parseSessions)
        .where(eq(schema.parseSessions.id, job.parseSessionId))
        .limit(1);
      parseSession = ps
        ? {
            id: ps.id,
            rowCount: ps.rowCount,
            matchedCount: ps.matchedCount,
            scoreTarget: ps.scoreTarget,
            allianceId: ps.allianceId,
            status: ps.status,
            dedupeReport: ps.dedupeReportJson ?? null,
            desertStormMatch: readDesertStormMatchFromRawExtract(
              ps.rawExtractJson,
            ),
            detectedEventDate: readDesertStormDetectedEventDateFromRawExtract(
              ps.rawExtractJson,
            ),
            stormCategory: readStormCategoryFromRawExtract(ps.rawExtractJson),
          }
        : null;
      parseSessionIdForRows = ps?.id ?? null;
      detectedBankContext = readDetectedBankContextFromRawExtract(
        ps?.rawExtractJson,
      );
    }

    const storedAllianceId = job.allianceId ?? parseSession?.allianceId ?? null;
    const allianceIdForJob =
      await resolveHqAllianceIdFromStoredAllianceId(storedAllianceId);
    if (storedAllianceId && !allianceIdForJob) {
      return NextResponse.json(
        {
          error: VIDEO_JOB_ALLIANCE_UNRESOLVED_ERROR,
          code: VIDEO_JOB_ALLIANCE_UNRESOLVED_CODE,
        },
        { status: 409 },
      );
    }

    if (isBankDepositSlipHistoryTarget(scoreTargetId) && allianceIdForJob) {
      const denied = await requireAlliancePermission(
        session.id,
        allianceIdForJob,
        BANK_READ_PERMISSION,
      );
      if (denied) return denied;
    }

    if (parseSessionIdForRows) {
      const dbRows = await db
        .select()
        .from(schema.parsedRows)
        .where(eq(schema.parsedRows.parseSessionId, parseSessionIdForRows))
        .orderBy(
          isMemberRosterVideoTarget(scoreTargetId)
            ? asc(schema.parsedRows.allianceRank)
            : asc(schema.parsedRows.rank),
          asc(schema.parsedRows.frameIndex),
        );
      rows = sortParsedRowsForInitialReview(
        dbRows.map((r) => ({
          id: r.id,
          ocrName: r.ocrName,
          score: r.score,
          rank: r.rank,
          frontlineStage: r.frontlineStage,
          rosterRankRaw: r.rosterRankRaw,
          allianceRank: r.allianceRank,
          allianceRankTitle: r.allianceRankTitle,
          powerLevel: r.powerLevel,
          memberLevel: r.memberLevel,
          profession: r.profession,
          frameIndex: r.frameIndex,
          memberId: r.memberId,
          memberName: r.memberName,
          matchConfidence: r.matchConfidence,
          matchMethod: r.matchMethod,
          scoreConflict: r.scoreConflict,
          dedupeClusterId: r.dedupeClusterId ?? null,
          dedupeFlag: Boolean(r.dedupeClusterId),
          deleted: r.deleted,
          manuallyAdded: r.manuallyAdded,
          eventEvidence: r.eventEvidence ?? null,
        })),
        scoreTargetId,
      );
    }

    const timingsJson = isVideoProcessTimings(job.timingsJson)
      ? (job.timingsJson as VideoProcessTimings)
      : null;

    const storageKey = await resolveJobVideoStorageKey({
      storageKey: job.storageKey,
      archiveStorageKey: job.archiveStorageKey,
      groupId: job.groupId,
      fileName: job.fileName,
    });
    let sourceVideoPresent = storageKey != null;
    if (sourceVideoPresent && storageKey) {
      try {
        sourceVideoPresent = (await getObjectSize(storageKey)) > 0;
      } catch {
        // R2 retention may already have deleted the object. Results stay readable.
        sourceVideoPresent = false;
      }
    }

    const dbFrames = await db
      .select({
        frameIndex: schema.videoFrames.frameIndex,
        videoTimestampSeconds: schema.videoFrames.videoTimestampSeconds,
      })
      .from(schema.videoFrames)
      .where(eq(schema.videoFrames.jobId, jobId))
      .orderBy(asc(schema.videoFrames.frameIndex));

    const frameTimestamps: Record<string, number> = {};
    for (const frame of dbFrames) {
      if (
        frame.videoTimestampSeconds != null &&
        Number.isFinite(frame.videoTimestampSeconds)
      ) {
        frameTimestamps[String(frame.frameIndex)] = frame.videoTimestampSeconds;
      }
    }

    let jobAllianceTag: string | null = session.allianceTag;
    let jobAllianceName: string | null = null;
    let members: AshedMember[] = [];
    let ashedAllianceId: string | null = null;
    if (allianceIdForJob) {
      ashedAllianceId = await getAshedAllianceIdIfLinked(allianceIdForJob);
      const [allianceRow] = await db
        .select({
          tag: schema.alliances.tag,
          name: schema.alliances.name,
        })
        .from(schema.alliances)
        .where(eq(schema.alliances.id, allianceIdForJob))
        .limit(1);
      if (allianceRow?.tag) {
        jobAllianceTag = allianceRow.tag.trim();
      }
      jobAllianceName = allianceRow?.name ?? null;

      // Local HQ roster for the job's alliance — works on any device without
      // the viewer's personal Ashed credential (cross-device review).
      const rosterRows = await listAllianceMembers(allianceIdForJob);
      members = rosterRows
        .map(allianceMemberRowToAshedMember)
        .sort((a, b) =>
          a.current_name.localeCompare(b.current_name, undefined, {
            sensitivity: "base",
          }),
        );
    }

    const canProcessVideo = await sessionCanProcessVideo(session.id);
    const canReprocessAdvanced = await sessionHasPermission(session.id, "hq:admin");
    const scoreboardOfferAccess = await canOfferScoreboardMemberActionsForAlliance(
      session.id,
      allianceIdForJob,
    );
    const canOfferScoreboardMembers = scoreboardOfferAccess.canOffer;
    const scoreboardPrefs = canOfferScoreboardMembers
      ? await loadScoreboardReviewPreferences(scoreboardOfferAccess.hqUserId)
      : DEFAULT_SCOREBOARD_REVIEW_PREFERENCES;
    const scoreboardMemberOffers = {
      canOffer: canOfferScoreboardMembers,
      offerCreate: canOfferScoreboardMembers && scoreboardPrefs.offerCreate,
      offerRename: canOfferScoreboardMembers && scoreboardPrefs.offerRename,
    };

    let vsEvidence = null;
    if (
      scoreTargetId === "vs-performance" &&
      allianceIdForJob &&
      session.hqUserId &&
      allianceIdForJob ===
        (session.currentAllianceId ?? session.allianceId) &&
      (await sessionHasPermissionForAlliance(
        session.id,
        allianceIdForJob,
        "scores:read",
      ))
    ) {
      vsEvidence = await loadVsVideoEvidence({
        actor: {
          sessionId: session.id,
          hqUserId: session.hqUserId,
          allianceId: allianceIdForJob,
        },
        job,
        scopeKey: vsVideoScopeKey(job),
      });
    }

    const vsJobContext =
      scoreTargetId === "vs-performance" && allianceIdForJob
        ? await loadVsJobContext(allianceIdForJob, jobId)
        : null;

    let weekOpponent: {
      opponentName: string | null;
      opponentTag: string | null;
      opponentServer: number | null;
    } | null = null;
    if (
      scoreTargetId === "vs-performance" &&
      allianceIdForJob &&
      typeof job.recordedDate === "string" &&
      isVsCalendarDate(job.recordedDate)
    ) {
      const weekStart = getWeekStartMonday(job.recordedDate);
      const matchup = await loadVsMatchup(allianceIdForJob, weekStart);
      if (
        matchup &&
        (matchup.opponentName != null ||
          matchup.opponentTag != null ||
          matchup.opponentServer != null)
      ) {
        weekOpponent = {
          opponentName: matchup.opponentName,
          opponentTag: matchup.opponentTag,
          opponentServer: matchup.opponentServer,
        };
      }
    }
    const isSpreadsheetIngest = job.ingestMethod === "spreadsheet";
    const spreadsheetPeriod =
      isSpreadsheetIngest &&
      job.extractionConfigJson &&
      typeof job.extractionConfigJson === "object" &&
      !Array.isArray(job.extractionConfigJson) &&
      ((job.extractionConfigJson as { vsPeriod?: unknown }).vsPeriod ===
        "weekly" ||
        (job.extractionConfigJson as { vsPeriod?: unknown }).vsPeriod ===
          "daily")
        ? ((job.extractionConfigJson as { vsPeriod: "daily" | "weekly" })
            .vsPeriod)
        : null;
    const useEvidenceContext =
      vsEvidence != null &&
      vsJobContext != null &&
      (isSpreadsheetIngest || vsEvidence.evidence.version > 0) &&
      (vsJobContext.vsRevision === 0 ||
        vsEvidence.evidence.draft != null ||
        isSpreadsheetIngest);

    let expectedRowCount: number | null = null;
    let shadowPassInFlight = false;
    let surveyRowCountEstimate: number | null = null;
    if (scoreTargetId === "vs-performance") {
      const [survey] = await db
        .select({
          rowCountEstimate: schema.videoJobSurveys.rowCountEstimate,
        })
        .from(schema.videoJobSurveys)
        .where(eq(schema.videoJobSurveys.jobId, jobId))
        .limit(1);
      surveyRowCountEstimate = survey?.rowCountEstimate ?? null;
      expectedRowCount = expectedVsRowCount({
        rosterSize: members.length,
        surveyRowCountEstimate,
      });

      if (job.groupId) {
        const [shadowJob] = await db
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
        if (shadowJob) {
          shadowPassInFlight = !isShadowPassTerminalStatus(shadowJob.status);
        }
      }
    }

    return NextResponse.json({
      canProcessVideo,
      canReprocessAdvanced,
      job: {
        id: job.id,
        status: job.status,
        fileName: job.fileName,
        scoreTarget: scoreTargetId,
        ingestMethod: job.ingestMethod,
        ...(vsJobContext
          ? {
              recordedDate: job.recordedDate,
              ...vsJobContext,
              ...(spreadsheetPeriod
                ? {
                    recordedDate: job.recordedDate,
                    vsPeriod: spreadsheetPeriod,
                  }
                : {}),
              ...(useEvidenceContext && vsEvidence
                ? {
                    recordedDate: vsEvidence.evidence.recordedDate,
                    vsPeriod: vsEvidence.evidence.period,
                  }
                : {}),
            }
          : {}),
        boardKey: job.boardKey,
        commendationId: job.commendationId,
        hqEventId: job.hqEventId,
        ...(isWarzoneEvidenceTarget(scoreTargetId)
          ? { eventContext: job.eventContext ?? null }
          : {}),
        frameCount: job.frameCount,
        errorMessage: job.errorMessage,
        parseSessionId: job.parseSessionId,
        allianceId: allianceIdForJob ?? job.allianceId,
        rating: job.rating,
        timingsJson,
        passKey: canProcessVideo ? (job.passKey ?? null) : null,
        extractionConfigJson: canProcessVideo
          ? (job.extractionConfigJson ?? null)
          : null,
      },
      hasSourceVideo: sourceVideoPresent && !isSpreadsheetIngest,
      frameTimestamps,
      scoreTargetMeta: target ? toScoreTargetClientMeta(target) : null,
      ...(isFrontlineBreakthroughVideoTarget(scoreTargetId) && allianceIdForJob
        ? {
            nativeFrontlineSubmit:
              (await getAllianceOperatingMode(allianceIdForJob)) === "native",
          }
        : {}),
      alliance: {
        jobId: allianceIdForJob ?? job.allianceId,
        currentId: session.currentAllianceId,
        currentTag: session.allianceTag,
        jobTag: jobAllianceTag,
        jobName: jobAllianceName,
        ashedAllianceId,
        stale: isVideoJobAllianceStale({
          jobHqAllianceId: allianceIdForJob,
          sessionCurrentAllianceId: session.currentAllianceId,
          hasParseSession: Boolean(job.parseSessionId),
        }),
      },
      parseSession,
      dedupeReport: parseSession?.dedupeReport ?? null,
      detectedBankContext,
      rows,
      members,
      scoreboardMemberOffers,
      expectedRowCount,
      surveyRowCountEstimate,
      shadowPassInFlight,
      vsEvidence,
      weekOpponent,
      devShadowUx:
        scoreTargetId === "vs-performance"
          ? {
              forceInadequate: isVideoDevShadowWithholdUxEnabled(),
              withholdEscapeMs: resolveShadowWithholdEscapeMs(),
            }
          : null,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load job" },
      { status: 500 },
    );
  }
}
