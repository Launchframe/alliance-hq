"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { ArrowDownWideNarrow, Crosshair, MonitorPlay, Trash2, UserPen, UserPlus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Link, useRouter } from "@/i18n/navigation";
import {
  FORM_SUBMIT_ENTER_KEY_HINT,
  preventDefaultFormSubmit,
} from "@/lib/client/form-enter-submit.shared";
import { useFeedback } from "@/components/feedback";
import { AdminReprocessDialog } from "@/components/admin/AdminReprocessDialog";
import { AppSelect } from "@/components/ui/AppSelect";
import { ReviewSegmentedToggle } from "@/components/ui/ReviewSegmentedToggle";
import { Dialog } from "@/components/ui/dialog";
import { ScoresReadySpinDialog } from "@/components/trains/ScoresReadySpinDialog";
import { useAccountTimezone } from "@/components/timezone/TimezoneProvider";
import { useVideoJob } from "@/components/video/VideoJobEventsProvider";
import {
  DayCoverageNotice,
  useDayCoverage,
} from "@/components/video/DayCoverageNotice";
import {
  canReprocessVideoJob,
  resolveReprocessGateStatus,
} from "@/lib/video/admin-job-actions";
import type { AdminReprocessFpsAdjustment } from "@/lib/video/admin-reprocess-extraction.shared";
import type { ExtractionConfig } from "@/lib/video/pass-definitions";
import {
  formatEventOptionLabel,
  formatHqEventOptionLabel,
  type AshedEventLike,
} from "@/lib/video/event-option-label";
import {
  buildReviewAshedEventOptions,
  isAshedEventAutoCreateId,
} from "@/lib/video/ashed-event-review-options.shared";
import {
  blankScoreSupersededRowIds,
  duplicateMemberRowIds,
  findDuplicateMemberAssignments,
  groupSiblingRowsTogether,
  liveScoreConflictGroups,
  mergeSiblingGroups,
} from "@/lib/video/review-validation";
import {
  findScoreGhostClusters,
  scoreGhostRowIdsToDiscard,
} from "@/lib/video/score-ghost-clusters.shared";
import {
  frontlineConflictRowIds,
  frontlinePositiveInteger,
  frontlineRowIssues,
} from "@/lib/video/frontline-breakthrough.shared";
import {
  isAllianceKillsVideoTarget,
  isFrontlineBreakthroughVideoTarget,
  isZeroScoreWarningDisabled,
} from "@/lib/video/score-targets";
import { isWarzoneEvidenceTarget } from "@/lib/video/warzone-evidence.shared";
import { EventEvidenceReview } from "@/components/video/EventEvidenceReview";
import {
  parseVideoUploadRecordedDateParam,
  parseVideoUploadReturnToParam,
} from "@/lib/video/score-target-nav";
import { buildTrainsScoresReadyReturnPath } from "@/lib/trains/guided-video-upload.shared";
import {
  defaultVsPerformanceRecordedDate,
  coerceVsPerformanceRecordedDate,
  isValidVsPerformanceRecordedDate,
  listRecentVsPerformanceDates,
  vsPerformanceDayMetaForDate,
  type VsScorePeriod,
} from "@/lib/video/vs-recorded-date.shared";
import {
  deriveVsDay6Score,
  parseVsReviewScoreText,
  type VsDay6Coverage,
} from "@/lib/video/vs-day6-derivation.shared";
import { formatBrowserLocalDateTime } from "@/lib/timezone/format";
import { getServerCalendarDate } from "@/lib/trains/game-time";
import { parseConductorSpinOfferPayload } from "@/lib/trains/conductor-spin-after-vs-scores.shared";
import type { VideoProcessTimings } from "@/lib/analytics/video-pipeline";
import { buildMemberMatchSelectOptions } from "@/lib/video/member-select-options";
import { memberMatchConfidenceBorderClass } from "@/lib/video/member-match-confidence-class";
import {
  SCOREBOARD_MANUAL_MATCH_METHOD,
  scoreboardCreateRowIds,
  scoreboardRenameRowIds,
  scoreboardRowOffersCreate,
  scoreboardRowOffersRename,
} from "@/lib/video/scoreboard-member-actions.shared";
import {
  isTerminalLiveJobStatus,
  shouldRefetchOnLiveJobStatus,
} from "@/lib/video/live-job-refresh.shared";
import {
  classifyVideoJobFailure,
  videoJobFailureReviewMessageKey,
} from "@/lib/video/video-job-failure-classification.shared";
import {
  buildConnectHref,
  stashConnectReturnPath,
} from "@/lib/connect/connect-return-path.shared";
import type { ManualRowPosition } from "@/lib/video/manual-row-position";
import {
  mergeParsedRowInReviewOrder,
  reviewLeaderboardRankByScoreDesc,
  sortReviewRowsByScoreDesc,
} from "@/lib/video/parsed-row-review-order";
import { isVideoProcessTimings } from "@/lib/video/pipeline-stats-display";
import {
  isPrimaryParseInadequate,
  isShadowPassTerminalStatus,
  VS_SHADOW_WITHHOLD_DEFAULT_MS,
} from "@/lib/video/early-shadow-eligibility.shared";
import {
  ReviewVideoPreview,
  type VideoSeekRequest,
  type VideoSeekController,
} from "@/components/video/ReviewVideoPreview";
import {
  VideoReviewSettingsDialog,
  VideoReviewSettingsFab,
  VideoReviewSettingsTrigger,
} from "@/components/video/VideoReviewSettingsDialog";
import {
  ScoreboardMemberConfirmDialog,
  type ScoreboardMemberConfirmDraft,
} from "@/components/video/ScoreboardMemberConfirmDialog";
import { useVideoPreviewLayout } from "@/components/video/useVideoPreviewLayout";
import {
  reviewIssueNavScrollOffsetPx,
  reviewIssueNavStickyTop,
} from "@/lib/video/preview-layout";
import { useVideoReviewFollowMe } from "@/components/video/useVideoReviewFollowMe";
import {
  previewSeekSecondsForFrame,
  type FrameTimestampMap,
} from "@/lib/video/frame-video-seek";
import { parsePodiumRankInput } from "@/lib/video/podium-rank-input";
import { restoreVideoReviewDraftIfPresent } from "@/lib/video/review-extract-draft.shared";
import {
  isDedupeReport,
  type DedupeReport,
} from "@/lib/video/dedupe/merge-report.shared";
import { isVideoJobReadyForSubmit } from "@/lib/video/submit-job-ready.shared";
import { useVideoReviewExtractDraft } from "@/components/video/useVideoReviewExtractDraft";
import { useVsVideoEvidence } from "@/components/video/useVsVideoEvidence";
import { VsVideoEvidencePanel } from "@/components/video/VsVideoEvidencePanel";
import { VsVideoTotalsComparison } from "@/components/video/VsVideoTotalsComparison";
import type {
  VsVideoContext,
  VsVideoEvidenceResponse,
  VsVideoMatchSubmission,
} from "@/lib/vs-performance/video-evidence.shared";
import { PassComparisonSheet } from "@/components/video/PassComparisonSheet";
import { OcrRatingPrompt, type OcrRatingReason } from "@/components/video/OcrRatingPrompt";
import { ReviewIssueNav } from "@/components/video/ReviewIssueNav";
import {
  RosterVideoReviewTable,
  useRosterReviewValidation,
} from "@/components/video/RosterVideoReviewTable";
import {
  DepositSlipVideoReviewTable,
  depositSlipFollowMeCompatible,
  useDepositSlipReviewValidation,
} from "@/components/video/DepositSlipVideoReviewTable";
import type { DepositSlipVisibleSortKey } from "@/lib/banks/deposit-slip-review-visible-rows.shared";
import type { PassComparison } from "@/lib/video/compare-pass-results";
import {
  formatHeroPowerMForStorage,
  parsedRowsToRosterReviewRows,
} from "@/lib/video/roster-video-review.shared";
import {
  isLowQualityRosterParse,
  ROSTER_LOW_QUALITY_BANNER,
} from "@/lib/members/roster-ocr/roster-parse-quality.shared";
import type { AshedMember } from "@/lib/video/member-matcher";
import { readPreferredDepositSlipBankId } from "@/lib/banks/deposit-slip-upload-context.shared";
import { formatDepositStatusToken } from "@/lib/banks/deposit-status-label.shared";
import {
  depositSlipReviewRowSummaryParts,
  diffKeysForDepositSlipRows,
} from "@/lib/banks/deposit-slip-review-row-summary.shared";
import type { DetectedBankContext } from "@/lib/banks/bank-context-ocr/merge-bank-context.shared";
import { matchDetectedBankContextToBanks } from "@/lib/banks/bank-context-ocr/detected-bank-context-match.shared";
import { DepositSlipBankContextPanel } from "@/components/video/DepositSlipBankContextPanel";
import { DepositSlipReviewHeroCards } from "@/components/video/DepositSlipReviewHeroCards";
import type { BankWithSlips } from "@/lib/banks/types.shared";
import {
  compareTargetedBankToDetected,
  type BankTargetMismatchResolution,
} from "@/lib/banks/deposit-slip-bank-target-mismatch.shared";
import { mergeDepositSlipDisplayEnhancements } from "@/lib/banks/deposit-slip-review-enhancements.shared";
import type { DepositSlipReviewValidationRow } from "@/lib/banks/deposit-slip-review-validation.shared";
import {
  blankDesertStormMatchHeader,
  compareDesertStormRowSumToTeamTotal,
  isDesertStormMatchOutcome,
  type DesertStormMatchOutcome,
} from "@/lib/video/desert-storm-match-header.shared";
import {
  buildDepositSlipReviewProblemRowIds,
  buildRosterReviewProblemRowIds,
  buildScoreReviewProblemRowIds,
  scrollToReviewRow,
} from "@/lib/video/review-problem-rows.shared";
import { useReviewIssueNav } from "@/lib/video/use-review-issue-nav";
import { RosterAllianceBanner } from "@/components/video/RosterAllianceBanner";
import { useVideoReviewSettings } from "@/lib/video/use-video-review-settings";
import { computeDepositSlipReviewHeroMetrics } from "@/lib/banks/deposit-slip-review-hero-metrics.shared";
import { formatDepositSlipSubmitSuccessMessage } from "@/lib/banks/deposit-slip-submit-success.shared";
import { VideoJobProgressBar } from "@/components/video/VideoJobProgressBar";
import {
  isIndeterminateVideoJobStage,
  resolveVideoJobStage,
  stageShowsPipelineLabel,
  videoJobEngineLabelKey,
  videoJobStageProgressPercent,
} from "@/lib/video/video-job-stage.shared";

/**
 * After a shadow pass reaches review/complete, its comparison is written a
 * moment later by the shadow worker (or recomputed by the primary). Keep the
 * 3s group poll alive for at most this many extra ticks waiting for it.
 */
const SHADOW_COMPARISON_WAIT_MAX_POLLS = 20;

type ParsedRow = {
  id: string;
  ocrName: string;
  score: string | null;
  rank: number | null;
  frontlineStage?: number | null;
  frontlineStageRaw?: string;
  frontlineRankRaw?: string;
  rosterRankRaw?: string | null;
  allianceRank?: number | null;
  allianceRankTitle?: string | null;
  powerLevel?: string | null;
  heroPowerM?: number | null;
  memberLevel?: number | null;
  profession?: string | null;
  edited?: number;
  frameIndex?: number | null;
  memberId: string | null;
  memberName: string | null;
  matchConfidence: number | null;
  matchMethod: string | null;
  scoreConflict: number;
  dedupeClusterId?: string | null;
  dedupeFlag?: boolean;
  deleted: number;
  manuallyAdded?: number;
  scoreDefaulted?: boolean;
  depositAtInterpolated?: boolean;
};

type FrontlineReviewRowLike = {
  frontlineStage?: number | null;
  frontlineStageRaw?: string;
  frontlineRankRaw?: string;
  score: string | null;
  rank: number | null;
};

function frontlineEffectiveStage(row: FrontlineReviewRowLike): number | null {
  return row.frontlineStageRaw == null
    ? frontlinePositiveInteger(row.frontlineStage ?? null)
    : frontlinePositiveInteger(row.frontlineStageRaw);
}

function frontlineEffectiveRank(row: FrontlineReviewRowLike): number | null {
  return row.frontlineRankRaw == null
    ? row.rank
    : row.frontlineRankRaw.trim() === ""
      ? null
      : frontlinePositiveInteger(row.frontlineRankRaw);
}

const FRONTLINE_ISSUE_FIELD_KEYS = new Set([
  "memberId",
  "memberName",
  "score",
  "rank",
  "frontlineStage",
  "frontlineStageRaw",
  "frontlineRankRaw",
  "deleted",
]);

function frontlineClientRowIssues(row: FrontlineReviewRowLike): string[] {
  const issues = frontlineRowIssues({
    frontlineStage: frontlineEffectiveStage(row),
    score: row.score,
    rank: frontlineEffectiveRank(row),
  });
  if (
    row.frontlineRankRaw != null &&
    row.frontlineRankRaw.trim() !== "" &&
    frontlineEffectiveRank(row) == null &&
    !issues.includes("rank")
  ) {
    issues.push("rank");
  }
  return issues;
}

type MemberOption = {
  id: string;
  current_name: string;
  previous_names?: string[];
};

type EventOption = {
  id: string;
  label: string;
  eventDate?: string | null;
};

type ScoreTargetMeta = {
  id: string;
  labelKey: string;
  leaderboardModel: string;
  eventEntity: string | null;
  submitContext: string[];
  boardTypes?: string[];
  maxSubmitRows?: number;
  usesHqEvents: boolean;
  showReviewRowNumber: boolean;
  showRankColumn: boolean;
  showStageColumn: boolean;
  showTeamSelector: boolean;
  showRosterColumns: boolean;
  showScoreColumn: boolean;
  showDepositSlipColumns: boolean;
  showBankSelector: boolean;
  showMatchOutcome: boolean;
};

type Props = {
  jobId: string;
  viewMode?: "review" | "event";
};

type GroupInfo = {
  group: {
    id: string;
    primaryJobId: string | null;
    selectedJobId: string | null;
    accuracyJobId: string | null;
    comparisonJson: PassComparison | null;
  } | null;
  passes: Array<{
    id: string;
    passKey: string | null;
    passIndex: number | null;
    passRole: string | null;
    status: string;
    frameCount: number | null;
    parseSessionId: string | null;
  }>;
};

function ReviewActionErrorBanner({
  message,
  connectUrl,
  connectLabel,
  onDismiss,
  dismissLabel,
}: {
  message: string;
  connectUrl?: string;
  connectLabel: string;
  onDismiss: () => void;
  dismissLabel: string;
}) {
  return (
    <div
      className="rounded-xl border border-hq-danger/50 bg-[#f8514918] px-4 py-3 shadow-sm"
      role="alert"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm font-medium leading-snug text-hq-danger">{message}</p>
        <div className="flex shrink-0 flex-wrap gap-2">
          {connectUrl ? (
            <Link
              href={connectUrl}
              className="rounded-lg border border-hq-danger/60 bg-[#f8514910] px-3 py-1.5 text-sm font-medium text-hq-danger hover:bg-[#f8514925]"
            >
              {connectLabel}
            </Link>
          ) : null}
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-lg border border-hq-border px-3 py-1.5 text-sm text-hq-fg hover:bg-hq-surface-muted"
          >
            {dismissLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ReviewExtractedData({ jobId, viewMode = "review" }: Props) {
  const router = useRouter();
  const t = useTranslations("videoReview");
  const tVs = useTranslations("vsCompliance");
  const tJobs = useTranslations("admin.videoJobsPage");
  const tQueue = useTranslations("videoQueue");
  const tc = useTranslations("common");
  const tNav = useTranslations("nav");
  const tMembers = useTranslations("members");
  const tBanks = useTranslations("bankManagement");
  const tErr = useTranslations("httpErrors");
  const formatDepositSlipStatus = useCallback(
    (raw: string) =>
      formatDepositStatusToken(raw, (status) => tBanks(`status.${status}`)),
    [tBanks],
  );
  const locale = useLocale();
  const { timezoneId } = useAccountTimezone();
  const searchParams = useSearchParams();
  const presetRecordedDate = parseVideoUploadRecordedDateParam(
    searchParams.get("recordedDate") ?? undefined,
  );
  const requestedReturnTo = parseVideoUploadReturnToParam(
    searchParams.get("returnTo"),
  );
  const [trainSpinDate, setTrainSpinDate] = useState<string | null>(null);
  const postSubmitReturnTo =
    trainSpinDate && !requestedReturnTo?.startsWith("/trains")
      ? buildTrainsScoresReadyReturnPath(trainSpinDate)
      : requestedReturnTo;
  const { showExperienceFeedback } = useFeedback();
  const liveJob = useVideoJob(jobId);

  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [serverFrontlineIssues, setServerFrontlineIssues] = useState<
    Array<{ id: string; fields: string[] }>
  >([]);
  const [creatingHqEvent, setCreatingHqEvent] = useState(false);
  const [eventPickerError, setEventPickerError] = useState<string | null>(null);
  const [eventListRetryNonce, setEventListRetryNonce] = useState(0);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [events, setEvents] = useState<EventOption[]>([]);
  const [scoreTargetMeta, setScoreTargetMeta] =
    useState<ScoreTargetMeta | null>(null);
  const [nativeFrontlineSubmit, setNativeFrontlineSubmit] = useState(false);
  const [jobStatus, setJobStatus] = useState<string>("loading");
  const [jobErrorMessage, setJobErrorMessage] = useState<string | null>(null);
  const [allianceId, setAllianceId] = useState<string | null>(null);
  const [ashedAllianceId, setAshedAllianceId] = useState<string | null>(null);
  const [eventId, setEventId] = useState("");
  const [hqEventId, setHqEventId] = useState("");
  const [boardKey, setBoardKey] = useState("");
  const [team, setTeam] = useState<"A" | "B">("A");
  const [stormCategory, setStormCategory] = useState<
    "total" | "capture" | "gathering" | "kills"
  >("total");
  const [matchOutcome, setMatchOutcome] =
    useState<DesertStormMatchOutcome>("pending");
  const [opponentServer, setOpponentServer] = useState("");
  const [opponentTag, setOpponentTag] = useState("");
  const [opponentName, setOpponentName] = useState("");
  const [opponentLockedFromMatchup, setOpponentLockedFromMatchup] =
    useState(false);
  const [opponentUnlockEdit, setOpponentUnlockEdit] = useState(false);
  const [matchOursTotal, setMatchOursTotal] = useState<number | null>(null);
  const [matchTheirsTotal, setMatchTheirsTotal] = useState<number | null>(
    null,
  );
  const [matchFilledFromOcr, setMatchFilledFromOcr] = useState(false);
  const [vsPeriod, setVsPeriod] = useState<VsScorePeriod>("daily");
  const [vsRevision, setVsRevision] = useState(0);
  const scoreSubmissionRequestId = useRef<string | null>(null);
  const scoreSubmissionSignature = useRef<string | null>(null);
  const [recordedDate, setRecordedDate] = useState(
    () => presetRecordedDate ?? getServerCalendarDate(),
  );
  const dayCoverageSearch =
    viewMode === "review" && recordedDate && scoreTargetMeta
      ? new URLSearchParams({
          scoreTarget: scoreTargetMeta.id,
          recordedDate,
          excludeJobId: jobId,
          ...(scoreTargetMeta.showTeamSelector ? { team } : {}),
          ...(eventId ? { eventId } : {}),
        }).toString()
      : null;
  const dayCoverageByDate = useDayCoverage(dayCoverageSearch);
  const dayCoverage = recordedDate ? dayCoverageByDate[recordedDate] ?? null : null;
  const [vsDay6CoverageTotals, setVsDay6CoverageTotals] = useState<
    Record<string, VsDay6Coverage> | null
  >(null);
  const [filterQuery, setFilterQuery] = useState("");
  const [depositSlipVisibleRowIds, setDepositSlipVisibleRowIds] = useState<
    string[]
  >([]);
  const [depositSlipSortKey, setDepositSlipSortKey] =
    useState<DepositSlipVisibleSortKey>("depositAt");
  const [depositSlipPreviewMode, setDepositSlipPreviewMode] = useState<
    "video" | "frames"
  >("video");
  const [reviewSettingsOpen, setReviewSettingsOpen] = useState(false);
  const { settings: videoReviewSettings, patchSettings: patchVideoReviewSettings } =
    useVideoReviewSettings();
  const [scoreboardOffers, setScoreboardOffers] = useState({
    canOffer: false,
    offerCreate: true,
    offerRename: true,
  });
  const [scoreboardMemberBusy, setScoreboardMemberBusy] = useState(false);
  const [scoreboardConfirm, setScoreboardConfirm] = useState<{
    action: "create" | "rename";
    drafts: ScoreboardMemberConfirmDraft[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorConnectUrl, setErrorConnectUrl] = useState<string | null>(null);
  const [invalidMemberNames, setInvalidMemberNames] = useState<string[] | null>(
    null,
  );
  const [rosterRefreshBusy, setRosterRefreshBusy] = useState(false);
  const [rosterRefreshNotice, setRosterRefreshNotice] = useState<string | null>(
    null,
  );
  const actionErrorAnchorRef = useRef<HTMLDivElement | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [overlappingLockedConfirmOpen, setOverlappingLockedConfirmOpen] =
    useState(false);
  const [reprocessPending, setReprocessPending] = useState(false);
  const [reprocessDialogOpen, setReprocessDialogOpen] = useState(false);
  const [jobPassKey, setJobPassKey] = useState<string | null>(null);
  const [jobExtractionConfigJson, setJobExtractionConfigJson] =
    useState<unknown>(null);
  const [rematching, setRematching] = useState(false);
  const [groupActionBusy, setGroupActionBusy] = useState<string | null>(null);
  const [addingRowBusy, setAddingRowBusy] = useState<ManualRowPosition | null>(
    null,
  );
  const pendingAddedRowIdRef = useRef<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [timings, setTimings] = useState<VideoProcessTimings | null>(null);
  const [dedupeReport, setDedupeReport] = useState<DedupeReport | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [hasSourceVideo, setHasSourceVideo] = useState(false);
  const [isSpreadsheetIngest, setIsSpreadsheetIngest] = useState(false);
  const {
    device: previewDevice,
    placement: previewPlacement,
    available: previewPlacements,
    open: previewOpen,
    zoom: previewZoom,
    sideWidthPx: previewSideWidthPx,
    dockHeightPx: previewDockHeightPx,
    setOpen: setPreviewOpen,
    setPlacement: setPreviewPlacement,
    setZoom: setPreviewZoom,
    setSideWidthPx: setPreviewSideWidthPx,
    setDockHeightPx: setPreviewDockHeightPx,
    followMe: previewFollowMe,
    setFollowMe: setPreviewFollowMe,
  } = useVideoPreviewLayout();
  // Never use side placement on phones — prefs/SSR may briefly resolve to side.
  const effectivePreviewPlacement =
    previewPlacement === "side" && previewDevice === "mobile"
      ? "bottom"
      : previewPlacement;
  const previewAutoOpenedForJobRef = useRef<string | null>(null);
  const [previewSeekRequest, setPreviewSeekRequest] =
    useState<VideoSeekRequest>(null);
  const previewSeekControllerRef = useRef<VideoSeekController | null>(null);
  const [frameTimestamps, setFrameTimestamps] = useState<FrameTimestampMap>({});
  const [showRatingPrompt, setShowRatingPrompt] = useState(false);
  const [jobRating, setJobRating] = useState<"thumbs_up" | "thumbs_down" | null>(null);
  /** Hold review→event redirect while success/rating UI is on screen. */
  const [holdEventRedirect, setHoldEventRedirect] = useState(false);
  const holdEventRedirectTimeoutRef = useRef<number | null>(null);
  const [conductorSpinOffer, setConductorSpinOffer] = useState<{
    trainDate: string;
    href: string;
  } | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [groupInfo, setGroupInfo] = useState<GroupInfo | null>(null);
  const [showComparisonPrompt, setShowComparisonPrompt] = useState(false);
  const [showComparisonSheet, setShowComparisonSheet] = useState(false);
  const [comparisonDismissed, setComparisonDismissed] = useState(false);
  const [expectedRowCount, setExpectedRowCount] = useState<number | null>(null);
  const [shadowPassInFlight, setShadowPassInFlight] = useState(false);
  const [forceInadequate, setForceInadequate] = useState(false);
  const [withholdEscapeMs, setWithholdEscapeMs] = useState(
    VS_SHADOW_WITHHOLD_DEFAULT_MS,
  );
  const [shadowWithholdEscapedByJob, setShadowWithholdEscapedByJob] = useState<
    ReadonlyMap<string, boolean>
  >(new Map());
  const withholdStartByJobRef = useRef<Map<string, number>>(new Map());
  const [rosterMembers, setRosterMembers] = useState<AshedMember[]>([]);
  const [allianceTag, setAllianceTag] = useState<string | null>(null);
  const [allianceName, setAllianceName] = useState<string | null>(null);
  const [allianceStale, setAllianceStale] = useState(false);
  const [canProcessVideo, setCanProcessVideo] = useState(false);
  const [canReprocessAdvanced, setCanReprocessAdvanced] = useState(false);
  const [rosterQuotaCanSubmit, setRosterQuotaCanSubmit] = useState(false);
  const [banks, setBanks] = useState<BankWithSlips[]>([]);
  const [bankCityListImportedAt, setBankCityListImportedAt] = useState<
    string | null
  >(null);
  const [bankId, setBankId] = useState("");
  const [uploadTargetBankId, setUploadTargetBankId] = useState<string | null>(
    null,
  );
  const [bankTargetMismatchResolution, setBankTargetMismatchResolution] =
    useState<BankTargetMismatchResolution | null>(null);
  /** OCR-detected bank coords/info from deposit-slip video frames (Create-bank UI). */
  const [detectedBankContext, setDetectedBankContext] =
    useState<DetectedBankContext | null>(null);
  const bankContextMatch = useMemo(
    () => matchDetectedBankContextToBanks(detectedBankContext, banks),
    [detectedBankContext, banks],
  );
  const selectedBank = useMemo(
    () => banks.find((bank) => bank.id === bankId) ?? null,
    [banks, bankId],
  );
  const uploadTargetBank = useMemo(
    () =>
      uploadTargetBankId
        ? (banks.find((bank) => bank.id === uploadTargetBankId) ?? null)
        : null,
    [banks, uploadTargetBankId],
  );
  const bankTargetMismatchState = useMemo(() => {
    if (!uploadTargetBank || !detectedBankContext) return "aligned" as const;
    return compareTargetedBankToDetected(
      {
        gameServerNumber: uploadTargetBank.gameServerNumber,
        coordX: uploadTargetBank.coordX,
        coordY: uploadTargetBank.coordY,
      },
      detectedBankContext,
    );
  }, [uploadTargetBank, detectedBankContext]);
  const showBankTargetMismatchBanner =
    bankTargetMismatchState === "mismatch" && bankTargetMismatchResolution == null;
  const suppressUnmatchedBankCreate =
    bankTargetMismatchState === "mismatch" &&
    (bankTargetMismatchResolution == null ||
      bankTargetMismatchResolution === "targeted");
  const selectedBankDepositSlips = useMemo(
    () => banks.find((bank) => bank.id === bankId)?.depositSlips ?? [],
    [banks, bankId],
  );
  /**
   * Sticky bank choice from draft restore, preferred upload context, or officer
   * picker — must not be overwritten when OCR context arrives later.
   */
  const bankIdLockedRef = useRef(false);
  const rosterMembersHydratedRef = useRef(false);
  const liveJobStatusRef = useRef<string | null>(null);
  const loadGenerationRef = useRef(0);
  const draftDirtyVersionRef = useRef(0);
  const [draftDirtyVersion, setDraftDirtyVersion] = useState(0);
  const isEventView = viewMode === "event";

  const markDraftDirty = useCallback(() => {
    draftDirtyVersionRef.current += 1;
    setDraftDirtyVersion(draftDirtyVersionRef.current);
  }, []);

  const reviewDraftForm = useMemo(
    () => ({
      eventId,
      hqEventId,
      boardKey,
      team,
      recordedDate,
      bankId,
      vsPeriod,
      bankTargetMismatchResolution: bankTargetMismatchResolution ?? undefined,
      matchOutcome,
      opponentServer,
      opponentTag,
      opponentName,
    }),
    [
      bankId,
      boardKey,
      eventId,
      hqEventId,
      recordedDate,
      team,
      vsPeriod,
      bankTargetMismatchResolution,
      matchOutcome,
      opponentServer,
      opponentTag,
      opponentName,
    ],
  );

  const draftEnabled =
    rows.length > 0 && (jobStatus === "review" || jobStatus === "complete");

  const {
    draftRestored,
    setDraftRestored,
    draftSavedAt,
    markAutosaveReady,
    clearDraft,
  } = useVideoReviewExtractDraft({
    jobId,
    viewMode,
    enabled: draftEnabled,
    rows,
    form: reviewDraftForm,
    dirtyVersion: draftDirtyVersion,
  });

  const formattedDraftSavedAt = useMemo(() => {
    if (!draftSavedAt) return "";
    try {
      return formatBrowserLocalDateTime(
        draftSavedAt,
        {
          dateStyle: "medium",
          timeStyle: "short",
        },
        locale,
      );
    } catch {
      return draftSavedAt;
    }
  }, [draftSavedAt, locale]);

  const isVsPerformanceTarget = scoreTargetMeta?.id === "vs-performance";

  const vsSafeRecordedDate = useMemo(() => {
    if (!isVsPerformanceTarget) return recordedDate;
    return coerceVsPerformanceRecordedDate(recordedDate, vsPeriod);
  }, [isVsPerformanceTarget, recordedDate, vsPeriod]);

  const vsEvidenceController = useVsVideoEvidence({
    jobId,
    enabled: isVsPerformanceTarget === true && !isSpreadsheetIngest,
    context: { recordedDate: vsSafeRecordedDate, period: vsPeriod },
    jobStatus,
    locale,
    submitting,
    onMatchSaved: () => {
      if (viewMode !== "review") return;
      if (holdEventRedirectTimeoutRef.current != null) {
        window.clearTimeout(holdEventRedirectTimeoutRef.current);
      }
      setHoldEventRedirect(true);
      holdEventRedirectTimeoutRef.current = window.setTimeout(() => {
        holdEventRedirectTimeoutRef.current = null;
        setHoldEventRedirect(false);
      }, 1500);
    },
  });
  const {
    captureEpoch: captureVsEvidenceEpoch,
    ingest: ingestVsEvidence,
    loaded: vsEvidenceLoaded,
    dirty: vsEvidenceDirty,
    hasUnappliedEvidence: vsHasUnappliedEvidence,
    contextMatches: vsContextMatches,
  } = vsEvidenceController;
  const [pendingVsContext, setPendingVsContext] =
    useState<VsVideoContext | null>(null);
  const tEvidence = useTranslations("vsPerformance.videoEvidence");
  const tVp = useTranslations("vsPerformance");
  const tReport = useTranslations("vsPerformance.report");

  function requestVsContextChange(next: VsVideoContext) {
    const evidence = vsEvidenceController.state?.evidence;
    const hasEvidenceWork =
      evidence != null &&
      (evidence.fileName != null || evidence.draft != null);
    if (hasEvidenceWork) {
      setPendingVsContext(next);
      return;
    }
    void applyVsContext(next);
  }

  async function applyVsContext(next: VsVideoContext) {
    const ok = await vsEvidenceController.changeContext(next);
    if (!ok) return;
    markDraftDirty();
    setVsPeriod(next.period);
    setRecordedDate(
      coerceVsPerformanceRecordedDate(next.recordedDate, next.period),
    );
    setError(null);
    setErrorConnectUrl(null);
  }

  function confirmVsContextChange() {
    const next = pendingVsContext;
    setPendingVsContext(null);
    if (!next) return;
    void applyVsContext(next);
  }

  useEffect(() => {
    if (jobStatus === "loading") return;
    if (holdEventRedirect) return;
    if (conductorSpinOffer) return;
    if (
      isVsPerformanceTarget &&
      !isSpreadsheetIngest &&
      (!vsEvidenceLoaded || vsHasUnappliedEvidence || vsEvidenceDirty)
    ) {
      return;
    }
    const search = window.location.search;
    if (viewMode === "review" && jobStatus === "complete") {
      if (postSubmitReturnTo) {
        router.replace(postSubmitReturnTo);
        return;
      }
      router.replace(`/tools/video-upload/${jobId}/event${search}`);
      return;
    }
    if (
      viewMode === "event" &&
      jobStatus !== "complete" &&
      jobStatus !== "discarded"
    ) {
      router.replace(`/tools/video-upload/${jobId}/review${search}`);
    }
  }, [
    conductorSpinOffer,
    holdEventRedirect,
    jobId,
    jobStatus,
    postSubmitReturnTo,
    router,
    viewMode,
    isVsPerformanceTarget,
    isSpreadsheetIngest,
    vsEvidenceLoaded,
    vsHasUnappliedEvidence,
    vsEvidenceDirty,
  ]);

  useEffect(() => {
    return () => {
      if (holdEventRedirectTimeoutRef.current != null) {
        window.clearTimeout(holdEventRedirectTimeoutRef.current);
        holdEventRedirectTimeoutRef.current = null;
      }
    };
  }, []);

  const isFrontlineTarget =
    scoreTargetMeta?.id != null &&
    isFrontlineBreakthroughVideoTarget(scoreTargetMeta.id);
  const isAllianceKillsTarget =
    scoreTargetMeta?.id != null &&
    isAllianceKillsVideoTarget(scoreTargetMeta.id);

  const isWeeklyVsUpload = useMemo(
    () => isVsPerformanceTarget && vsPeriod === "weekly",
    [isVsPerformanceTarget, vsPeriod],
  );

  const formatVsDay6Amount = useCallback(
    (value: number) => new Intl.NumberFormat(locale).format(value),
    [locale],
  );

  const vsRecordedDateOptions = useMemo(() => {
    if (!isVsPerformanceTarget) return [];
    return listRecentVsPerformanceDates({
      includeDate: vsSafeRecordedDate,
      period: vsPeriod,
    }).map((date) => {
      if (vsPeriod === "weekly") {
        return {
          value: date,
          label: t("vsWeeklyDateOption", { date }),
          searchText: date,
        };
      }
      const meta = vsPerformanceDayMetaForDate(date);
      const dayName = meta
        ? t(
            `vsDays.${meta.vsDayKey}` as
              | "vsDays.radarTraining"
              | "vsDays.baseExpansion"
              | "vsDays.ageOfScience"
              | "vsDays.trainHeroes"
              | "vsDays.totalMobilization"
              | "vsDays.enemyBuster",
          )
        : date;
      return {
        value: date,
        label: meta
          ? t("vsDayOption", {
              dayNumber: meta.vsDayNumber,
              dayName,
              date,
            })
          : date,
        searchText: `${date} ${dayName}`,
      };
    });
  }, [isVsPerformanceTarget, vsSafeRecordedDate, vsPeriod, t]);

  function clearActionError() {
    setError(null);
    setErrorConnectUrl(null);
  }

  function setActionError(message: string, connectUrl?: string) {
    setError(message);
    setErrorConnectUrl(connectUrl ?? null);
  }

  function openInvalidMemberPrompt(names: string[]) {
    setInvalidMemberNames(names);
    setRosterRefreshNotice(null);
  }

  async function refreshRosterFromAshed() {
    if (rosterRefreshBusy) return;
    setRosterRefreshBusy(true);
    setRosterRefreshNotice(null);
    try {
      const res = await fetch("/api/members?refresh=1");
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        members?: MemberOption[];
      };
      if (!res.ok) {
        setRosterRefreshNotice(data.error ?? t("invalidMemberRefreshFailed"));
        return;
      }
      if (Array.isArray(data.members)) {
        setMembers((current) => {
          const byId = new Map(current.map((member) => [member.id, member]));
          for (const member of data.members ?? []) {
            if (!member?.id || !member.current_name) continue;
            byId.set(member.id, {
              id: member.id,
              current_name: member.current_name,
              previous_names: member.previous_names,
            });
          }
          return [...byId.values()];
        });
      }
      setRosterRefreshNotice(t("invalidMemberRefreshed"));
    } catch {
      setRosterRefreshNotice(t("invalidMemberRefreshFailed"));
    } finally {
      setRosterRefreshBusy(false);
    }
  }

  const rematchMembers = useCallback(async () => {
    setRematching(true);
    clearActionError();
    try {
      const res = await fetch(
        `/api/tools/video-upload/${jobId}/rematch-members`,
        { method: "POST" },
      );
      const data = (await res.json()) as {
        error?: string;
        code?: string;
        connectUrl?: string;
      };
      if (!res.ok) {
        if (data.code === "ashed_not_connected") {
          const reviewPath = `/tools/video-upload/${jobId}/review`;
          stashConnectReturnPath(reviewPath);
          setActionError(
            data.error ?? tc("uploadFailed"),
            data.connectUrl ?? buildConnectHref(reviewPath),
          );
          return false;
        }
        setActionError(data.error ?? tc("uploadFailed"));
        return false;
      }
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : tc("uploadFailed"));
      return false;
    } finally {
      setRematching(false);
    }
  }, [jobId, tc]);

  const loadRef = useRef<
    (options?: { skipRematch?: boolean }) => Promise<void>
  >(() => Promise.resolve());

  const load = useCallback(
    async (options?: { skipRematch?: boolean }) => {
      const generation = ++loadGenerationRef.current;
      const evidenceEpoch = captureVsEvidenceEpoch();
      const isStale = () => generation !== loadGenerationRef.current;

      try {
        const res = await fetch(`/api/tools/video-upload/${jobId}`);
        const data = (await res.json()) as {
          error?: string;
          canProcessVideo?: boolean;
          canReprocessAdvanced?: boolean;
          job?: {
            status: string;
            fileName?: string | null;
            errorMessage?: string | null;
            allianceId?: string | null;
            boardKey?: string | null;
            hqEventId?: string | null;
            rating?: string | null;
            timingsJson?: VideoProcessTimings | null;
            passKey?: string | null;
            extractionConfigJson?: unknown;
            recordedDate?: string | null;
            vsPeriod?: VsScorePeriod;
            vsRevision?: number;
            ingestMethod?: string | null;
          };
          hasSourceVideo?: boolean;
          frameTimestamps?: FrameTimestampMap;
          scoreTargetMeta?: ScoreTargetMeta | null;
          nativeFrontlineSubmit?: boolean;
          alliance?: {
            currentId?: string | null;
            currentTag?: string | null;
            jobTag?: string | null;
            jobName?: string | null;
            ashedAllianceId?: string | null;
            stale?: boolean;
          };
          parseSession?: {
            allianceId?: string | null;
            dedupeReport?: unknown;
            desertStormMatch?: {
              outcome?: string;
              opponentServer?: string;
              opponentTag?: string;
              opponentName?: string;
              oursTotal?: number | null;
              theirsTotal?: number | null;
              filledFromOcr?: boolean;
            };
            stormCategory?: "total" | "capture" | "gathering" | "kills" | null;
            detectedEventDate?: string | null;
          };
          detectedBankContext?: DetectedBankContext | null;
          dedupeReport?: unknown;
          rows?: Array<
            ParsedRow & {
              scoreConflict?: number;
              dedupeClusterId?: string | null;
              dedupeFlag?: boolean;
            }
          >;
          members?: AshedMember[];
          scoreboardMemberOffers?: {
            canOffer?: boolean;
            offerCreate?: boolean;
            offerRename?: boolean;
          };
          expectedRowCount?: number | null;
          vsEvidence?: VsVideoEvidenceResponse | null;
          weekOpponent?: {
            opponentName: string | null;
            opponentTag: string | null;
            opponentServer: number | null;
          } | null;
          shadowPassInFlight?: boolean;
          devShadowUx?: {
            forceInadequate?: boolean;
            withholdEscapeMs?: number;
          } | null;
        };
        if (isStale()) {
          return;
        }
        if (!res.ok) {
          setJobStatus("load_error");
          setActionError(data.error ?? tc("uploadFailed"));
          return;
        }

        if (
          data.alliance?.stale &&
          !options?.skipRematch &&
          data.job?.status !== "complete" &&
          data.job?.status !== "submitting"
        ) {
          const ok = await rematchMembers();
          if (isStale()) {
            return;
          }
          if (ok) {
            await loadRef.current({ skipRematch: true });
            return;
          }
        }

        if (isStale()) {
          return;
        }

        const jobMembers = data.members ?? [];
        setMembers(
          jobMembers.map((member) => ({
            id: member.id,
            current_name: member.current_name,
            previous_names: member.previous_names,
          })),
        );
        setRosterMembers(jobMembers);
        setScoreboardOffers({
          canOffer: Boolean(data.scoreboardMemberOffers?.canOffer),
          offerCreate: Boolean(data.scoreboardMemberOffers?.offerCreate),
          offerRename: Boolean(data.scoreboardMemberOffers?.offerRename),
        });

        setJobStatus(data.job?.status ?? "unknown");
        setJobErrorMessage(data.job?.errorMessage ?? null);
        if (
          data.job?.rating === "thumbs_up" ||
          data.job?.rating === "thumbs_down"
        ) {
          setJobRating(data.job.rating);
        }
        setFileName(data.job?.fileName ?? null);
        setIsSpreadsheetIngest(data.job?.ingestMethod === "spreadsheet");
        setHasSourceVideo(
          Boolean(data.hasSourceVideo) &&
            data.job?.ingestMethod !== "spreadsheet",
        );
        setFrameTimestamps(data.frameTimestamps ?? {});
        setTimings(
          isVideoProcessTimings(data.job?.timingsJson)
            ? data.job.timingsJson
            : null,
        );
        const loadedDedupe =
          data.dedupeReport ?? data.parseSession?.dedupeReport ?? null;
        setDedupeReport(isDedupeReport(loadedDedupe) ? loadedDedupe : null);
        setDetectedBankContext(data.detectedBankContext ?? null);
        setScoreTargetMeta(data.scoreTargetMeta ?? null);
        setNativeFrontlineSubmit(data.nativeFrontlineSubmit === true);
        setExpectedRowCount(
          typeof data.expectedRowCount === "number"
            ? data.expectedRowCount
            : null,
        );
        setShadowPassInFlight(Boolean(data.shadowPassInFlight));
        setForceInadequate(Boolean(data.devShadowUx?.forceInadequate));
        setWithholdEscapeMs(
          typeof data.devShadowUx?.withholdEscapeMs === "number" &&
            data.devShadowUx.withholdEscapeMs >= 1_000
            ? data.devShadowUx.withholdEscapeMs
            : VS_SHADOW_WITHHOLD_DEFAULT_MS,
        );
        const rawServerRows = (data.rows ?? []).map((row) => ({
          ...row,
          scoreConflict: row.scoreConflict ?? 0,
          dedupeClusterId: row.dedupeClusterId ?? null,
          dedupeFlag: Boolean(row.dedupeFlag ?? row.dedupeClusterId),
        }));
        const serverRows = rawServerRows;
        const restored = restoreVideoReviewDraftIfPresent(
          jobId,
          viewMode,
          serverRows,
        );
        setRows(restored.rows);
        setServerFrontlineIssues([]);
        const loadedIsVs = data.scoreTargetMeta?.id === "vs-performance";
        const ocrMatch = data.parseSession?.desertStormMatch;
        const ocrHeader =
          ocrMatch?.filledFromOcr === true
            ? {
                outcome: isDesertStormMatchOutcome(ocrMatch.outcome)
                  ? ocrMatch.outcome
                  : "pending",
                opponentServer: ocrMatch.opponentServer ?? "",
                opponentTag: ocrMatch.opponentTag ?? "",
                opponentName: ocrMatch.opponentName ?? "",
                oursTotal: ocrMatch.oursTotal ?? null,
                theirsTotal: ocrMatch.theirsTotal ?? null,
                filledFromOcr: true,
              }
            : blankDesertStormMatchHeader();
        setMatchOursTotal(ocrHeader.oursTotal);
        setMatchTheirsTotal(ocrHeader.theirsTotal);
        setMatchFilledFromOcr(ocrHeader.filledFromOcr);
        if (
          data.parseSession?.stormCategory === "capture" ||
          data.parseSession?.stormCategory === "gathering" ||
          data.parseSession?.stormCategory === "kills" ||
          data.parseSession?.stormCategory === "total"
        ) {
          setStormCategory(data.parseSession.stormCategory);
        }
        if (restored.form) {
          setEventId(restored.form.eventId);
          setHqEventId(restored.form.hqEventId);
          setBoardKey(restored.form.boardKey);
          setTeam(restored.form.team);
          if (
            restored.form.vsPeriod === "daily" ||
            restored.form.vsPeriod === "weekly"
          ) {
            setVsPeriod(restored.form.vsPeriod);
          }
          const restoredPeriod =
            restored.form.vsPeriod === "weekly" ? "weekly" : "daily";
          setRecordedDate(
            loadedIsVs
              ? coerceVsPerformanceRecordedDate(
                  restored.form.recordedDate,
                  restoredPeriod,
                )
              : restored.form.recordedDate,
          );
          if (restored.form.bankId) {
            bankIdLockedRef.current = true;
            setBankId(restored.form.bankId);
          }
          if (
            restored.form.bankTargetMismatchResolution === "targeted" ||
            restored.form.bankTargetMismatchResolution === "video"
          ) {
            setBankTargetMismatchResolution(
              restored.form.bankTargetMismatchResolution,
            );
          }
          if (isDesertStormMatchOutcome(restored.form.matchOutcome)) {
            setMatchOutcome(restored.form.matchOutcome);
            setOpponentServer(restored.form.opponentServer ?? "");
            setOpponentTag(restored.form.opponentTag ?? "");
            setOpponentName(restored.form.opponentName ?? "");
          } else {
            setMatchOutcome(ocrHeader.outcome);
            setOpponentServer(ocrHeader.opponentServer);
            setOpponentTag(ocrHeader.opponentTag);
            setOpponentName(ocrHeader.opponentName);
          }
        } else {
          if (data.job?.hqEventId) {
            setHqEventId(data.job.hqEventId);
          }
          if (data.job?.boardKey) {
            setBoardKey(data.job.boardKey);
          }
          if (loadedIsVs) {
            // VS dates are game-server calendar, not account-local "today"
            // (Sat night officer-local can already be Sunday ST).
            const storedPeriod = data.job?.vsPeriod === "weekly" ? "weekly" : "daily";
            const revision =
              typeof data.job?.vsRevision === "number" ? data.job.vsRevision : 0;
            const evidenceContext =
              data.vsEvidence &&
              (revision === 0 || data.vsEvidence.evidence.draft != null)
                ? {
                    recordedDate: data.vsEvidence.evidence.recordedDate,
                    period: data.vsEvidence.evidence.period,
                  }
                : null;
            const effectivePeriod = evidenceContext?.period ?? storedPeriod;
            setVsPeriod(effectivePeriod);
            setVsRevision(revision);
            setRecordedDate(
              evidenceContext
                ? coerceVsPerformanceRecordedDate(evidenceContext.recordedDate, effectivePeriod)
                : data.job?.recordedDate ? coerceVsPerformanceRecordedDate(data.job.recordedDate, storedPeriod) : defaultVsPerformanceRecordedDate(storedPeriod));
          } else if (
            data.scoreTargetMeta?.id === "desert-storm" &&
            data.parseSession?.detectedEventDate &&
            !data.job?.recordedDate &&
            !presetRecordedDate
          ) {
            setRecordedDate(data.parseSession.detectedEventDate);
          }
          setMatchOutcome(ocrHeader.outcome);
          const weekOpp = data.weekOpponent;
          const useWeekOpp =
            loadedIsVs &&
            weekOpp &&
            (weekOpp.opponentName ||
              weekOpp.opponentTag ||
              weekOpp.opponentServer != null);
          if (useWeekOpp && weekOpp) {
            setOpponentServer(
              weekOpp.opponentServer != null
                ? String(weekOpp.opponentServer)
                : "",
            );
            setOpponentTag(weekOpp.opponentTag ?? "");
            setOpponentName(weekOpp.opponentName ?? "");
            setOpponentLockedFromMatchup(true);
            setOpponentUnlockEdit(false);
          } else {
            setOpponentServer(ocrHeader.opponentServer);
            setOpponentTag(ocrHeader.opponentTag);
            setOpponentName(ocrHeader.opponentName);
            setOpponentLockedFromMatchup(Boolean(
              loadedIsVs &&
                weekOpp &&
                (weekOpp.opponentName ||
                  weekOpp.opponentTag ||
                  weekOpp.opponentServer != null),
            ));
            setOpponentUnlockEdit(false);
          }
        }
        setDraftRestored(restored.restored);
        markAutosaveReady(draftDirtyVersionRef.current, restored.savedAt);
        setAllianceId(
          data.alliance?.currentId ??
            data.job?.allianceId ??
            data.parseSession?.allianceId ??
            null,
        );
        setAshedAllianceId(data.alliance?.ashedAllianceId ?? null);
        setAllianceTag(
          data.alliance?.jobTag ?? data.alliance?.currentTag ?? null,
        );
        setAllianceName(data.alliance?.jobName ?? null);
        setAllianceStale(Boolean(data.alliance?.stale));
        setCanProcessVideo(Boolean(data.canProcessVideo));
        setCanReprocessAdvanced(Boolean(data.canReprocessAdvanced));
        setJobPassKey(data.job?.passKey ?? null);
        setJobExtractionConfigJson(data.job?.extractionConfigJson ?? null);
        if (data.vsEvidence) {
          ingestVsEvidence(data.vsEvidence, evidenceEpoch);
        }
      } catch (err) {
        if (isStale()) {
          return;
        }
        setJobStatus("load_error");
        setActionError(
          err instanceof Error ? err.message : tc("connectionFailed"),
        );
      }
    },
    [captureVsEvidenceEpoch, ingestVsEvidence, jobId, markAutosaveReady, rematchMembers, setDraftRestored, tc, viewMode],
  );

  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  useEffect(() => {
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  useEffect(() => {
    if (jobStatus !== "review" && jobStatus !== "failed") return;
    void fetch(`/api/tools/video-upload/${jobId}/review-opened`, {
      method: "POST",
    }).catch(() => undefined);
  }, [jobId, jobStatus]);

  const displayJobStatus = useMemo(() => {
    const restTerminalStatuses = new Set([
      "review",
      "failed",
      "load_error",
      "complete",
      "discarded",
    ]);
    if (restTerminalStatuses.has(jobStatus)) {
      return jobStatus;
    }
    if (
      liveJob &&
      (liveJob.status === "pending_approval" ||
        liveJob.status === "queued" ||
        liveJob.status === "extracting" ||
        liveJob.status === "parsing")
    ) {
      return liveJob.status;
    }
    // REST may lag the SSE stream when OCR finishes; honor review/failed only
    // (complete/discarded from SSE while REST is still active must not exit the
    // waiting UI without a refetch). load() runs via shouldRefetchOnLiveJobStatus.
    if (liveJob && isTerminalLiveJobStatus(liveJob.status)) {
      return liveJob.status;
    }
    return jobStatus;
  }, [jobStatus, liveJob]);

  useEffect(() => {
    if (!liveJob) {
      return;
    }

    const previousStatus = liveJobStatusRef.current;
    liveJobStatusRef.current = liveJob.status;

    // Only refetch when the job transitions into review/failed (e.g. OCR just
    // finished). The SSE stream re-emits a `snapshot` on every (re)connect and
    // the provider returns a new object reference each time, so this effect
    // would otherwise run on every snapshot — re-running load() and clobbering
    // the reviewer's in-progress edits. See shouldRefetchOnLiveJobStatus.
    if (
      shouldRefetchOnLiveJobStatus(previousStatus, liveJob.status, {
        restStatus: jobStatus,
      })
    ) {
      queueMicrotask(() => {
        void load();
      });
    }
  }, [liveJob, load, jobStatus]);

  useEffect(() => {
    rosterMembersHydratedRef.current = false;
    liveJobStatusRef.current = null;
    loadGenerationRef.current = 0;
  }, [jobId]);

  // Roster review: enrich stored rows from the job-alliance local roster once
  // members arrive with the job payload (no personal Ashed credential required).
  // Also runs for empty rosters so powerLevel → heroPowerM still hydrates.
  useEffect(() => {
    if (!scoreTargetMeta?.showRosterColumns) return;
    if (rosterMembersHydratedRef.current) return;
    rosterMembersHydratedRef.current = true;
    setRows((prev) => {
      const mapped = parsedRowsToRosterReviewRows(
        prev,
        rosterMembers,
        allianceTag ?? "",
      );
      return prev.map((row) => {
        const next = mapped.find((entry) => entry.id === row.id);
        if (!next) return row;
        return {
          ...row,
          memberId: next.memberId,
          memberName: next.memberName,
          matchConfidence: next.matchConfidence,
          matchMethod: next.matchMethod ?? row.matchMethod,
          allianceRank: next.allianceRank,
          heroPowerM: next.heroPowerM,
          memberLevel: next.memberLevel,
          profession: next.profession,
          allianceRankTitle: null,
        };
      });
    });
  }, [allianceTag, rosterMembers, scoreTargetMeta?.showRosterColumns]);

  const eventTypeLabel = scoreTargetMeta?.labelKey
    ? tNav(scoreTargetMeta.labelKey)
    : "";

  useEffect(() => {
    if (!scoreTargetMeta) return;
    const meta = scoreTargetMeta;
    const controller = new AbortController();

    void (async () => {
      try {
        setEventPickerError(null);
        if (meta.usesHqEvents) {
          if (!allianceId) return;
          const res = await fetch(
            `/api/hq-events?scoreTarget=${encodeURIComponent(meta.id)}`,
            { signal: controller.signal },
          );
          if (controller.signal.aborted) return;
          if (!res.ok) {
            if (isFrontlineBreakthroughVideoTarget(meta.id)) {
              setActionError(t("eventLoadFailed"));
              setEventPickerError(t("eventLoadFailed"));
            }
            return;
          }
          const data = (await res.json()) as {
            events?: Array<{
              id: string;
              name: string;
              startDate?: string | null;
              endDate?: string | null;
            }>;
          };
          if (controller.signal.aborted) return;
          const list = (data.events ?? []).map((ev) => ({
            id: ev.id,
            label: formatHqEventOptionLabel({
              eventTypeLabel,
              event: ev,
              locale,
              timezoneId,
            }),
          }));
          setEvents(list);
          if (list[0] && !hqEventId) {
            setHqEventId(list[0].id);
          }
          return;
        }

        if (!meta.eventEntity) {
          if (!controller.signal.aborted) setEvents([]);
          return;
        }

        // Ashed entity queries must use the Ashed alliance id, not the HQ pk.
        const queryAllianceId = ashedAllianceId;
        if (!queryAllianceId) {
          if (!controller.signal.aborted) setEvents([]);
          return;
        }

        const q = encodeURIComponent(
          JSON.stringify({ alliance_id: queryAllianceId }),
        );
        const res = await fetch(
          `/api/bff/v1/entities/${meta.eventEntity}?q=${q}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (!res.ok) {
          if (isFrontlineBreakthroughVideoTarget(meta.id)) {
            setActionError(t("eventLoadFailed"));
            setEventPickerError(t("eventLoadFailed"));
          }
          return;
        }
        const data = (await res.json()) as AshedEventLike[];
        if (controller.signal.aborted) return;
        const built = buildReviewAshedEventOptions({
          events: data,
          recordedDate,
          eventTypeLabel,
          locale,
          timezoneId,
        });
        setEvents(built.options);
        setEventId(built.selectedEventId);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (
          !controller.signal.aborted &&
          isFrontlineBreakthroughVideoTarget(meta.id)
        ) {
          setActionError(t("eventLoadFailed"));
          setEventPickerError(t("eventLoadFailed"));
        }
      }
    })();

    return () => controller.abort();
  }, [
    allianceId,
    ashedAllianceId,
    scoreTargetMeta,
    hqEventId,
    eventTypeLabel,
    locale,
    timezoneId,
    recordedDate,
    t,
    eventListRetryNonce,
  ]);

  useEffect(() => {
    if (!isWeeklyVsUpload) {
      const frame = requestAnimationFrame(() => {
        setVsDay6CoverageTotals(null);
      });
      return () => cancelAnimationFrame(frame);
    }

    if (viewMode !== "review") {
      return;
    }

    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(
          `/api/tools/video-upload/${jobId}/vs-day6-totals?recordedDate=${encodeURIComponent(vsSafeRecordedDate)}`,
          { signal: controller.signal },
        );
        if (!res.ok) {
          if (!controller.signal.aborted) {
            setVsDay6CoverageTotals(null);
          }
          return;
        }
        const data = (await res.json()) as {
          totals?: Record<string, VsDay6Coverage>;
        };
        if (!controller.signal.aborted) {
          setVsDay6CoverageTotals(data.totals ?? {});
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setVsDay6CoverageTotals(null);
        }
      }
    })();

    return () => controller.abort();
  }, [viewMode, isWeeklyVsUpload, jobId, vsSafeRecordedDate]);

  useEffect(() => {
    if (!scoreTargetMeta?.showBankSelector) return;
    void (async () => {
      const res = await fetch("/api/banks");
      if (!res.ok) return;
      const data = (await res.json()) as {
        banks?: BankWithSlips[];
        bankCityListImportedAt?: string | null;
      };
      const list = data.banks ?? [];
      setBanks(list);
      setBankCityListImportedAt(data.bankCityListImportedAt ?? null);
      const preferredId = readPreferredDepositSlipBankId();
      // Keep deep-link upload target even when draft restore locked bankId.
      if (preferredId != null) {
        setUploadTargetBankId(preferredId);
      }
      // Draft / officer / preferred upload context wins over OCR auto-align.
      if (bankIdLockedRef.current) return;
      const preferred =
        preferredId != null
          ? list.find((bank) => bank.id === preferredId)
          : undefined;
      if (preferred) {
        bankIdLockedRef.current = true;
        setBankId(preferred.id);
        return;
      }
      // Video-detected server/X/Y coords take priority over "first bank in
      // the list" — they point at the bank the deposit slip actually came from.
      // Re-apply when context arrives after an earlier default selection.
      const match = matchDetectedBankContextToBanks(detectedBankContext, list);
      if (match.kind === "matched") {
        setBankId(match.bankId);
        return;
      }
      if (!bankId && list[0]) {
        setBankId(list[0].id);
      }
    })();
  }, [scoreTargetMeta?.showBankSelector, bankId, detectedBankContext]);

  useEffect(() => {
    if (!scoreTargetMeta?.showBankSelector || !bankId.trim()) return;
    void fetch(`/api/tools/video-upload/${jobId}/bank-context`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bankId }),
    });
  }, [bankId, jobId, scoreTargetMeta?.showBankSelector]);

  useEffect(() => {
    const groupFetchStatuses = new Set(["review", "complete", "discarded"]);
    if (!groupFetchStatuses.has(jobStatus)) return;

    let cancelled = false;
    let stopPolling = false;
    let comparisonWaitPolls = 0;

    const fetchGroup = async () => {
      let data: GroupInfo;
      try {
        const res = await fetch(`/api/tools/video-upload/${jobId}/group`);
        if (!res.ok || cancelled) return;
        data = (await res.json()) as GroupInfo;
      } catch {
        // Transient network failure — the next poll (if any) retries.
        return;
      }
      if (cancelled) return;
      setGroupInfo(data);

      // Ignore empty/error-shaped payloads so a failed poll cannot clobber the
      // job-route shadowPassInFlight flag and drop the withhold gate early.
      if (!data.group) {
        return;
      }

      const shadowPass = data.passes.find((pass) => pass.passRole === "shadow");
      if (shadowPass) {
        setShadowPassInFlight(!isShadowPassTerminalStatus(shadowPass.status));
      } else {
        setShadowPassInFlight(false);
      }

      // Keep polling only while it can still change what we show: a running
      // shadow (withhold gate) or a finished shadow whose comparison has not
      // been written yet (comparison prompt). Otherwise stop the interval.
      if (!shadowPass) {
        stopPolling = true;
      } else if (isShadowPassTerminalStatus(shadowPass.status)) {
        const waitingForComparison =
          (shadowPass.status === "review" ||
            shadowPass.status === "complete") &&
          !data.group?.comparisonJson;
        comparisonWaitPolls += 1;
        stopPolling =
          !waitingForComparison ||
          comparisonWaitPolls > SHADOW_COMPARISON_WAIT_MAX_POLLS;
      } else {
        comparisonWaitPolls = 0;
        stopPolling = false;
      }

      const comp = data.group?.comparisonJson;
      if (
        viewMode === "review" &&
        jobStatus === "review" &&
        comp?.recommendedJobId &&
        comp.recommendedJobId !== data.group?.selectedJobId &&
        !comparisonDismissed
      ) {
        setShowComparisonPrompt(true);
      }
    };

    void fetchGroup();

    const shouldPoll =
      viewMode === "review" &&
      jobStatus === "review" &&
      scoreTargetMeta?.id === "vs-performance";
    const intervalId = shouldPoll
      ? window.setInterval(() => {
          if (stopPolling) {
            window.clearInterval(intervalId);
            return;
          }
          void fetchGroup();
        }, 3_000)
      : undefined;

    return () => {
      cancelled = true;
      if (intervalId != null) window.clearInterval(intervalId);
    };
  }, [
    jobId,
    jobStatus,
    comparisonDismissed,
    viewMode,
    scoreTargetMeta?.id,
  ]);

  const uniqueActiveRowCount = useMemo(
    () => rows.filter((row) => !row.deleted).length,
    [rows],
  );

  const shadowPassStillRunning = useMemo(() => {
    const shadowPass = groupInfo?.passes.find(
      (pass) => pass.passRole === "shadow",
    );
    if (shadowPass) {
      return !isShadowPassTerminalStatus(shadowPass.status);
    }
    return shadowPassInFlight;
  }, [groupInfo, shadowPassInFlight]);

  const shadowWithholdEscaped =
    shadowWithholdEscapedByJob.get(jobId) ?? false;

  const shouldWithholdForShadow = useMemo(() => {
    if (viewMode !== "review") return false;
    if (jobStatus !== "review") return false;
    if (scoreTargetMeta?.id !== "vs-performance") return false;
    if (shadowWithholdEscaped) return false;
    if (
      !isPrimaryParseInadequate({
        activeRowCount: uniqueActiveRowCount,
        expectedRows: expectedRowCount,
        forceInadequate,
      })
    ) {
      return false;
    }
    return shadowPassStillRunning;
  }, [
    viewMode,
    jobStatus,
    scoreTargetMeta?.id,
    uniqueActiveRowCount,
    expectedRowCount,
    forceInadequate,
    shadowPassStillRunning,
    shadowWithholdEscaped,
  ]);

  useEffect(() => {
    const candidate =
      viewMode === "review" &&
      jobStatus === "review" &&
      scoreTargetMeta?.id === "vs-performance" &&
      isPrimaryParseInadequate({
        activeRowCount: uniqueActiveRowCount,
        expectedRows: expectedRowCount,
        forceInadequate,
      }) &&
      shadowPassStillRunning;

    if (!candidate) {
      withholdStartByJobRef.current.delete(jobId);
      return;
    }

    let start = withholdStartByJobRef.current.get(jobId);
    if (start == null) {
      start = Date.now();
      withholdStartByJobRef.current.set(jobId, start);
    }
    const elapsed = Date.now() - start;
    const remaining = withholdEscapeMs - elapsed;
    const markEscaped = () => {
      setShadowWithholdEscapedByJob((prev) => new Map(prev).set(jobId, true));
    };
    if (remaining <= 0) {
      markEscaped();
      return;
    }
    const timeoutId = window.setTimeout(markEscaped, remaining);
    return () => window.clearTimeout(timeoutId);
  }, [
    jobId,
    viewMode,
    jobStatus,
    scoreTargetMeta?.id,
    uniqueActiveRowCount,
    expectedRowCount,
    forceInadequate,
    shadowPassStillRunning,
    withholdEscapeMs,
  ]);

  const updateGroupSelection = useCallback(
    async (
      patch: { selectedJobId?: string; accuracyJobId?: string },
      busyKey?: string,
    ) => {
      if (!groupInfo?.group) return false;
      setGroupActionBusy(busyKey ?? "group");
      try {
        const res = await fetch(
          `/api/tools/video-upload/groups/${groupInfo.group.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patch),
          },
        );
        if (!res.ok) {
          const data = (await res.json()) as { error?: string };
          setActionError(data.error ?? tc("uploadFailed"));
          return false;
        }
        return true;
      } finally {
        setGroupActionBusy(null);
      }
    },
    [groupInfo, tc],
  );

  const canComparePasses = useMemo(
    () =>
      (groupInfo?.group?.comparisonJson?.passes.length ?? 0) >= 2,
    [groupInfo],
  );

  const openComparisonSheet = useCallback(() => {
    setShowComparisonSheet(true);
    const url = new URL(window.location.href);
    url.searchParams.set("compare", "1");
    window.history.replaceState({}, "", url);
  }, []);

  const closeComparisonSheet = useCallback(() => {
    setShowComparisonSheet(false);
    const url = new URL(window.location.href);
    url.searchParams.delete("compare");
    window.history.replaceState({}, "", url);
  }, []);

  useEffect(() => {
    if (!canComparePasses) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("compare") !== "1") return;
    const frame = requestAnimationFrame(() => setShowComparisonSheet(true));
    return () => cancelAnimationFrame(frame);
  }, [canComparePasses, jobId, groupInfo]);

  const handleUseBetterPass = useCallback(async () => {
    const comp = groupInfo?.group?.comparisonJson;
    const recommendedId = comp?.recommendedJobId;
    if (!recommendedId || !groupInfo?.group) return;
    const ok = await updateGroupSelection(
      { selectedJobId: recommendedId },
      "better-pass",
    );
    if (!ok) return;
    setShowComparisonPrompt(false);
    setComparisonDismissed(true);
    window.location.href = `/tools/video-upload/${recommendedId}/review`;
  }, [groupInfo, updateGroupSelection]);

  const zeroScoreWarningDisabled = isZeroScoreWarningDisabled(
    scoreTargetMeta?.id ?? "",
  );

  const blankSupersededRowIds = useMemo(() => {
    if (
      scoreTargetMeta?.showRosterColumns ||
      scoreTargetMeta?.showDepositSlipColumns ||
      scoreTargetMeta?.showScoreColumn === false ||
      isFrontlineTarget
    ) {
      return new Set<string>();
    }
    return blankScoreSupersededRowIds(rows.filter((r) => !r.deleted));
  }, [
    rows,
    scoreTargetMeta?.showRosterColumns,
    scoreTargetMeta?.showDepositSlipColumns,
    scoreTargetMeta?.showScoreColumn,
    isFrontlineTarget,
  ]);

  const activeRows = useMemo(
    () =>
      rows.filter((r) => !r.deleted && !blankSupersededRowIds.has(r.id)),
    [rows, blankSupersededRowIds],
  );

  const depositSlipDisplayRows = useMemo(() => {
    if (!scoreTargetMeta?.showDepositSlipColumns) return activeRows;
    return mergeDepositSlipDisplayEnhancements(activeRows, {
      fillMissingDepositAmounts: videoReviewSettings.fillMissingDepositAmounts,
      fillMissingDepositTimes: videoReviewSettings.fillMissingDepositTimes,
    });
  }, [
    activeRows,
    scoreTargetMeta?.showDepositSlipColumns,
    videoReviewSettings.fillMissingDepositAmounts,
    videoReviewSettings.fillMissingDepositTimes,
  ]);

  const depositSlipDisplayRowsById = useMemo(
    () => new Map(depositSlipDisplayRows.map((row) => [row.id, row])),
    [depositSlipDisplayRows],
  );

  const depositSlipRowsForUi =
    scoreTargetMeta?.showDepositSlipColumns ? depositSlipDisplayRows : activeRows;

  const depositSlipHeroMetrics = useMemo(() => {
    if (!scoreTargetMeta?.showDepositSlipColumns || !bankId) return null;
    return computeDepositSlipReviewHeroMetrics({
      bank: selectedBank,
      reviewRows: depositSlipRowsForUi,
      allianceCityListImportedAt: bankCityListImportedAt,
    });
  }, [
    scoreTargetMeta?.showDepositSlipColumns,
    bankId,
    selectedBank,
    depositSlipRowsForUi,
    bankCityListImportedAt,
  ]);

  const activeRowById = useMemo(
    () => new Map(activeRows.map((row) => [row.id, row])),
    [activeRows],
  );

  const issueNavScrollOffsetPx = reviewIssueNavScrollOffsetPx({
    previewOpen,
    placement: effectivePreviewPlacement,
    dockHeightPx: previewDockHeightPx,
  });

  const scrollToDepositSlipRow = useCallback(
    (rowId: string) => {
      scrollToReviewRow(rowId, issueNavScrollOffsetPx);
    },
    [issueNavScrollOffsetPx],
  );

  // Keep load order and explicit Sort leaderboard order. Re-sorting on each
  // score keystroke moves the row under the caret; the # column still updates.
  const filteredRows = useMemo(() => {
    if (!filterQuery.trim()) return activeRows;
    const query = filterQuery.toLowerCase();
    return activeRows.filter(
      (r) =>
        r.ocrName.toLowerCase().includes(query) ||
        (r.memberName?.toLowerCase().includes(query) ?? false),
    );
  }, [activeRows, filterQuery]);

  useEffect(() => {
    const rowId = pendingAddedRowIdRef.current;
    if (!rowId) return;
    const frame = requestAnimationFrame(() => {
      if (pendingAddedRowIdRef.current !== rowId) return;
      pendingAddedRowIdRef.current = null;
      scrollToReviewRow(rowId, issueNavScrollOffsetPx);
      const escaped =
        typeof CSS !== "undefined" && "escape" in CSS
          ? CSS.escape(rowId)
          : rowId.replace(/"/g, '\\"');
      const rowEl = document.querySelector(
        `[data-review-row-id="${escaped}"]`,
      );
      rowEl
        ?.querySelector<HTMLInputElement>("[data-review-score-input]")
        ?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [rows, issueNavScrollOffsetPx]);

  const reviewFilterCount = useMemo(() => {
    if (scoreTargetMeta?.showDepositSlipColumns) {
      return {
        shown: depositSlipVisibleRowIds.length,
        total: activeRows.length,
      };
    }
    return {
      shown: filteredRows.length,
      total: activeRows.length,
    };
  }, [
    scoreTargetMeta?.showDepositSlipColumns,
    depositSlipVisibleRowIds.length,
    filteredRows.length,
    activeRows.length,
  ]);

  const reviewLeaderboardRankById = useMemo(() => {
    if (!scoreTargetMeta?.showReviewRowNumber) return null;
    return reviewLeaderboardRankByScoreDesc(activeRows);
  }, [activeRows, scoreTargetMeta?.showReviewRowNumber]);

  const onDepositSlipVisibleRowIdsChange = useCallback(
    (ids: readonly string[]) => {
      setDepositSlipVisibleRowIds((prev) => {
        if (
          prev.length === ids.length &&
          prev.every((id, index) => id === ids[index])
        ) {
          return prev;
        }
        return [...ids];
      });
    },
    [],
  );

  // Deposit-slip table applies a broader filter + its own sort; Follow-me must
  // interpolate over that visible order, not the parent name/member filter.
  const followMeRows = useMemo(() => {
    if (!scoreTargetMeta?.showDepositSlipColumns) {
      return filteredRows;
    }
    const byId = new Map(depositSlipRowsForUi.map((row) => [row.id, row]));
    return depositSlipVisibleRowIds
      .map((id) => byId.get(id))
      .filter((row): row is ParsedRow => row != null);
  }, [
    scoreTargetMeta?.showDepositSlipColumns,
    filteredRows,
    depositSlipRowsForUi,
    depositSlipVisibleRowIds,
  ]);

  const closePreview = useCallback(() => {
    setPreviewOpen(false);
    setPreviewFollowMe(false);
  }, [setPreviewOpen, setPreviewFollowMe]);

  const togglePreviewOpen = useCallback(() => {
    setPreviewOpen((open) => {
      if (open) setPreviewFollowMe(false);
      return !open;
    });
  }, [setPreviewOpen, setPreviewFollowMe]);

  const openRowVideoPreview = useCallback(
    (row: ParsedRow) => {
      const seconds = previewSeekSecondsForFrame(
        row.frameIndex,
        frameTimestamps,
      );
      if (seconds == null) return;
      setPreviewSeekRequest((prev) => ({
        seconds,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
      setPreviewOpen(true);
    },
    [frameTimestamps, setPreviewOpen],
  );

  const secondsForFollowRow = useCallback(
    (row: ParsedRow) =>
      hasSourceVideo
        ? previewSeekSecondsForFrame(row.frameIndex, frameTimestamps)
        : null,
    [hasSourceVideo, frameTimestamps],
  );

  // Scrub the already-open preview imperatively so per-scroll-frame follow-me
  // seeks don't re-render the whole review tree.
  const seekFollowSeconds = useCallback((seconds: number) => {
    previewSeekControllerRef.current?.seek(seconds);
  }, []);

  const onDepositSlipSortKeyChange = useCallback(
    (next: DepositSlipVisibleSortKey) => {
      setDepositSlipSortKey(next);
      if (!depositSlipFollowMeCompatible(next)) {
        setPreviewFollowMe(false);
      }
    },
    [setPreviewFollowMe],
  );

  // Follow-me for any non-roster review table that registers row anchors
  // (score leaderboards and deposit-slip history). Deposit-slip Follow-me is
  // only meaningful sorted by depositAt — commander sort has unrelated frame
  // times as visual neighbors.
  const scoreTableFollowMeEnabled =
    hasSourceVideo &&
    !scoreTargetMeta?.showRosterColumns &&
    previewFollowMe &&
    previewOpen &&
    (!scoreTargetMeta?.showDepositSlipColumns ||
      depositSlipFollowMeCompatible(depositSlipSortKey));

  const {
    registerFollowAnchor,
    activeFollowMeRowId,
    activateFollowMeRow,
  } = useVideoReviewFollowMe({
    enabled: scoreTableFollowMeEnabled,
    rows: followMeRows,
    secondsForRow: secondsForFollowRow,
    onSeekSeconds: seekFollowSeconds,
    previewOpen,
    previewPlacement: effectivePreviewPlacement,
    dockHeightPx: previewDockHeightPx,
  });

  useEffect(() => {
    if (scoreTableFollowMeEnabled || depositSlipPreviewMode !== "frames") return;
    const frame = requestAnimationFrame(() => {
      setDepositSlipPreviewMode("video");
    });
    return () => cancelAnimationFrame(frame);
  }, [scoreTableFollowMeEnabled, depositSlipPreviewMode]);

  // Open the source preview when landing on a review job that has video (once per
  // job visit). Users can still close it during the session; revisiting or
  // refreshing the page opens it again.
  useEffect(() => {
    if (!hasSourceVideo) return;
    if (previewAutoOpenedForJobRef.current === jobId) return;
    previewAutoOpenedForJobRef.current = jobId;
    setPreviewOpen(true);
  }, [hasSourceVideo, jobId, setPreviewOpen]);

  const matchedCount = activeRows.filter((r) => r.memberId).length;
  const showScoreboardMemberActions =
    viewMode === "review" &&
    Boolean(scoreTargetMeta) &&
    scoreTargetMeta?.showScoreColumn !== false &&
    !scoreTargetMeta?.showRosterColumns &&
    !scoreTargetMeta?.showDepositSlipColumns;
  const scoreboardCreateIds = useMemo(
    () =>
      showScoreboardMemberActions
        ? scoreboardCreateRowIds(activeRows, scoreboardOffers.offerCreate)
        : [],
    [
      activeRows,
      scoreboardOffers.offerCreate,
      showScoreboardMemberActions,
    ],
  );
  const scoreboardRenameIds = useMemo(
    () =>
      showScoreboardMemberActions
        ? scoreboardRenameRowIds(
            activeRows,
            members,
            scoreboardOffers.offerRename,
          )
        : [],
    [
      activeRows,
      members,
      scoreboardOffers.offerRename,
      showScoreboardMemberActions,
    ],
  );

  const desertStormRowSumCheck = useMemo(() => {
    if (!scoreTargetMeta?.showMatchOutcome) return null;
    return compareDesertStormRowSumToTeamTotal({
      teamTotal: matchOursTotal,
      scores: activeRows.map((row) => row.score),
    });
  }, [activeRows, matchOursTotal, scoreTargetMeta?.showMatchOutcome]);

  const scoreDuplicateMemberIssues = useMemo(
    () =>
      findDuplicateMemberAssignments(
        activeRows.map((row) => ({
          id: row.id,
          memberId: row.memberId,
          memberName: row.memberName,
          ocrName: row.ocrName,
        })),
      ),
    [activeRows],
  );

  const scoreConflictGroups = useMemo(
    () => {
      if (scoreTargetMeta?.showScoreColumn === false || isFrontlineTarget) {
        return [];
      }
      return liveScoreConflictGroups(
        activeRows.map((row) => ({
          id: row.id,
          memberId: row.memberId,
          ocrName: row.ocrName,
          score: row.score,
        })),
        allianceTag,
      );
    },
    [
      activeRows,
      allianceTag,
      scoreTargetMeta?.showScoreColumn,
      isFrontlineTarget,
    ],
  );

  const liveScoreConflictIds = useMemo(
    () => {
      if (scoreTargetMeta?.showScoreColumn === false) {
        return new Set<string>();
      }
      if (isFrontlineTarget) {
        return frontlineConflictRowIds(
          activeRows.map((row) => ({
            id: row.id,
            ocrName: row.ocrName,
            memberId: row.memberId,
            frontlineStage: frontlineEffectiveStage(row),
            score: row.score,
            rank: frontlineEffectiveRank(row),
          })),
          allianceTag,
        );
      }
      return new Set(scoreConflictGroups.flatMap((group) => group.conflictRowIds));
    },
    [
      activeRows,
      allianceTag,
      scoreTargetMeta?.showScoreColumn,
      isFrontlineTarget,
      scoreConflictGroups,
    ],
  );

  const frontlineServerIssueRowIds = useMemo(
    () =>
      isFrontlineTarget
        ? new Set(serverFrontlineIssues.map((issue) => issue.id))
        : new Set<string>(),
    [isFrontlineTarget, serverFrontlineIssues],
  );

  const frontlineInvalidRowIds = useMemo(() => {
    if (!isFrontlineTarget) return new Set<string>();
    const ids = new Set<string>(frontlineServerIssueRowIds);
    for (const row of activeRows) {
      if (frontlineClientRowIssues(row).length > 0) {
        ids.add(row.id);
      }
    }
    return ids;
  }, [activeRows, frontlineServerIssueRowIds, isFrontlineTarget]);

  const scoreGhostClusters = useMemo(() => {
    if (
      isFrontlineTarget ||
      scoreTargetMeta?.showRosterColumns ||
      scoreTargetMeta?.showDepositSlipColumns ||
      scoreTargetMeta?.showScoreColumn === false
    ) {
      return [];
    }
    return findScoreGhostClusters(
      activeRows.map((row) => ({
        id: row.id,
        ocrName: row.ocrName,
        score: row.score,
        memberId: row.memberId,
        memberName: row.memberName,
        frameIndex: row.frameIndex,
        deleted: row.deleted,
      })),
    );
  }, [activeRows, scoreTargetMeta, isFrontlineTarget]);

  const scoreGhostDiscardRowIds = useMemo(
    () => scoreGhostRowIdsToDiscard(scoreGhostClusters),
    [scoreGhostClusters],
  );

  const scoreGhostKeeperRowIds = useMemo(
    () => new Set(scoreGhostClusters.map((cluster) => cluster.keeperRowId)),
    [scoreGhostClusters],
  );

  const rosterValidation = useRosterReviewValidation(
    activeRows.map((row) => ({
      id: row.id,
      ocrName: row.ocrName,
      allianceRank: row.allianceRank ?? null,
      heroPowerM: row.heroPowerM ?? null,
      memberLevel: row.memberLevel ?? null,
      profession: row.profession ?? null,
      frameIndex: row.frameIndex,
      memberId: row.memberId,
      memberName: row.memberName,
      matchConfidence: row.matchConfidence,
      deleted: row.deleted,
      matchMethod: row.matchMethod,
    })),
    { existingMemberCount: rosterMembers.length },
  );

  const depositSlipValidation = useDepositSlipReviewValidation(
    depositSlipRowsForUi.map((row) => ({
      id: row.id,
      ocrName: row.ocrName,
      score: row.score,
      powerLevel: row.powerLevel ?? null,
      memberLevel: row.memberLevel ?? null,
      profession: row.profession ?? null,
      allianceRankTitle: row.allianceRankTitle ?? null,
      rosterRankRaw: row.rosterRankRaw ?? null,
      frameIndex: row.frameIndex,
      dedupeClusterId: row.dedupeClusterId ?? null,
      dedupeFlag: row.dedupeFlag,
      deleted: row.deleted,
    })),
    dedupeReport,
  );

  const followMeFrameIndex = useMemo(() => {
    if (!activeFollowMeRowId) return null;
    return activeRowById.get(activeFollowMeRowId)?.frameIndex ?? null;
  }, [activeFollowMeRowId, activeRowById]);

  const scoreDuplicateRowIds = useMemo(
    () => duplicateMemberRowIds(scoreDuplicateMemberIssues),
    [scoreDuplicateMemberIssues],
  );

  const duplicateMemberIssues = scoreTargetMeta?.showRosterColumns
    ? rosterValidation.duplicateMemberIssues
    : scoreTargetMeta?.showDepositSlipColumns
      ? depositSlipValidation.duplicateMemberIssues
      : scoreDuplicateMemberIssues;

  const duplicateRowIds = scoreTargetMeta?.showRosterColumns
    ? rosterValidation.duplicateRowIds
    : scoreTargetMeta?.showDepositSlipColumns
      ? depositSlipValidation.duplicateRowIds
      : scoreDuplicateRowIds;

  const reviewSiblingGroups = useMemo(
    () =>
      mergeSiblingGroups([
        ...duplicateMemberIssues.map((issue) => issue.rowIds),
        ...scoreConflictGroups.map((group) => group.rowIds),
      ]),
    [duplicateMemberIssues, scoreConflictGroups],
  );

  const reviewTableRows = useMemo(
    () => groupSiblingRowsTogether(filteredRows, reviewSiblingGroups),
    [filteredRows, reviewSiblingGroups],
  );

  const allReviewRowIds = useMemo(() => {
    if (scoreTargetMeta?.showDepositSlipColumns) {
      return depositSlipRowsForUi.map((row) => row.id);
    }
    return groupSiblingRowsTogether(activeRows, reviewSiblingGroups).map(
      (row) => row.id,
    );
  }, [
    scoreTargetMeta?.showDepositSlipColumns,
    depositSlipRowsForUi,
    activeRows,
    reviewSiblingGroups,
  ]);

  const reviewProblemRowIds = useMemo(() => {
    if (scoreTargetMeta?.showRosterColumns) {
      return buildRosterReviewProblemRowIds(
        allReviewRowIds,
        activeRows.map((row) => ({
          id: row.id,
          ocrName: row.ocrName,
          allianceRank: row.allianceRank ?? null,
          memberId: row.memberId,
          memberName: row.memberName,
          matchConfidence: row.matchConfidence,
          matchMethod: row.matchMethod,
          dedupeClusterId: row.dedupeClusterId ?? null,
          deleted: row.deleted,
        })),
        {
          duplicateRowIds,
          unmatchedRowIds: rosterValidation.unmatchedRowIds,
          existingMemberCount: rosterMembers.length,
        },
      );
    }
    if (scoreTargetMeta?.showDepositSlipColumns) {
      return buildDepositSlipReviewProblemRowIds(
        allReviewRowIds,
        depositSlipRowsForUi as DepositSlipReviewValidationRow[],
        dedupeReport,
      );
    }
    const rowsById = new Map(
      activeRows.map((row) => [
        row.id,
        {
          id: row.id,
          memberId: row.memberId,
          score: row.score,
          scoreConflict: liveScoreConflictIds.has(row.id),
        },
      ]),
    );
    const scoreProblemIds = buildScoreReviewProblemRowIds(
      allReviewRowIds,
      rowsById,
      {
        duplicateRowIds,
        zeroScoreWarningDisabled,
      },
    );
    if (!isFrontlineTarget) return scoreProblemIds;
    const problemIds = new Set([
      ...scoreProblemIds,
      ...frontlineInvalidRowIds,
    ]);
    return allReviewRowIds.filter((id) => problemIds.has(id));
  }, [
    scoreTargetMeta?.showRosterColumns,
    scoreTargetMeta?.showDepositSlipColumns,
    allReviewRowIds,
    activeRows,
    duplicateRowIds,
    rosterValidation.unmatchedRowIds,
    rosterMembers.length,
    depositSlipRowsForUi,
    dedupeReport,
    zeroScoreWarningDisabled,
    liveScoreConflictIds,
    isFrontlineTarget,
    frontlineInvalidRowIds,
  ]);

  const scrollToReviewProblemRow = useCallback(
    (rowId: string) => {
      const filter = filterQuery.trim().toLowerCase();
      const rowVisible = scoreTargetMeta?.showDepositSlipColumns
        ? depositSlipVisibleRowIds.includes(rowId)
        : activeRows.some(
            (row) =>
              row.id === rowId &&
              (!filter ||
                row.ocrName.toLowerCase().includes(filter) ||
                (row.memberName?.toLowerCase().includes(filter) ?? false)),
          );

      if (!rowVisible && filter) {
        setFilterQuery("");
        requestAnimationFrame(() => {
          requestAnimationFrame(() =>
            scrollToReviewRow(rowId, issueNavScrollOffsetPx),
          );
        });
        return;
      }
      scrollToReviewRow(rowId, issueNavScrollOffsetPx);
    },
    [
      scoreTargetMeta?.showDepositSlipColumns,
      depositSlipVisibleRowIds,
      activeRows,
      filterQuery,
      issueNavScrollOffsetPx,
    ],
  );

  const {
    currentIndex: reviewProblemNavIndex,
    goToNext: goToNextReviewProblem,
    goToPrev: goToPrevReviewProblem,
  } = useReviewIssueNav(reviewProblemRowIds, scrollToReviewProblemRow);

  const hasScoreConflicts =
    scoreTargetMeta?.showScoreColumn !== false && liveScoreConflictIds.size > 0;
  const hasDuplicateMembers = duplicateMemberIssues.length > 0;
  const hasDuplicateOcrNames =
    scoreTargetMeta?.showRosterColumns && rosterValidation.hasDuplicateOcrNames;
  const hasUnresolvedNameMismatches =
    scoreTargetMeta?.showRosterColumns &&
    rosterValidation.hasUnresolvedNameMismatches;

  const rosterLowQuality = useMemo(() => {
    if (!scoreTargetMeta?.showRosterColumns) return false;
    return isLowQualityRosterParse(
      activeRows.map((row) => ({
        extractedName: row.ocrName,
        allianceRank: (row.allianceRank ?? 3) as 1 | 2 | 3 | 4 | 5,
        heroPowerM: row.heroPowerM ?? undefined,
        memberLevel: row.memberLevel ?? undefined,
        layout: "rank_list" as const,
      })),
    ).lowQuality;
  }, [activeRows, scoreTargetMeta?.showRosterColumns]);
  const needsEventPicker =
    scoreTargetMeta?.usesHqEvents ||
    Boolean(scoreTargetMeta?.eventEntity);
  const needsBoardPicker =
    scoreTargetMeta?.leaderboardModel === "multi-board";
  const selectedEventId = scoreTargetMeta?.usesHqEvents ? hqEventId : eventId;

  // For non-HQ-native event targets, submit resolve-or-creates the Ashed
  // event for recordedDate. Empty lists and the auto-create sentinel both
  // count as ready.
  const eventGateSatisfied =
    !needsEventPicker ||
    selectedEventId !== "" ||
    (!scoreTargetMeta?.usesHqEvents &&
      (events.length === 0 || isAshedEventAutoCreateId(selectedEventId)));


  const submitReadinessStatus =
    liveJob?.status === "submitting" ? "submitting" : displayJobStatus;

  const addRowDisabled =
    !!addingRowBusy || submitReadinessStatus === "submitting";

  const duplicateMembersBlockSubmit =
    hasDuplicateMembers && !scoreTargetMeta?.showDepositSlipColumns;

  const comparisonRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          !row.deleted &&
          !scoreGhostDiscardRowIds.has(row.id) &&
          !blankSupersededRowIds.has(row.id),
      ),
    [rows, scoreGhostDiscardRowIds, blankSupersededRowIds],
  );

  const comparisonComplete = useMemo(
    () =>
      !duplicateMembersBlockSubmit &&
      !hasDuplicateOcrNames &&
      !hasUnresolvedNameMismatches &&
      comparisonRows.every((row) => row.memberId != null),
    [
      comparisonRows,
      duplicateMembersBlockSubmit,
      hasDuplicateOcrNames,
      hasUnresolvedNameMismatches,
    ],
  );

  const frontlineBlockers =
    isFrontlineTarget &&
    activeRows.some(
      (row) =>
        !row.memberId ||
        frontlineInvalidRowIds.has(row.id) ||
        liveScoreConflictIds.has(row.id),
    );

  const hasSubmittableFrontlineDeletion =
    isFrontlineTarget &&
    nativeFrontlineSubmit &&
    submitReadinessStatus === "complete" &&
    rows.some((row) => row.deleted === 1);

  const canSubmit =
    isVideoJobReadyForSubmit(submitReadinessStatus) &&
    (activeRows.length > 0 || hasSubmittableFrontlineDeletion) &&
    eventGateSatisfied &&
    !frontlineBlockers &&
    (!needsBoardPicker || boardKey) &&
    (!scoreTargetMeta?.showBankSelector || Boolean(bankId)) &&
    !duplicateMembersBlockSubmit &&
    !hasDuplicateOcrNames &&
    !hasUnresolvedNameMismatches &&
    !submitting &&
    !(
      scoreTargetMeta?.maxSubmitRows != null &&
      activeRows.length > scoreTargetMeta.maxSubmitRows
    ) &&
    (scoreTargetMeta?.showRosterColumns
      ? rosterQuotaCanSubmit
      : true) &&
    (scoreTargetMeta?.showDepositSlipColumns
      ? depositSlipValidation.canSubmitSlips
      : true);

  function updateRosterRow(id: string, patch: Partial<ParsedRow>) {
    markDraftDirty();
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, ...patch, edited: 1 };
        if ("heroPowerM" in patch) {
          next.powerLevel = formatHeroPowerMForStorage(patch.heroPowerM ?? null);
        }
        return next;
      }),
    );
  }

  function updateRow(id: string, patch: Partial<ParsedRow>) {
    markDraftDirty();
    if (
      isFrontlineTarget &&
      Object.keys(patch).some((key) => FRONTLINE_ISSUE_FIELD_KEYS.has(key))
    ) {
      setServerFrontlineIssues((prev) =>
        prev.filter((issue) => issue.id !== id),
      );
    }
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const next = { ...r, ...patch };
        if ("score" in patch) {
          next.scoreDefaulted = false;
        }
        if ("powerLevel" in patch) {
          next.depositAtInterpolated = false;
        }
        return next;
      }),
    );
  }

  function deleteRow(id: string) {
    markDraftDirty();
    if (isFrontlineTarget) {
      setServerFrontlineIssues((prev) =>
        prev.filter((issue) => issue.id !== id),
      );
    }
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, deleted: 1 } : r)),
    );
  }

  function keepRowDiscardSiblings(keepId: string) {
    const group = reviewSiblingGroups.find((ids) => ids.includes(keepId));
    if (!group) return;
    const discardIds = new Set(group.filter((id) => id !== keepId));
    if (discardIds.size === 0) return;
    markDraftDirty();
    if (isFrontlineTarget) {
      setServerFrontlineIssues((prev) =>
        prev.filter((issue) => !discardIds.has(issue.id)),
      );
    }
    setRows((prev) =>
      prev.map((r) => (discardIds.has(r.id) ? { ...r, deleted: 1 } : r)),
    );
  }

  function sortLeaderboard() {
    markDraftDirty();
    setRows((prev) => sortReviewRowsByScoreDesc(prev));
  }

  function openScoreboardMemberConfirm(
    action: "create" | "rename",
    rowIds: string[],
  ) {
    if (rowIds.length === 0 || scoreboardMemberBusy) return;
    const idSet = new Set(rowIds);
    const drafts: ScoreboardMemberConfirmDraft[] = activeRows
      .filter((row) => idSet.has(row.id))
      .map((row) => {
        const member = members.find((item) => item.id === row.memberId);
        return {
          id: row.id,
          ocrName: row.ocrName,
          currentMemberName: member?.current_name ?? row.memberName,
        };
      });
    if (drafts.length === 0) return;
    clearActionError();
    setScoreboardMemberBusy(true);
    setScoreboardConfirm({ action, drafts });
  }

  function applyScoreboardMemberActionResult(data: {
    members: Array<{
      id: string;
      current_name: string;
      previous_names?: string[];
    }>;
    rows: Array<{
      id: string;
      memberId: string;
      memberName: string;
      matchMethod: string;
      matchConfidence: number;
    }>;
  }) {
    const nextMembers = data.members;
    if (nextMembers.length > 0) {
      setMembers((prev) => {
        const byId = new Map(prev.map((member) => [member.id, member]));
        for (const member of nextMembers) {
          byId.set(member.id, {
            id: member.id,
            current_name: member.current_name,
            previous_names: member.previous_names,
          });
        }
        return [...byId.values()].sort((a, b) =>
          a.current_name.localeCompare(b.current_name, undefined, {
            sensitivity: "base",
          }),
        );
      });
      setRosterMembers((prev) => {
        const byId = new Map(prev.map((member) => [member.id, member]));
        for (const member of nextMembers) {
          const existing = byId.get(member.id);
          byId.set(member.id, {
            ...existing,
            id: member.id,
            current_name: member.current_name,
            previous_names: member.previous_names,
          });
        }
        return [...byId.values()];
      });
    }
    const patched = data.rows;
    if (patched.length > 0) {
      markDraftDirty();
      const byId = new Map(patched.map((row) => [row.id, row]));
      setRows((prev) =>
        prev.map((row) => {
          const next = byId.get(row.id);
          if (!next) return row;
          return {
            ...row,
            memberId: next.memberId,
            memberName: next.memberName,
            matchMethod: next.matchMethod,
            matchConfidence: next.matchConfidence,
          };
        }),
      );
    }
  }

  async function handleSubmit(options?: { skipOverlappingLockedConfirm?: boolean }) {
    const skipOverlappingLockedConfirm =
      options?.skipOverlappingLockedConfirm === true;
    if (
      hasDuplicateOcrNames ||
      (hasDuplicateMembers && !scoreTargetMeta?.showDepositSlipColumns)
    ) {
      setActionError(t("duplicateMemberBlocked"));
      return;
    }
    if (
      scoreTargetMeta?.showDepositSlipColumns &&
      hasDuplicateMembers &&
      !skipOverlappingLockedConfirm
    ) {
      setOverlappingLockedConfirmOpen(true);
      return;
    }
    if (
      scoreTargetMeta?.showDepositSlipColumns &&
      depositSlipValidation.incompleteRowIds.size > 0
    ) {
      setActionError(t("depositSlipIncompleteBlocked"));
      return;
    }
    if (
      scoreTargetMeta?.id === "vs-performance" &&
      !isValidVsPerformanceRecordedDate(vsSafeRecordedDate, vsPeriod)
    ) {
      setActionError(
        vsPeriod === "weekly" ? t("vsWeeklyDateInvalid") : t("vsSundayInvalid"),
      );
      return;
    }

    setSubmitting(true);
    clearActionError();
    setSuccess(null);
    try {
      let vsMatchReview: VsVideoMatchSubmission | undefined;
      if (isVsPerformanceTarget && !isSpreadsheetIngest) {
        try {
          vsMatchReview = await vsEvidenceController.prepareSubmission();
        } catch {
          return;
        }
      }
      const isRoster = scoreTargetMeta?.showRosterColumns;
      const isDepositSlip = scoreTargetMeta?.showDepositSlipColumns;
      const usesOcrFeedback = isVsPerformanceTarget || isAllianceKillsVideoTarget(scoreTargetMeta?.id ?? "");
      if (usesOcrFeedback) {
        const signature = JSON.stringify([jobId, scoreTargetMeta?.id, isVsPerformanceTarget ? vsSafeRecordedDate : recordedDate, isVsPerformanceTarget ? vsPeriod : null, vsMatchReview ?? null, rows.map((row) => [row.id, row.ocrName, row.score, row.memberId, row.memberName, row.rank, row.deleted, row.frameIndex, scoreGhostDiscardRowIds.has(row.id), blankSupersededRowIds.has(row.id)])]);
        if (!scoreSubmissionRequestId.current || scoreSubmissionSignature.current !== signature) {
          scoreSubmissionRequestId.current = crypto.randomUUID();
          scoreSubmissionSignature.current = signature;
        }
      }
      const res = await fetch(`/api/tools/video-upload/${jobId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: scoreTargetMeta?.usesHqEvents
            ? undefined
            : isAshedEventAutoCreateId(eventId)
              ? undefined
              : eventId,
          hqEventId: scoreTargetMeta?.usesHqEvents ? hqEventId : undefined,
          boardKey: needsBoardPicker ? boardKey : undefined,
          team: scoreTargetMeta?.showTeamSelector ? team : undefined,
          stormCategory:
            scoreTargetMeta?.id === "desert-storm" ||
            scoreTargetMeta?.id === "canyon-storm"
              ? stormCategory
              : undefined,
          matchOutcome: scoreTargetMeta?.showMatchOutcome
            ? matchOutcome
            : undefined,
          opponentServer: scoreTargetMeta?.showMatchOutcome
            ? opponentServer
            : undefined,
          opponentTag: scoreTargetMeta?.showMatchOutcome
            ? opponentTag
            : undefined,
          opponentName: scoreTargetMeta?.showMatchOutcome
            ? opponentName
            : undefined,
          oursTotal: scoreTargetMeta?.showMatchOutcome ? matchOursTotal : undefined,
          theirsTotal: scoreTargetMeta?.showMatchOutcome
            ? matchTheirsTotal
            : undefined,
          recordedDate: isVsPerformanceTarget
            ? vsSafeRecordedDate
            : recordedDate,
          vsPeriod: isVsPerformanceTarget ? vsPeriod : undefined,
          vsRevision: isVsPerformanceTarget ? vsRevision : undefined,
          ...(vsMatchReview !== undefined ? { vsMatchReview } : {}),
          requestId: usesOcrFeedback ? scoreSubmissionRequestId.current : undefined,
          ocrFeedbackVersion: usesOcrFeedback ? 1 : undefined,
          bankId: scoreTargetMeta?.showBankSelector ? bankId : undefined,
          rows: rows.map((r) => {
            const autoDiscardScoreGhost = scoreGhostDiscardRowIds.has(r.id);
            const enhanced =
              isDepositSlip && scoreTargetMeta?.showDepositSlipColumns
                ? depositSlipDisplayRowsById.get(r.id)
                : null;
            const source = enhanced ? { ...r, ...enhanced } : r;
            return isRoster
              ? {
                  id: r.id,
                  memberId: r.memberId,
                  memberName:
                    r.deleted === 1 ? r.memberName : r.memberName ?? r.ocrName,
                  allianceRank: r.allianceRank,
                  heroPowerM: r.heroPowerM,
                  memberLevel: r.memberLevel,
                  profession: r.profession,
                  deleted: r.deleted === 1,
                }
              : isDepositSlip
                ? {
                    id: source.id,
                    ocrName: source.ocrName,
                    memberId: source.memberId,
                    memberName: source.memberName,
                    matchConfidence: source.matchConfidence,
                    matchMethod: source.matchMethod,
                    score: source.score ?? "",
                    powerLevel: source.powerLevel ?? null,
                    memberLevel: source.memberLevel,
                    profession: source.profession,
                    allianceRankTitle: source.allianceRankTitle ?? null,
                    rosterRankRaw: source.rosterRankRaw ?? null,
                    frameIndex: source.frameIndex ?? null,
                    deleted: source.deleted === 1,
                  }
                : {
                    id: source.id,
                    memberId: source.memberId,
                    memberName:
                      source.deleted === 1
                        ? source.memberName
                        : source.memberName ?? source.ocrName,
                    score: source.score ?? "",
                    rank: scoreTargetMeta?.showReviewRowNumber
                      ? reviewLeaderboardRankById?.get(source.id) ?? null
                      : isFrontlineTarget
                        ? frontlineEffectiveRank(source)
                        : source.rank,
                    ...(isFrontlineTarget
                      ? { frontlineStage: frontlineEffectiveStage(source) }
                      : {}),
                    ocrName: usesOcrFeedback ? source.ocrName : undefined,
                    frameIndex: usesOcrFeedback ? source.frameIndex : undefined,
                    deleted:
                      source.deleted === 1 ||
                      blankSupersededRowIds.has(source.id) ||
                      (!usesOcrFeedback && autoDiscardScoreGhost),
                  };
          }),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        code?: string;
        connectUrl?: string;
        memberNames?: string[];
        submitted?: number;
        storage?: string;
        syncStatus?: string;
        createdCount?: number;
        skippedDuplicateCount?: number;
        updatedCount?: number;
        duplicateMembers?: Array<{ memberName: string }>;
        issues?: Array<{ id: string; fields: string[] }>;
        showSolicitedFeedback?: boolean;
        solicitedSource?: "solicited_first_upload" | "solicited_third_upload";
        vsRevision?: number;
        vsEvidence?: VsVideoEvidenceResponse;
        matchResultsSaved?: boolean;
        matchSyncStatus?: string;
        trainSpinDate?: string | null;
        conductorSpin?: unknown;
      };
      if (!res.ok) {
        if (data.code === "ashed_not_connected") {
          const reviewPath = `/tools/video-upload/${jobId}/review`;
          stashConnectReturnPath(reviewPath);
          setActionError(
            data.error ?? tc("uploadFailed"),
            data.connectUrl ?? buildConnectHref(reviewPath),
          );
          return;
        }
        if (data.code === "invalid_member") {
          const names = Array.isArray(data.memberNames)
            ? data.memberNames.filter(
                (name): name is string =>
                  typeof name === "string" && name.trim().length > 0,
              )
            : [];
          openInvalidMemberPrompt(names);
          setActionError(
            data.error ??
              (names.length > 0
                ? t("invalidMemberBody", { names: names.join(", ") })
                : t("invalidMemberBodyUnnamed")),
          );
          return;
        }
        if (isFrontlineTarget) {
          setServerFrontlineIssues(
            Array.isArray(data.issues) ? data.issues : [],
          );
          const code =
            data.code === "frontlineInvalidRows" ||
            data.code === "frontlineInvalidEvent" ||
            data.code === "frontlineSaveFailed"
              ? data.code
              : "frontlineSaveFailed";
          setActionError(t(code));
          return;
        }
        if (isVsPerformanceTarget) {
          const vsErrorKey =
            data.code === "stale"
              ? tEvidence("stale")
              : data.code === "context_mismatch"
                ? tEvidence("contextMismatch")
                : data.code === "identity_mismatch"
                  ? tEvidence("identityMismatch")
                  : data.code === "capture_invalid" || data.code === "invalid"
                    ? tVp("capture.invalid")
                    : data.code === "capture_point_mismatch"
                      ? tVp("capture.pointMismatch")
                      : data.code === "forbidden"
                        ? tVp("errors.forbidden")
                        : null;
          setActionError(
            vsErrorKey ?? data.error ?? tc("uploadFailed"),
            data.connectUrl,
          );
        } else {
          setActionError(data.error ?? tc("uploadFailed"), data.connectUrl);
        }
        return;
      }
      if (typeof data.vsRevision === "number") {
        setVsRevision(data.vsRevision);
      }
      if (isVsPerformanceTarget) {
        vsEvidenceController.acceptSave(
          data.vsEvidence,
          data.matchResultsSaved === true,
        );
      }
      clearDraft();
      setServerFrontlineIssues([]);
      if (!isEventView && typeof data.trainSpinDate === "string") {
        setTrainSpinDate(data.trainSpinDate);
      }
      if (scoreGhostDiscardRowIds.size > 0 || blankSupersededRowIds.size > 0) {
        setRows((prev) =>
          prev.map((row) =>
            scoreGhostDiscardRowIds.has(row.id) ||
            blankSupersededRowIds.has(row.id)
              ? { ...row, deleted: 1 }
              : row,
          ),
        );
      }
      scoreSubmissionRequestId.current = null;
      setSuccess(
        isFrontlineTarget && data.storage === "hq"
          ? t("frontlineSubmitSuccess", { count: data.submitted ?? 0 })
          : isVsPerformanceTarget && data.storage === "hq"
          ? `${t("vsSubmitSuccess", { count: data.submitted ?? 0 })}${data.syncStatus === "pending" ? ` ${t("vsSyncPending")}` : ""}`
          : scoreTargetMeta?.showDepositSlipColumns
          ? formatDepositSlipSubmitSuccessMessage(t, data)
          : isEventView
            ? t("updateSuccess", { count: data.submitted ?? 0 })
            : scoreTargetMeta?.showRosterColumns
              ? t("rosterSubmitSuccess", { count: data.submitted ?? 0 })
              : isAllianceKillsTarget
                ? t("killsSubmitSuccess", { count: data.submitted ?? 0 })
                : t("submitSuccess", { count: data.submitted ?? 0 }),
      );
      const spinOffer = parseConductorSpinOfferPayload(data.conductorSpin);
      if (spinOffer) {
        setConductorSpinOffer(spinOffer);
      }
      // Stay on review through success + OCR rating; event redirect resumes after.
      if (!isEventView) {
        setHoldEventRedirect(true);
      }
      setJobStatus("complete");
      if (
        !isEventView &&
        data.showSolicitedFeedback &&
        data.solicitedSource
      ) {
        showExperienceFeedback({
          videoJobId: jobId,
          source: data.solicitedSource,
          isSolicited: true,
          delayMs: 1500,
        });
      }
      if (!isEventView && !jobRating) {
        setShowRatingPrompt(true);
      } else if (!isEventView && !spinOffer) {
        if (holdEventRedirectTimeoutRef.current != null) {
          window.clearTimeout(holdEventRedirectTimeoutRef.current);
        }
        holdEventRedirectTimeoutRef.current = window.setTimeout(() => {
          holdEventRedirectTimeoutRef.current = null;
          setHoldEventRedirect(false);
        }, 1500);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : tc("uploadFailed"));
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (!error) return;
    // Submit CTA sits below a long table — bring the banner into view.
    actionErrorAnchorRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  }, [error]);

  function renderActionErrorBanner() {
    if (!error) {
      return null;
    }
    return (
      <div ref={actionErrorAnchorRef}>
        <ReviewActionErrorBanner
          message={error}
          connectUrl={errorConnectUrl ?? undefined}
          connectLabel={tQueue("connectCta")}
          onDismiss={clearActionError}
          dismissLabel={t("comparisonClose")}
        />
      </div>
    );
  }

  async function reprocessWithOptions(body: {
    adjustment?: AdminReprocessFpsAdjustment;
    extraction?: ExtractionConfig;
    parseConfigId?: string;
  }) {
    setReprocessPending(true);
    clearActionError();
    setSuccess(null);
    try {
      const res = await fetch(`/api/tools/video-jobs/${jobId}/reprocess`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        error?: string;
        code?: string;
        connectUrl?: string;
        status?: string;
      };
      if (!res.ok) {
        if (data.code === "ashed_not_connected") {
          const reviewPath = `/tools/video-upload/${jobId}/review`;
          stashConnectReturnPath(reviewPath);
          setActionError(
            data.error ?? tc("uploadFailed"),
            data.connectUrl ?? buildConnectHref(reviewPath),
          );
          return;
        }
        setActionError(data.error ?? tc("uploadFailed"), data.connectUrl);
        return;
      }
      setReprocessDialogOpen(false);
      clearDraft();
      setRows([]);
      setServerFrontlineIssues([]);
      // Seed the live-status ref so SSE review after queued triggers a refetch
      // (without this, a reconnect snapshot of review alone is ignored).
      liveJobStatusRef.current = "queued";
      setJobStatus(data.status === "review" ? "review" : "queued");
      if (data.status === "review") {
        void load();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : tc("uploadFailed"));
    } finally {
      setReprocessPending(false);
    }
  }

  const showReprocessAction =
    canProcessVideo &&
    !isSpreadsheetIngest &&
    !allianceStale &&
    canReprocessVideoJob(
      resolveReprocessGateStatus(jobStatus, liveJob?.status),
    );

  async function handleDiscard() {
    setDiscarding(true);
    clearActionError();
    try {
      const res = await fetch(`/api/tools/video-upload/${jobId}/discard`, {
        method: "PATCH",
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setActionError(data.error ?? tc("uploadFailed"));
        return;
      }
      clearDraft();
      router.push("/tools/video-upload");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : tc("uploadFailed"));
    } finally {
      setDiscarding(false);
    }
  }

  async function persistJobRating(
    rating: "thumbs_up" | "thumbs_down",
    reason?: OcrRatingReason,
  ): Promise<boolean> {
    setJobRating(rating);
    try {
      const res = await fetch(`/api/tools/video-upload/${jobId}/rating`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, ratingReason: reason }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setJobRating(null);
        setActionError(data.error ?? tc("uploadFailed"));
        return false;
      }
      return true;
    } catch (err) {
      setJobRating(null);
      setActionError(err instanceof Error ? err.message : tc("uploadFailed"));
      return false;
    }
  }

  async function handleAddRow(position: ManualRowPosition) {
    if (addingRowBusy) return;
    setAddingRowBusy(position);
    try {
      const res = await fetch(`/api/tools/video-upload/${jobId}/rows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ position }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setActionError(data.error ?? tc("uploadFailed"));
        return;
      }
      const data = (await res.json()) as { row: ParsedRow };
      markDraftDirty();
      pendingAddedRowIdRef.current = data.row.id;
      if (scoreTargetMeta?.showReviewRowNumber) {
        setRows((prev) =>
          position === "start" ? [data.row, ...prev] : [...prev, data.row],
        );
      } else {
        setRows((prev) =>
          mergeParsedRowInReviewOrder(prev, data.row, scoreTargetMeta?.id),
        );
      }
    } finally {
      setAddingRowBusy(null);
    }
  }

  if (displayJobStatus === "loading" || rematching) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-hq-fg-muted">
          {rematching ? t("rematchingMembers") : t("loading")}
        </p>
      </div>
    );
  }

  if (displayJobStatus === "pending_approval") {
    return (
      <div className="space-y-4">
        <p className="text-sm text-hq-fg-muted">{t("pendingApproval")}</p>
        <Link href="/tools/video-upload" className="text-sm text-hq-accent hover:underline">
          {t("backToUploads")}
        </Link>
      </div>
    );
  }

  if (
    displayJobStatus === "queued" ||
    displayJobStatus === "extracting" ||
    displayJobStatus === "parsing"
  ) {
    const liveStage = resolveVideoJobStage(displayJobStatus, liveJob?.stage);
    const frameProgress =
      liveJob?.frameCount != null && liveJob.frameCount > 0
        ? {
            completed: liveJob.uploadedFrameCount ?? 0,
            total: liveJob.frameCount,
          }
        : null;
    const progressPercent = videoJobStageProgressPercent(
      liveStage,
      frameProgress,
    );
    const progressIndeterminate = isIndeterminateVideoJobStage(
      liveStage,
      frameProgress,
    );
    const engineLabelKey = stageShowsPipelineLabel(liveStage)
      ? videoJobEngineLabelKey(liveJob?.ocrEngine)
      : null;

    const stageMessage =
      liveStage === "queued"
        ? t("stageQueued")
        : liveStage === "extracting_frames"
          ? t("stageExtracting")
          : liveStage === "ocr_running"
            ? frameProgress
              ? t("stageOcrRunning", {
                  completed: frameProgress.completed,
                  total: frameProgress.total,
                })
              : t("processing", { status: displayJobStatus })
            : liveStage === "finalizing_rows"
              ? t("stageFinalizing")
              : t("processing", { status: displayJobStatus });

    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <p className="text-sm text-hq-fg-muted">{stageMessage}</p>
          <VideoJobProgressBar
            percent={progressPercent}
            indeterminate={progressIndeterminate}
            label={stageMessage}
          />
          {engineLabelKey ? (
            <p className="text-xs text-hq-fg-muted">
              {t("pipelineLabel", { engine: t(engineLabelKey) })}
            </p>
          ) : null}
        </div>
        <Link href="/tools/video-upload" className="text-sm text-hq-accent hover:underline">
          {t("backToUploads")}
        </Link>
      </div>
    );
  }

  if (shouldWithholdForShadow) {
    return (
      <div className="space-y-4">
        {renderActionErrorBanner()}
        <p
          className="text-sm text-hq-fg-muted"
          role="status"
          data-testid="video-shadow-withhold"
        >
          {t("shadowWithhold")}
        </p>
        <Link href="/tools/video-upload" className="text-sm text-hq-accent hover:underline">
          {t("backToUploads")}
        </Link>
      </div>
    );
  }

  if (displayJobStatus === "load_error") {
    return (
      <div className="space-y-4">
        <ReviewActionErrorBanner
          message={error ?? tc("uploadFailed")}
          connectUrl={errorConnectUrl ?? undefined}
          connectLabel={tQueue("connectCta")}
          onDismiss={clearActionError}
          dismissLabel={t("comparisonClose")}
        />
        <Link href="/tools/video-upload" className="text-sm text-hq-accent hover:underline">
          {t("backToUploads")}
        </Link>
      </div>
    );
  }

  if (displayJobStatus === "failed") {
    const storedFailureMessage = liveJob?.errorMessage ?? jobErrorMessage;
    const failureBannerMessage =
      error ??
      t(
        videoJobFailureReviewMessageKey(
          classifyVideoJobFailure(storedFailureMessage),
        ),
      );
    return (
      <div className="space-y-4">
        <ReviewActionErrorBanner
          message={failureBannerMessage}
          connectUrl={errorConnectUrl ?? undefined}
          connectLabel={tQueue("connectCta")}
          onDismiss={clearActionError}
          dismissLabel={t("comparisonClose")}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/tools/video-upload"
            className="text-sm text-hq-accent hover:underline"
          >
            {t("backToUploads")}
          </Link>
          {showReprocessAction ? (
            <button
              type="button"
              onClick={() => setReprocessDialogOpen(true)}
              disabled={reprocessPending}
              className="rounded-lg border border-hq-success bg-hq-success px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              {reprocessPending ? t("reprocessing") : t("reprocess")}
            </button>
          ) : null}
          {canProcessVideo && !allianceStale ? (
            <Link
              href={`/tools/video-jobs/${jobId}`}
              className="text-sm text-hq-accent hover:underline"
            >
              {tJobs("inspect")}
            </Link>
          ) : null}
        </div>
        {reprocessDialogOpen ? (
          <AdminReprocessDialog
            key={jobId}
            open
            jobId={jobId}
            passKey={jobPassKey}
            extractionConfigJson={jobExtractionConfigJson}
            busy={reprocessPending}
            allowAdvanced={canReprocessAdvanced}
            copyVariant={canReprocessAdvanced ? "admin" : "processor"}
            onOpenChange={(nextOpen) => {
              if (!nextOpen && !reprocessPending) {
                setReprocessDialogOpen(false);
              }
            }}
            onConfirm={(body) => {
              void reprocessWithOptions(body);
            }}
          />
        ) : null}
      </div>
    );
  }

  const showSidePreview =
    previewOpen && effectivePreviewPlacement === "side";
  const showTopPreview = previewOpen && effectivePreviewPlacement === "top";
  const showBottomPreview =
    previewOpen && effectivePreviewPlacement === "bottom";
  const issueNavStickyTop = reviewIssueNavStickyTop({
    previewOpen,
    placement: effectivePreviewPlacement,
    dockHeightPx: previewDockHeightPx,
  });
  const actionErrorNearReprocess = activeRows.length === 0 && !isEventView;
  const previewNode = previewOpen ? (
    <ReviewVideoPreview
      jobId={jobId}
      placement={effectivePreviewPlacement}
      available={previewPlacements}
      onPlacementChange={setPreviewPlacement}
      zoom={previewZoom}
      onZoomChange={setPreviewZoom}
      onClose={closePreview}
      unavailable={!hasSourceVideo}
      seekRequest={previewSeekRequest}
      seekControllerRef={previewSeekControllerRef}
      sideWidthPx={previewSideWidthPx}
      dockHeightPx={previewDockHeightPx}
      onSideWidthChange={setPreviewSideWidthPx}
      onDockHeightChange={setPreviewDockHeightPx}
      previewMode={
        scoreTargetMeta?.showDepositSlipColumns ? depositSlipPreviewMode : "video"
      }
      frameIndex={
        scoreTargetMeta?.showDepositSlipColumns &&
        depositSlipPreviewMode === "frames"
          ? followMeFrameIndex
          : null
      }
    />
  ) : null;

  // overflow-x-clip (not hidden): hidden makes the other axis a scrollport and
  // breaks position:sticky for the top/side preview — follow-me then scrolls
  // the pane away. clip matches AshedShell and keeps sticky on the viewport.
  // -mt cancels <main>'s p-4/md:p-6 so the sticky pane sits flush under the
  // shell header instead of floating with a padded gap that pushes controls
  // below the fold.
  const stickyPreviewOpen = showTopPreview || showSidePreview;

  if (isWarzoneEvidenceTarget(scoreTargetMeta?.id)) {
    return <EventEvidenceReview jobId={jobId} />;
  }

  return (
    <div
      className={`relative flex min-w-0 w-full max-w-full overflow-x-clip ${
        showSidePreview ? "flex-row" : "flex-col"
      } ${stickyPreviewOpen ? "-mt-4 md:-mt-6" : ""}`}
    >
      {showTopPreview ? previewNode : null}
      <div
        className={`flex min-w-0 max-w-full flex-1 flex-col overflow-x-clip ${
          showSidePreview ? "pt-4 md:pt-6" : ""
        }`}
        style={
          showBottomPreview
            ? { paddingBottom: previewDockHeightPx }
            : undefined
        }
      >
        <div className={`mx-auto min-w-0 w-full flex-1 space-y-6 px-4 pb-6 md:px-0 ${
          scoreTargetMeta?.showDepositSlipColumns ? "" : "max-w-5xl"
        }`}>
          <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Link
            href="/tools/video-upload"
            className="text-sm text-hq-accent hover:underline"
          >
            {t("backToUploads")}
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            {canComparePasses ? (
              <button
                type="button"
                onClick={openComparisonSheet}
                className="rounded-lg border border-hq-border px-3 py-1.5 text-sm text-hq-fg hover:bg-hq-surface-muted"
              >
                {t("comparisonSideBySide")}
              </button>
            ) : null}
            {hasSourceVideo ? (
              <button
                type="button"
                onClick={togglePreviewOpen}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm ${
                  previewOpen
                    ? "border-hq-accent bg-[#0c2d6b]/40 text-hq-accent"
                    : "border-hq-border text-hq-fg hover:bg-hq-surface-muted"
                }`}
              >
                <MonitorPlay className="h-4 w-4 shrink-0" aria-hidden />
                {t("previewVideo")}
              </button>
            ) : null}
            {scoreTargetMeta?.showReviewRowNumber ? (
              <button
                type="button"
                onClick={sortLeaderboard}
                className="inline-flex items-center gap-1.5 rounded-lg border border-hq-border px-3 py-1.5 text-sm text-hq-fg hover:bg-hq-surface-muted"
              >
                <ArrowDownWideNarrow className="h-4 w-4 shrink-0" aria-hidden />
                {t("sortLeaderboard")}
              </button>
            ) : null}
            <VideoReviewSettingsTrigger
              onClick={() => setReviewSettingsOpen(true)}
            />
          </div>
        </div>
        <h1 className="mt-2 text-2xl font-semibold">
          {isEventView
            ? t("eventTitle")
            : scoreTargetMeta?.showDepositSlipColumns
              ? t("depositSlipReviewTitle")
              : t("title")}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className="text-sm text-hq-fg-muted">
            {isEventView
              ? t("eventSubtitle")
              : t("summary", {
                  matched: matchedCount,
                  total: activeRows.length,
                })}
          </p>
          {scoreTargetMeta?.showTeamSelector ? (
            <ReviewSegmentedToggle
              size="sm"
              ariaLabel={t("teamLabel")}
              value={team}
              options={[
                { value: "A", label: t("teamA") },
                { value: "B", label: t("teamB") },
              ]}
              onChange={(next) => {
                if (next !== "A" && next !== "B") return;
                markDraftDirty();
                setTeam(next);
              }}
            />
          ) : null}
          {scoreTargetMeta?.id === "desert-storm" ||
          scoreTargetMeta?.id === "canyon-storm" ? (
            <ReviewSegmentedToggle
              size="sm"
              ariaLabel={t("stormCategoryLabel")}
              value={stormCategory}
              options={[
                { value: "total", label: t("stormCategoryTotal") },
                { value: "capture", label: t("stormCategoryCapture") },
                { value: "gathering", label: t("stormCategoryGathering") },
                { value: "kills", label: t("stormCategoryKills") },
              ]}
              onChange={(next) => {
                if (
                  next !== "total" &&
                  next !== "capture" &&
                  next !== "gathering" &&
                  next !== "kills"
                ) {
                  return;
                }
                markDraftDirty();
                setStormCategory(next);
              }}
            />
          ) : null}
          {showScoreboardMemberActions && scoreboardCreateIds.length > 0 ? (
            <button
              type="button"
              disabled={scoreboardMemberBusy}
              onClick={() =>
                openScoreboardMemberConfirm("create", scoreboardCreateIds)
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-hq-success px-3 py-1.5 text-sm text-hq-success hover:bg-hq-success/10 disabled:opacity-50"
            >
              <UserPlus className="h-4 w-4 shrink-0" aria-hidden />
              {t("createAllAsMembers", { count: scoreboardCreateIds.length })}
            </button>
          ) : null}
          {showScoreboardMemberActions && scoreboardRenameIds.length > 0 ? (
            <button
              type="button"
              disabled={scoreboardMemberBusy}
              onClick={() =>
                openScoreboardMemberConfirm("rename", scoreboardRenameIds)
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d29922] px-3 py-1.5 text-sm text-[#e3b341] hover:bg-[#d29922]/10 disabled:opacity-50"
            >
              <UserPen className="h-4 w-4 shrink-0" aria-hidden />
              {t("addNamesForMembers", { count: scoreboardRenameIds.length })}
            </button>
          ) : null}
        </div>
      </div>

      {scoreTargetMeta?.showRosterColumns && allianceTag ? (
        <RosterAllianceBanner
          tag={allianceTag}
          name={allianceName}
          stale={allianceStale}
        />
      ) : null}

      {draftEnabled && (draftRestored || draftSavedAt) ? (
        <div
          className="rounded-xl border border-hq-border bg-hq-surface px-4 py-3 text-sm text-hq-fg-muted"
          role="status"
        >
          {draftRestored ? <p>{t("draftRestored")}</p> : null}
          {draftSavedAt ? (
            <p className={draftRestored ? "mt-1" : undefined}>
              {t("draftSavedLocally", { time: formattedDraftSavedAt })}
            </p>
          ) : null}
        </div>
      ) : null}

      {activeRows.length === 0 && !isEventView && (
        <div className="rounded-xl border border-[#d29922]/40 bg-[#d29922]/10 p-4 text-sm">
          <p className="text-[#e3b341]">{t("noEntriesHint")}</p>
          {showReprocessAction ? (
            <button
              type="button"
              onClick={() => setReprocessDialogOpen(true)}
              disabled={reprocessPending}
              className="mt-3 rounded-lg border border-hq-success bg-hq-success px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              {reprocessPending ? t("reprocessing") : t("reprocess")}
            </button>
          ) : null}
          {actionErrorNearReprocess ? (
            <div className="mt-3">{renderActionErrorBanner()}</div>
          ) : null}
        </div>
      )}

      {showComparisonPrompt &&
        !isEventView &&
        groupInfo?.group &&
        !showComparisonSheet ? (
        <div className="rounded-xl border border-hq-accent bg-[#58a6ff10] p-4">
          <p className="font-medium text-hq-fg">{t("comparisonPromptTitle")}</p>
          <p className="mt-1 text-sm text-hq-fg-muted">{t("comparisonPromptBody")}</p>
          <div className="mt-3 flex flex-col gap-2">
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={!!groupActionBusy}
                onClick={() => void handleUseBetterPass()}
                className="rounded-lg border border-hq-success bg-hq-success px-3 py-1.5 text-sm text-white disabled:opacity-50"
              >
                {groupActionBusy === "better-pass"
                  ? t("submitting")
                  : t("comparisonUseBetter")}
              </button>
              <button
                type="button"
                onClick={openComparisonSheet}
                className="hidden rounded-lg border border-hq-border px-3 py-1.5 text-sm hover:bg-hq-surface-muted sm:inline-flex"
              >
                {t("comparisonSideBySide")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowComparisonPrompt(false);
                  setComparisonDismissed(true);
                }}
                className="text-sm text-hq-fg-muted hover:text-hq-fg"
              >
                {t("comparisonDismiss")}
              </button>
            </div>
            <button
              type="button"
              onClick={openComparisonSheet}
              className="self-start text-sm text-hq-accent hover:underline sm:hidden"
            >
              {t("comparisonSideBySide")}
            </button>
          </div>
        </div>
      ) : null}

      <form
        className="space-y-6"
        onSubmit={(event) => {
          preventDefaultFormSubmit(event);
          void handleSubmit();
        }}
      >
      {!scoreTargetMeta?.showRosterColumns &&
      !scoreTargetMeta?.showDepositSlipColumns ? (
      <div className="grid gap-4 rounded-xl border border-hq-border bg-hq-surface p-4 sm:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]">
        {needsEventPicker ? (
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block text-hq-fg-muted">{t("eventLabel")}</span>
            {/* Non-HQ event target with no existing events: show an
                auto-create note instead of a broken empty dropdown.
                The server will provision an event entity automatically. */}
            {!scoreTargetMeta?.usesHqEvents && events.length === 0 ? (
              <p className="mt-1 text-xs text-hq-fg-muted max-w-xs">
                {t("noEventsAutoCreate")}
              </p>
            ) : (
              <AppSelect
                value={scoreTargetMeta?.usesHqEvents ? hqEventId : eventId}
                onChange={(next) => {
                  markDraftDirty();
                  if (scoreTargetMeta?.usesHqEvents) {
                    setHqEventId(next);
                    return;
                  }
                  setEventId(next);
                  if (isAshedEventAutoCreateId(next)) return;
                  const selectedDate = events
                    .find((ev) => ev.id === next)
                    ?.eventDate?.trim()
                    .slice(0, 10);
                  if (selectedDate) {
                    setRecordedDate(selectedDate);
                  }
                }}
                aria-label={t("eventLabel")}
                options={[
                  ...(events.length === 0
                    ? [{ value: "", label: t("noEventsOption"), disabled: true }]
                    : []),
                  ...events.map((ev) => ({
                    value: ev.id,
                    label: ev.label,
                  })),
                ]}
              />
            )}
            {scoreTargetMeta?.usesHqEvents &&
            (events.length === 0 || isFrontlineTarget) ? (
              <button
                type="button"
                disabled={creatingHqEvent}
                className="mt-2 text-xs text-hq-accent hover:underline disabled:opacity-50"
                onClick={() => {
                  if (creatingHqEvent) return;
                  setCreatingHqEvent(true);
                  void (async () => {
                    const label = formatEventOptionLabel({
                      eventTypeLabel,
                      eventDate: recordedDate,
                      locale,
                      timezoneId,
                    });
                    try {
                      const res = await fetch("/api/hq-events", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          scoreTarget: scoreTargetMeta.id,
                          name: label,
                          startDate: recordedDate,
                          endDate: recordedDate,
                        }),
                      });
                      if (!res.ok) {
                        await res.json().catch(() => null);
                        setActionError(t("eventCreateFailed"));
                        setEventPickerError(t("eventCreateFailed"));
                        return;
                      }
                      const data = (await res.json()) as {
                        event?: { id: string };
                      };
                      if (!data.event?.id) {
                        setActionError(t("eventCreateFailed"));
                        setEventPickerError(t("eventCreateFailed"));
                        return;
                      }
                      markDraftDirty();
                      setEventPickerError(null);
                      setHqEventId(data.event.id);
                      setEvents((prev) => [
                        ...prev,
                        { id: data.event!.id, label },
                      ]);
                    } catch {
                      setActionError(t("eventCreateFailed"));
                      setEventPickerError(t("eventCreateFailed"));
                    } finally {
                      setCreatingHqEvent(false);
                    }
                  })();
                }}
              >
                {t("createHqEvent")}
              </button>
            ) : null}
            {eventPickerError ? (
              <p className="mt-1 text-xs text-hq-danger">
                {eventPickerError}{" "}
                <button
                  type="button"
                  className="text-hq-accent underline"
                  onClick={() => {
                    setEventPickerError(null);
                    setEventListRetryNonce((nonce) => nonce + 1);
                  }}
                >
                  {tErr("tryAgain")}
                </button>
              </p>
            ) : null}
          </label>
        ) : null}
        {needsBoardPicker ? (
          <label className="block text-sm">
            <span className="mb-1 block text-hq-fg-muted">{t("boardLabel")}</span>
            <AppSelect
              value={boardKey}
              onChange={(next) => {
                markDraftDirty();
                setBoardKey(next);
              }}
              placeholder={t("boardPlaceholder")}
              aria-label={t("boardLabel")}
              options={(scoreTargetMeta?.boardTypes ?? []).map((board) => ({
                value: board,
                label: t(`boardTypes.${board}`),
              }))}
            />
          </label>
        ) : null}
        {scoreTargetMeta?.showMatchOutcome ? (
          <div className="block text-sm md:col-span-2">
            <span className="mb-1 block text-hq-fg-muted">
              {t("opponentSection")}
            </span>
            {isVsPerformanceTarget &&
            opponentLockedFromMatchup &&
            !opponentUnlockEdit ? (
              <div
                className="mb-3 rounded-lg border border-hq-border bg-hq-surface px-3 py-2"
                data-testid="vs-opponent-locked"
              >
                <p className="text-sm font-medium text-hq-fg">
                  {tReport("opponentLocked")}
                </p>
                <p className="mt-1 text-xs text-hq-fg-muted">
                  {tReport("opponentHint")}
                </p>
                <p className="mt-2 text-sm text-hq-fg">
                  {[opponentTag, opponentName, opponentServer]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <button
                  type="button"
                  className="mt-2 text-xs font-medium text-hq-accent hover:underline"
                  onClick={() => setOpponentUnlockEdit(true)}
                  data-testid="vs-opponent-change"
                >
                  {tReport("opponentChange")}
                </button>
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="block text-sm">
                <span className="mb-1 block text-hq-fg-muted">
                  {t("matchOutcomeLabel")}
                </span>
                <ReviewSegmentedToggle
                  className="flex w-full"
                  ariaLabel={t("matchOutcomeLabel")}
                  allowDeselect
                  value={matchOutcome === "pending" ? null : matchOutcome}
                  options={[
                    { value: "win", label: t("matchOutcomeWin") },
                    { value: "loss", label: t("matchOutcomeLoss") },
                  ]}
                  onChange={(next) => {
                    markDraftDirty();
                    setMatchOutcome(next === "win" || next === "loss" ? next : "pending");
                  }}
                />
              </div>
              <label className="block text-sm">
                <span className="mb-1 block text-hq-fg-muted">
                  {t("opponentServerLabel")}
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={opponentServer}
                  readOnly={
                    isVsPerformanceTarget &&
                    opponentLockedFromMatchup &&
                    !opponentUnlockEdit
                  }
                  onChange={(e) => {
                    markDraftDirty();
                    setOpponentServer(e.target.value);
                  }}
                  enterKeyHint={FORM_SUBMIT_ENTER_KEY_HINT}
                  className="w-full rounded-lg border border-hq-border bg-hq-canvas px-3 py-2"
                  aria-label={t("opponentServerLabel")}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-hq-fg-muted">
                  {t("opponentTagLabel")}
                </span>
                <input
                  type="text"
                  value={opponentTag}
                  readOnly={
                    isVsPerformanceTarget &&
                    opponentLockedFromMatchup &&
                    !opponentUnlockEdit
                  }
                  onChange={(e) => {
                    markDraftDirty();
                    setOpponentTag(e.target.value);
                  }}
                  enterKeyHint={FORM_SUBMIT_ENTER_KEY_HINT}
                  className="w-full rounded-lg border border-hq-border bg-hq-canvas px-3 py-2"
                  aria-label={t("opponentTagLabel")}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-hq-fg-muted">
                  {t("opponentNameLabel")}
                </span>
                <input
                  type="text"
                  value={opponentName}
                  readOnly={
                    isVsPerformanceTarget &&
                    opponentLockedFromMatchup &&
                    !opponentUnlockEdit
                  }
                  onChange={(e) => {
                    markDraftDirty();
                    setOpponentName(e.target.value);
                  }}
                  enterKeyHint={FORM_SUBMIT_ENTER_KEY_HINT}
                  className="w-full rounded-lg border border-hq-border bg-hq-canvas px-3 py-2"
                  aria-label={t("opponentNameLabel")}
                />
              </label>
            </div>
            {matchFilledFromOcr &&
            matchOursTotal != null &&
            matchTheirsTotal != null ? (
              <>
                <p className="mt-2 text-xs text-hq-fg-muted">
                  {t("matchTotalsNote", {
                    ours: matchOursTotal.toLocaleString(locale),
                    theirs: matchTheirsTotal.toLocaleString(locale),
                  })}
                </p>
                <p className="mt-1 text-xs text-hq-fg-muted">
                  {t("matchHeaderOcrHint")}
                </p>
              </>
            ) : null}
          </div>
        ) : null}
        {isVsPerformanceTarget ? (
          <div className="block text-sm">
            <span className="mb-1 block text-hq-fg-muted">
              {t("vsPeriodLabel")}
            </span>
            <div
              role="group"
              aria-label={t("vsPeriodLabel")}
              className="flex items-center gap-0.5 rounded-lg border border-hq-border p-0.5"
            >
              {(["daily", "weekly"] as const).map((option) => {
                const active = vsPeriod === option;
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => {
                      if (option === vsPeriod) return;
                      requestVsContextChange({
                        recordedDate: coerceVsPerformanceRecordedDate(
                          recordedDate,
                          option,
                        ),
                        period: option,
                      });
                    }}
                    aria-pressed={active}
                    className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                      active
                        ? "bg-hq-border text-hq-fg"
                        : "text-hq-fg-muted hover:bg-hq-surface-muted hover:text-hq-fg"
                    }`}
                  >
                    {option === "daily" ? t("vsPeriodDaily") : t("vsPeriodWeekly")}
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-xs text-hq-fg-muted">
              {vsPeriod === "weekly"
                ? t("vsPeriodWeeklyHint")
                : t("vsPeriodDailyHint")}
            </p>
          </div>
        ) : null}
        <label className="block text-sm">
          <span className="mb-1 block text-hq-fg-muted">{t("dateLabel")}</span>
          {isVsPerformanceTarget ? (
            <AppSelect
              value={vsSafeRecordedDate}
              onChange={(next) => {
                if (!isValidVsPerformanceRecordedDate(next, vsPeriod)) {
                  setActionError(
                    vsPeriod === "weekly"
                      ? t("vsWeeklyDateInvalid")
                      : t("vsSundayInvalid"),
                  );
                  return;
                }
                requestVsContextChange({
                  recordedDate: next,
                  period: vsPeriod,
                });
              }}
              options={vsRecordedDateOptions}
              searchable
              placeholder={t("dateLabel")}
              aria-label={t("dateLabel")}
              noSearchResultsLabel={t("memberSearchNoResults")}
            />
          ) : (
            <input
              type="date"
              value={recordedDate}
              max={getServerCalendarDate()}
              onChange={(e) => {
                markDraftDirty();
                setRecordedDate(e.target.value);
              }}
              enterKeyHint={FORM_SUBMIT_ENTER_KEY_HINT}
              className="w-full rounded-lg border border-hq-border bg-hq-canvas px-3 py-2"
            />
          )}
        </label>
      </div>
      ) : null}

      {isSpreadsheetIngest && fileName ? (
        <p
          className="rounded-lg border border-hq-border bg-hq-surface-muted px-3 py-2 text-sm text-hq-fg-muted"
          data-testid="vs-spreadsheet-source"
        >
          {t("sourceSpreadsheet", { fileName })}
        </p>
      ) : null}

      {isVsPerformanceTarget && !isSpreadsheetIngest ? (
        <VsVideoEvidencePanel
          controller={vsEvidenceController}
          jobStatus={jobStatus}
          submitting={submitting}
        />
      ) : null}

      {activeRows.length > 0 ? (
        <div className="flex items-center gap-3">
          <input
            type="search"
            form=""
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder={t("filterPlaceholder")}
            className="flex-1 rounded-lg border border-hq-border bg-hq-canvas px-3 py-2 text-sm placeholder:text-hq-fg-muted"
          />
          {filterQuery ? (
            <p className="shrink-0 text-xs text-hq-fg-muted">
              {t("filterCount", reviewFilterCount)}
            </p>
          ) : null}
          {!scoreTargetMeta?.showRosterColumns &&
          !scoreTargetMeta?.showDepositSlipColumns ? (
            <button
              type="button"
              disabled={addRowDisabled}
              onClick={() => void handleAddRow("start")}
              className="shrink-0 rounded-lg border border-hq-border px-3 py-2 text-sm hover:bg-hq-surface-muted disabled:opacity-50"
            >
              {addingRowBusy === "start" ? t("addingRow") : t("addRow")}
            </button>
          ) : null}
        </div>
      ) : null}

      {desertStormRowSumCheck &&
      desertStormRowSumCheck.status !== "ok" &&
      viewMode === "review" ? (
        <div
          role="status"
          className="rounded-xl border border-hq-warning/40 bg-hq-warning/10 px-4 py-3 text-sm text-hq-warning"
        >
          <p>
            {t(
              desertStormRowSumCheck.status === "short"
                ? "matchRowSumShort"
                : "matchRowSumOver",
              {
                sum: desertStormRowSumCheck.rowSum.toLocaleString(locale),
                delta: desertStormRowSumCheck.delta.toLocaleString(locale),
                teamTotal:
                  desertStormRowSumCheck.teamTotal.toLocaleString(locale),
              },
            )}
          </p>
        </div>
      ) : null}

      {viewMode === "review" && dayCoverage ? (
        <div
          role="status"
          className="rounded-xl border border-hq-warning/40 bg-hq-warning/10 px-4 py-3"
        >
          <DayCoverageNotice coverage={dayCoverage} />
        </div>
      ) : null}

      {scoreTargetMeta?.showBankSelector ? (
        <>
          {showBankTargetMismatchBanner && uploadTargetBank ? (
            <div className="space-y-3 rounded-xl border border-[#d29922]/40 bg-[#d29922]/10 p-4 text-sm">
              <p className="text-[#e3b341]">
                {t("depositSlipBankTargetMismatch", {
                  level: uploadTargetBank.level,
                  x: uploadTargetBank.coordX,
                  y: uploadTargetBank.coordY,
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-lg border border-hq-border bg-hq-surface px-4 py-2 text-sm text-hq-fg hover:bg-hq-surface-muted"
                  onClick={() => {
                    setBankTargetMismatchResolution("targeted");
                    markDraftDirty();
                  }}
                >
                  {t("depositSlipBankTargetUseTargeted")}
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-hq-accent bg-hq-accent/20 px-4 py-2 text-sm text-hq-accent hover:bg-hq-accent/30"
                  onClick={() => {
                    setBankTargetMismatchResolution("video");
                    bankIdLockedRef.current = false;
                    markDraftDirty();
                    const match = matchDetectedBankContextToBanks(
                      detectedBankContext,
                      banks,
                    );
                    if (match.kind === "matched") {
                      setBankId(match.bankId);
                    } else {
                      setBankId("");
                    }
                  }}
                >
                  {t("depositSlipBankTargetUseVideo")}
                </button>
              </div>
            </div>
          ) : null}
          {detectedBankContext ? (
            <DepositSlipBankContextPanel
              context={detectedBankContext}
              match={bankContextMatch}
              suppressUnmatchedCreate={suppressUnmatchedBankCreate}
              onBankCreated={(bank) => {
                setBanks((prev) => [...prev, { ...bank, depositSlips: [] }]);
                bankIdLockedRef.current = true;
                markDraftDirty();
                setBankId(bank.id);
              }}
            />
          ) : null}
          {depositSlipHeroMetrics ? (
            <DepositSlipReviewHeroCards metrics={depositSlipHeroMetrics} />
          ) : null}
          <div className="rounded-xl border border-hq-border bg-hq-surface p-4">
            <label className="block text-sm">
              <span className="mb-1 block text-hq-fg-muted">
                {t("bankLabel")}
              </span>
              <AppSelect
                value={bankId}
                onChange={(next) => {
                  bankIdLockedRef.current = true;
                  markDraftDirty();
                  setBankId(next);
                }}
                placeholder={t("bankPlaceholder")}
                aria-label={t("bankLabel")}
                options={
                  banks.length === 0
                    ? [
                        {
                          value: "",
                          label: tBanks("emptyBanks"),
                          disabled: true,
                        },
                      ]
                    : banks.map((bank) => ({
                        value: bank.id,
                        label: tBanks("coords", {
                          server: bank.gameServerNumber,
                          x: bank.coordX,
                          y: bank.coordY,
                        }),
                      }))
                }
              />
            </label>
          </div>
        </>
      ) : null}

      <div className="space-y-4">
        {hasScoreConflicts ? (
          <div className="rounded-xl border border-hq-warning/40 bg-hq-warning/10 p-4 text-sm text-hq-warning">
            <p>{t("scoreConflictHint")}</p>
          </div>
        ) : null}

        {scoreGhostClusters.length > 0 ? (
          <div className="rounded-xl border border-[#388bfd]/40 bg-[#388bfd10] p-4 text-sm text-hq-fg">
            <p className="font-medium text-hq-fg">{t("scoreGhostClusterTitle")}</p>
            <p className="mt-2 text-hq-fg-muted">{t("scoreGhostClusterHint")}</p>
            <ul className="mt-3 space-y-3">
              {scoreGhostClusters.map((cluster) => (
                <li
                  key={cluster.normalizedScore}
                  className="rounded-lg border border-[#388bfd]/30 bg-hq-canvas p-3"
                >
                  <p className="text-xs font-medium uppercase tracking-wide text-[#58a6ff]">
                    {t("scoreGhostClusterGroup", {
                      score: cluster.normalizedScore,
                      member:
                        cluster.keeperMemberName ?? cluster.keeperOcrName,
                      ghostCount: cluster.ghostOcrNames.length,
                    })}
                  </p>
                  <p className="mt-2 text-sm text-hq-fg-muted">
                    {t("scoreGhostClusterKeep", {
                      name: cluster.keeperOcrName,
                    })}
                  </p>
                  <p className="mt-1 text-sm text-hq-fg">
                    {cluster.ghostOcrNames.join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {hasDuplicateMembers && scoreTargetMeta?.showDepositSlipColumns ? (
          <div className="rounded-xl border border-hq-danger/40 bg-[#f8514915] p-4 text-sm text-hq-danger">
            <p className="font-medium">{t("depositSlipOverlappingLockedTitle")}</p>
            <p className="mt-2 text-hq-fg">{t("depositSlipOverlappingLockedHint")}</p>
            <ul className="mt-3 space-y-3">
              {duplicateMemberIssues.map((issue) => {
                const issueRows = issue.rowIds
                  .map((id) => activeRowById.get(id))
                  .filter((row): row is ParsedRow => row != null);
                const diffKeys = diffKeysForDepositSlipRows(issueRows);
                return (
                  <li
                    key={issue.memberId}
                    className="rounded-lg border border-hq-danger/30 bg-hq-canvas p-3 text-hq-fg"
                  >
                    <p className="text-xs font-medium uppercase tracking-wide text-hq-danger">
                      {t("depositSlipOverlappingLockedGroup", {
                        commander: issue.memberName,
                        count: issue.rowIds.length,
                      })}
                    </p>
                    <ul className="mt-2 space-y-1.5">
                      {issueRows.map((row) => (
                        <li
                          key={row.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-hq-surface-muted/40 px-2 py-1.5"
                        >
                          <span className="inline-flex flex-wrap items-center gap-1 text-sm">
                            {depositSlipReviewRowSummaryParts(
                              row,
                              diffKeys,
                              formatDepositSlipStatus,
                            ).map((part, index, parts) => (
                              <span
                                key={part.key}
                                className="inline-flex items-center gap-1"
                              >
                                <span
                                  className={
                                    part.differs
                                      ? "font-semibold text-hq-danger"
                                      : undefined
                                  }
                                >
                                  {part.text}
                                </span>
                                {index < parts.length - 1 ? (
                                  <span aria-hidden>·</span>
                                ) : null}
                              </span>
                            ))}
                          </span>
                          <button
                            type="button"
                            onClick={() => scrollToDepositSlipRow(row.id)}
                            className="whitespace-nowrap rounded-md border border-hq-border px-2 py-1 text-xs text-hq-fg hover:bg-hq-surface-muted"
                          >
                            {t("depositSlipWarningRowJump")}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {hasDuplicateMembers && !scoreTargetMeta?.showDepositSlipColumns ? (
          <div className="rounded-xl border border-hq-danger/40 bg-[#f8514915] p-4 text-sm text-hq-danger">
            <p className="font-medium">{t("duplicateMemberTitle")}</p>
            <ul className="mt-2 list-inside list-disc space-y-1">
              {duplicateMemberIssues.map((issue) => (
                <li key={issue.memberId}>
                  {t("duplicateMemberItem", {
                    member: issue.memberName,
                    count: issue.rowIds.length,
                  })}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-hq-fg">{t("duplicateMemberHint")}</p>
          </div>
        ) : null}

        {hasDuplicateOcrNames ? (
          <div className="rounded-xl border border-hq-danger/40 bg-[#f8514915] p-4 text-sm text-hq-danger">
            <p>{t("duplicateOcrNameRow")}</p>
          </div>
        ) : null}
      </div>

      {scoreTargetMeta?.showRosterColumns ? (
        <>
          {rosterLowQuality ? (
            <div
              role="status"
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-100"
            >
              {ROSTER_LOW_QUALITY_BANNER}
            </div>
          ) : null}
          <ReviewIssueNav
            currentIndex={reviewProblemNavIndex}
            total={reviewProblemRowIds.length}
            onPrev={goToPrevReviewProblem}
            onNext={goToNextReviewProblem}
            stickyTop={issueNavStickyTop}
          />
          <RosterVideoReviewTable
            rows={activeRows.map((row) => ({
              id: row.id,
              ocrName: row.ocrName,
              allianceRank: row.allianceRank ?? null,
              heroPowerM: row.heroPowerM ?? null,
              memberLevel: row.memberLevel ?? null,
              profession: row.profession ?? null,
              frameIndex: row.frameIndex,
              memberId: row.memberId,
              memberName: row.memberName,
              matchConfidence: row.matchConfidence,
              matchMethod: row.matchMethod,
              dedupeClusterId: row.dedupeClusterId ?? null,
              deleted: row.deleted,
            }))}
            members={rosterMembers}
            filterQuery={filterQuery}
            duplicateRowIds={duplicateRowIds}
            unmatchedRowIds={rosterValidation.unmatchedRowIds}
            onUpdateRow={updateRosterRow}
            onDeleteRow={deleteRow}
            onPreviewFrame={(frameIndex) => {
              const seconds = previewSeekSecondsForFrame(
                frameIndex,
                frameTimestamps,
              );
              if (seconds == null) return;
              setPreviewSeekRequest((prev) => ({
                seconds,
                nonce: (prev?.nonce ?? 0) + 1,
              }));
              setPreviewOpen(true);
            }}
            rowCanVideoPreview={(frameIndex) =>
              hasSourceVideo &&
              previewSeekSecondsForFrame(frameIndex, frameTimestamps) != null
            }
            onQuotaChange={({ canSubmitRanks }) =>
              setRosterQuotaCanSubmit(canSubmitRanks)
            }
          />
        </>
      ) : scoreTargetMeta?.showDepositSlipColumns ? (
        <>
          <ReviewIssueNav
            currentIndex={reviewProblemNavIndex}
            total={reviewProblemRowIds.length}
            onPrev={goToPrevReviewProblem}
            onNext={goToNextReviewProblem}
            stickyTop={issueNavStickyTop}
          />
          <DepositSlipVideoReviewTable
            rows={depositSlipRowsForUi.map((row) => ({
              id: row.id,
              ocrName: row.ocrName,
              score: row.score,
              powerLevel: row.powerLevel ?? null,
              memberLevel: row.memberLevel ?? null,
              profession: row.profession ?? null,
              allianceRankTitle: row.allianceRankTitle ?? null,
              rosterRankRaw: row.rosterRankRaw ?? null,
              memberId: row.memberId,
              memberName: row.memberName,
              matchConfidence: row.matchConfidence,
              matchMethod: row.matchMethod,
              frameIndex: row.frameIndex,
              dedupeClusterId: row.dedupeClusterId ?? null,
              dedupeFlag: row.dedupeFlag,
              deleted: row.deleted,
              scoreDefaulted: row.scoreDefaulted,
              depositAtInterpolated: row.depositAtInterpolated,
            }))}
            members={members}
            rosterAllianceTag={allianceTag}
            filterQuery={filterQuery}
            dedupeReport={dedupeReport}
            onUpdateRow={(id, patch) => updateRow(id, patch)}
            onDeleteRow={deleteRow}
            onPreviewFrame={(frameIndex) => {
              const seconds = previewSeekSecondsForFrame(
                frameIndex,
                frameTimestamps,
              );
              if (seconds == null) return;
              setPreviewSeekRequest((prev) => ({
                seconds,
                nonce: (prev?.nonce ?? 0) + 1,
              }));
              setPreviewOpen(true);
            }}
            rowCanVideoPreview={(frameIndex) =>
              hasSourceVideo &&
              previewSeekSecondsForFrame(frameIndex, frameTimestamps) != null
            }
            registerFollowAnchor={registerFollowAnchor}
            onVisibleRowIdsChange={onDepositSlipVisibleRowIdsChange}
            onSortKeyChange={onDepositSlipSortKeyChange}
            highlightedRowId={
              scoreTableFollowMeEnabled ? activeFollowMeRowId : null
            }
            onFollowMeActivateRow={
              scoreTableFollowMeEnabled ? activateFollowMeRow : undefined
            }
            onJumpToRow={scrollToDepositSlipRow}
            bankDepositSlips={selectedBankDepositSlips}
          />
        </>
      ) : (
        <>
      <ReviewIssueNav
        currentIndex={reviewProblemNavIndex}
        total={reviewProblemRowIds.length}
        onPrev={goToPrevReviewProblem}
        onNext={goToNextReviewProblem}
        stickyTop={issueNavStickyTop}
      />

      {isFrontlineTarget ? (
        <p className="text-sm text-hq-fg-muted">{t("frontlineCaptureHint")}</p>
      ) : null}

      <div className="min-w-0 max-w-full overflow-x-auto rounded-xl border border-hq-border">
        <table className="w-full min-w-full text-sm">
          <thead className="bg-hq-surface text-left text-hq-fg-muted">
            <tr>
              {scoreTargetMeta?.showRankColumn ? (
                <th className="w-14 px-3 py-3">
                  {scoreTargetMeta.showReviewRowNumber
                    ? t("colRowNumber")
                    : t("colRank")}
                </th>
              ) : null}
              <th className="min-w-0 px-3 py-3">{t("colName")}</th>
              <th className="min-w-[8rem] px-3 py-3 sm:min-w-[11rem]">
                {t("colMember")}
              </th>
              {scoreTargetMeta?.showStageColumn ? (
                <th className="px-3 py-3">{t("colStage")}</th>
              ) : null}
              {scoreTargetMeta?.showScoreColumn !== false ? (
                <th className="px-3 py-3">
                  {isAllianceKillsTarget ? t("colKills") : t("colScore")}
                </th>
              ) : null}
              <th className="w-10 px-2 py-3">
                <span className="sr-only">{t("rowVideoPreview")}</span>
              </th>
              <th className="w-10 px-2 py-3">
                <span className="sr-only">{t("deleteRow")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {reviewTableRows.map((row) => {
              const isDuplicateMember = duplicateRowIds.has(row.id);
              const isScoreConflict = liveScoreConflictIds.has(row.id);
              const isScoreGhost = scoreGhostDiscardRowIds.has(row.id);
              const isScoreGhostKeeper = scoreGhostKeeperRowIds.has(row.id);
              const frontlineIssues = isFrontlineTarget
                ? frontlineClientRowIssues(row)
                : [];
              const rowCanVideoPreview =
                hasSourceVideo &&
                previewSeekSecondsForFrame(row.frameIndex, frameTimestamps) !=
                  null;
              const rowClass = isDuplicateMember
                ? "border-t border-hq-border bg-[#f8514910]"
                : isScoreGhost
                  ? "border-t border-hq-border bg-[#388bfd10]"
                  : isScoreGhostKeeper
                    ? "border-t border-hq-border bg-[#388bfd08]"
                    : isScoreConflict
                      ? "border-t border-hq-border bg-hq-warning/10"
                      : "border-t border-hq-border";

              return (
              <tr
                key={row.id}
                className={rowClass}
                data-review-row-id={row.id}
                ref={registerFollowAnchor(row.id)}
                data-video-follow-anchor={row.id}
                onClick={() => {
                  if (scoreTableFollowMeEnabled) {
                    activateFollowMeRow(row.id);
                  }
                }}
                onFocusCapture={() => {
                  if (scoreTableFollowMeEnabled) {
                    activateFollowMeRow(row.id);
                  }
                }}
              >
                {scoreTargetMeta?.showRankColumn ? (
                  <td className="px-3 py-3 align-top">
                    {scoreTargetMeta.showReviewRowNumber ? (
                      <span
                        className="inline-flex min-w-[2rem] tabular-nums text-hq-fg-muted"
                        aria-label={
                          reviewLeaderboardRankById?.get(row.id) != null
                            ? t("reviewLeaderboardRank", {
                                n: reviewLeaderboardRankById.get(row.id)!,
                              })
                            : t("reviewLeaderboardRankUnknown")
                        }
                      >
                        {reviewLeaderboardRankById?.get(row.id) ?? "—"}
                      </span>
                    ) : (
                      <>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={
                            isFrontlineTarget
                              ? row.frontlineRankRaw ??
                                (row.rank != null ? String(row.rank) : "")
                              : row.rank ?? ""
                          }
                          onChange={(e) => {
                            updateRow(
                              row.id,
                              isFrontlineTarget
                                ? {
                                    frontlineRankRaw: e.target.value,
                                    rank: frontlinePositiveInteger(
                                      e.target.value,
                                    ),
                                  }
                                : {
                                    rank: parsePodiumRankInput(
                                      e.target.value,
                                    ),
                                  },
                            );
                          }}
                          aria-label={t("colRank")}
                          className="w-12 rounded-lg border border-hq-border bg-hq-canvas px-2 py-1.5"
                        />
                        {frontlineIssues.includes("rank") ? (
                          <p className="mt-1 text-xs text-hq-danger">
                            {t("frontlineInvalidRank")}
                          </p>
                        ) : null}
                      </>
                    )}
                  </td>
                ) : null}
                <td className="min-w-0 max-w-[9rem] px-3 py-3 align-top font-medium">
                  <div className="truncate" title={row.ocrName}>
                    {row.ocrName}
                  </div>
                  {isScoreConflict ? (
                    <p className="mt-1 text-xs text-hq-warning">
                      {isFrontlineTarget
                        ? t("frontlineResultConflict")
                        : t("scoreConflictRow")}
                    </p>
                  ) : null}
                  {isDuplicateMember ? (
                    <p className="mt-1 text-xs text-hq-danger">
                      {t("duplicateMemberRow")}
                    </p>
                  ) : null}
                  {(isScoreConflict || isDuplicateMember) &&
                  reviewSiblingGroups.some((ids) => ids.includes(row.id)) ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        keepRowDiscardSiblings(row.id);
                      }}
                      className="mt-1 text-left text-xs font-medium text-hq-accent underline underline-offset-2 hover:text-hq-fg"
                    >
                      {t("keepRowDiscardOthers")}
                    </button>
                  ) : null}
                  {isScoreGhost ? (
                    <p className="mt-1 text-xs text-[#58a6ff]">
                      {t("scoreGhostRow")}
                    </p>
                  ) : null}
                  {isScoreGhostKeeper && !isDuplicateMember ? (
                    <p className="mt-1 text-xs text-[#58a6ff]">
                      {t("scoreGhostKeeperRow")}
                    </p>
                  ) : null}
                </td>
                <td className="min-w-[8rem] px-3 py-3 align-top sm:min-w-[11rem]">
                  <AppSelect
                    value={row.memberId ?? ""}
                    onChange={(next) => {
                      const member = members.find((m) => m.id === next);
                      updateRow(row.id, {
                        memberId: next || null,
                        memberName: member?.current_name ?? null,
                        matchConfidence: next ? 1 : 0,
                        matchMethod: next
                          ? SCOREBOARD_MANUAL_MATCH_METHOD
                          : "none",
                      });
                    }}
                    aria-label={t("colMember")}
                    placeholder={t("unmatched")}
                    triggerClassName={`px-2 py-1.5 ${memberMatchConfidenceBorderClass(row.matchConfidence)}`}
                    searchable
                    searchMode="fuzzy"
                    combobox
                    hideEmptyOptionWhileSearching
                    searchPlaceholder={tMembers("searchPlaceholder")}
                    noSearchResultsLabel={t("memberSearchNoResults")}
                    options={buildMemberMatchSelectOptions(members, {
                      emptyLabel: t("unmatched"),
                      highlightMemberId: row.memberId,
                      highlightConfidence: row.matchConfidence,
                      selectedMembers: rows,
                    })}
                  />
                  {isFrontlineTarget &&
                  frontlineServerIssueRowIds.has(row.id) ? (
                    <p className="mt-1 text-xs text-hq-danger">
                      {t("frontlineInvalidRows")}
                    </p>
                  ) : null}
                </td>
                {scoreTargetMeta?.showStageColumn ? (
                  <td className="px-3 py-3 align-top">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={
                        row.frontlineStageRaw ??
                        (row.frontlineStage != null
                          ? String(row.frontlineStage)
                          : "")
                      }
                      onChange={(e) => {
                        updateRow(row.id, {
                          frontlineStageRaw: e.target.value,
                          frontlineStage: frontlinePositiveInteger(
                            e.target.value,
                          ),
                        });
                      }}
                      aria-label={t("colStage")}
                      className={`w-16 rounded-lg border bg-hq-canvas px-2 py-1.5 ${
                        frontlineIssues.includes("stage")
                          ? "border-hq-danger"
                          : "border-hq-border"
                      }`}
                    />
                    {frontlineIssues.includes("stage") ? (
                      <p className="mt-1 text-xs text-hq-danger">
                        {t("frontlineInvalidStage")}
                      </p>
                    ) : null}
                  </td>
                ) : null}
                {scoreTargetMeta?.showScoreColumn !== false ? (
                <td className="px-3 py-3 align-top">
                  {(() => {
                    const scoreNum = parseVsReviewScoreText(row.score);
                    const isZero = scoreNum === 0;
                    const showZeroWarning = isZero && !zeroScoreWarningDisabled;
                    const isNegative = scoreNum != null && scoreNum < 0;
                    let vsDay6DerivedNote: string | null = null;
                    let vsDay6InsufficientNote = false;
                    let vsDay6Conflict = false;
                    if (isWeeklyVsUpload && row.memberId && scoreNum != null) {
                      const coverage =
                        vsDay6CoverageTotals?.[row.memberId];
                      const derivation = deriveVsDay6Score(scoreNum, coverage);
                      if (derivation.status === "derived") {
                        vsDay6DerivedNote = t("vsDay6DerivedNote", {
                          derivedScore: formatVsDay6Amount(
                            derivation.derivedScore,
                          ),
                          day1To5Total: formatVsDay6Amount(coverage!.total),
                          rawScore: formatVsDay6Amount(scoreNum),
                        });
                      } else if (derivation.status === "conflict") {
                        vsDay6Conflict = true;
                      } else if (vsDay6CoverageTotals != null) {
                        vsDay6InsufficientNote = true;
                      }
                    }
                    return (
                      <div className="flex items-start gap-1">
                        <div>
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label={t("colScore")}
                          data-review-score-input=""
                          value={row.score ?? ""}
                          onChange={(e) =>
                            updateRow(row.id, { score: e.target.value })
                          }
                          className={`w-28 rounded-lg border bg-hq-canvas px-2 py-1.5 ${
                            isNegative
                              ? "border-hq-danger"
                              : showZeroWarning
                                ? "border-[#d29922]"
                                : "border-hq-border"
                          }`}
                        />
                        {frontlineIssues.includes("score") ? (
                          <p className="mt-1 text-xs text-hq-danger">
                            {t("frontlineInvalidScore")}
                          </p>
                        ) : null}
                        {vsDay6DerivedNote ? (
                          <p className="mt-1 text-xs text-hq-fg-muted">
                            {vsDay6DerivedNote}
                          </p>
                        ) : null}
                        {vsDay6Conflict ? <p className="mt-1 text-xs text-hq-danger">{tVs("conflict")}</p> : null}
                        {vsDay6InsufficientNote ? (
                          <p className="mt-1 text-xs text-[#d29922]">
                            {t("vsDay6InsufficientDataWarning")}
                          </p>
                        ) : null}
                        {showZeroWarning && (
                          <p className="mt-1 text-xs text-[#d29922]">
                            {t("scoreZeroWarning")}
                          </p>
                        )}
                        {isNegative && (
                          <p className="mt-1 text-xs text-hq-danger">
                            {t("scoreNegativeWarning")}
                          </p>
                        )}
                        </div>
                        {showScoreboardMemberActions &&
                        scoreboardRowOffersCreate(
                          row,
                          scoreboardOffers.offerCreate,
                        ) ? (
                          <button
                            type="button"
                            disabled={scoreboardMemberBusy}
                            onClick={() =>
                              openScoreboardMemberConfirm("create", [row.id])
                            }
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-hq-success hover:bg-hq-success/10 disabled:opacity-50"
                            title={t("createAllAsMembers", { count: 1 })}
                            aria-label={t("createAllAsMembers", { count: 1 })}
                          >
                            <UserPlus className="h-4 w-4" aria-hidden />
                          </button>
                        ) : null}
                        {showScoreboardMemberActions &&
                        scoreboardRowOffersRename(
                          row,
                          members,
                          scoreboardOffers.offerRename,
                        ) ? (
                          <button
                            type="button"
                            disabled={scoreboardMemberBusy}
                            onClick={() =>
                              openScoreboardMemberConfirm("rename", [row.id])
                            }
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#e3b341] hover:bg-[#d29922]/10 disabled:opacity-50"
                            title={t("addNamesForMembers", { count: 1 })}
                            aria-label={t("addNamesForMembers", { count: 1 })}
                          >
                            <UserPen className="h-4 w-4" aria-hidden />
                          </button>
                        ) : null}
                      </div>
                    );
                  })()}
                </td>
                ) : null}
                <td className="px-2 py-3 align-top">
                  {rowCanVideoPreview ? (
                    <button
                      type="button"
                      onClick={() => openRowVideoPreview(row)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-hq-accent hover:bg-hq-surface-muted"
                      title={t("rowVideoPreview")}
                      aria-label={t("rowVideoPreview")}
                    >
                      <Crosshair className="h-4 w-4" aria-hidden />
                    </button>
                  ) : null}
                </td>
                <td className="px-2 py-3 align-top">
                  <button
                    type="button"
                    onClick={() => deleteRow(row.id)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-hq-danger hover:bg-hq-surface-muted"
                    title={t("deleteRow")}
                    aria-label={t("deleteRow")}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end">
        <button
          type="button"
          disabled={addRowDisabled}
          onClick={() => void handleAddRow("end")}
          className="rounded-lg border border-hq-border px-3 py-2 text-sm hover:bg-hq-surface-muted disabled:opacity-50"
        >
          {addingRowBusy === "end" ? t("addingRow") : t("addRow")}
        </button>
      </div>
        </>
      )}

      {isVsPerformanceTarget ? (
        <VsVideoTotalsComparison
          state={vsEvidenceController.state}
          form={vsEvidenceController.form}
          locale={locale}
          scores={comparisonRows.map((row) => row.score)}
          complete={comparisonComplete}
          contextMatches={vsContextMatches}
        />
      ) : null}

      {!actionErrorNearReprocess ? renderActionErrorBanner() : null}
      {success && <p className="text-sm text-hq-green">{success}</p>}

      <div className="flex flex-wrap gap-3">
        <Link
          href={postSubmitReturnTo ?? "/tools/video-upload"}
          className="rounded-lg border border-hq-border px-4 py-2 text-sm hover:bg-hq-surface-muted"
        >
          {tc("back")}
        </Link>
        <button
          type="submit"
          disabled={!canSubmit}
          className="rounded-lg border border-hq-success bg-hq-success px-4 py-2 text-sm text-white disabled:opacity-50"
        >
          {submitting
            ? t("submitting")
            : scoreTargetMeta?.showRosterColumns
              ? t("saveRoster", { count: activeRows.length })
              : scoreTargetMeta?.showDepositSlipColumns
                ? t("saveDepositSlips", { count: activeRows.length })
                : isEventView && !(isFrontlineTarget && nativeFrontlineSubmit)
                  ? t("updateScores", { count: activeRows.length })
                  : isAllianceKillsTarget
                    ? t("saveKills", { count: activeRows.length })
                    : t("saveScores", { count: activeRows.length })}
        </button>
        {!isEventView ? (
        <button
          type="button"
          disabled={
            discarding ||
            jobStatus === "discarded" ||
            jobStatus === "complete"
          }
          onClick={() => void handleDiscard()}
          className="rounded-lg border border-hq-border px-4 py-2 text-sm text-hq-danger hover:bg-[#f8514910] disabled:opacity-50"
        >
          {discarding ? tc("loading") : t("discardResults")}
        </button>
        ) : null}
      </div>
      </form>

      {scoreboardConfirm ? (
        <ScoreboardMemberConfirmDialog
          key={`${scoreboardConfirm.action}:${scoreboardConfirm.drafts
            .map((draft) => draft.id)
            .join(",")}`}
          open
          action={scoreboardConfirm.action}
          drafts={scoreboardConfirm.drafts}
          // Opening the dialog sets scoreboardMemberBusy so review actions
          // cannot start a second confirm. That flag must not disable this form.
          busy={false}
          jobId={jobId}
          onOpenChange={(open) => {
            if (!open) {
              setScoreboardConfirm(null);
              setScoreboardMemberBusy(false);
            }
          }}
          onCommitted={(result) => {
            applyScoreboardMemberActionResult(result);
            setScoreboardConfirm(null);
            setScoreboardMemberBusy(false);
          }}
          onError={(message, connectUrl) => {
            setActionError(message, connectUrl ?? undefined);
          }}
        />
      ) : null}

      <Dialog
        open={pendingVsContext != null}
        onOpenChange={(open) => {
          if (!open) setPendingVsContext(null);
        }}
        title={tEvidence("attachmentLabel")}
      >
        <div className="p-5">
          <p className="text-sm text-hq-fg">{tEvidence("resetReview")}</p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={confirmVsContextChange}
              className="rounded-lg border border-hq-success bg-hq-success px-3 py-1.5 text-xs font-medium text-white"
            >
              {tc("next")}
            </button>
            <button
              type="button"
              onClick={() => setPendingVsContext(null)}
              className="rounded-lg border border-hq-border px-3 py-1.5 text-xs text-hq-fg hover:bg-hq-surface-muted"
            >
              {tVp("actions.cancel")}
            </button>
          </div>
        </div>
      </Dialog>

      {showRatingPrompt ? (
        <OcrRatingPrompt
          onClose={() => {
            setShowRatingPrompt(false);
            if (holdEventRedirectTimeoutRef.current != null) {
              window.clearTimeout(holdEventRedirectTimeoutRef.current);
              holdEventRedirectTimeoutRef.current = null;
            }
            if (!conductorSpinOffer) {
              setHoldEventRedirect(false);
            }
          }}
          onRate={persistJobRating}
        />
      ) : null}

      <ScoresReadySpinDialog
        open={conductorSpinOffer != null && !showRatingPrompt}
        onDismiss={() => {
          setConductorSpinOffer(null);
          setHoldEventRedirect(false);
        }}
        onSpin={() => {
          const href = conductorSpinOffer?.href;
          setConductorSpinOffer(null);
          if (href) {
            router.replace(href);
            return;
          }
          setHoldEventRedirect(false);
        }}
      />

      {showComparisonSheet && groupInfo?.group?.comparisonJson ? (
        <PassComparisonSheet
          groupId={groupInfo.group.id}
          comparison={groupInfo.group.comparisonJson}
          passes={groupInfo.passes}
          onClose={closeComparisonSheet}
          onSelectJob={(selectedJobId: string) => {
            void (async () => {
              const ok = await updateGroupSelection(
                { selectedJobId },
                `select:${selectedJobId}`,
              );
              if (!ok) return;
              setShowComparisonSheet(false);
              setShowComparisonPrompt(false);
              setComparisonDismissed(true);
              window.location.href = `/tools/video-upload/${selectedJobId}/review`;
            })();
          }}
          onAccuracyVote={(accuracyJobId: string) => {
            void updateGroupSelection(
              { accuracyJobId },
              `accuracy:${accuracyJobId}`,
            );
          }}
          groupActionBusy={groupActionBusy}
        />
      ) : null}
        </div>
      </div>
      {showSidePreview ? previewNode : null}
      {showBottomPreview ? previewNode : null}
      <Dialog
        open={overlappingLockedConfirmOpen}
        onOpenChange={setOverlappingLockedConfirmOpen}
        title={t("depositSlipOverlappingLockedConfirmTitle")}
      >
        <div className="flex max-w-lg flex-col gap-4">
          <h2 className="text-lg font-semibold text-hq-fg">
            {t("depositSlipOverlappingLockedConfirmTitle")}
          </h2>
          <p className="text-sm text-hq-fg-muted">
            {t("depositSlipOverlappingLockedHint")}
          </p>
          <ul className="max-h-64 space-y-3 overflow-y-auto rounded-lg border border-hq-border bg-hq-canvas p-3">
            {duplicateMemberIssues.map((issue) => {
              const issueRows = issue.rowIds
                .map((id) => activeRowById.get(id))
                .filter((row): row is ParsedRow => row != null);
              const diffKeys = diffKeysForDepositSlipRows(issueRows);
              return (
                <li key={issue.memberId}>
                  <p className="text-xs font-medium text-hq-danger">
                    {t("depositSlipOverlappingLockedGroup", {
                      commander: issue.memberName,
                      count: issue.rowIds.length,
                    })}
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {issueRows.map((row) => (
                      <li key={row.id} className="text-sm text-hq-fg">
                        {depositSlipReviewRowSummaryParts(
                          row,
                          diffKeys,
                          formatDepositSlipStatus,
                        ).map(
                          (part, index, parts) => (
                            <span key={part.key}>
                              <span
                                className={
                                  part.differs ? "font-semibold text-hq-danger" : undefined
                                }
                              >
                                {part.text}
                              </span>
                              {index < parts.length - 1 ? " · " : null}
                            </span>
                          ),
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setOverlappingLockedConfirmOpen(false)}
              className="rounded-lg border border-hq-border px-4 py-2 text-sm hover:bg-hq-surface-muted disabled:opacity-50"
            >
              {t("depositSlipOverlappingLockedConfirmBack")}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setOverlappingLockedConfirmOpen(false);
                void handleSubmit({ skipOverlappingLockedConfirm: true });
              }}
              className="rounded-lg border border-hq-success bg-hq-success px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              {submitting
                ? t("submitting")
                : t("depositSlipOverlappingLockedConfirmSave")}
            </button>
          </div>
        </div>
      </Dialog>
      <Dialog
        open={invalidMemberNames != null}
        onOpenChange={(open) => {
          if (!open) setInvalidMemberNames(null);
        }}
        title={t("invalidMemberTitle")}
        data-testid="invalid-member-roster-dialog"
      >
        <div className="flex max-w-lg flex-col gap-4">
          <h2 className="text-lg font-semibold text-hq-fg">
            {t("invalidMemberTitle")}
          </h2>
          <p className="text-sm text-hq-fg-muted">
            {invalidMemberNames && invalidMemberNames.length > 0
              ? t("invalidMemberBody", {
                  names: invalidMemberNames.join(", "),
                })
              : t("invalidMemberBodyUnnamed")}
          </p>
          {rosterRefreshNotice ? (
            <p className="text-sm text-hq-fg" role="status">
              {rosterRefreshNotice}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Link
              href="/members"
              className="rounded-lg border border-hq-border px-4 py-2 text-center text-sm hover:bg-hq-surface-muted"
            >
              {t("invalidMemberOpenMembers")}
            </Link>
            <button
              type="button"
              disabled={rosterRefreshBusy}
              onClick={() => void refreshRosterFromAshed()}
              className="rounded-lg border border-hq-success bg-hq-success px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              {rosterRefreshBusy ? tMembers("refreshing") : tMembers("refresh")}
            </button>
          </div>
        </div>
      </Dialog>
      {hasSourceVideo && !previewOpen ? (
        <button
          type="button"
          onClick={() => setPreviewOpen(true)}
          className="fixed bottom-20 right-4 z-40 inline-flex items-center gap-2 rounded-full border border-hq-accent bg-[#0c2d6b] px-4 py-2.5 text-sm font-medium text-hq-fg shadow-lg hover:bg-[#1a4480] sm:bottom-6"
          aria-label={t("previewVideo")}
        >
          <MonitorPlay className="h-4 w-4 shrink-0" aria-hidden />
          {t("previewVideo")}
        </button>
      ) : null}
      <VideoReviewSettingsFab onClick={() => setReviewSettingsOpen(true)} />
      <VideoReviewSettingsDialog
        open={reviewSettingsOpen}
        onOpenChange={setReviewSettingsOpen}
        showDepositSlipToggles={Boolean(scoreTargetMeta?.showDepositSlipColumns)}
        fillMissingDepositTimes={videoReviewSettings.fillMissingDepositTimes}
        onFillMissingDepositTimesChange={(next) =>
          patchVideoReviewSettings({ fillMissingDepositTimes: next })
        }
        fillMissingDepositAmounts={videoReviewSettings.fillMissingDepositAmounts}
        onFillMissingDepositAmountsChange={(next) =>
          patchVideoReviewSettings({ fillMissingDepositAmounts: next })
        }
        showFollowMe={hasSourceVideo && !scoreTargetMeta?.showRosterColumns}
        followMeEnabled={previewFollowMe}
        followMeDisabled={
          Boolean(
            scoreTargetMeta?.showDepositSlipColumns &&
              !depositSlipFollowMeCompatible(depositSlipSortKey),
          )
        }
        onFollowMeChange={(next) => {
          setPreviewFollowMe(next);
          if (next) setPreviewOpen(true);
        }}
        showDepositSlipPreviewMode={Boolean(
          scoreTargetMeta?.showDepositSlipColumns && hasSourceVideo && previewOpen,
        )}
        depositSlipPreviewMode={depositSlipPreviewMode}
        depositSlipPreviewModeFramesDisabled={!scoreTableFollowMeEnabled}
        onDepositSlipPreviewModeChange={setDepositSlipPreviewMode}
        timings={timings}
        fileName={fileName}
        comparisonJson={groupInfo?.group?.comparisonJson ?? null}
        onOpenComparison={canComparePasses ? openComparisonSheet : undefined}
        showInspect={canProcessVideo && !allianceStale}
        inspectHref={`/tools/video-jobs/${jobId}`}
        showReprocess={showReprocessAction}
        reprocessPending={reprocessPending}
        onReprocessClick={() => setReprocessDialogOpen(true)}
      />
      {reprocessDialogOpen ? (
        <AdminReprocessDialog
          key={jobId}
          open
          jobId={jobId}
          passKey={jobPassKey}
          extractionConfigJson={jobExtractionConfigJson}
          busy={reprocessPending}
          allowAdvanced={canReprocessAdvanced}
          copyVariant={canReprocessAdvanced ? "admin" : "processor"}
          onOpenChange={(nextOpen) => {
            if (!nextOpen && !reprocessPending) {
              setReprocessDialogOpen(false);
            }
          }}
          onConfirm={(body) => {
            void reprocessWithOptions(body);
          }}
        />
      ) : null}
    </div>
  );
}
