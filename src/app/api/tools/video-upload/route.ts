import { NextResponse } from "next/server";
import { and, desc, eq, isNull, ne, or } from "drizzle-orm";
import { nanoid } from "nanoid";

import { getDb, schema } from "@/lib/db";
import { requireSessionPermission } from "@/lib/rbac/require-permission";
import { VIDEO_ENQUEUE_PERMISSION } from "@/lib/rbac/constants";
import { deleteObject, putObject, videoStorageKey, r2Configured } from "@/lib/storage";
import { requireApiSession } from "@/lib/session";
import { getScoreTarget, ENABLED_SCORE_TARGETS } from "@/lib/video/score-targets";
import {
  getMaxVideoUploadBytes,
  getMaxVideoUploadMb,
  isLegacyDirectPostOverLimit,
  LEGACY_DIRECT_POST_MAX_BYTES,
  MULTIPART_PART_BYTES,
  MULTIPART_UPLOAD_THRESHOLD_BYTES,
} from "@/lib/video/upload-limit";
import { finalizeVideoUploadEnqueue } from "@/lib/video/finalize-video-upload";
import { resolveDepositSlipUploadBankId } from "@/lib/banks/resolve-deposit-slip-upload-bank-id.server";
import { videoJobsOwnedByViewerInAllianceWhere } from "@/lib/video/video-job-ownership.server";
import { videoContentTypeFromFileName } from "@/lib/video/resolve-job-video-storage";
import { vsVideoContextSchema } from "@/lib/vs-performance/video-evidence.shared";
import {
  EVENT_IMAGE_MAX_BYTES,
  looksLikeImageUpload,
  normalizeEventImage,
  ImageMediaError,
} from "@/lib/video/image-media.server";
import {
  EventUploadContextError,
  resolveEventUploadContext,
} from "@/lib/video/event-upload-context.server";
import { isWarzoneEvidenceTarget } from "@/lib/video/warzone-evidence.shared";
import { resolveSessionAllianceId } from "@/lib/alliance/session-memberships";
import { isOfficerChatVideoTarget } from "@/lib/video/chat-video.shared";
import {
  activateChatVideoUpload,
  assertChatVideoTempFile,
  chatAssetMatches,
  chatUploadErrorResponse,
  createChatVideoUploadJob,
  discardChatVideoUploadSetup,
  resolveChatVideoUpload,
} from "@/lib/video/chat-upload.server";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export async function POST(request: Request) {
  try {
    const sessionOrError = await requireApiSession();

    if (sessionOrError instanceof NextResponse) return sessionOrError;

    const session = sessionOrError;

    const url = new URL(request.url);
    if (isOfficerChatVideoTarget(url.searchParams.get("scoreTarget"))) {
      return directChatVideoUpload(request, session);
    }

    const denied = await requireSessionPermission(
      session.id,
      VIDEO_ENQUEUE_PERMISSION,
    );
    if (denied) return denied;

    if (r2Configured()) {
      return NextResponse.json(
        {
          error:
            "Use the direct upload flow (init → R2 → complete). Legacy POST is only for local dev without R2.",
        },
        { status: 400 },
      );
    }

    const formData = await request.formData();
    const file = formData.get("video");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "No video file provided." },
        { status: 400 },
      );
    }

    const scoreTarget = String(
      formData.get("scoreTarget") ?? formData.get("category") ?? "desert-storm",
    );

    if (isOfficerChatVideoTarget(scoreTarget)) {
      return NextResponse.json(
        { error: "Chat video uploads use the chat upload marker." },
        { status: 400 },
      );
    }

    const boardKey = formData.get("boardKey");
    const hqEventId = formData.get("hqEventId");
    const bankIdRaw = formData.get("bankId");
    const vsContextRaw = formData.get("vsContext");
    const mediaKindRaw = formData.get("mediaKind");
    const eventContextRaw = formData.get("eventContext");
    const target = getScoreTarget(scoreTarget);
    if (!target?.enabled) {
      return NextResponse.json(
        { error: "Score target is not available yet." },
        { status: 400 },
      );
    }

    const mediaKind = mediaKindRaw === "image" ? "image" : "video";
    if (
      mediaKindRaw != null &&
      mediaKindRaw !== "video" &&
      mediaKindRaw !== "image"
    ) {
      return NextResponse.json(
        { error: "invalid", code: "invalid_media_kind" },
        { status: 400 },
      );
    }
    if (mediaKind === "image" && !isWarzoneEvidenceTarget(scoreTarget)) {
      return NextResponse.json(
        { error: "invalid", code: "image_not_supported" },
        { status: 400 },
      );
    }

    let eventContext: unknown = null;
    if (eventContextRaw != null) {
      try {
        eventContext = JSON.parse(String(eventContextRaw));
      } catch {
        return NextResponse.json(
          { error: "invalid", code: "invalid_event_context" },
          { status: 400 },
        );
      }
    }
    const resolvedEventContext = await resolveEventUploadContext({
      allianceId: resolveSessionAllianceId(session),
      scoreTarget,
      eventContext,
    }).catch((error: unknown) => {
      if (error instanceof EventUploadContextError) return error;
      throw error;
    });
    if (resolvedEventContext instanceof EventUploadContextError) {
      const code = resolvedEventContext.code;
      return NextResponse.json(
        { error: code, code },
        {
          status: code === "event_not_found" || code === "board_not_found" ? 404 : 400,
        },
      );
    }

    let vsContext;
    if (vsContextRaw != null) {
      if (scoreTarget !== "vs-performance") {
        return NextResponse.json(
          { error: "invalid", code: "invalid" },
          { status: 400 },
        );
      }
      let parsed;
      try {
        parsed = vsVideoContextSchema.safeParse(JSON.parse(String(vsContextRaw)));
      } catch {
        return NextResponse.json(
          { error: "invalid", code: "invalid" },
          { status: 400 },
        );
      }
      if (!parsed.success) {
        return NextResponse.json(
          { error: "invalid", code: "invalid" },
          { status: 400 },
        );
      }
      vsContext = parsed.data;
    }
    if (formData.get("deferVsDay") === "1" && scoreTarget !== "vs-performance") {
      return NextResponse.json(
        { error: "invalid", code: "invalid" },
        { status: 400 },
      );
    }

    if (isLegacyDirectPostOverLimit(file.size)) {
      return NextResponse.json(
        {
          error: `Video must be under ${Math.round(LEGACY_DIRECT_POST_MAX_BYTES / (1024 * 1024))} MB for direct upload through the app server. Configure R2 for larger files.`,
        },
        { status: 400 },
      );
    }

    if (mediaKind === "image") {
      if (!looksLikeImageUpload(file.name, file.type || null)) {
        return NextResponse.json(
          { error: "invalid", code: "unsupported_image_format" },
          { status: 400 },
        );
      }
      if (file.size > EVENT_IMAGE_MAX_BYTES) {
        return NextResponse.json(
          { error: "invalid", code: "image_too_large" },
          { status: 400 },
        );
      }
    } else if (file.size > getMaxVideoUploadBytes()) {
      return NextResponse.json(
        {
          error: `Video must be under ${getMaxVideoUploadMb()} MB.`,
        },
        { status: 400 },
      );
    }

    const groupId = nanoid(16);
    const jobId = nanoid(16);
    const storageKey = videoStorageKey(jobId, file.name);
    const buffer = Buffer.from(await file.arrayBuffer());
    if (mediaKind === "image") {
      try {
        await normalizeEventImage(buffer);
      } catch (error) {
        const code =
          error instanceof ImageMediaError ? error.code : "invalid_image";
        return NextResponse.json(
          { error: "invalid", code },
          { status: 400 },
        );
      }
    }
    await putObject(storageKey, buffer);

    const bankId = await resolveDepositSlipUploadBankId(
      session.currentAllianceId,
      scoreTarget,
      bankIdRaw ? String(bankIdRaw) : null,
    );

    await finalizeVideoUploadEnqueue({
      sessionId: session.id,
      jobId,
      groupId,
      storageKey,
      fileName: file.name,
      fileSizeBytes: file.size,
      scoreTarget,
      boardKey: boardKey ? String(boardKey) : null,
      hqEventId: hqEventId ? String(hqEventId) : null,
      allianceId: session.currentAllianceId,
      enqueuedByHqUserId: session.hqUserId,
      bankId,
      vsContext,
      deferVsDay: formData.get("deferVsDay") === "1",
      mediaKind,
      eventContext: resolvedEventContext,
    });

    return NextResponse.json({
      ok: true,
      jobId,
      status: "pending_approval",
      message:
        "Video uploaded. Waiting for a video processor to review and run it.",
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Upload failed",
      },
      { status: 500 },
    );
  }
}

async function directChatVideoUpload(
  request: Request,
  session: { id: string; hqUserId: string | null; currentAllianceId: string | null },
): Promise<NextResponse> {
  const url = new URL(request.url);
  const resolved = await resolveChatVideoUpload(
    session,
    url.searchParams.get("knowledgeImportId"),
  );
  if ("response" in resolved) return resolved.response;
  const { actor, record, asset } = resolved.context;

  if (r2Configured()) {
    return NextResponse.json(
      { error: "Use the direct upload flow (init → R2 → complete)." },
      { status: 400 },
    );
  }

  const formData = await request.formData();
  const file = formData.get("video");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "No video file provided." },
      { status: 400 },
    );
  }
  const bodyTarget = String(formData.get("scoreTarget") ?? formData.get("category") ?? "");
  const bodyImportId = formData.get("knowledgeImportId");
  if (
    !isOfficerChatVideoTarget(bodyTarget) ||
    bodyImportId !== record.id
  ) {
    return NextResponse.json(
      { error: "Upload does not match the declared chat video." },
      { status: 400 },
    );
  }
  if (isLegacyDirectPostOverLimit(file.size)) {
    return NextResponse.json(
      { error: `Video must be under ${Math.round(LEGACY_DIRECT_POST_MAX_BYTES / (1024 * 1024))} MB for direct upload through the app server. Configure R2 for larger files.` },
      { status: 400 },
    );
  }
  if (file.size > getMaxVideoUploadBytes()) {
    return NextResponse.json(
      { error: `Video must be under ${getMaxVideoUploadMb()} MB.` },
      { status: 400 },
    );
  }

  const contentType = file.type || videoContentTypeFromFileName(file.name);
  if (!chatAssetMatches(asset, { name: file.name, size: file.size, contentType })) {
    return NextResponse.json(
      { error: "Upload does not match the declared chat video." },
      { status: 400 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const tmpPath = path.join(
    os.tmpdir(),
    `hq-chat-upload-${record.id}${path.extname(file.name || ".mp4")}`,
  );
  try {
    await fs.writeFile(tmpPath, buffer, { mode: 0o600 });
    await assertChatVideoTempFile(tmpPath, asset.contentType);
  } catch (error) {
    await getDb()
      .update(schema.knowledgeHistoryImports)
      .set({ state: "failed", updatedAt: new Date() })
      .where(
        and(
          eq(schema.knowledgeHistoryImports.id, record.id),
          eq(schema.knowledgeHistoryImports.state, "uploading"),
        ),
      );
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid chat video." },
      { status: 400 },
    );
  } finally {
    await fs.unlink(tmpPath).catch(() => undefined);
  }

  let putDone = false;
  let created: { jobId: string; groupId: string } | null = null;
  try {
    await putObject(asset.stagingKey, buffer);
    putDone = true;
    created = await createChatVideoUploadJob(actor, {
      importId: record.id,
      storageKey: asset.stagingKey,
      fileName: file.name,
      fileSizeBytes: file.size,
      status: "pending_upload",
    });
    await activateChatVideoUpload({
      sessionId: session.id,
      hqUserId: session.hqUserId,
      jobId: created.jobId,
      groupId: created.groupId,
      importId: record.id,
      allianceId: actor.allianceId,
      assetId: asset.id,
      storageKey: asset.stagingKey,
      fileName: file.name,
      actualSizeBytes: file.size,
    });
  } catch (error) {
    if (created) {
      await discardChatVideoUploadSetup({
        jobId: created.jobId,
        groupId: created.groupId,
        importId: record.id,
        assetId: asset.id,
        storageKey: asset.stagingKey,
        uploadId: null,
        allianceId: actor.allianceId,
      }).catch(() => undefined);
    }
    if (putDone) await deleteObject(asset.stagingKey).catch(() => undefined);
    return chatUploadErrorResponse(error);
  }

  const { jobId } = created;

  return NextResponse.json({
    ok: true,
    jobId,
    status: "queued",
    message: "Video uploaded. Waiting for a video processor to review and run it.",
  });
}

export async function GET() {
  try {
    const sessionOrError = await requireApiSession();

    if (sessionOrError instanceof NextResponse) return sessionOrError;

    const session = sessionOrError;
    const denied = await requireSessionPermission(
      session.id,
      VIDEO_ENQUEUE_PERMISSION,
    );
    if (denied) return denied;

    const db = getDb();
    const jobs = await db
      .select()
      .from(schema.videoJobs)
      .where(
        and(
          videoJobsOwnedByViewerInAllianceWhere(
            session.id,
            session.hqUserId,
            session.currentAllianceId,
          ),
          ne(schema.videoJobs.scoreTarget, "officer-chat-video"),
          ne(schema.videoJobs.status, "discarded"),
          ne(schema.videoJobs.status, "pending_upload"),
          or(
            eq(schema.videoJobs.passRole, "primary"),
            isNull(schema.videoJobs.passRole),
          ),
        ),
      )
      .orderBy(desc(schema.videoJobs.createdAt));

    return NextResponse.json({
      jobs: jobs.map((job) => ({
        id: job.id,
        status: job.status,
        fileName: job.fileName,
        fileSizeBytes: job.fileSizeBytes,
        scoreTarget: job.scoreTarget ?? job.category,
        frameCount: job.frameCount,
        uploadedFrameCount: job.uploadedFrameCount,
        parseSessionId: job.parseSessionId,
        errorMessage: job.errorMessage,
        recordedDate: job.recordedDate,
        createdAt: job.createdAt.toISOString(),
      })),
      scoreTargets: ENABLED_SCORE_TARGETS.map((t) => ({
        id: t.id,
        labelKey: t.labelKey,
        group: t.group,
        leaderboardModel: t.leaderboardModel,
        boardTypes: t.boardTypes,
        usesHqEvents: t.seriesEntity === "EventSeries",
        inHouseOcrAccuracy: t.inHouseOcrAccuracy,
      })),
      upload: {
        mode: r2Configured() ? "r2" : "direct",
        maxUploadBytes: getMaxVideoUploadBytes(),
        multipartThresholdBytes: MULTIPART_UPLOAD_THRESHOLD_BYTES,
        multipartPartBytes: MULTIPART_PART_BYTES,
        legacyDirectPostMaxBytes: LEGACY_DIRECT_POST_MAX_BYTES,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to list jobs",
      },
      { status: 500 },
    );
  }
}
