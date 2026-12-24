"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useShellNavigation } from "@/components/ashed-shell/useShellNavigation";
import { Link, useRouter } from "@/i18n/navigation";
import {
  FormattedDateTime,
  useFormatAccountDateTime,
} from "@/components/timezone/TimezoneProvider";
import { RosterAllianceBanner } from "@/components/video/RosterAllianceBanner";
import { OcrAccuracyBadge } from "@/components/video/OcrAccuracyBadge";
import { AppSelect } from "@/components/ui/AppSelect";
import { useMergedVideoJobs } from "@/components/video/VideoJobEventsProvider";
import { VideoSurveyDialog } from "@/components/video/VideoSurveyDialog";
import { VideoProcessAfterUploadPanel } from "@/components/video/VideoProcessAfterUploadPanel";
import { VideoAwaitingApprovalDialog } from "@/components/video/VideoAwaitingApprovalDialog";
import { VideoHygieneCoachBanner } from "@/components/video/VideoHygieneCoachBanner";
import { VsVideoScreenshotInput } from "@/components/video/VsVideoScreenshotInput";
import { VsWeekBatchUpload } from "@/components/video/VsWeekBatchUpload";
import { JobScoreTargetControl } from "@/components/video/JobScoreTargetControl";
import {
  DayCoverageNotice,
  useDayCoverage,
} from "@/components/video/DayCoverageNotice";
import { dayCoverageHasNotice } from "@/lib/video/day-coverage.shared";
import {
  clearPreferredDepositSlipBankId,
  readPreferredDepositSlipBankId,
  writePreferredDepositSlipBankId,
} from "@/lib/banks/deposit-slip-upload-context.shared";
import type { VideoJobRow } from "@/lib/types/video";
import {
  uploadVideoFile,
  type UploadConfig,
} from "@/lib/video/client-upload";
import {
  displayOcrAccuracy,
  isVideoOcrAccuracy,
  type VideoOcrAccuracy,
} from "@/lib/video/ocr-accuracy";
import {
  hasSurveyAnswers,
  type SurveyPayload,
} from "@/lib/video/survey";
import {
  attachSurveyJob,
  emptyPendingSurveySave,
  queueSurveyPayload,
  type PendingSurveySave,
} from "@/lib/video/survey-during-upload.shared";
import {
  isLegacyDirectPostOverLimit,
  isVideoUploadOverLimit,
} from "@/lib/video/upload-limit";
import { buildConnectHref } from "@/lib/connect/connect-return-path.shared";
import { jobMatchesScoreTarget } from "@/lib/video/score-target-nav";
import {
  getVsVideoEvidence,
  uploadVsVideoScreenshot,
  VsVideoClientError,
} from "@/lib/video/client-vs-evidence";
import {
  coerceVsPerformanceRecordedDate,
  defaultVsPerformanceRecordedDate,
  isValidVsPerformanceRecordedDate,
  listRecentVsPerformanceDates,
  type VsScorePeriod,
} from "@/lib/video/vs-recorded-date.shared";
import {
  emptyRecentUploadSummary,
  partitionRecentUploadJobs,
  RECENT_UPLOAD_REVIEW_PREVIEW_LIMIT,
  type RecentUploadSummary,
} from "@/lib/video/recent-upload-jobs.shared";
import { videoJobsListHref } from "@/lib/video/admin-video-jobs-query.shared";
import {
  isAllianceKillsVideoTarget,
  isBankDepositSlipHistoryTarget,
  isMemberRosterVideoTarget,
  isNativeOnlyVideoTarget,
} from "@/lib/video/score-targets";
import {
  isWarzoneEvidenceTarget,
  WARZONE_EVIDENCE_AUTO_TARGET,
  WARZONE_LEADERBOARD_TARGET,
  WARZONE_POLL_TARGET,
  type EventUploadContext,
  type WarzoneEvidenceTargetId,
} from "@/lib/video/warzone-evidence.shared";
import {
  EMPTY_EVENT_SOURCE_SELECTION,
  EventSourcePicker,
  type EventSourceSelection,
} from "@/components/events/EventSourcePicker";
import type { EventBoardDto } from "@/lib/hq-events/workspace.shared";

function formatBytes(bytes: number | null): string {
  if (!bytes) return "—";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fileExceedsUploadLimit(
  sizeBytes: number,
  uploadConfig: UploadConfig | null,
): boolean {
  if (isVideoUploadOverLimit(sizeBytes)) {
    return true;
  }
  if (uploadConfig?.mode === "direct") {
    return isLegacyDirectPostOverLimit(sizeBytes);
  }
  return false;
}

type ScoreTargetOption = {
  id: string;
  labelKey: string;
  group: string;
  leaderboardModel?: string;
  boardTypes?: string[];
  usesHqEvents?: boolean;
  inHouseOcrAccuracy?: VideoOcrAccuracy;
};

function scoreTargetOcrAccuracy(
  target: ScoreTargetOption,
  ashedCredentialsActive: boolean,
): VideoOcrAccuracy {
  const inHouse = isVideoOcrAccuracy(target.inHouseOcrAccuracy)
    ? target.inHouseOcrAccuracy
    : "none";
  return displayOcrAccuracy({
    inHouseOcrAccuracy: inHouse,
    ashedCredentialsActive,
    ashedSupported: !isNativeOnlyVideoTarget(target.id),
  });
}

const GROUP_ORDER = ["events", "recurring", "hq-native"] as const;
const OCR_ACCURACY_CAPTION_ID = "video-ocr-accuracy-caption";

type ActiveSurvey = {
  jobId: string | null;
  file: File | null;
  initialSurvey: SurveyPayload | null;
  navigateOnClose: boolean;
};

type Props = {
  initialJobs: VideoJobRow[];
  uploadSummary?: RecentUploadSummary;
  memberName?: string | null;
  /** When set (from event page link), pre-selects target and filters recent uploads. */
  contextScoreTarget?: string | null;
  /** Most recent upload's leaderboard, used when no deep link selects one. */
  lastScoreTarget?: string | null;
  /** Preferred bank for Deposit Slip History deep-links from bank management. */
  contextBankId?: string | null;
  /** Preferred seasonal board (e.g. kills) from deep-links. */
  contextBoardKey?: string | null;
  /** Pre-filled VS / event recorded date from deep-links (YYYY-MM-DD). */
  contextRecordedDate?: string | null;
  /** HQ event binding from the event workspace's uploadEvidence link. */
  contextEvent?: {
    eventId: string;
    target: string;
    seriesId: string | null;
  } | null;
  /** After save, resume this same-origin path (e.g. trains hub). */
  contextReturnTo?: string | null;
  allianceTag?: string | null;
  allianceName?: string | null;
  /** When true, show inline process prompt after upload instead of a dead-end waiting message. */
  canProcess?: boolean;
  /**
   * Trains score gate: file + optional screenshot only. Survey still opens on
   * upload click. Skips the video-upload query string so this can mount on
   * /trains without reading search params.
   */
  embedded?: boolean;
  ashedConnected?: boolean;
  connectUrl?: string;
};

function statusLabel(
  t: ReturnType<typeof useTranslations<"video">>,
  status: string,
): string {
  const known = [
    "queued",
    "extracting",
    "parsing",
    "review",
    "submitting",
    "complete",
    "failed",
    "pending_approval",
    "discarded",
  ] as const;
  if ((known as readonly string[]).includes(status)) {
    return t(`status.${status as (typeof known)[number]}`);
  }
  return status;
}

function VideoUploadFormFields({
  initialJobs,
  uploadSummary = emptyRecentUploadSummary(),
  memberName = null,
  contextScoreTarget = null,
  lastScoreTarget = null,
  contextBankId = null,
  contextBoardKey = null,
  contextRecordedDate = null,
  contextEvent = null,
  contextReturnTo = null,
  allianceTag = null,
  allianceName = null,
  canProcess = false,
  ashedConnected = false,
  connectUrl = "/connect?next=%2Ftools%2Fvideo-upload",
  embedded = false,
  processJobFromQuery = null,
  awaitingJobFromQuery = null,
  searchParamsString = "",
}: Props & {
  processJobFromQuery?: string | null;
  awaitingJobFromQuery?: string | null;
  searchParamsString?: string;
}) {
  const t = useTranslations("video");
  const tNav = useTranslations("nav");
  const tc = useTranslations("common");
  const tReview = useTranslations("videoReview");
  const tEvidence = useTranslations("vsPerformance.videoEvidence");
  const { push } = useShellNavigation();
  const router = useRouter();

  useEffect(() => {
    if (contextBankId) {
      writePreferredDepositSlipBankId(contextBankId);
      return;
    }
    clearPreferredDepositSlipBankId();
  }, [contextBankId]);

  const [scoreTargets, setScoreTargets] = useState<ScoreTargetOption[]>([
    {
      id: "desert-storm",
      labelKey: "desertStorm",
      group: "events",
      inHouseOcrAccuracy: "mid",
    },
  ]);
  const [file, setFile] = useState<File | null>(null);
  const batchJobIds = useMemo(
    () =>
      new URLSearchParams(searchParamsString)
        .get("batchJobs")
        ?.split(",")
        .map((id) => id.trim())
        .filter(Boolean) ?? [],
    [searchParamsString],
  );
  const [weekBatch, setWeekBatch] = useState(batchJobIds.length > 0);
  const [lastUsedScoreTarget, setLastUsedScoreTarget] = useState<string | null>(
    lastScoreTarget,
  );
  const [scoreTarget, setScoreTarget] = useState(
    contextScoreTarget ??
      (contextEvent
        ? WARZONE_EVIDENCE_AUTO_TARGET
        : (lastScoreTarget ?? "")),
  );
  const [eventSelection, setEventSelection] = useState<EventSourceSelection>(
    () => ({
      ...EMPTY_EVENT_SOURCE_SELECTION,
      target: (contextEvent?.target ?? "") as EventSourceSelection["target"],
      seriesId: contextEvent?.seriesId ?? "",
      eventId: contextEvent?.eventId ?? "",
    }),
  );
  const [eventFiles, setEventFiles] = useState<File[]>([]);
  const [eventBoards, setEventBoards] = useState<{
    eventId: string;
    boards: EventBoardDto[];
  } | null>(null);
  const [eventUploads, setEventUploads] = useState<
    { name: string; status: "uploading" | "queued" | "failed"; error?: string }[]
  >([]);
  const [boardKey, setBoardKey] = useState(contextBoardKey ?? "");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    loaded: number;
    total: number;
  } | null>(null);
  const [uploadConfig, setUploadConfig] = useState<UploadConfig | null>(null);
  const [uploadConfigLoading, setUploadConfigLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [activeSurvey, setActiveSurvey] = useState<ActiveSurvey | null>(null);
  const [pendingSurveyFile, setPendingSurveyFile] = useState<File | null>(null);
  const pendingSurveySaveRef = useRef<PendingSurveySave>(emptyPendingSurveySave());
  const surveySettledRef = useRef(false);
  /** Latest survey POST — process must wait so OCR can read rowCountEstimate. */
  const surveySavePromiseRef = useRef<Promise<void>>(Promise.resolve());
  const processJobQueryId = useMemo(() => {
    if (!canProcess || embedded) return null;
    return processJobFromQuery?.trim() || null;
  }, [canProcess, embedded, processJobFromQuery]);
  const awaitingJobQueryId = useMemo(() => {
    if (canProcess || embedded) return null;
    return awaitingJobFromQuery?.trim() || null;
  }, [canProcess, embedded, awaitingJobFromQuery]);
  const [processPromptJobId, setProcessPromptJobId] = useState<string | null>(
    null,
  );
  const [dismissedProcessJobId, setDismissedProcessJobId] = useState<
    string | null
  >(null);
  const [awaitingPromptJobId, setAwaitingPromptJobId] = useState<string | null>(
    null,
  );
  const [dismissedAwaitingJobId, setDismissedAwaitingJobId] = useState<
    string | null
  >(null);
  const [awaitingDialogFileName, setAwaitingDialogFileName] = useState<
    string | null
  >(null);
  const isVsTarget = scoreTarget === "vs-performance";
  const isEventTarget = isWarzoneEvidenceTarget(scoreTarget);
  const tEvent = useTranslations("eventEvidence");
  const [vsPeriod, setVsPeriod] = useState<VsScorePeriod>("daily");
  const [vsDate, setVsDate] = useState<string>(() =>
    contextRecordedDate &&
    isValidVsPerformanceRecordedDate(contextRecordedDate, "daily")
      ? contextRecordedDate
      : defaultVsPerformanceRecordedDate("daily"),
  );
  const locale = useLocale();
  const formatAccountDateTime = useFormatAccountDateTime();
  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);
  const screenshotTaskRef = useRef<Promise<void> | null>(null);
  const vsDateOptions = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeZone: "UTC",
    });
    return listRecentVsPerformanceDates({
      period: vsPeriod,
      includeDate: vsDate,
    }).map((date) => ({
      value: date,
      label: formatter.format(new Date(`${date}T00:00:00Z`)),
      searchText: date,
    }));
  }, [locale, vsPeriod, vsDate]);
  const activeProcessPromptJobId =
    processPromptJobId ??
    (processJobQueryId && dismissedProcessJobId !== processJobQueryId
      ? processJobQueryId
      : null);
  const activeAwaitingPromptJobId =
    awaitingPromptJobId ??
    (awaitingJobQueryId && dismissedAwaitingJobId !== awaitingJobQueryId
      ? awaitingJobQueryId
      : null);
  const jobs = useMergedVideoJobs(initialJobs);
  const visibleJobs = contextScoreTarget
    ? jobs.filter((job) => jobMatchesScoreTarget(job, contextScoreTarget))
    : jobs;

  function reviewHref(jobId: string): string {
    const params = new URLSearchParams();
    if (isVsTarget) {
      params.set("recordedDate", vsDate);
    } else if (contextRecordedDate) {
      params.set("recordedDate", contextRecordedDate);
    }
    if (contextReturnTo) {
      params.set("returnTo", contextReturnTo);
    }
    const qs = params.toString();
    return qs
      ? `/tools/video-upload/${jobId}/review?${qs}`
      : `/tools/video-upload/${jobId}/review`;
  }

  useEffect(() => {
    void fetch("/api/tools/video-upload")
      .then((r) => r.json())
      .then(
        (data: {
          scoreTargets?: ScoreTargetOption[];
          upload?: UploadConfig;
        }) => {
          if (data.upload) {
            setUploadConfig(data.upload);
          }
          if (!data.scoreTargets?.length) return;
          setScoreTargets(data.scoreTargets);
          if (!contextScoreTarget) {
            if (!lastScoreTarget) return;
            const last = data.scoreTargets.find(
              (row) => row.id === lastScoreTarget,
            );
            if (last?.leaderboardModel === "multi-board") {
              setBoardKey(last.boardTypes?.[0] ?? "");
            }
            return;
          }
          if (
            !data.scoreTargets.some((row) => row.id === contextScoreTarget)
          ) {
            return;
          }
          const target = data.scoreTargets.find(
            (row) => row.id === contextScoreTarget,
          );
          if (target?.leaderboardModel === "multi-board") {
            setBoardKey(
              contextBoardKey && target.boardTypes?.includes(contextBoardKey)
                ? contextBoardKey
                : (target.boardTypes?.[0] ?? ""),
            );
          }
        },
      )
      .catch(() => undefined)
      .finally(() => setUploadConfigLoading(false));
  }, [contextScoreTarget, contextBoardKey, lastScoreTarget]);

  const selectedTarget = scoreTargets.find((t) => t.id === scoreTarget);
  const needsBoardPicker =
    !isEventTarget && selectedTarget?.leaderboardModel === "multi-board";
  const effectiveBoardKey =
    boardKey || selectedTarget?.boardTypes?.[0] || "";

  // Event-evidence mode: resolve the occurrence's boards so a single-board
  // event binds its board without a redundant select.
  useEffect(() => {
    if (!isEventTarget || !eventSelection.eventId) return;
    const eventId = eventSelection.eventId;
    let cancelled = false;
    fetch(`/api/hq-events/${eventId}`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.error ?? "load_failed");
        return body;
      })
      .then((body) => {
        if (!cancelled) {
          setEventBoards({ eventId, boards: body?.boards ?? [] });
        }
      })
      .catch(() => {
        if (!cancelled) setEventBoards({ eventId, boards: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [isEventTarget, eventSelection.eventId]);

  const eventBoardOptions =
    eventBoards && eventBoards.eventId === eventSelection.eventId
      ? eventBoards.boards
      : [];
  const resolvedEventBoardId =
    eventSelection.boardId ||
    (eventBoardOptions.length === 1 ? eventBoardOptions[0].id : "");
  const eventContext: EventUploadContext | null =
    eventSelection.eventId && resolvedEventBoardId
      ? { eventId: eventSelection.eventId, boardId: resolvedEventBoardId }
      : null;

  const uploadBankId = useMemo(() => {
    if (contextBankId) return contextBankId;
    if (isBankDepositSlipHistoryTarget(scoreTarget)) {
      return readPreferredDepositSlipBankId();
    }
    return null;
  }, [contextBankId, scoreTarget]);

  function handleScoreTargetChange(nextId: string) {
    setScoreTarget(nextId);
    if (nextId !== "vs-performance") {
      setScreenshot(null);
      setScreenshotError(null);
    }
    const next = scoreTargets.find((target) => target.id === nextId);
    if (next?.leaderboardModel === "multi-board") {
      setBoardKey(next.boardTypes?.[0] ?? "");
    } else {
      setBoardKey("");
    }
  }

  const maxUploadLabel = useMemo(() => {
    if (!uploadConfig) return null;
    return formatBytes(uploadConfig.maxUploadBytes);
  }, [uploadConfig]);

  const fileTooLarge =
    file !== null && fileExceedsUploadLimit(file.size, uploadConfig);

  function persistProcessJobQuery(jobId: string) {
    if (embedded) return;
    const params = new URLSearchParams(searchParamsString);
    params.delete("awaitingJob");
    params.set("processJob", jobId);
    const qs = params.toString();
    router.replace(qs ? `/tools/video-upload?${qs}` : "/tools/video-upload");
  }

  const persistBatchJobsQuery = useCallback((jobIds: string[]) => {
    if (embedded) return;
    const next = jobIds.join(",");
    const params = new URLSearchParams(searchParamsString);
    const current = params.get("batchJobs") ?? "";
    if (jobIds.length === 0) {
      if (!params.has("batchJobs")) return;
      params.delete("batchJobs");
    } else if (current === next) {
      return;
    } else {
      params.set("batchJobs", next);
      if (!params.get("scoreTarget")) params.set("scoreTarget", "vs-performance");
    }
    const qs = params.toString();
    router.replace(qs ? `/tools/video-upload?${qs}` : "/tools/video-upload");
  }, [embedded, router, searchParamsString]);

  function persistAwaitingJobQuery(jobId: string) {
    if (embedded) return;
    const params = new URLSearchParams(searchParamsString);
    params.delete("processJob");
    params.set("awaitingJob", jobId);
    const qs = params.toString();
    router.replace(qs ? `/tools/video-upload?${qs}` : "/tools/video-upload");
  }

  const MAX_EVENT_FILES = 20;

  function isImageFile(candidate: File): boolean {
    return (
      candidate.type.startsWith("image/") ||
      /\.(png|jpe?g)$/i.test(candidate.name)
    );
  }

  async function handleEventSubmit() {
    if (dayCoverageHasNotice(selectedDayCoverage)) return;
    if (!eventContext) {
      setError(tEvent("chooseEvent"));
      return;
    }
    if (eventFiles.length === 0) {
      setError(t("chooseFileFirst"));
      return;
    }
    if (!uploadConfig) {
      setError(tc("uploadFailed"));
      return;
    }
    for (const candidate of eventFiles) {
      if (
        !isImageFile(candidate) &&
        fileExceedsUploadLimit(candidate.size, uploadConfig)
      ) {
        setError(
          t("fileTooLarge", {
            size: formatBytes(candidate.size),
            maxSize:
              maxUploadLabel ?? formatBytes(uploadConfig.maxUploadBytes),
          }),
        );
        return;
      }
    }

    setUploading(true);
    setError(null);
    setSuccess(null);
    const files = eventFiles;
    setEventFiles([]);
    setEventUploads(
      files.map((candidate) => ({
        name: candidate.name,
        status: "uploading" as const,
      })),
    );

    let firstJobId: string | null = null;
    const queue = files.map((candidate, index) => ({ candidate, index }));
    const worker = async () => {
      let item: (typeof queue)[number] | undefined;
      while ((item = queue.shift())) {
        const { candidate, index } = item;
        try {
          const data = await uploadVideoFile({
            file: candidate,
            scoreTarget,
            mediaKind: isImageFile(candidate) ? "image" : "video",
            eventContext,
            uploadConfig,
          });
          firstJobId ??= data.jobId;
          setEventUploads((rows) =>
            rows.map((row, rowIndex) =>
              rowIndex === index ? { ...row, status: "queued" } : row,
            ),
          );
        } catch (err) {
          setEventUploads((rows) =>
            rows.map((row, rowIndex) =>
              rowIndex === index
                ? {
                    ...row,
                    status: "failed",
                    error:
                      err instanceof Error ? err.message : "upload_failed",
                  }
                : row,
            ),
          );
        }
      }
    };
    // One job per source with bounded concurrent uploads.
    await Promise.all([worker(), worker()]);

    setUploading(false);
    if (firstJobId) {
      setLastUsedScoreTarget(scoreTarget);
      if (canProcess) {
        setProcessPromptJobId(firstJobId);
        persistProcessJobQuery(firstJobId);
      } else {
        setSuccess(t("queuedSuccess"));
        setAwaitingPromptJobId(firstJobId);
        setAwaitingDialogFileName(files[0]?.name ?? null);
        persistAwaitingJobQuery(firstJobId);
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isEventTarget) {
      await handleEventSubmit();
      return;
    }
    if (!scoreTarget) {
      setError(t("chooseScoreTargetFirst"));
      return;
    }
    if (!file) {
      setError(t("chooseFileFirst"));
      return;
    }
    if (dayCoverageHasNotice(selectedDayCoverage)) return;

    if (!uploadConfig) {
      setError(tc("uploadFailed"));
      return;
    }

    if (fileExceedsUploadLimit(file.size, uploadConfig)) {
      setError(
        t("fileTooLarge", {
          size: formatBytes(file.size),
          maxSize: maxUploadLabel ?? formatBytes(uploadConfig.maxUploadBytes),
        }),
      );
      return;
    }

    setUploading(true);
    setUploadProgress({ loaded: 0, total: file.size });
    setError(null);
    setSuccess(null);
    screenshotTaskRef.current = null;
    pendingSurveySaveRef.current = emptyPendingSurveySave();
    surveySettledRef.current = false;
    surveySavePromiseRef.current = Promise.resolve();

    const uploadFile = file;
    const screenshotFile = isVsTarget ? screenshot : null;
    // Processors fill the survey while the file is still sending. Other
    // officers stop at upload until a processor picks the job up.
    if (canProcess) {
      setPendingSurveyFile(uploadFile);
      setActiveSurvey({
        jobId: null,
        file: uploadFile,
        initialSurvey: null,
        navigateOnClose: false,
      });
    }
    setFile(null);
    setScreenshotError(null);

    try {
      const data = await uploadVideoFile({
        file: uploadFile,
        scoreTarget,
        boardKey: effectiveBoardKey || undefined,
        bankId: uploadBankId,
        vsContext: isVsTarget
          ? { recordedDate: vsDate, period: vsPeriod }
          : undefined,
        uploadConfig,
        onProgress: (loaded, total) => {
          setUploadProgress({ loaded, total });
        },
        onJobCreated: (jobId) => {
          const attached = attachSurveyJob(pendingSurveySaveRef.current, jobId);
          pendingSurveySaveRef.current = attached.pending;
          if (attached.flush) {
            trackSurveySave(saveSurvey(jobId, attached.flush));
          }
          setActiveSurvey((current) =>
            current ? { ...current, jobId } : current,
          );
          if (!screenshotFile) return;
          screenshotTaskRef.current = (async () => {
            const evidence = await getVsVideoEvidence(jobId).catch(() => null);
            if (!evidence) {
              throw new VsVideoClientError("attach_failed");
            }
            if (
              evidence.evidence.fileName != null ||
              evidence.evidence.draft != null
            ) {
              throw new VsVideoClientError("stale", 409);
            }
            return uploadVsVideoScreenshot(
              jobId,
              screenshotFile,
              evidence.evidence.version,
            );
          })()
            .then(() => {
              setScreenshot(null);
            })
            .catch((error: unknown) => {
              setScreenshotError(
                error instanceof VsVideoClientError
                  ? error.code
                  : "attach_failed",
              );
            });
        },
      });

      const screenshotTask = screenshotTaskRef.current as Promise<void> | null;
      if (screenshotTask) {
        await screenshotTask.catch(() => undefined);
        screenshotTaskRef.current = null;
      }

      // Survey answers can race ahead of the upload; OCR reads rowCountEstimate
      // at approve time, so wait for any in-flight save before Process now.
      await surveySavePromiseRef.current;

      setLastUsedScoreTarget(scoreTarget);
      if (canProcess) {
        setSuccess(null);
        setProcessPromptJobId(data.jobId);
        persistProcessJobQuery(data.jobId);
      } else {
        setSuccess(data.message ?? t("queuedSuccess"));
        setAwaitingPromptJobId(data.jobId);
        setAwaitingDialogFileName(uploadFile.name);
        persistAwaitingJobQuery(data.jobId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : tc("uploadFailed"));
      setActiveSurvey(null);
      setPendingSurveyFile(null);
      pendingSurveySaveRef.current = emptyPendingSurveySave();
      surveySettledRef.current = false;
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  }

  function trackSurveySave(promise: Promise<void>) {
    const tracked = promise.catch(() => undefined);
    surveySavePromiseRef.current = tracked;
    return tracked;
  }

  async function saveSurvey(jobId: string, payload: SurveyPayload): Promise<void> {
    if (!hasSurveyAnswers(payload)) return;
    const res = await fetch(`/api/tools/video-upload/${jobId}/survey`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rowCountEstimate: payload.rowCountEstimate,
        scrollStyle: payload.scrollStyle,
        schoolingTuitionAnswer: payload.schoolingTuitionAnswer,
        aboveAverageScroll: payload.aboveAverageScroll,
      }),
    });
    if (res.ok) return;
    const data = (await res.json().catch(() => null)) as {
      error?: string;
    } | null;
    if (data?.error) setError(data.error);
  }

  function openSurveyAfterApprove(jobId: string) {
    setProcessPromptJobId(null);
    if (processJobQueryId) {
      setDismissedProcessJobId(processJobQueryId);
    }
    if (surveySettledRef.current) {
      setPendingSurveyFile(null);
      push(reviewHref(jobId));
      return;
    }
    setActiveSurvey({
      jobId,
      file: pendingSurveyFile,
      initialSurvey: null,
      navigateOnClose: true,
    });
    setPendingSurveyFile(null);
  }

  async function handleSurveyClose(result: {
    complete: boolean;
    payload: SurveyPayload | null;
  }) {
    const session = activeSurvey;
    const queued = queueSurveyPayload(
      pendingSurveySaveRef.current,
      result.payload,
    );
    pendingSurveySaveRef.current = queued.pending;
    if (queued.flush) {
      const jobId = queued.pending.jobId ?? session?.jobId;
      if (jobId) {
        await trackSurveySave(saveSurvey(jobId, queued.flush));
      }
    }
    surveySettledRef.current = true;
    setActiveSurvey(null);
    if (session?.navigateOnClose && session.jobId) {
      push(reviewHref(session.jobId));
    }
  }

  const showFileStep = Boolean(scoreTarget);
  const dayCoverageSearch = !showFileStep
    ? null
    : isVsTarget && !weekBatch && vsDate
      ? new URLSearchParams({
          scoreTarget: "vs-performance",
          recordedDate: vsDate,
        }).toString()
      : isEventTarget && eventContext
        ? new URLSearchParams({
            scoreTarget,
            hqEventId: eventContext.eventId,
            boardId: eventContext.boardId,
          }).toString()
        : null;
  const dayCoverageByKey = useDayCoverage(dayCoverageSearch);
  const selectedDayCoverage = isEventTarget
    ? (dayCoverageByKey.event ?? null)
    : vsDate
      ? (dayCoverageByKey[vsDate] ?? null)
      : null;
  const showUploadControls =
    Boolean(isEventTarget ? eventFiles.length > 0 : file) || uploading;
  const { awaitingApproval, other: otherRecentJobs } =
    partitionRecentUploadJobs(visibleJobs);
  const reviewPreview = otherRecentJobs
    .filter((job) => job.status === "review")
    .slice(0, RECENT_UPLOAD_REVIEW_PREVIEW_LIMIT);
  const reviewMoreCount = Math.max(0, uploadSummary.reviewCount - reviewPreview.length);
  function videoJobsStatusHref(status: string): string {
    return videoJobsListHref("/tools/video-jobs", {
      status,
      bucket: "",
      rating: "",
      passKey: "",
    });
  }
  const historyLines = [
    uploadSummary.completedCount > 0
      ? {
          status: "complete",
          href: videoJobsStatusHref("complete"),
          label: uploadSummary.lastCompletedAt
            ? t("completedUploads", {
                count: uploadSummary.completedCount,
                date: formatAccountDateTime(uploadSummary.lastCompletedAt, {
                  dateStyle: "medium",
                }),
              })
            : t("completedUploadsCount", { count: uploadSummary.completedCount }),
        }
      : null,
    uploadSummary.rejectedCount > 0
      ? {
          status: "discarded",
          href: videoJobsStatusHref("discarded"),
          label: t("rejectedUploads", { count: uploadSummary.rejectedCount }),
        }
      : null,
    ...uploadSummary.other.map((row) => ({
      status: row.status,
      href: videoJobsStatusHref(row.status),
      label: t("statusUploadCount", {
        status: statusLabel(t, row.status),
        count: row.count,
      }),
    })),
  ].filter((line): line is { status: string; href: string; label: string } => line != null);
  const hasUploadHistory =
    uploadSummary.reviewCount > 0 || historyLines.length > 0;
  const awaitingJobs = awaitingApproval.filter(
    (job) => job.id !== activeProcessPromptJobId,
  );
  const processConnectUrl = activeProcessPromptJobId
    ? buildConnectHref(
        `/tools/video-upload?processJob=${activeProcessPromptJobId}`,
      )
    : connectUrl;

  function renderRecentJobRow(job: VideoJobRow, awaiting: boolean) {
    return (
      <li
        key={job.id}
        className={`flex flex-col gap-2 rounded-lg border bg-hq-canvas px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4 ${
          awaiting
            ? "border-hq-warning/50"
            : "border-hq-border"
        }`}
      >
        <div className="min-w-0 w-full">
          <p className="break-all font-medium sm:truncate">
            {job.fileName ?? job.id}
          </p>
          <div className="mt-1 max-w-xs">
            <JobScoreTargetControl
              jobId={job.id}
              scoreTarget={job.scoreTarget ?? job.category}
              status={job.status}
            />
          </div>
          <p className="mt-1 text-xs text-hq-fg-muted">
            {formatBytes(job.fileSizeBytes)}
          </p>
          <p className="mt-1 text-xs text-hq-fg-muted">
            {t("uploadedAtLabel")}{" "}
            <FormattedDateTime value={job.createdAt} />
          </p>
          {job.approvedAt ? (
            <p className="text-xs text-hq-fg-muted">
              {t("approvedAtLabel")}{" "}
              <FormattedDateTime value={job.approvedAt} />
            </p>
          ) : job.rejectedAt ? (
            <p className="text-xs text-hq-fg-muted">
              {t("rejectedAtLabel")}{" "}
              <FormattedDateTime value={job.rejectedAt} />
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              job.status === "complete"
                ? "bg-hq-success/15 text-hq-success"
                : job.status === "failed" || job.status === "discarded"
                  ? "bg-hq-danger/15 text-hq-danger"
                  : awaiting
                    ? "bg-hq-warning/15 text-hq-warning"
                    : "bg-hq-selected text-hq-selected-fg"
            }`}
          >
            {statusLabel(t, job.status)}
          </span>
          {job.scoreTarget === "vs-performance" &&
          job.status === "pending_approval" &&
          !job.recordedDate ? (
            <Link
              href={`/tools/video-upload?scoreTarget=vs-performance&batchJobs=${job.id}`}
              className="text-xs text-hq-accent hover:underline"
            >
              {t("batch.chooseDay")}
            </Link>
          ) : null}
          {job.status === "complete" ? (
            <Link
              href={`/tools/video-upload/${job.id}/event`}
              className="text-xs text-hq-accent hover:underline"
            >
              {t("eventLink")}
            </Link>
          ) : null}
        </div>
      </li>
    );
  }

  // The week batch has its own form. A real <form> here would nest it, which
  // the HTML parser rejects and React reports as a hydration error.
  const UploadShell = (weekBatch ? "div" : "form") as "form";

  return (
    <div
      className={
        embedded
          ? "min-w-0 space-y-3"
          : "mx-auto w-full min-w-0 max-w-2xl space-y-6"
      }
      data-testid={embedded ? "trains-inline-score-upload" : undefined}
    >
      {embedded ? null : (
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-hq-fg-muted">{t("subtitle")}</p>
        {!canProcess ? (
          <p className="mt-2 text-xs text-hq-fg-muted">{t("pendingApprovalHint")}</p>
        ) : null}
      </div>
      )}

      {!embedded && awaitingJobs.length > 0 ? (
        <section
          className="min-w-0 rounded-xl border border-hq-warning/40 bg-hq-warning/10 p-4 sm:p-5"
          data-testid="video-awaiting-approval-uploads"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-medium text-hq-warning">
              {t("awaitingApprovalHeading")}
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              {canProcess ? (
                <Link
                  href="/tools/video-upload/queue"
                  className="text-xs text-hq-accent hover:underline"
                >
                  {t("openVideoQueue")}
                </Link>
              ) : null}
              {contextScoreTarget ? (
                <Link
                  href="/tools/video-upload"
                  className="text-xs text-hq-accent hover:underline"
                >
                  {t("viewAllUploads")}
                </Link>
              ) : null}
            </div>
          </div>
          <ul className="mt-3 space-y-2">
            {awaitingJobs.map((job) => renderRecentJobRow(job, true))}
          </ul>
        </section>
      ) : null}

      <UploadShell
        {...(weekBatch
          ? {}
          : { onSubmit: (event: React.FormEvent<HTMLFormElement>) => void handleSubmit(event) })}
        className={
          embedded
            ? "min-w-0"
            : "min-w-0 rounded-xl border border-hq-border bg-hq-surface p-4 sm:p-5"
        }
        aria-busy={uploadConfigLoading}
      >
        {uploadConfigLoading ? (
          <p className="mb-4 text-sm text-hq-fg-muted" role="status">
            {t("preparingUpload")}
          </p>
        ) : null}
        <fieldset
          disabled={uploadConfigLoading}
          className="min-w-0 border-0 p-0"
        >
        {!embedded && isMemberRosterVideoTarget(scoreTarget) && allianceTag ? (
          <div className="mb-4">
            <RosterAllianceBanner tag={allianceTag} name={allianceName} />
          </div>
        ) : null}
        {!embedded ? (
        <label className="block">
          <span className="mb-2 block text-sm text-hq-fg-muted">
            {t("scoreTargetLabel")}
          </span>
          <AppSelect
            value={scoreTarget}
            onChange={handleScoreTargetChange}
            placeholder={t("scoreTargetPlaceholder")}
            aria-label={t("scoreTargetLabel")}
            groups={GROUP_ORDER.map((group) => {
              const groupOptions = scoreTargets.filter((t) => t.group === group);
              if (groupOptions.length === 0) return null;
              return {
                label: tNav(`groups.${group}`),
                options: groupOptions.map((target) => ({
                  value: target.id,
                  searchText: tNav(target.labelKey),
                  label: (
                    <span className="flex w-full min-w-0 items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="min-w-0 truncate">
                          {tNav(target.labelKey)}
                        </span>
                        {target.id === lastUsedScoreTarget ? (
                          <span className="inline-flex shrink-0 items-center rounded-full border border-hq-border bg-hq-surface px-1.5 py-0.5 text-[10px] font-medium leading-none text-hq-fg-muted">
                            {t("scoreTargetLastBadge")}
                          </span>
                        ) : null}
                      </span>
                      <OcrAccuracyBadge
                        level={scoreTargetOcrAccuracy(target, ashedConnected)}
                        describedBy={OCR_ACCURACY_CAPTION_ID}
                      />
                    </span>
                  ),
                })),
              };
            }).filter((group): group is NonNullable<typeof group> => group !== null)}
          />
          <p
            id={OCR_ACCURACY_CAPTION_ID}
            className="mt-2 text-xs text-hq-fg-muted"
          >
            {ashedConnected
              ? t("ocrAccuracy.labelWithAshed")
              : t("ocrAccuracy.label")}
          </p>
        </label>
        ) : null}

        {isEventTarget ? (
          <div className="mt-4 space-y-3">
            <EventSourcePicker
              value={eventSelection}
              onChange={setEventSelection}
              disabled={uploading}
            />
            <label className="block">
              <span className="mb-2 block text-sm text-hq-fg-muted">
                {tEvent("evidenceSource")}
              </span>
              <AppSelect
                value={scoreTarget}
                onChange={(next) =>
                  setScoreTarget(next as WarzoneEvidenceTargetId)
                }
                aria-label={tEvent("evidenceSource")}
                options={[
                  {
                    value: WARZONE_EVIDENCE_AUTO_TARGET,
                    label: tEvent("autoDetect"),
                  },
                  {
                    value: WARZONE_LEADERBOARD_TARGET,
                    label: tEvent("leaderboardEvidence"),
                  },
                  {
                    value: WARZONE_POLL_TARGET,
                    label: tEvent("pollResponses"),
                  },
                ]}
              />
            </label>
          </div>
        ) : null}

        {embedded ? null : (
          <VideoHygieneCoachBanner scoreTarget={scoreTarget || null} />
        )}

        {needsBoardPicker ? (
          <label className="mt-4 block">
            <span className="mb-2 block text-sm text-hq-fg-muted">
              {t("boardLabel")}
            </span>
            <AppSelect
              value={effectiveBoardKey}
              onChange={setBoardKey}
              aria-label={t("boardLabel")}
              options={(selectedTarget?.boardTypes ?? []).map((board) => ({
                value: board,
                label: t(`boardTypes.${board}`),
              }))}
            />
          </label>
        ) : null}

        {showFileStep && isVsTarget && !embedded ? (
          <button
            type="button"
            className="mt-4 rounded-md border border-hq-border px-3 py-1 text-sm text-hq-fg"
            onClick={() => setWeekBatch((current) => !current)}
          >
            {t("batch.mode")}
          </button>
        ) : null}

        {showFileStep && weekBatch && isVsTarget && !embedded ? (
          <VsWeekBatchUpload
            uploadConfig={uploadConfig}
            canProcess={canProcess}
            allianceTag={allianceTag}
            initialJobIds={batchJobIds}
            onPersistedJobIds={persistBatchJobsQuery}
            disabled={uploading}
            onEnqueued={() => setLastUsedScoreTarget("vs-performance")}
          />
        ) : showFileStep && isEventTarget ? (
        <div className="mt-4 block">
          <span className="mb-2 block text-sm text-hq-fg-muted">
            {t("fileLabel")}
          </span>
          <input
            type="file"
            multiple
            accept="video/mp4,video/quicktime,video/webm,video/*,image/png,image/jpeg"
            onChange={(e) =>
              setEventFiles(
                Array.from(e.target.files ?? []).slice(0, MAX_EVENT_FILES),
              )
            }
            className="block w-full max-w-full text-sm text-hq-fg-muted file:mb-2 file:block file:w-full file:rounded-lg file:border-0 file:bg-hq-success file:px-4 file:py-2 file:text-sm file:text-white sm:file:mb-0 sm:file:mr-4 sm:file:inline-block sm:file:w-auto"
          />
          <p className="mt-2 text-xs text-hq-fg-muted">
            {tEvent("uploadHint")}
          </p>
          {eventFiles.length > 0 ? (
            <ul className="mt-2 space-y-1">
              {eventFiles.map((candidate, index) => (
                <li
                  key={`${candidate.name}-${index}`}
                  className="break-all text-sm"
                >
                  {t("selectedFile", {
                    name: candidate.name,
                    size: formatBytes(candidate.size),
                  })}
                </li>
              ))}
            </ul>
          ) : null}
          {eventUploads.length > 0 ? (
            <ul className="mt-2 space-y-1" aria-live="polite">
              {eventUploads.map((row, index) => (
                <li
                  key={`${row.name}-${index}`}
                  className="flex items-center justify-between gap-2 break-all text-sm"
                >
                  <span className="min-w-0 truncate">{row.name}</span>
                  <span
                    className={
                      row.status === "failed"
                        ? "text-xs text-hq-danger"
                        : row.status === "queued"
                          ? "text-xs text-hq-green"
                          : "text-xs text-hq-fg-muted"
                    }
                  >
                    {row.status === "uploading"
                      ? t("uploading")
                      : row.status === "queued"
                        ? statusLabel(t, "queued")
                        : row.error ?? tEvent("actionFailed")}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        ) : showFileStep ? (
        <label className="mt-4 block">
          <span className="mb-2 block text-sm text-hq-fg-muted">
            {t("fileLabel")}
          </span>
          <input
            type="file"
            accept="video/mp4,video/quicktime,video/webm,video/*"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full max-w-full text-sm text-hq-fg-muted file:mb-2 file:block file:w-full file:rounded-lg file:border-0 file:bg-hq-success file:px-4 file:py-2 file:text-sm file:text-white sm:file:mb-0 sm:file:mr-4 sm:file:inline-block sm:file:w-auto"
          />
          <p className="mt-2 text-xs text-hq-fg-muted">
            {isBankDepositSlipHistoryTarget(scoreTarget)
              ? t("depositSlipFileHint")
              : isAllianceKillsVideoTarget(scoreTarget)
                ? t("fileHintKills")
                : isMemberRosterVideoTarget(scoreTarget)
                  ? t("fileHintMembersPower")
                  : t("fileHint")}
          </p>
          {maxUploadLabel ? (
            <p className="mt-2 text-xs text-hq-fg-muted">
              {t("fileSizeLimit", { maxSize: maxUploadLabel })}
            </p>
          ) : null}
        </label>
        ) : null}

        {showFileStep && isVsTarget && !embedded && !weekBatch ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-2 block text-sm text-hq-fg-muted">
                {tReview("vsPeriodLabel")}
              </span>
              <AppSelect
                value={vsPeriod}
                onChange={(next) => {
                  const period = next as VsScorePeriod;
                  setVsPeriod(period);
                  setVsDate((date) =>
                    coerceVsPerformanceRecordedDate(date, period),
                  );
                }}
                aria-label={tReview("vsPeriodLabel")}
                options={[
                  { value: "daily", label: tReview("vsPeriodDaily") },
                  { value: "weekly", label: tReview("vsPeriodWeekly") },
                ]}
              />
              <p className="mt-2 text-xs text-hq-fg-muted">
                {vsPeriod === "weekly"
                  ? tReview("vsPeriodWeeklyHint")
                  : tReview("vsPeriodDailyHint")}
              </p>
            </label>
            <label className="block">
              <span className="mb-2 block text-sm text-hq-fg-muted">
                {tReview("dateLabel")}
              </span>
              <AppSelect
                value={vsDate}
                onChange={setVsDate}
                aria-label={tReview("dateLabel")}
                options={vsDateOptions}
              />
            </label>
          </div>
        ) : null}

        {showFileStep && isVsTarget && !weekBatch ? (
          <VsVideoScreenshotInput
            file={screenshot}
            onChange={setScreenshot}
            disabled={uploading}
            error={
              screenshotError
                ? screenshotError === "stale"
                  ? tEvidence("stale")
                  : tEvidence("attachFailed")
                : null
            }
          />
        ) : null}
        {screenshotError && !(showFileStep && isVsTarget) ? (
          <p className="mt-4 text-sm text-hq-danger" role="alert">
            {screenshotError === "stale"
              ? tEvidence("stale")
              : tEvidence("attachFailed")}
          </p>
        ) : null}

        {showFileStep && !weekBatch && selectedDayCoverage ? (
          <div
            role="status"
            className="mt-4 rounded-xl border border-hq-warning/40 bg-hq-warning/10 px-4 py-3"
          >
            <DayCoverageNotice coverage={selectedDayCoverage} />
          </div>
        ) : null}

        {showUploadControls && !weekBatch ? (
          <>
        {file ? (
          <p className="mt-2 break-all text-sm">
            {t("selectedFile", {
              name: file.name,
              size: formatBytes(file.size),
            })}
          </p>
        ) : null}

        {uploadProgress && uploadProgress.total > 0 ? (
          <div className="mt-3">
            <div
              className="h-2 overflow-hidden rounded-full bg-hq-surface-muted"
              role="progressbar"
              aria-valuenow={uploadProgress.loaded}
              aria-valuemin={0}
              aria-valuemax={uploadProgress.total}
              aria-label={t("uploading")}
            >
              <div
                className="h-full bg-hq-success transition-[width] duration-150"
                style={{
                  width: `${Math.min(100, (uploadProgress.loaded / uploadProgress.total) * 100)}%`,
                }}
              />
            </div>
            <p className="mt-1 text-xs text-hq-fg-muted">
              {formatBytes(uploadProgress.loaded)} /{" "}
              {formatBytes(uploadProgress.total)}
            </p>
          </div>
        ) : null}

        {fileTooLarge && maxUploadLabel ? (
          <p className="mt-2 text-sm text-hq-danger">
            {t("fileTooLarge", {
              size: formatBytes(file.size),
              maxSize: maxUploadLabel,
            })}
          </p>
        ) : null}

        {error && <p className="mt-4 text-sm text-hq-danger">{error}</p>}
        {success && !activeProcessPromptJobId && !activeAwaitingPromptJobId ? (
          <p className="mt-4 text-sm text-hq-green">{success}</p>
        ) : null}

        <button
          type="submit"
          disabled={
            uploading ||
            !uploadConfig ||
            dayCoverageHasNotice(selectedDayCoverage) ||
            (isEventTarget
              ? eventFiles.length === 0 || !eventContext
              : !file || fileTooLarge)
          }
          className="mt-4 w-full rounded-lg border border-hq-success bg-hq-success px-4 py-2 text-sm text-white disabled:opacity-50 sm:w-auto"
        >
          {uploading ? t("uploading") : t("uploadButton")}
        </button>
          </>
        ) : !weekBatch && (error || success) ? (
          <>
            {error ? <p className="mt-4 text-sm text-hq-danger">{error}</p> : null}
            {success && !activeProcessPromptJobId && !activeAwaitingPromptJobId ? (
              <p className="mt-4 text-sm text-hq-green">{success}</p>
            ) : null}
          </>
        ) : null}
        </fieldset>
      </UploadShell>

      {activeProcessPromptJobId && canProcess && !activeSurvey ? (
        <VideoProcessAfterUploadPanel
          jobId={activeProcessPromptJobId}
          ashedConnected={ashedConnected}
          connectUrl={processConnectUrl}
          onDismiss={() => {
            setProcessPromptJobId(null);
            setPendingSurveyFile(null);
            if (processJobQueryId) {
              setDismissedProcessJobId(processJobQueryId);
            }
          }}
          onApproved={openSurveyAfterApprove}
        />
      ) : null}

      {activeAwaitingPromptJobId && !canProcess && !activeSurvey ? (
        <VideoAwaitingApprovalDialog
          open
          fileName={
            awaitingDialogFileName ??
            jobs.find((job) => job.id === activeAwaitingPromptJobId)?.fileName ??
            null
          }
          onDismiss={() => {
            setAwaitingPromptJobId(null);
            setAwaitingDialogFileName(null);
            if (awaitingJobQueryId) {
              setDismissedAwaitingJobId(awaitingJobQueryId);
            }
          }}
        />
      ) : null}

      {!embedded && hasUploadHistory ? (
        <section className="min-w-0 rounded-xl border border-hq-border bg-hq-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-medium">
              {awaitingApproval.length > 0
                ? t("otherUploadsHeading")
                : t("recentUploads")}
            </h2>
            {contextScoreTarget ? (
              <Link
                href="/tools/video-upload"
                className="text-xs text-hq-accent hover:underline"
              >
                {t("viewAllUploads")}
              </Link>
            ) : null}
          </div>
          {uploadSummary.reviewCount > 0 ? (
            <div className="mt-3">
              <h3 className="text-sm font-medium text-hq-fg">
                {t("readyToReviewHeading")}
              </h3>
              <ul className="mt-2 space-y-2">
                {reviewPreview.map((job) => renderRecentJobRow(job, false))}
              </ul>
              {reviewMoreCount > 0 ? (
                <Link
                  href={videoJobsStatusHref("review")}
                  className="mt-2 inline-block text-sm text-hq-accent hover:underline"
                >
                  {t("andMoreUploads", { count: reviewMoreCount })}
                </Link>
              ) : null}
            </div>
          ) : null}
          {historyLines.length > 0 ? (
            <ul className="mt-3 space-y-1 text-sm">
              {historyLines.map((line) => (
                <li key={line.status}>
                  <Link
                    href={line.href}
                    className="text-hq-fg-muted hover:text-hq-accent hover:underline"
                  >
                    {line.label}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {activeSurvey ? (
        <VideoSurveyDialog
          jobId={activeSurvey.jobId}
          file={activeSurvey.file}
          memberName={memberName}
          initialSurvey={activeSurvey.initialSurvey}
          open={true}
          onClose={handleSurveyClose}
        />
      ) : null}
    </div>
  );
}

function VideoUploadFormWithSearchParams(props: Props) {
  const searchParams = useSearchParams();
  return (
    <VideoUploadFormFields
      {...props}
      processJobFromQuery={searchParams.get("processJob")}
      awaitingJobFromQuery={searchParams.get("awaitingJob")}
      searchParamsString={searchParams.toString()}
    />
  );
}

export function VideoUploadForm(props: Props) {
  if (props.embedded) {
    return <VideoUploadFormFields {...props} />;
  }
  return <VideoUploadFormWithSearchParams {...props} />;
}
