import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { allianceScopedMetadata } from "@/lib/metadata/generate-page-metadata.server";
import { getTranslations } from "next-intl/server";

import { VideoUploadForm } from "@/components/VideoUploadForm";
import { verifyBase44Connection } from "@/lib/base44/server";
import { getDb, schema } from "@/lib/db";
import { getAshedConnection, requirePageSession } from "@/lib/session";
import { sessionCanProcessVideo } from "@/lib/video/processor-slots.server";
import type { VideoJobRow } from "@/lib/types/video";
import {
  jobMatchesScoreTarget,
  parseVideoUploadBankIdParam,
  parseVideoUploadBoardKeyParam,
  parseVideoUploadRecordedDateParam,
  parseVideoUploadReturnToParam,
  parseVideoUploadScoreTargetParam,
} from "@/lib/video/score-target-nav";
import { resolveSurveyPlayerNameFromSources } from "@/lib/video/survey-player-name";
import {
  deriveRejectedAt,
  RECENT_UPLOAD_REVIEW_PREVIEW_LIMIT,
  recentUploadSummaryFromAggregates,
  shouldShowRecentUploadJob,
  type RecentUploadSummary,
} from "@/lib/video/recent-upload-jobs.shared";
import { isSurveyComplete, surveyRowToPayload } from "@/lib/video/survey";
import { videoJobsOwnedByViewerInAllianceWhere } from "@/lib/video/video-job-ownership.server";
import { OFFICER_CHAT_VIDEO_TARGET } from "@/lib/video/chat-video.shared";
import { getScoreTarget } from "@/lib/video/score-targets";
import {
  EVENT_TARGETS,
  type EventTarget,
} from "@/lib/hq-events/event-types.shared";

function asEventTarget(value: string | null | undefined): EventTarget | null {
  return value && (EVENT_TARGETS as readonly string[]).includes(value)
    ? (value as EventTarget)
    : null;
}

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("nav");
  return await allianceScopedMetadata(t("videoUpload"));
}
type Props = {
  searchParams: Promise<{
    scoreTarget?: string;
    bankId?: string;
    boardKey?: string;
    recordedDate?: string;
    returnTo?: string;
    eventId?: string;
  }>;
};

async function resolveSurveyMemberName(
  sessionId: string,
  hqUserId: string | null,
): Promise<string | null> {
  const db = getDb();
  let displayName: string | null = null;

  if (hqUserId) {
    const [user] = await db
      .select({ displayName: schema.hqUsers.displayName })
      .from(schema.hqUsers)
      .where(eq(schema.hqUsers.id, hqUserId))
      .limit(1);
    displayName = user?.displayName ?? null;
  }

  const connection = await getAshedConnection(sessionId);
  if (!connection) {
    return resolveSurveyPlayerNameFromSources(null, displayName);
  }

  try {
    const me = await verifyBase44Connection(connection);
    return resolveSurveyPlayerNameFromSources(me.full_name, displayName);
  } catch {
    return resolveSurveyPlayerNameFromSources(null, displayName);
  }
}

export default async function VideoUploadPage({ searchParams }: Props) {
  const {
    scoreTarget: scoreTargetParam,
    bankId: bankIdParam,
    boardKey: boardKeyParam,
    recordedDate: recordedDateParam,
    returnTo: returnToParam,
    eventId: eventIdParam,
  } = await searchParams;
  const contextScoreTarget = parseVideoUploadScoreTargetParam(scoreTargetParam);
  const contextBankId = parseVideoUploadBankIdParam(bankIdParam);
  const contextBoardKey = parseVideoUploadBoardKeyParam(
    boardKeyParam,
    contextScoreTarget,
  );
  const contextRecordedDate = parseVideoUploadRecordedDateParam(recordedDateParam);
  const contextReturnTo = parseVideoUploadReturnToParam(returnToParam);
  const contextEventIdParam =
    typeof eventIdParam === "string" && eventIdParam.trim()
      ? eventIdParam.trim()
      : null;
  const session = await requirePageSession();
  const db = getDb();
  const sessionAllianceId = session.currentAllianceId ?? session.allianceId;
  const contextEvent = contextEventIdParam
    ? (
        await db
          .select({
            id: schema.hqEvents.id,
            eventFamily: schema.hqEvents.eventFamily,
            scoreTarget: schema.hqEvents.scoreTarget,
            seriesId: schema.hqEvents.seriesId,
          })
          .from(schema.hqEvents)
          .where(
            and(
              eq(schema.hqEvents.id, contextEventIdParam),
              eq(schema.hqEvents.allianceId, sessionAllianceId ?? ""),
            ),
          )
          .limit(1)
      )[0]
    : undefined;
  const contextEventSelection =
    contextEvent &&
    (asEventTarget(contextEvent.eventFamily) ??
      asEventTarget(contextEvent.scoreTarget))
      ? {
          eventId: contextEvent.id,
          target:
            asEventTarget(contextEvent.eventFamily) ??
            asEventTarget(contextEvent.scoreTarget)!,
          seriesId: contextEvent.seriesId ?? null,
        }
      : null;
  const historyWhere = and(
    videoJobsOwnedByViewerInAllianceWhere(
      session.id,
      session.hqUserId,
      session.currentAllianceId,
    ),
    ne(schema.videoJobs.status, "pending_upload"),
    or(
      eq(schema.videoJobs.passRole, "primary"),
      isNull(schema.videoJobs.passRole),
    ),
    contextScoreTarget
      ? or(
          eq(schema.videoJobs.scoreTarget, contextScoreTarget),
          and(
            isNull(schema.videoJobs.scoreTarget),
            eq(schema.videoJobs.category, contextScoreTarget),
          ),
        )
      : undefined,
  );
  const lastUsedWhere = and(
    videoJobsOwnedByViewerInAllianceWhere(
      session.id,
      session.hqUserId,
      session.currentAllianceId,
    ),
    ne(schema.videoJobs.status, "pending_upload"),
    or(
      eq(schema.videoJobs.passRole, "primary"),
      isNull(schema.videoJobs.passRole),
    ),
    or(
      isNull(schema.videoJobs.scoreTarget),
      ne(schema.videoJobs.scoreTarget, OFFICER_CHAT_VIDEO_TARGET),
    ),
  );
  const [aggregateRows, pendingRows, reviewRows, lastUsedRows, memberName, canProcess, ashedConnection] = await Promise.all([
    db
      .select({
        status: schema.videoJobs.status,
        count: sql<number>`count(*)::int`,
        lastUpdatedAt: sql<Date | string | null>`max(${schema.videoJobs.updatedAt})`,
        unapprovedCount: sql<number>`count(*) filter (where ${schema.videoJobs.approvedAt} is null)::int`,
      })
      .from(schema.videoJobs)
      .where(historyWhere)
      .groupBy(schema.videoJobs.status),
    db
      .select()
      .from(schema.videoJobs)
      .where(and(historyWhere, eq(schema.videoJobs.status, "pending_approval")))
      .orderBy(desc(schema.videoJobs.createdAt)),
    db
      .select()
      .from(schema.videoJobs)
      .where(and(historyWhere, eq(schema.videoJobs.status, "review")))
      .orderBy(desc(schema.videoJobs.createdAt))
      .limit(RECENT_UPLOAD_REVIEW_PREVIEW_LIMIT),
    db
      .select({
        scoreTarget: schema.videoJobs.scoreTarget,
        category: schema.videoJobs.category,
      })
      .from(schema.videoJobs)
      .where(lastUsedWhere)
      .orderBy(desc(schema.videoJobs.createdAt))
      .limit(1),
    resolveSurveyMemberName(session.id, session.hqUserId),
    sessionCanProcessVideo(session.id),
    getAshedConnection(session.id),
  ]);

  const lastUsedId =
    lastUsedRows[0]?.scoreTarget ?? lastUsedRows[0]?.category ?? null;
  const lastScoreTarget =
    lastUsedId && getScoreTarget(lastUsedId)?.enabled ? lastUsedId : null;
  const rows = [...pendingRows, ...reviewRows];
  const uploadSummary: RecentUploadSummary = recentUploadSummaryFromAggregates(
    aggregateRows.map((row) => ({
      status: row.status,
      count: Number(row.count),
      lastUpdatedAt:
        row.lastUpdatedAt == null
          ? null
          : new Date(row.lastUpdatedAt).toISOString(),
      unapprovedCount: Number(row.unapprovedCount),
    })),
  );
  const jobIds = rows.map((job) => job.id);
  const surveyRows =
    jobIds.length > 0
      ? await db
          .select({
            jobId: schema.videoJobSurveys.jobId,
            rowCountEstimate: schema.videoJobSurveys.rowCountEstimate,
            scrollStyle: schema.videoJobSurveys.scrollStyle,
            aboveAverageScroll: schema.videoJobSurveys.aboveAverageScroll,
            schoolingTuitionAnswer: schema.videoJobSurveys.schoolingTuitionAnswer,
          })
          .from(schema.videoJobSurveys)
          .where(inArray(schema.videoJobSurveys.jobId, jobIds))
      : [];
  const surveyByJobId = new Map(surveyRows.map((row) => [row.jobId, row]));

  const filteredRows = (
    contextScoreTarget
      ? rows.filter((job) =>
          jobMatchesScoreTarget(
            {
              scoreTarget: job.scoreTarget,
              category: job.category,
            },
            contextScoreTarget,
          ),
        )
      : rows
  ).filter((job) =>
    shouldShowRecentUploadJob({
      status: job.status,
      approvedAt: job.approvedAt?.toISOString() ?? null,
    }),
  );

  const initialJobs: VideoJobRow[] = filteredRows.map((job) => {
    const surveyRow = surveyByJobId.get(job.id);
    const surveyPayload = surveyRow ? surveyRowToPayload(surveyRow) : null;
    const rejectedAt = deriveRejectedAt({
      status: job.status,
      approvedAt: job.approvedAt?.toISOString() ?? null,
      updatedAt: job.updatedAt.toISOString(),
    });
    return {
      id: job.id,
      status: job.status,
      fileName: job.fileName,
      fileSizeBytes: job.fileSizeBytes,
      category: job.category,
      scoreTarget: job.scoreTarget,
      frameCount: job.frameCount,
      uploadedFrameCount: job.uploadedFrameCount,
      parseSessionId: job.parseSessionId,
      errorMessage: job.errorMessage,
      createdAt: job.createdAt.toISOString(),
      approvedAt: job.approvedAt?.toISOString() ?? null,
      rejectedAt,
      surveyComplete: isSurveyComplete(surveyPayload),
    };
  });

  let allianceTag: string | null = session.allianceTag;
  let allianceName: string | null = null;
  const hqAllianceId = session.currentAllianceId ?? session.allianceId;
  if (hqAllianceId) {
    const [allianceRow] = await db
      .select({
        tag: schema.alliances.tag,
        name: schema.alliances.name,
      })
      .from(schema.alliances)
      .where(eq(schema.alliances.id, hqAllianceId))
      .limit(1);
    if (allianceRow?.tag) {
      allianceTag = allianceRow.tag.trim();
    }
    allianceName = allianceRow?.name ?? null;
  }

  return (
    <VideoUploadForm
      initialJobs={initialJobs}
      uploadSummary={uploadSummary}
      memberName={memberName}
      contextScoreTarget={contextScoreTarget}
      lastScoreTarget={lastScoreTarget}
      contextBankId={contextBankId}
      contextBoardKey={contextBoardKey}
      contextRecordedDate={contextRecordedDate}
      contextEvent={contextEventSelection}
      contextReturnTo={contextReturnTo}
      allianceTag={allianceTag}
      allianceName={allianceName}
      canProcess={canProcess}
      ashedConnected={Boolean(ashedConnection)}
      connectUrl={`/connect?next=${encodeURIComponent("/tools/video-upload")}`}
    />
  );
}
