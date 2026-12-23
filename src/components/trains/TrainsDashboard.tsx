"use client";

import { ChevronDown } from "lucide-react";
import dynamic from "next/dynamic";
import { useCoverageFetch } from "@/components/time-off/CoverageConfirmation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { ConductorPickModal } from "@/components/trains/ConductorPickModal";
import type { ConductorPickMemberHint } from "@/components/trains/ConductorPickModal";
import {
  MANUAL_PICK_ELIGIBILITY_OVERRIDE_CODE,
  type ManualPickEligibilityReason,
} from "@/lib/trains/depleting-manual-pick.shared";
import { ConductorSwapDialog } from "@/components/trains/ConductorSwapDialog";
import { ConductorHistoryDialog } from "@/components/trains/ConductorHistoryDialog";
import { ConductorHistorySection } from "@/components/trains/ConductorHistorySection";
import { TrackDepartTimeButton } from "@/components/trains/TrackDepartTimeButton";
import { ConductorWheelModal } from "@/components/trains/ConductorWheelModal";
import {
  ConductorWheelSharePreviewDialog,
  releaseConductorWheelSharePreview,
  type ConductorWheelSharePreview,
} from "@/components/trains/ConductorWheelSharePreviewDialog";
import { EconomyWeekScoresOptionalDialog } from "@/components/trains/EconomyWeekScoresOptionalDialog";
import { ScoresReadySpinDialog } from "@/components/trains/ScoresReadySpinDialog";
import { TrainsHelpPanel } from "@/components/trains/TrainsHelpPanel";
import { TrainsGuidedConductorFlow } from "@/components/trains/TrainsGuidedConductorFlow";
import { TrainDayScoreStatsSummary } from "@/components/trains/TrainDayScoreStatsSummary";
import { TrainLockConfirmBanner } from "@/components/trains/TrainLockConfirmBanner";
import { TrainBoardingTiming } from "@/components/trains/TrainBoardingTiming";
import {
  trainDayScoreStatsFromVsDataStatus,
  vsDataStatusForTrainDaySelection,
  type TrainDayScoreStats,
} from "@/lib/trains/day-score-stats.shared";
import { renderConductorWheelSharePngBlob } from "@/lib/client/conductor-wheel-share-image.client";
import { renderEconomicVictoryReportPngBlob } from "@/lib/client/economic-victory-report-image.client";
import { fetchEconomicVictoryShare } from "@/lib/client/economic-victory-share.client";
import {
  formatQualifiedVsDayLabel,
  vsDayDisplayParts,
} from "@/lib/trains/vs-day-display.shared";
import {
  economicVictoryReportLine,
  type EconomicVictoryReport,
} from "@/lib/trains/economic-victory-report.shared";
import { PRICE_IS_RIGHT_MIN_VS_SCORE } from "@/lib/trains/train-economy-threshold.shared";
import { fetchConductorShareScoreProof } from "@/lib/client/conductor-share-score-proof.client";
import { buildShareViewportForWinner } from "@/lib/trains/conductor-wheel-reel.shared";
import {
  formatWheelShareEligibilityLine,
  formatWheelShareScore,
  resolveWheelShareEligibility,
  wheelShareScoreBoard,
  winProbabilityFromTicketPool,
} from "@/lib/trains/conductor-wheel-share.shared";
import { isConductorConfirmationSatisfied } from "@/lib/trains/conductor-record.shared";
import {
  SpinWeekConductorFlow,
  type SpinWeekConductorFlowHandle,
} from "@/components/trains/SpinWeekConductorFlow";
import { ClearWeekScheduleDialog } from "@/components/trains/ClearWeekScheduleDialog";
import { TrainPivotBanner } from "@/components/trains/TrainPivotBanner";
import { TrainPlanWeekBanner } from "@/components/trains/TrainPlanWeekBanner";
import { PastTemplatePaintConfirmDialog } from "@/components/trains/PastTemplatePaintConfirmDialog";
import { PaintRuleConductorGateDialog } from "@/components/trains/PaintRuleConductorGateDialog";
import { TrainsServerTimeClock } from "@/components/trains/TrainsServerTimeClock";
import { TrainsUserSettingsMenu } from "@/components/trains/TrainsUserSettingsMenu";
import {
  TrainsWalkthroughOverlay,
  trainsWalkthroughSeen,
} from "@/components/trains/TrainsWalkthroughOverlay";
import {
  TrainsWalkthroughProvider,
  type WalkthroughContextValue,
} from "@/lib/trains/walkthrough-context";
import { ScoreLeaderboardPodium } from "@/components/trains/ScoreLeaderboardPodium";
import { PriceIsRightTicketsPanel } from "@/components/trains/PriceIsRightTicketsPanel";
import { ConductorInviteMessage } from "@/components/trains/ConductorInviteMessage";
import { TodayConductorCard } from "@/components/trains/TodayConductorCard";
import { WeekTemplateChangeDialog } from "@/components/trains/WeekTemplateChangeDialog";
import { DayMechanismPickerDialog } from "@/components/trains/DayMechanismPickerDialog";
import { WeekTemplatePickerDialog } from "@/components/trains/WeekTemplatePickerDialog";
import { useHotkeys } from "@/components/hotkeys/HotkeyProvider";
import {
  TRAINS_HOTKEY_ACTION_IDS,
  type TrainsHotkeyActionId,
} from "@/lib/hotkeys/trains-hotkeys.shared";
import { WheelBlockedDialog } from "@/components/trains/WheelBlockedDialog";
import { EconomicVictoryMissingOpponentDialog } from "@/components/trains/EconomicVictoryMissingOpponentDialog";
import {
  TrainEligibilityDialog,
  type PoolDetailsOption,
} from "@/components/trains/TrainEligibilityDialog";
import { TrainSpinSourcePanel } from "@/components/trains/TrainSpinSourcePanel";
import { TrainMonthCalendar } from "@/components/trains/TrainMonthCalendar";
import { MonthPaintLeaveProvider } from "@/components/trains/MonthPaintLeave";
import { MonthPaintLeaveBridge } from "@/components/trains/MonthPaintLeaveBridge";
import {
  formatTrainReadyMessage,
  shouldAnnounceTrainLockForDate,
} from "@/lib/trains/discord-bot.shared";
import { buildDiscordBotAppUrl } from "@/lib/discord/app-url.shared";
import type { DiscordBotLocale } from "@/lib/discord/i18n";
import { formatRelativeConductorLastConducted } from "@/lib/trains/conductor-last-conducted-display.shared";
import { resolveConductorMechanismLabel } from "@/lib/trains/conductor-mechanism-labels.shared";
import {
  TrainScheduleViewToggle,
  type ScheduleView,
} from "@/components/trains/TrainScheduleViewToggle";
import {
  WeekScheduleStrip,
  canSpinVip,
} from "@/components/trains/WeekScheduleStrip";
import { Dialog } from "@/components/ui/dialog";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { buildProvisionalWeekPage } from "@/lib/client/week-schedule-provisional";
import {
  addCalendarDays,
  getMonthKey,
  isWithinPivotWindow,
  monthEndFromKey,
  monthStartFromKey,
} from "@/lib/trains/game-time";
import type {
  MonthSchedulePagePayload,
  RuleTemplateSummary,
  TrainsDashboardPayload,
  WeekSchedulePagePayload,
} from "@/lib/trains/load-dashboard";
import { FAMILY_LABEL_KEY } from "@/components/events/EventSourcePicker";
import type { EventTarget } from "@/lib/hq-events/event-types.shared";
import type { EventEligibilityPreview } from "@/lib/trains/event-eligibility.shared";
import { conductorRuleUsesPriceIsFreightRoll } from "@/lib/trains/heavy-hitter-pool.shared";
import {
  conductorRuleDrawsPairedVip,
  conductorRulePoolType,
  isMemberEligibleForConductorRule,
} from "@/lib/trains/rules/derive.shared";
import {
  conductorRuleIdentity,
  conductorRuleLabelKey,
  eventUnboundLabelKey,
  ruleLabelText,
  vipRuleIdentity,
  type ConductorRule,
  type DayRulePatch,
  type DayRules,
  type VipRule,
} from "@/lib/trains/rules/catalog.shared";
import {
  DAY_RULE_PALETTE,
  defaultScopeForPaletteId,
  paletteEntryOpensEventPicker,
  paletteIdForRule,
  ruleForPaletteSelection,
  scopeForRule,
  type DayRulePaletteId,
} from "@/lib/trains/rules/palette.shared";
import { templateRulesForDate } from "@/lib/trains/rules/template-days.shared";
import {
  conductorRuleIsAutomatic,
  spinSourceForVipRule,
  supportsManualVipPickForRule,
} from "@/lib/trains/rules/derive.shared";
import { resolveScoreLeaderboardKind } from "@/lib/trains/score-leaderboard-podium.shared";
import {
  conductorSpinSourceForTrainDay,
} from "@/lib/trains/train-day-context.shared";
import {
  isPoolSpinSource,
  type SpinSource,
} from "@/lib/trains/spin-source.shared";
import { canStartConductorSwap } from "@/lib/trains/conductor-swap.shared";
import { currentGuidedStep } from "@/lib/trains/guided-flow.shared";
import { recordTrainsRosterSyncTransaction } from "@/lib/connect/ashed-network-log.shared";
import { rosterSyncCapabilityAllowsInPageSync } from "@/lib/trains/roster-data-status.shared";

import { buildTrainsGuidedVideoUploadHref } from "@/lib/trains/guided-video-upload.shared";
import { buildPendingVsVideoCta } from "@/lib/trains/pending-vs-video-cta.shared";
import { shouldConfirmEconomyWeekWithoutScores } from "@/lib/trains/vs-data-status.shared";
import {
  WEEK_TEMPLATES,
  type PoolRefreshedInfo,
  type PoolType,
  type RollCandidate,
  type RollResult,
  type WeekTemplateType,
} from "@/lib/trains/types";
import { scoreDayRuleFromDayConfigs } from "@/lib/trains/train-day-context.shared";
import {
  formatTrainPointCount,
  type MemberQualificationPayload,
} from "@/lib/trains/train-conductor-minimums.shared";
import {
  applyOptimisticClearPendingConductor,
  applyOptimisticConductorPick,
  applyOptimisticConductorRoll,
  applyOptimisticNumberedSpinRoll,
  applyOptimisticNoVip,
  applyOptimisticConductorSwap,
  applyOptimisticLock,
  applyOptimisticPaint,
  applyOptimisticUnlock,
  type TrainsDashboardSnapshot,
} from "@/lib/trains/optimistic-dashboard.shared";
import {
  mirrorPageOntoTrack,
  mirrorTrackSliceToPage,
} from "@/lib/trains/week-track-page.shared";
import {
  isWheelBlockedError,
  parseTrainRollError,
  type TrainRollErrorDetails,
  type TrainRollErrorResponse,
} from "@/lib/trains/roll-errors.shared";
import { latestLockedDateInWeek, pivotEconomyTargetDates } from "@/lib/trains/week-template-change.shared";
import { spinWeekDayLabel, spinWheelDatesFromList } from "@/lib/trains/spin-week.shared";
import {
  LOCKED_DAY_PAINT_BLOCKED_CODE,
  planPaintRuleConductorGates,
  type PaintRuleConductorBlocker,
} from "@/lib/trains/paint-rule-conductor-gate.shared";
import { TRAIN_OWNERSHIP_REQUIRED_CODE } from "@/lib/trains/train-ownership.shared";
import {
  canSpinConductorForRule,
  hasValidConductorPickForDay,
} from "@/lib/trains/conductor-mechanism.shared";
import {
  hasPendingNumberedConductorPick,
  hasPendingNumberedVipPick,
  isNumberedSpinSyntheticMemberId,
} from "@/lib/trains/numbered-spin.shared";
import {
  allianceTrainWeekFromRow,
  getTrainWeekStart,
  weekDatesInTrainWeek,
} from "@/lib/trains/train-week-calendar.shared";
import {
  canClearPendingConductor,
  canManualPickForDate,
  canOfficerChangeTemplateForDate,
  canRollForDate,
  dayMechanismPickerTargetDate,
} from "@/lib/trains/trains-day-actions.shared";
import {
  TRAINS_DISPLAY_WEEK_STARTS,
} from "@/lib/trains/trains-display-calendar.shared";
import {
  wheelSpeedMultiplier,
} from "@/lib/trains/trains-wheel-speed.shared";
import {
  isProvisionalDayConfig,
  resolveWeekTemplateDisplay,
} from "@/lib/trains/week-schedule-day-configs.shared";
import {
  DEFAULT_TRAIN_TRACK,
  defaultTrackDepartMinutes,
  formatTrackDepartTime,
  parseTrackDepartTimeInput,
  parseTrainTrack,
  type TrainTrack,
} from "@/lib/trains/track.shared";
import { rankPoolForSkip } from "@/lib/trains/pool-skip.shared";

const TrainsInlineVsUpload = dynamic(() =>
  import("@/components/trains/TrainsInlineVsUpload").then(
    (mod) => mod.TrainsInlineVsUpload,
  ),
);

type Props = {
  initial: TrainsDashboardPayload;
  /** From `?date=` when returning from VS score upload, or the hub default. */
  initialSelectedDate?: string | null;
  initialTrack?: TrainTrack;
  /**
   * Train week for `initialSelectedDate` when that day is outside the week
   * bundled on `initial` (the week that contains server today).
   */
  initialViewedWeek?: WeekSchedulePagePayload | null;
  initialEventId?: string | null;
  /** From `?scoresReady=1` after VS scores were saved. */
  initialScoresReady?: boolean;
  /** From `?autoSpin=1` after the post-submit spin prompt. */
  initialAutoSpin?: boolean;
  /** Video processor + Ashed state for the inline VS score upload. */
  videoUpload?: {
    canProcess: boolean;
    ashedConnected: boolean;
    memberName?: string | null;
  };
};

type RollResponse = TrainRollErrorResponse & {
  result?: RollResult;
  stats?: {
    lastConductedDate: string | null;
    conductsThisYear: number;
  };
  poolsRefreshed?: PoolRefreshedInfo[];
};

type PoolRefreshedHint = PoolRefreshedInfo & {
  role: "conductor" | "vip";
};

type PaintOptions = {
  /** Template to stamp on the week schedule when this paint sets one. */
  updateWeekTemplate?: string | null;
  /** Template to persist when materializing a draft week on first paint. */
  preferredWeekTemplate?: string | null;
  /** Provenance for the calendar cell — never a draw input. */
  sourceTemplateId?: string | null;
};

function weekPageFromDashboard(
  initial: TrainsDashboardPayload,
): WeekSchedulePagePayload {
  return {
    weekStart: initial.weekStart,
    weekEnd: initial.weekEnd,
    templateId: initial.schedule?.templateId ?? null,
    dayConfigs: initial.dayConfigs,
    weekRecords: initial.weekRecords,
    dayScoreStats: initial.weekDayScoreStats ?? {},
    tracks: initial.tracks ?? [],
  };
}

export function TrainsDashboard({
  initial,
  initialSelectedDate = null,
  initialTrack = DEFAULT_TRAIN_TRACK,
  initialViewedWeek = null,
  initialEventId = null,
  initialScoresReady = false,
  initialAutoSpin = false,
  videoUpload,
}: Props) {
  const t = useTranslations("trains");
  const tRules = useTranslations("trains.rules");
  const tEventEvidence = useTranslations("eventEvidence");
  const tNav = useTranslations("nav");
  const locale = useLocale();
  const { coverageFetch, coverageDialog } = useCoverageFetch();
  const router = useRouter();
  const pathname = usePathname();
  const [data, setData] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [unlockConfirm, setUnlockConfirm] = useState(false);
  const [unlockRequestCopied, setUnlockRequestCopied] = useState(false);
  const [trainReadyConfirm, setTrainReadyConfirm] = useState(false);
  const [scoresReadyOpen, setScoresReadyOpen] = useState(
    initialScoresReady && !initialAutoSpin,
  );
  const [wheelOpen, setWheelOpen] = useState(false);
  const [wheelWinner, setWheelWinner] = useState<{
    memberId: string;
    memberName: string;
  } | null>(null);
  const [wheelStats, setWheelStats] = useState<
    RollResponse["stats"] | null
  >(null);
  const [wheelCandidates, setWheelCandidates] = useState<RollCandidate[]>([]);
  const [wheelQualification, setWheelQualification] =
    useState<MemberQualificationPayload | null>(null);
  const [wheelDayLabel, setWheelDayLabel] = useState<string | null>(null);
  const [wheelRule, setWheelRule] = useState<ConductorRule | VipRule | null>(
    null,
  );
  const [wheelRoleLabel, setWheelRoleLabel] = useState<string | null>(null);
  const [wheelNumberedPoolSize, setWheelNumberedPoolSize] = useState<
    number | null
  >(null);
  const [wheelReport, setWheelReport] = useState<EconomicVictoryReport | null>(
    null,
  );
  const pairedVipFollowUpRef = useRef<{
    vip: NonNullable<RollResult["pairedVip"]>;
    boardRule: ConductorRule | VipRule | null;
  } | null>(null);
  const [conductorDisqualified, setConductorDisqualified] =
    useState<RollResult | null>(null);
  const [selectedDate, setSelectedDate] = useState(
    initialSelectedDate ?? initial.today,
  );
  const selectedDateRef = useRef(selectedDate);
  const [selectedTrack, setSelectedTrack] = useState<TrainTrack>(initialTrack);
  const selectedTrackRef = useRef(selectedTrack);
  const openingWeek = initialViewedWeek ?? weekPageFromDashboard(initial);
  const [viewedWeek, setViewedWeek] = useState<WeekSchedulePagePayload>(
    openingWeek,
  );
  const viewedWeekStartRef = useRef(openingWeek.weekStart);
  const [scheduleView, setScheduleView] = useState<ScheduleView>("week");
  const scheduleViewRef = useRef(scheduleView);
  const monthPaintLeaveRequestRef = useRef<(action: () => void) => void>(
    (action) => action(),
  );
  const initialMonthKey = getMonthKey(initial.today);
  const [viewedMonth, setViewedMonth] = useState<MonthSchedulePagePayload>({
    monthKey: initialMonthKey,
    monthStart: monthStartFromKey(initialMonthKey),
    monthEnd: monthEndFromKey(initialMonthKey),
    dayConfigs: initial.dayConfigs,
    monthRecords: initial.weekRecords,
  });
  const viewedMonthKeyRef = useRef(initialMonthKey);
  const fetchMonthRef = useRef<(monthKey: string) => Promise<void>>(
    async () => {},
  );
  const selectDate = useCallback((date: string, track?: TrainTrack) => {
    const trackChanged =
      track != null && track !== selectedTrackRef.current;
    if (track) {
      selectedTrackRef.current = track;
      setSelectedTrack(track);
      setViewedWeek((page) => mirrorTrackSliceToPage(page, track));
    }
    selectedDateRef.current = date;
    setUnlockRequestCopied(false);
    setUnlockConfirm(false);
    setSelectedDate(date);
    const params = new URLSearchParams(
      typeof window === "undefined" ? "" : window.location.search,
    );
    params.set("date", date);
    params.set("track", String(track ?? selectedTrackRef.current));
    router.replace(`${pathname}?${params.toString()}`);
    // Month payload is single-track — reload when the switcher changes track.
    if (trackChanged && scheduleViewRef.current === "month") {
      void fetchMonthRef.current(viewedMonthKeyRef.current);
    }
  }, [pathname, router]);
  const [pickOpen, setPickOpen] = useState(false);
  const [pickRole, setPickRole] = useState<"conductor" | "vip">("conductor");
  const [pickHintsLoading, setPickHintsLoading] = useState(false);
  const [pickHintsRaw, setPickHintsRaw] = useState<
    Record<
      string,
      { lastConductedDate: string; conductorMechanism: string | null }
    >
  >({});
  const [pickPoolPickedMemberIds, setPickPoolPickedMemberIds] = useState<
    Set<string>
  >(new Set());
  const [pickPoolUnselectedMemberIds, setPickPoolUnselectedMemberIds] =
    useState<Set<string> | null>(null);
  const [pickEligibilityOverrideMemberId, setPickEligibilityOverrideMemberId] =
    useState<string | null>(null);
  const [recognitionPickPrompt, setRecognitionPickPrompt] = useState<{
    member: { memberId: string; memberName: string };
    options?: {
      allowSameGenerationReuse?: boolean;
      allowEligibilityOverride?: boolean;
    };
  } | null>(null);
  const [recognitionNoteDraft, setRecognitionNoteDraft] = useState("");
  const closePickModal = () => {
    setPickOpen(false);
    setPickHintsRaw({});
    setPickHintsLoading(false);
    setPickPoolPickedMemberIds(new Set());
    setPickPoolUnselectedMemberIds(null);
    setPickEligibilityOverrideMemberId(null);
  };
  const [reseedHintOpen, setReseedHintOpen] = useState(false);
  const [poolRefreshedHint, setPoolRefreshedHint] =
    useState<PoolRefreshedHint | null>(null);
  const poolRefreshedQueueRef = useRef<PoolRefreshedHint[]>([]);
  const [wheelBlocked, setWheelBlocked] = useState<TrainRollErrorDetails | null>(
    null,
  );
  const [economyScoresConfirmOpen, setEconomyScoresConfirmOpen] =
    useState(false);
  const requestConductorSpinRef = useRef<() => void>(() => {});
  const [wheelBlockedRole, setWheelBlockedRole] = useState<
    "conductor" | "vip"
  >("conductor");
  const [evMissingOpponentOpen, setEvMissingOpponentOpen] = useState(false);
  const [evMissingOpponentRole, setEvMissingOpponentRole] = useState<
    "conductor" | "vip"
  >("conductor");
  const [shareExportBusy, setShareExportBusy] = useState(false);
  const [shareExportError, setShareExportError] = useState<string | null>(null);
  const [shareExportPreview, setShareExportPreview] =
    useState<ConductorWheelSharePreview | null>(null);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [dayMechanismPickerOpen, setDayMechanismPickerOpen] = useState(false);
  const [dayMechanismPickerEventRole, setDayMechanismPickerEventRole] =
    useState<"conductor" | "vip" | null>(null);
  const [dayMechanismPickerDate, setDayMechanismPickerDate] = useState<
    string | null
  >(null);

  // Event results entries on every paint surface funnel here — the shared
  // event rule picker inside the day mechanism dialog, on one apply path.
  const [pendingMenuConductorRule, setPendingMenuConductorRule] = useState<
    ConductorRule | null | undefined
  >(undefined);
  const [dayMechanismPaintBoth, setDayMechanismPaintBoth] = useState(false);

  const openEventRuleConfig = useCallback(
    (
      date: string,
      role: "conductor" | "vip" = "conductor",
      options?: {
        pendingConductorRule?: ConductorRule | null;
        paintBoth?: boolean;
      },
    ) => {
      selectDate(date);
      setDayMechanismPickerDate(date);
      setDayMechanismPickerEventRole(role);
      setPendingMenuConductorRule(options?.pendingConductorRule);
      setDayMechanismPaintBoth(options?.paintBoth === true);
      setDayMechanismPickerOpen(true);
    },
    [
      selectDate,
      setDayMechanismPickerDate,
      setDayMechanismPickerEventRole,
      setDayMechanismPickerOpen,
      setPendingMenuConductorRule,
      setDayMechanismPaintBoth,
    ],
  );
  const [pendingTemplateChange, setPendingTemplateChange] = useState<{
    templateId: string;
    weekStart: string;
    weekEnd: string;
    lockedThroughDate: string | null;
  } | null>(null);
  const [pivotBusy, setPivotBusy] = useState(false);
  const [poolDetailsOpen, setPoolDetailsOpen] = useState(false);
  const [poolDetailsInitialType, setPoolDetailsInitialType] =
    useState<PoolType | null>(null);
  const [conductorHistoryOpen, setConductorHistoryOpen] = useState(false);
  const [historyDialogMemberId, setHistoryDialogMemberId] = useState<
    string | null
  >(null);
  const [historyDialogMemberName, setHistoryDialogMemberName] = useState<
    string | null
  >(null);
  const [trackDepartTimesBusy, setTrackDepartTimesBusy] = useState(false);
  const saveTrackDepartTime = useCallback(
    async (track: TrainTrack, nextMinutes: number): Promise<boolean> => {
      const current = data.trackDepartMinutes ?? defaultTrackDepartMinutes();
      const next = { ...current, [track]: nextMinutes };
      setTrackDepartTimesBusy(true);
      try {
        const res = await fetch("/api/trains/track-times", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            track1: formatTrackDepartTime(next[1]),
            track2: formatTrackDepartTime(next[2]),
          }),
        });
        if (!res.ok) return false;
        const body = (await res.json()) as {
          track1?: string;
          track2?: string;
        };
        const parsed1 = body.track1
          ? (parseTrackDepartTimeInput(body.track1) ?? next[1])
          : next[1];
        const parsed2 = body.track2
          ? (parseTrackDepartTimeInput(body.track2) ?? next[2])
          : next[2];
        setData((prev) => ({
          ...prev,
          trackDepartMinutes: { 1: parsed1, 2: parsed2 },
        }));
        return true;
      } catch {
        return false;
      } finally {
        setTrackDepartTimesBusy(false);
      }
    },
    [data.trackDepartMinutes],
  );
  const monthSpinFlowRef = useRef<SpinWeekConductorFlowHandle>(null);
  const [walkthroughOpen, setWalkthroughOpen] = useState(() => {
    if (typeof window === "undefined") return false;
    if (!initial.canManageTrains || initial.activeMemberCount === 0) return false;
    return !trainsWalkthroughSeen();
  });
  const [walkthroughKey, setWalkthroughKey] = useState(0);
  const walkthroughRef = useRef<WalkthroughContextValue | null>(null);
  const [walkthroughSandbox, setWalkthroughSandbox] = useState<{
    weekTemplate: WeekTemplateType | null;
    dayOverrides: Record<string, WeekTemplateType>;
  }>({ weekTemplate: null, dayOverrides: {} });
  const [swapOpen, setSwapOpen] = useState(false);
  const [swapBusy, setSwapBusy] = useState(false);
  const [eventEvidenceGateState, setEventEvidenceGate] = useState<{
    ruleKey: string;
    ready: boolean | null;
    eventId: string | null;
  } | null>(null);
  const [pollFallbackConfirm, setPollFallbackConfirm] = useState<{
    role: "conductor" | "vip";
    count: number;
  } | null>(null);
  const [rollingRole, setRollingRole] = useState<"conductor" | "vip" | null>(
    null,
  );
  const [reseedingPool, setReseedingPool] = useState<PoolType | null>(null);
  const [conductorLockBusy, setConductorLockBusy] = useState<
    "lock" | "unlock" | "clear" | "confirm" | null
  >(null);
  const [clearWeekOpen, setClearWeekOpen] = useState(false);
  const [clearWeekBusy, setClearWeekBusy] = useState(false);
  const [pendingPastPaint, setPendingPastPaint] = useState<{
    dates: string[];
    rules: DayRulePatch;
    options?: PaintOptions;
  } | null>(null);
  const [pendingPaintRuleGate, setPendingPaintRuleGate] = useState<{
    kind: "clear" | "request_unlock";
    blockers: PaintRuleConductorBlocker[];
    dates: string[];
    rules: DayRulePatch;
    options?: PaintOptions;
  } | null>(null);
  const [paintRuleGateBusy, setPaintRuleGateBusy] = useState(false);
  const [pastPaintBusy, setPastPaintBusy] = useState(false);
  const [autoRollNotice, setAutoRollNotice] = useState<{
    date: string;
    memberName: string;
    role: "conductor" | "vip";
  } | null>(null);
  const [rosterSyncBusy, setRosterSyncBusy] = useState(false);
  const [rosterSyncNotice, setRosterSyncNotice] = useState<string | null>(null);
  const [rosterSyncNoticeTone, setRosterSyncNoticeTone] = useState<
    "success" | "warning" | "error"
  >("success");

  const trainWeekConfig = useMemo(
    () => allianceTrainWeekFromRow({ trainWeekStartDow: data.trainWeekStartDow }),
    [data.trainWeekStartDow],
  );

  const { displayWeekStartDow, wheelSpinSpeed } = data;

  const wheelAnimMultiplier = useMemo(
    () => wheelSpeedMultiplier(wheelSpinSpeed),
    [wheelSpinSpeed],
  );
  const spinWheelAnimMultiplier = useMemo(
    () => wheelSpeedMultiplier("fast"),
    [],
  );

  const weekdayHeaderLabels = useMemo(() => {
    const keys =
      displayWeekStartDow === TRAINS_DISPLAY_WEEK_STARTS.monday
        ? (["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const)
        : (["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const);
    return keys.map((key) => t(`weekdays.${key}`));
  }, [displayWeekStartDow, t]);

  const applySnapshot = useCallback((next: TrainsDashboardSnapshot) => {
    setData(next.data);
    setViewedWeek(
      mirrorPageOntoTrack(next.viewedWeek, selectedTrackRef.current),
    );
    setViewedMonth(next.viewedMonth);
  }, []);

  useEffect(() => {
    scheduleViewRef.current = scheduleView;
  }, [scheduleView]);

  const snapshotRef = useRef<TrainsDashboardSnapshot>({
    data: initial,
    viewedWeek: {
      weekStart: initial.weekStart,
      weekEnd: initial.weekEnd,
      templateId: initial.schedule?.templateId ?? null,
      dayConfigs: initial.dayConfigs,
      weekRecords: initial.weekRecords,
      dayScoreStats: initial.weekDayScoreStats ?? {},
      tracks: initial.tracks ?? [],
    },
    viewedMonth: {
      monthKey: initialMonthKey,
      monthStart: monthStartFromKey(initialMonthKey),
      monthEnd: monthEndFromKey(initialMonthKey),
      dayConfigs: initial.dayConfigs,
      monthRecords: initial.weekRecords,
    },
  });

  useEffect(() => {
    snapshotRef.current = { data, viewedWeek, viewedMonth };
  }, [data, viewedWeek, viewedMonth]);

  const refreshRef = useRef<() => Promise<void>>(async () => {});

  const pendingWheelRollRef = useRef<{
    date: string;
    role: "conductor" | "vip";
    result: NonNullable<RollResponse["result"]>;
  } | null>(null);

  const poolRefreshRole = useCallback(
    (poolType: PoolType): "conductor" | "vip" =>
      poolType === "event_top_x" ? "vip" : "conductor",
    [],
  );

  const presentPoolRefreshedHints = useCallback(
    (items: PoolRefreshedInfo[]) => {
      if (items.length === 0) return;
      const mapped = items.map((item) => ({
        ...item,
        role: poolRefreshRole(item.poolType),
      }));
      setPoolRefreshedHint((current) => {
        if (current) {
          poolRefreshedQueueRef.current.push(...mapped);
          return current;
        }
        const [first, ...rest] = mapped;
        poolRefreshedQueueRef.current.push(...rest);
        return first ?? null;
      });
    },
    [poolRefreshRole, setPoolRefreshedHint],
  );

  const dismissPoolRefreshedHint = useCallback(() => {
    const next = poolRefreshedQueueRef.current.shift() ?? null;
    setPoolRefreshedHint(next);
  }, [setPoolRefreshedHint]);

  const handleWheelClose = useCallback(() => {
    const pending = pendingWheelRollRef.current;
    const followUp =
      pending?.role === "conductor" && pending.result.draftPersisted !== false
        ? pairedVipFollowUpRef.current
        : null;
    pairedVipFollowUpRef.current = null;
    pendingWheelRollRef.current = null;
    setWheelQualification(null);
    setWheelReport(null);
    if (!followUp) {
      setWheelOpen(false);
      setWheelDayLabel(null);
      setWheelRoleLabel(null);
      setWheelNumberedPoolSize(null);
    }
    if (!pending) return;
    if (pending.result.draftPersisted === false) return;

    if (
      pending.result.numberedRank != null &&
      pending.result.numberedPoolSize != null
    ) {
      applySnapshot(
        applyOptimisticNumberedSpinRoll(
          snapshotRef.current,
          pending.date,
          pending.role,
          {
            rank: pending.result.numberedRank,
            poolSize: pending.result.numberedPoolSize,
          },
        ),
      );
    } else if (!isNumberedSpinSyntheticMemberId(pending.result.memberId)) {
      applySnapshot(
        applyOptimisticConductorRoll(
          snapshotRef.current,
          pending.date,
          pending.role,
          pending.result,
        ),
      );
    }
    if (pending.result.poolRefreshed) {
      presentPoolRefreshedHints([pending.result.poolRefreshed]);
    }
    if (followUp) {
      pendingWheelRollRef.current = {
        date: pending.date,
        role: "vip",
        result: {
          memberId: followUp.vip.memberId,
          memberName: followUp.vip.memberName,
          mechanism: "r3_lottery",
          isAutomatic: false,
          wheelCandidates: followUp.vip.wheelCandidates,
          draftPersisted: true,
        },
      };
      setWheelCandidates(followUp.vip.wheelCandidates ?? []);
      setWheelWinner({
        memberId: followUp.vip.memberId,
        memberName: followUp.vip.memberName,
      });
      setWheelRule(followUp.boardRule);
      setWheelRoleLabel(t("spinSource.vipRole"));
      setWheelOpen(true);
      return;
    }
    void refreshRef.current();
  }, [applySnapshot, presentPoolRefreshedHints, t]);

  const handleWeekChange = useCallback((page: WeekSchedulePagePayload) => {
    viewedWeekStartRef.current = page.weekStart;
    setViewedWeek(page);
  }, []);

  const handleWeekLoadError = useCallback(
    (_message?: string) => {
      setError(t("weekLoadFailed"));
    },
    [t],
  );

  const handleWeightingEnabledChange = useCallback(
    async (nextWeightingEnabled: boolean) => {
      const previous = data.priceIsRightWeightingEnabled;
      if (previous === nextWeightingEnabled) return;
      setData((prev) => ({
        ...prev,
        priceIsRightWeightingEnabled: nextWeightingEnabled,
      }));
      try {
        const res = await fetch("/api/trains/price-is-right/weighting", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ weightingEnabled: nextWeightingEnabled }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          setData((prev) => ({
            ...prev,
            priceIsRightWeightingEnabled: previous,
          }));
          setError(body.error ?? t("scheduleFailed"));
          return;
        }
        setError(null);
      } catch {
        setData((prev) => ({
          ...prev,
          priceIsRightWeightingEnabled: previous,
        }));
        setError(t("scheduleFailed"));
      }
    },
    [data.priceIsRightWeightingEnabled, t],
  );

  const handleMonthChange = useCallback((page: MonthSchedulePagePayload) => {
    viewedMonthKeyRef.current = page.monthKey;
    setViewedMonth(page);
  }, []);

  const fetchMonth = useCallback(async (monthKey: string) => {
    const res = await fetch(
      `/api/trains/schedule/month?month=${encodeURIComponent(monthKey)}&track=${selectedTrackRef.current}`,
    );
    if (!res.ok) {
      setError(t("monthLoadFailed"));
      return;
    }
    const body = (await res.json()) as MonthSchedulePagePayload;
    handleMonthChange(body);
  }, [handleMonthChange, t]);
  useEffect(() => {
    fetchMonthRef.current = fetchMonth;
  }, [fetchMonth]);

  const weekFetchGenRef = useRef(0);
  const fetchWeek = useCallback(
    async (weekStart: string) => {
      const gen = ++weekFetchGenRef.current;
      const res = await fetch(
        `/api/trains/schedule/week?weekStart=${encodeURIComponent(weekStart)}&track=${selectedTrackRef.current}`,
      );
      if (gen !== weekFetchGenRef.current) return;
      if (!res.ok) {
        setError(t("weekLoadFailed"));
        return;
      }
      const body = (await res.json()) as WeekSchedulePagePayload;
      if (gen !== weekFetchGenRef.current) return;
      handleWeekChange(body);
    },
    [handleWeekChange, t],
  );

  const goToToday = useCallback(() => {
    monthPaintLeaveRequestRef.current(() => {
      const today = data.today;
      selectDate(today);
      // An explicit ?date= wins over the stale-lock default. Keep Next's history
      // state so this updates the URL for the next full load without remounting.
      const params = new URLSearchParams(window.location.search);
      params.set("date", today);
      const nextUrl = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
      if (scheduleView === "month") {
        void fetchMonth(getMonthKey(today));
        return;
      }
      void fetchWeek(getTrainWeekStart(today, trainWeekConfig));
    });
  }, [data.today, fetchMonth, fetchWeek, scheduleView, selectDate, trainWeekConfig]);

  const isOnTodayView = useMemo(() => {
    if (selectedDate !== data.today) return false;
    if (scheduleView === "month") {
      return viewedMonth.monthKey === getMonthKey(data.today);
    }
    return viewedWeek.weekStart === getTrainWeekStart(data.today, trainWeekConfig);
  }, [
    data.today,
    scheduleView,
    selectedDate,
    trainWeekConfig,
    viewedMonth.monthKey,
    viewedWeek.weekStart,
  ]);

  const handleScheduleViewChange = useCallback(
    (view: ScheduleView) => {
      monthPaintLeaveRequestRef.current(() => {
        setScheduleView(view);
        if (view === "month") {
          walkthroughRef.current?.emitAction({ type: "schedule-view-month" });
          void fetchMonth(getMonthKey(selectedDateRef.current));
          return;
        }
        void fetchWeek(
          getTrainWeekStart(selectedDateRef.current, trainWeekConfig),
        );
      });
    },
    [fetchMonth, fetchWeek, trainWeekConfig],
  );

  const targetTrainWeekStart = getTrainWeekStart(selectedDate, trainWeekConfig);
  const targetTrainWeekEnd = addCalendarDays(targetTrainWeekStart, 6);
  const sandboxTemplate = walkthroughSandbox.weekTemplate
    ? (data.ruleTemplates.find(
        (template) => template.presetKey === walkthroughSandbox.weekTemplate,
      ) ?? null)
    : null;
  const weekViewSeed = useMemo((): WeekSchedulePagePayload => {
    let seed: WeekSchedulePagePayload;
    if (viewedWeek.weekStart === targetTrainWeekStart) {
      seed = viewedWeek;
    } else {
      const dayConfigs = viewedMonth.dayConfigs.filter(
        (day) => day.date >= targetTrainWeekStart && day.date <= targetTrainWeekEnd,
      );
      const weekRecords = viewedMonth.monthRecords.filter(
        (record) =>
          record.date >= targetTrainWeekStart && record.date <= targetTrainWeekEnd,
      );
      if (dayConfigs.length === 0) {
        seed = buildProvisionalWeekPage(targetTrainWeekStart, null);
      } else {
        seed = {
          weekStart: targetTrainWeekStart,
          weekEnd: targetTrainWeekEnd,
          templateId: resolveWeekTemplateDisplay(dayConfigs).templateId,
          dayConfigs,
          weekRecords,
          dayScoreStats: {},
          tracks: [],
        };
      }
    }

    if (sandboxTemplate) {
      seed = { ...seed, templateId: sandboxTemplate.id };
    }

    const overrideEntries = Object.entries(walkthroughSandbox.dayOverrides);
    if (overrideEntries.length === 0) {
      return seed;
    }

    const dayConfigs = [...seed.dayConfigs];
    for (const [date, presetKey] of overrideEntries) {
      const index = dayConfigs.findIndex((day) => day.date === date);
      const override = data.ruleTemplates.find(
        (template) => template.presetKey === presetKey,
      );
      if (index >= 0 && override) {
        dayConfigs[index] = {
          ...dayConfigs[index],
          ...templateRulesForDate(override.days, date),
          sourceTemplateId: override.id,
        };
      }
    }

    return { ...seed, dayConfigs };
  }, [
    data.ruleTemplates,
    sandboxTemplate,
    targetTrainWeekStart,
    targetTrainWeekEnd,
    viewedWeek,
    viewedMonth,
    walkthroughSandbox,
  ]);

  const activeDayConfigs =
    scheduleView === "month" ? viewedMonth.dayConfigs : viewedWeek.dayConfigs;
  const activeRecords =
    scheduleView === "month"
      ? viewedMonth.monthRecords
      : viewedWeek.weekRecords;

  const selectedDayConfig = useMemo(
    () => activeDayConfigs.find((d) => d.date === selectedDate) ?? null,
    [activeDayConfigs, selectedDate],
  );
  const selectedConductorRule = selectedDayConfig?.conductorRule ?? null;
  const selectedVipRule = selectedDayConfig?.vipRule ?? null;

  const selectedRecord = useMemo(
    () => activeRecords.find((r) => r.date === selectedDate) ?? null,
    [activeRecords, selectedDate],
  );
  const saveConductorInviteTemplate = useCallback(async (template: string | null) => {
    const res = await fetch("/api/settings/trains-preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conductorInviteTemplate: template }),
    });
    const body = (await res.json().catch(() => null)) as {
      error?: string;
      conductorInviteTemplate?: string | null;
    } | null;
    if (!res.ok) {
      throw new Error(body?.error ?? "");
    }
    setData((current) => ({
      ...current,
      conductorInviteTemplate: body?.conductorInviteTemplate ?? template,
    }));
  }, []);

  const selectedDayScoreStats = useMemo((): TrainDayScoreStats | null => {
    const fromWeek = viewedWeek.dayScoreStats?.[selectedDate];
    if (fromWeek) return fromWeek;
    if (selectedDate === data.today) {
      return (
        data.todayScoreStats ??
        trainDayScoreStatsFromVsDataStatus(data.vsDataStatus)
      );
    }
    return null;
  }, [
    viewedWeek.dayScoreStats,
    selectedDate,
    data.today,
    data.todayScoreStats,
    data.vsDataStatus,
  ]);

  const vsDataStatusForSelectedDay = useMemo(
    () =>
      vsDataStatusForTrainDaySelection({
        selectedDate,
        today: data.today,
        todayVsDataStatus: data.vsDataStatus,
        selectedDayScoreStats,
      }),
    [selectedDate, data.today, data.vsDataStatus, selectedDayScoreStats],
  );

  const conductorShortLabels = useMemo(
    () => ({
      vs_high_score: t("mechanismsShort.vsHighScore"),
      vs_top_10: t("mechanismsShort.vsTop10"),
      vs_top_n: t("mechanismsShort.vsTopN"),
      vr_top_n: t("mechanismsShort.vrTopN"),
      r3_lottery: t("mechanismsShort.r3Lottery"),
      heavy_hitter_lottery: t("mechanismsShort.heavyHitterLottery"),
      r4_sequence: t("mechanismsShort.r4Sequence"),
      donations_top: t("mechanismsShort.donationsTop"),
      economic_victory: t("mechanismsShort.economicVictory"),
      officer_pick: t("mechanismsShort.officerPick"),
      event_top_x_lottery: t("mechanismsShort.eventTopX"),
      event_scores: t("mechanismsShort.eventTopX"),
      custom: t("mechanismsShort.custom"),
    }),
    [t],
  );

  const conductorMechanismLabels = useMemo(
    () => ({
      vs_high_score: t("mechanisms.vsHighScore"),
      vs_top_10: t("mechanisms.vsTop10"),
      vs_top_n: t("mechanisms.vsTopN"),
      vr_top_n: t("mechanisms.vrTopN"),
      r3_lottery: t("mechanisms.r3Lottery"),
      heavy_hitter_lottery: t("mechanisms.heavyHitterLottery"),
      r4_sequence: t("mechanisms.r4Sequence"),
      donations_top: t("mechanisms.donationsTop"),
      economic_victory: t("mechanisms.economicVictory"),
      officer_pick: t("mechanisms.officerPick"),
      event_top_x_lottery: t("mechanisms.eventTopX"),
      event_scores: tEventEvidence("title"),
      custom: t("mechanisms.custom"),
    }),
    [t, tEventEvidence],
  );

  const relativeConductLabels = useMemo(
    () => ({
      today: t("pickConductorLastConducted.today"),
      yesterday: t("pickConductorLastConducted.yesterday"),
      daysAgo: (count: number) =>
        t("pickConductorLastConducted.daysAgo", { count }),
      weeksAgo: (count: number) =>
        t("pickConductorLastConducted.weeksAgo", { count }),
      monthsAgo: (count: number) =>
        t("pickConductorLastConducted.monthsAgo", { count }),
      yearsAgo: (count: number) =>
        t("pickConductorLastConducted.yearsAgo", { count }),
      never: t("pickConductorLastConducted.never"),
    }),
    [t],
  );

  const vipShortLabels = useMemo(
    () => ({
      conductor_pick: t("vipMechanismsShort.conductorPick"),
      donations_second: t("vipMechanismsShort.donationsSecond"),
      event_top_x_lottery: t("vipMechanismsShort.eventTopX"),
      event_scores: t("vipMechanismsShort.eventTopX"),
    }),
    [t],
  );

  /**
   * Presets are translated by key; alliance templates show the name their
   * officers typed, which is never translated.
   */
  const templateDisplayName = useCallback(
    (template: RuleTemplateSummary | null | undefined): string | null => {
      if (!template) return null;
      if (!template.presetKey) return template.name;
      const key = `templates.${template.presetKey}` as const;
      return t.has(key) ? t(key) : template.name;
    },
    [t],
  );

  /** Rule text for calendar cells and week tiles, keyed by rule label key. */
  const ruleTextLabels = useMemo(
    () => ({
      freeChoice: tRules("freeChoice"),
      vsTop1: tRules("vsTop1"),
      vsTopN: tRules("vsTopN"),
      vrTopN: tRules("vrTopN"),
      r3Lottery: tRules("r3Lottery"),
      r3Award: tRules("r3Award"),
      r4Rotation: tRules("r4Rotation"),
      heavyHitterPool: tRules("heavyHitterPool"),
      priceIsFreightWeekday: tRules("priceIsFreightWeekday"),
      priceIsFreightHeavyHitter: tRules("priceIsFreightHeavyHitter"),
      donationsTop: tRules("donationsTop"),
      economicVictory: tRules("economicVictory"),
      eventTopX: tRules("eventTopX"),
      eventScores: tEventEvidence("title"),
      vipConductorPick: tRules("vipConductorPick"),
      vipDonationsSecond: tRules("vipDonationsSecond"),
      vipEventTopX: tRules("vipEventTopX"),
      vipNone: tRules("vipNone"),
    }),
    [tRules, tEventEvidence],
  );

  /** Palette-row labels for every paint surface. */
  const ruleLabels = useMemo(
    () =>
      ({
        ...Object.fromEntries(
          DAY_RULE_PALETTE.map((entry) => [
            entry.id,
            ruleLabelText(conductorRuleLabelKey(entry.rule ?? ruleForPaletteSelection(entry.id, defaultScopeForPaletteId(entry.id))), tRules, tEventEvidence),
          ]),
        ),
        // Non-paintable ids still need labels for history and event rules.
        event_top_x: tRules("eventTopX"),
        event_scores: tEventEvidence("title"),
      }) as Record<DayRulePaletteId, string>,
    [tRules, tEventEvidence],
  );

  const ruleTemplates = data.ruleTemplates;
  const templatesById = useMemo(
    () => new Map(ruleTemplates.map((template) => [template.id, template])),
    [ruleTemplates],
  );
  /** Walkthrough and pivot shortcuts still address presets by key. */
  const templateIdForPresetKey = useCallback(
    (presetKey: string): string | null =>
      ruleTemplates.find((template) => template.presetKey === presetKey)?.id ??
      null,
    [ruleTemplates],
  );

  const activeWeekTemplateDisplay = useMemo(() => {
    if (walkthroughSandbox.weekTemplate) {
      return {
        templateId: templateIdForPresetKey(walkthroughSandbox.weekTemplate),
        mixed: false,
      };
    }
    const weekPage =
      viewedWeek.weekStart === targetTrainWeekStart ? viewedWeek : weekViewSeed;
    const display = resolveWeekTemplateDisplay(weekPage.dayConfigs);
    if (display.mixed) {
      return { templateId: null, mixed: true };
    }
    if (display.templateId) {
      return display;
    }
    if (weekPage.templateId) {
      return { templateId: weekPage.templateId, mixed: false };
    }
    if (weekPage.weekStart === data.weekStart && data.schedule?.templateId) {
      return { templateId: data.schedule.templateId, mixed: false };
    }
    return { templateId: null, mixed: false };
  }, [
    data.schedule,
    data.weekStart,
    targetTrainWeekStart,
    templateIdForPresetKey,
    viewedWeek,
    weekViewSeed,
    walkthroughSandbox.weekTemplate,
  ]);
  const activeWeekTemplateId = activeWeekTemplateDisplay.templateId;
  const activeWeekTemplateMixed = activeWeekTemplateDisplay.mixed;
  const activeWeekTemplate = activeWeekTemplateId
    ? (templatesById.get(activeWeekTemplateId) ?? null)
    : null;
  /** Archived templates stay resolvable but leave the picker. */
  const selectableTemplates = useMemo(
    () =>
      ruleTemplates.filter(
        (template) => !template.archived || template.id === activeWeekTemplateId,
      ),
    [activeWeekTemplateId, ruleTemplates],
  );

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/trains/schedule?track=${selectedTrackRef.current}`);
    const body = (await res.json()) as TrainsDashboardPayload & { error?: string };
    if (!res.ok) {
      setError(body.error ?? t("loadFailed"));
      return;
    }
    setData(body);
    setError(null);

    const viewedStart = viewedWeekStartRef.current;
    if (viewedStart === body.weekStart) {
      setViewedWeek({
        weekStart: body.weekStart,
        weekEnd: body.weekEnd,
        templateId: body.schedule?.templateId ?? null,
        dayConfigs: body.dayConfigs,
        weekRecords: body.weekRecords,
        dayScoreStats: body.weekDayScoreStats ?? {},
        tracks: body.tracks ?? [],
      });
    } else {
      const weekRes = await fetch(
        `/api/trains/schedule/week?weekStart=${encodeURIComponent(viewedStart)}&track=${selectedTrackRef.current}`,
      );
      if (weekRes.ok) {
        const weekBody = (await weekRes.json()) as WeekSchedulePagePayload;
        setViewedWeek(weekBody);
      }
    }

    const viewedMonthKey = viewedMonthKeyRef.current;
    const monthRes = await fetch(
      `/api/trains/schedule/month?month=${encodeURIComponent(viewedMonthKey)}&track=${selectedTrackRef.current}`,
    );
    if (monthRes.ok) {
      handleMonthChange((await monthRes.json()) as MonthSchedulePagePayload);
    }
  }, [handleMonthChange, t]);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  const handleRosterSync = useCallback(async () => {
    setRosterSyncBusy(true);
    setRosterSyncNotice(null);
    recordTrainsRosterSyncTransaction({ status: "running" });
    try {
      const res = await fetch("/api/trains/roster-sync", { method: "POST" });
      const body = (await res.json()) as {
        error?: string;
        synced?: number;
        activeMemberCount?: number;
        rosterDataStatus?: TrainsDashboardPayload["rosterDataStatus"];
      };
      if (!res.ok) {
        recordTrainsRosterSyncTransaction({
          status: "failed",
          lastErrorCode: "trains_roster_sync_failed",
        });
        const message = body.error ?? t("guidedFlow.steps.roster.syncFailed");
        setRosterSyncNoticeTone("error");
        setRosterSyncNotice(message);
        setError(message);
        return;
      }
      const syncSnapshot =
        body.rosterDataStatus != null && body.activeMemberCount != null
          ? {
              activeMemberCount: body.activeMemberCount,
              rosterDataStatus: body.rosterDataStatus,
            }
          : null;

      await refreshRef.current();

      if (syncSnapshot) {
        setData((current) => ({
          ...current,
          activeMemberCount: syncSnapshot.activeMemberCount,
          rosterDataStatus: syncSnapshot.rosterDataStatus,
        }));
      }

      const status = body.rosterDataStatus;
      const rankLabel =
        status?.poolType != null
          ? t(`guidedFlow.steps.roster.rankLabels.${status.poolType}`)
          : "";

      if (body.synced === 0 && (body.activeMemberCount ?? 0) === 0) {
        recordTrainsRosterSyncTransaction({
          status: "failed",
          lastErrorCode: "trains_roster_sync_failed",
        });
        const message = t("guidedFlow.steps.roster.syncFailed");
        setRosterSyncNoticeTone("error");
        setRosterSyncNotice(message);
        setError(message);
        return;
      }

      recordTrainsRosterSyncTransaction({ status: "idle" });

      if (status?.ready) {
        setRosterSyncNotice(
          t("guidedFlow.steps.roster.syncReady", {
            eligibleCount: status.eligiblePoolCount,
            rankLabel,
          }),
        );
        setRosterSyncNoticeTone("success");
        setError(null);
        return;
      }

      if ((body.activeMemberCount ?? 0) > 0 && status) {
        if (status.blockerKind === "conductor_minimums") {
          setRosterSyncNotice(
            t("guidedFlow.steps.roster.syncStillBlockedMinimums", {
              count: status.activeMemberCount,
              rankEligible: status.rankEligiblePoolCount,
              rankLabel,
            }),
          );
        } else if (status.blockerKind === "missing_rank_pool") {
          setRosterSyncNotice(
            t("guidedFlow.steps.roster.syncStillBlockedRanks", {
              count: status.activeMemberCount,
              rankLabel,
            }),
          );
        } else {
          setRosterSyncNotice(
            t("guidedFlow.steps.roster.syncSuccess", {
              count: body.activeMemberCount ?? 0,
            }),
          );
        }
        setRosterSyncNoticeTone("warning");
        setError(null);
      }
    } catch (error) {
      recordTrainsRosterSyncTransaction({
        status: "failed",
        lastErrorCode: "trains_roster_sync_failed",
      });
      const message =
        error instanceof Error
          ? error.message
          : t("guidedFlow.steps.roster.syncFailed");
      setRosterSyncNoticeTone("error");
      setRosterSyncNotice(message);
      setError(message);
    } finally {
      setRosterSyncBusy(false);
    }
  }, [
    t,
    setData,
    setError,
    setRosterSyncBusy,
    setRosterSyncNotice,
    setRosterSyncNoticeTone,
  ]);

  // Revalidate dashboard data when the tab becomes visible again (e.g. after
  // uploading scores on /tools/video-upload and returning).
  useEffect(() => {
    const MIN_INTERVAL_MS = 5_000;
    let lastRefreshAt = 0;
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastRefreshAt < MIN_INTERVAL_MS) return;
      lastRefreshAt = now;
      void refreshRef.current();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  // Fresh VS status after returning from the score-upload funnel.
  useEffect(() => {
    if (!initialScoresReady && !initialAutoSpin) return;
    void refreshRef.current().then(() => {
      if (!initialAutoSpin) return;
      window.setTimeout(() => {
        const params = new URLSearchParams();
        if (selectedDateRef.current) {
          params.set("date", selectedDateRef.current);
        }
        const qs = params.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname);
        requestConductorSpinRef.current();
      }, 0);
    });
  }, [initialAutoSpin, initialScoresReady, pathname, router]);

  const clearScoresReadyQuery = useCallback(() => {
    setScoresReadyOpen(false);
    const params = new URLSearchParams();
    if (selectedDateRef.current) {
      params.set("date", selectedDateRef.current);
    }
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  }, [pathname, router]);

  const dismissScoresReadyPrompt = useCallback(() => {
    clearScoresReadyQuery();
  }, [clearScoresReadyQuery]);

  const spinFromScoresReadyPrompt = useCallback(() => {
    clearScoresReadyQuery();
    requestConductorSpinRef.current();
  }, [clearScoresReadyQuery]);

  const withOptimisticMutation = useCallback(
    async (
      apply: (snap: TrainsDashboardSnapshot) => TrainsDashboardSnapshot,
      request: () => Promise<{ ok: boolean; error?: string }>,
    ): Promise<boolean> => {
      const previous = snapshotRef.current;
      applySnapshot(apply(previous));
      try {
        const result = await request();
        if (!result.ok) {
          applySnapshot(previous);
          if (result.error) setError(result.error);
          return false;
        }
        setError(null);
        void refreshRef.current();
        return true;
      } catch (e) {
        applySnapshot(previous);
        setError(e instanceof Error ? e.message : t("loadFailed"));
        return false;
      }
    },
    [applySnapshot, t],
  );

  const runRoll = async (
    role: "conductor" | "vip",
    options?: {
      acknowledgePollFallback?: boolean;
      confirmSkipLastAndReseed?: boolean;
      numberedFallback?: boolean;
      acknowledgeMissingOpponent?: boolean;
    },
  ) => {
    if (rollingRole || reseedingPool || conductorLockBusy) return;
    // Don't let page hotkeys / spin run "behind" open schedule dialogs.
    setTemplatePickerOpen(false);
    pairedVipFollowUpRef.current = null;
    setError(null);
    setWheelBlocked(null);
    setPollFallbackConfirm(null);
    try {
      const eventRule =
        role === "vip" ? selectedVipRule : selectedConductorRule;
      if (
        eventRule?.kind === "economic_victory" &&
        !options?.acknowledgeMissingOpponent
      ) {
        const statusRes = await coverageFetch(
          `/api/trains/economic-victory/match-status?date=${encodeURIComponent(selectedDate)}`,
        );
        const statusBody = (await statusRes.json().catch(() => null)) as {
          opponentPresent?: boolean;
        } | null;
        if (statusRes.ok && statusBody?.opponentPresent !== true) {
          setEvMissingOpponentRole(role);
          setEvMissingOpponentOpen(true);
          return;
        }
      }
      if (rollingRole || reseedingPool || conductorLockBusy) return;
      setRollingRole(role);
      let eventCandidates: RollCandidate[] | null = null;
      let eventFallbackCount = 0;
      const requestBody: Record<string, unknown> = {
        role,
        date: selectedDate,
        track: selectedTrackRef.current,
        ...(options?.numberedFallback ? { numberedFallback: true } : {}),
      };
      if (options?.confirmSkipLastAndReseed) {
        requestBody.confirmSkipLastAndReseed = true;
      }
      if (!options?.numberedFallback && eventRule?.kind === "event_scores") {
        // Fenced draw: preview first for the fingerprint + wheel candidates,
        // then roll with a fresh request id.
        const previewRes = await coverageFetch(
          "/api/trains/event-eligibility",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              date: selectedDate,
              role,
              rule: eventRule,
            }),
          },
        );
        const previewBody = (await previewRes.json().catch(() => null)) as {
          preview?: EventEligibilityPreview;
        } | null;
        const preview = previewBody?.preview ?? null;
        if (!previewRes.ok || !preview) {
          setError(tEventEvidence("actionFailed"));
          return;
        }
        if (!preview.eligibility.ok || !preview.fingerprint) {
          setWheelBlocked({
            code:
              !preview.eligibility.ok &&
              preview.eligibility.reason === "unbound"
                ? "EVENT_NOT_SELECTED"
                : "PENDING_EVIDENCE",
          });
          setWheelBlockedRole(role);
          return;
        }
        eventCandidates = preview.eligibility.candidates.map(
          (candidate) => ({
            memberId: candidate.memberId,
            memberName: candidate.memberName ?? "",
            eventScore: candidate.eventScore,
            eventStage: candidate.stage,
            eventEvidenceKind: candidate.evidenceKind,
          }),
        );
        eventFallbackCount = preview.eligibility.fallback.count;
        requestBody.requestId = crypto.randomUUID();
        requestBody.expectedEligibilityFingerprint = preview.fingerprint;
        if (options?.acknowledgePollFallback) {
          requestBody.acknowledgePollFallback = true;
        }
      }

      const res = await coverageFetch("/api/trains/conductor/roll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });
      const body = (await res.json()) as RollResponse;
      if (!res.ok || !body.result) {
        const blocked = parseTrainRollError(body);
        if (blocked?.code === "CONFIRM_POLL_FALLBACK") {
          setPollFallbackConfirm({ role, count: eventFallbackCount });
          return;
        }
        if (blocked?.code === "ELIGIBILITY_CHANGED") {
          // Stale preview — the next spin re-fetches it.
          setError(tEventEvidence("eligibilityChanged"));
          return;
        }
        if (isWheelBlockedError(blocked)) {
          setWheelBlocked(blocked);
          setWheelBlockedRole(role);
          return;
        }
        setError(body.error ?? t("rollFailed"));
        return;
      }

      // Auto mechanisms (e.g. vs_high_score) skip the wheel. R4 sequence does not —
      // pick stays sequential; modal is still the celebratory spin.
      if (body.result.isAutomatic) {
        if (
          role === "conductor" &&
          body.result.qualification &&
          !body.result.qualification.qualified
        ) {
          pendingWheelRollRef.current = {
            date: selectedDate,
            role,
            result: body.result,
          };
          setConductorDisqualified(body.result);
          return;
        }
        applySnapshot(
          applyOptimisticConductorRoll(
            snapshotRef.current,
            selectedDate,
            role,
            body.result,
          ),
        );
        if (body.result.poolRefreshed) {
          presentPoolRefreshedHints([body.result.poolRefreshed]);
        }
        if (body.result.memberName) {
          setAutoRollNotice({
            date: selectedDate,
            memberName: body.result.memberName,
            role,
          });
        }
        setError(null);
        void refreshRef.current();
        return;
      }

      pairedVipFollowUpRef.current = body.result.pairedVip
        ? {
            vip: body.result.pairedVip,
            boardRule:
              body.result.rule !== undefined
                ? body.result.rule
                : selectedConductorRule,
          }
        : null;
      setWheelRoleLabel(
        body.result.pairedVip ? t("spinSource.conductorRole") : null,
      );
      pendingWheelRollRef.current = {
        date: selectedDate,
        role,
        result: body.result,
      };
      setWheelCandidates(
        eventCandidates?.length
          ? eventCandidates
          : body.result.wheelCandidates?.length
            ? body.result.wheelCandidates
            : [
                {
                  memberId: body.result.memberId,
                  memberName: body.result.memberName,
                },
              ],
      );
      setWheelWinner(body.result);
      setWheelRule(
        body.result.rule !== undefined
          ? body.result.rule
          : role === "vip"
            ? selectedVipRule
            : selectedConductorRule,
      );
      setWheelStats(body.stats ?? null);
      setWheelQualification(body.result.qualification ?? null);
      setWheelReport(body.result.economicVictoryReport ?? null);
      setWheelDayLabel(spinWeekDayLabel(selectedDate));
      setWheelNumberedPoolSize(body.result.numberedPoolSize ?? null);
      setWheelOpen(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("rollFailed"));
    } finally {
      setRollingRole(null);
    }
  };

  const runRollRef = useRef(runRoll);

  useEffect(() => {
    runRollRef.current = runRoll;
  });

  const handleWheelSpinAgain = useCallback(() => {
    pairedVipFollowUpRef.current = null;
    pendingWheelRollRef.current = null;
    setWheelOpen(false);
    setWheelQualification(null);
    setWheelWinner(null);
    setWheelReport(null);
    void runRollRef.current("conductor");
  }, []);

  const handleWheelOverride = useCallback(
    async (overrideReason: string) => {
      const pending = pendingWheelRollRef.current;
      if (!pending?.result.qualification) return;

      setError(null);
      try {
        const res = await coverageFetch("/api/trains/conductor/roll/override", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            date: pending.date,
            memberId: pending.result.memberId,
            memberName: pending.result.memberName,
            mechanism: pending.result.mechanism,
            overrideReason,
            track: selectedTrackRef.current,
          }),
        });
        const body = (await res.json()) as RollResponse;
        if (!res.ok || !body.result) {
          setError(body.error ?? t("overrideFailed"));
          return;
        }

        applySnapshot(
          applyOptimisticConductorRoll(
            snapshotRef.current,
            pending.date,
            pending.role,
            body.result,
          ),
        );
        pendingWheelRollRef.current = null;
        setWheelOpen(false);
        setWheelQualification(null);
        setConductorDisqualified(null);
        void refreshRef.current();
      } catch (e) {
        setError(e instanceof Error ? e.message : t("overrideFailed"));
      }
    },
    [applySnapshot, coverageFetch, t],
  );

  const lockConductor = async (
    date = selectedDate,
    options?: { announce?: boolean },
  ) => {
    if (rollingRole || reseedingPool || conductorLockBusy) return;
    setConductorLockBusy("lock");
    try {
      await withOptimisticMutation(
        (snap) =>
          applyOptimisticLock(snap, date, new Date().toISOString()),
        async () => {
          const res = await coverageFetch("/api/trains/conductor/lock", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              date,
              track: selectedTrackRef.current,
              ...(options?.announce === false ? { announce: false } : {}),
            }),
          });
          const body = (await res.json()) as RollResponse;
          if (res.ok && body.poolsRefreshed?.length) {
            presentPoolRefreshedHints(body.poolsRefreshed);
          }
          return {
            ok: res.ok,
            error: res.ok ? undefined : (body.error ?? t("lockFailed")),
          };
        },
      );
    } finally {
      setConductorLockBusy(null);
    }
  };

  const confirmConductorSwap = async (targetDate: string) => {
    if (!selectedRecord?.conductorMemberId) return;
    setSwapBusy(true);
    const lockedAt = new Date().toISOString();
    const ok = await withOptimisticMutation(
      (snap) =>
        applyOptimisticConductorSwap(
          snap,
          selectedDate,
          targetDate,
          lockedAt,
        ),
      async () => {
        const res = await coverageFetch("/api/trains/conductor/swap", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dateA: selectedDate, dateB: targetDate, track: selectedTrackRef.current }),
        });
        const body = (await res.json()) as { error?: string };
        return {
          ok: res.ok,
          error: res.ok ? undefined : (body.error ?? t("swapFailed")),
        };
      },
    );
    setSwapBusy(false);
    if (ok) {
      setSwapOpen(false);
      void refreshRef.current();
    }
  };

  const unlockConductor = async (date = selectedDate) => {
    if (rollingRole || reseedingPool || conductorLockBusy) return;
    setUnlockConfirm(false);
    setConductorLockBusy("unlock");
    try {
      await withOptimisticMutation(
        (snap) => applyOptimisticUnlock(snap, date),
        async () => {
          const res = await coverageFetch("/api/trains/conductor/unlock", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ date, track: selectedTrackRef.current }),
          });
          const body = (await res.json()) as {
            error?: string;
            code?: string;
          };
          return {
            ok: res.ok,
            error:
              res.ok || body.code === TRAIN_OWNERSHIP_REQUIRED_CODE
                ? undefined
                : (body.error ?? t("unlockFailed")),
          };
        },
      );
    } finally {
      setConductorLockBusy(null);
    }
  };

  const confirmConductorNomination = async () => {
    if (!selectedRecord?.id || rollingRole || reseedingPool || conductorLockBusy) {
      return;
    }
    setConductorLockBusy("confirm");
    setError(null);
    try {
      const res = await coverageFetch("/api/trains/conductor/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordId: selectedRecord.id }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? t("conductorConfirmation.confirmFailed"));
        return;
      }
      void refreshRef.current();
    } catch {
      setError(t("conductorConfirmation.confirmFailed"));
    } finally {
      setConductorLockBusy(null);
    }
  };

  const clearPendingConductor = async (date = selectedDate) => {
    if (rollingRole || reseedingPool || conductorLockBusy) return;
    setConductorLockBusy("clear");
    try {
      await withOptimisticMutation(
        (snap) => applyOptimisticClearPendingConductor(snap, date),
        async () => {
          const res = await coverageFetch("/api/trains/conductor/clear", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ date, track: selectedTrackRef.current }),
          });
          const body = (await res.json()) as { error?: string };
          return {
            ok: res.ok,
            error: res.ok
              ? undefined
              : (body.error ?? t("clearPendingConductorFailed")),
          };
        },
      );
    } finally {
      setConductorLockBusy(null);
    }
  };

  const pickConductor = async (
    member: {
      memberId: string;
      memberName: string;
    },
    options?: {
      allowSameGenerationReuse?: boolean;
      allowEligibilityOverride?: boolean;
      recognitionNote?: string | null;
      recognitionPromptDone?: boolean;
    },
  ) => {
    if (
      selectedConductorRule?.kind === "recognition" &&
      !options?.recognitionPromptDone
    ) {
      setRecognitionPickPrompt({ member, options });
      setRecognitionNoteDraft("");
      return;
    }
    const overrideConfirmed = Boolean(
      options?.allowEligibilityOverride || options?.allowSameGenerationReuse,
    );
    await withOptimisticMutation(
      (snap) => applyOptimisticConductorPick(snap, selectedDate, member),
      async () => {
        const res = await coverageFetch("/api/trains/conductor/pick", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            date: selectedDate,
            track: selectedTrackRef.current,
            memberId: member.memberId,
            memberName: member.memberName,
            recognitionNote: options?.recognitionNote ?? null,
            ...(overrideConfirmed
              ? {
                  allowSameGenerationReuse: true,
                  allowEligibilityOverride: true,
                }
              : {}),
          }),
        });
        const body = (await res.json()) as {
          error?: string;
          code?: string;
          reason?: ManualPickEligibilityReason;
        };
        if (
          !res.ok &&
          !overrideConfirmed &&
          body.code === MANUAL_PICK_ELIGIBILITY_OVERRIDE_CODE
        ) {
          const reason = body.reason ?? "not_in_pool";
          setPickEligibilityOverrideMemberId(member.memberId);
          if (reason === "already_awarded") {
            setPickPoolPickedMemberIds(
              (prev) => new Set(prev).add(member.memberId),
            );
          }
          return { ok: false };
        }
        if (res.ok) {
          closePickModal();
        }
        return {
          ok: res.ok,
          error: res.ok ? undefined : (body.error ?? t("pickFailed")),
        };
      },
    );
  };

  const pickVip = async (
    member: {
      memberId: string;
      memberName: string;
    },
    guardianIsVip: boolean,
  ) => {
    await withOptimisticMutation(
      (snap) =>
        applyOptimisticConductorRoll(snap, selectedDate, "vip", member, {
          guardianIsVip,
        }),
      async () => {
        const res = await coverageFetch("/api/trains/conductor/vip/pick", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            date: selectedDate,
            track: selectedTrackRef.current,
            memberId: member.memberId,
            memberName: member.memberName,
            guardianIsVip,
          }),
        });
        const body = (await res.json()) as { error?: string };
        if (res.ok) {
          closePickModal();
        }
        return {
          ok: res.ok,
          error: res.ok ? undefined : (body.error ?? t("pickVipFailed")),
        };
      },
    );
  };

  const markNoVip = async () => {
    await withOptimisticMutation(
      (snap) => applyOptimisticNoVip(snap, selectedDate),
      async () => {
        const res = await coverageFetch("/api/trains/conductor/vip/none", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ date: selectedDate, track: selectedTrackRef.current }),
        });
        const body = (await res.json()) as { error?: string };
        return {
          ok: res.ok,
          error: res.ok ? undefined : (body.error ?? t("pickVipFailed")),
        };
      },
    );
  };

  const executePaintDates = useCallback(
    (dates: string[], patch: DayRulePatch, options?: PaintOptions) => {
      return withOptimisticMutation(
        (snap) =>
          applyOptimisticPaint(snap, dates, patch, {
            updateWeekTemplate: options?.updateWeekTemplate ?? null,
            sourceTemplateId: options?.sourceTemplateId ?? null,
          }),
        async () => {
          const res = await fetch("/api/trains/schedule/days", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              dates,
              track: selectedTrackRef.current,
              conductorRule: patch.conductorRule,
              vipRule: patch.vipRule,
              updateWeekTemplate: options?.updateWeekTemplate ?? null,
              sourceTemplateId: options?.sourceTemplateId ?? null,
              ...(options?.preferredWeekTemplate
                ? { preferredWeekTemplate: options.preferredWeekTemplate }
                : {}),
            }),
          });
          const body = (await res.json()) as {
            error?: string;
            code?: string;
            date?: string;
            conductorName?: string | null;
          };
          if (!res.ok && body.code === LOCKED_DAY_PAINT_BLOCKED_CODE && body.date) {
            const blockedRecord = [
              ...data.weekRecords,
              ...viewedWeek.weekRecords,
              ...viewedMonth.monthRecords,
            ].find((row) => row.date === body.date);
            const canUnlockBlocked =
              data.canUnlockConductor || Boolean(blockedRecord?.canUnlock);
            setPendingPaintRuleGate({
              kind: canUnlockBlocked ? "clear" : "request_unlock",
              blockers: [
                {
                  date: body.date,
                  conductorMemberId: "",
                  conductorName: body.conductorName?.trim() || body.date,
                  locked: true,
                  kind: canUnlockBlocked ? "clear" : "request_unlock",
                },
              ],
              dates,
              rules: patch,
              options,
            });
            return { ok: false };
          }
          return {
            ok: res.ok,
            error: res.ok ? undefined : (body.error ?? t("scheduleFailed")),
          };
        },
      );
    },
    [
      data.canUnlockConductor,
      data.weekRecords,
      setPendingPaintRuleGate,
      t,
      viewedMonth.monthRecords,
      viewedWeek.weekRecords,
      withOptimisticMutation,
    ],
  );

  const queueOrExecutePaint = useCallback(
    (allowedDates: string[], patch: DayRulePatch, options?: PaintOptions) => {
      const recordsByDate = new Map(
        [
          ...data.weekRecords,
          ...viewedWeek.weekRecords,
          ...viewedMonth.monthRecords,
        ].map((row) => [row.date, row]),
      );
      const dayConfigsByDate = new Map(
        [
          ...data.dayConfigs,
          ...viewedWeek.dayConfigs,
          ...viewedMonth.dayConfigs,
        ].map((row) => [row.date, row]),
      );
      const plan =
        patch.conductorRule === undefined
          ? { blockers: [] as PaintRuleConductorBlocker[] }
          : planPaintRuleConductorGates({
              dates: allowedDates,
              nextRule: patch.conductorRule,
              dayConfigs: [...dayConfigsByDate.values()],
              records: [...recordsByDate.values()],
              roster: data.roster,
              canUnlockConductor: data.canUnlockConductor,
            });
      const requestUnlock = plan.blockers.filter(
        (row) => row.kind === "request_unlock",
      );
      const clearBlockers = plan.blockers.filter((row) => row.kind === "clear");
      if (requestUnlock.length > 0) {
        setPendingPaintRuleGate({
          kind: "request_unlock",
          blockers: requestUnlock,
          dates: allowedDates,
          rules: patch,
          options,
        });
        return Promise.resolve(false);
      }
      if (clearBlockers.length > 0) {
        setPendingPaintRuleGate({
          kind: "clear",
          blockers: clearBlockers,
          dates: allowedDates,
          rules: patch,
          options,
        });
        return Promise.resolve(false);
      }
      return executePaintDates(allowedDates, patch, options);
    },
    [
      data.canUnlockConductor,
      data.dayConfigs,
      data.roster,
      data.weekRecords,
      executePaintDates,
      setPendingPaintRuleGate,
      viewedMonth.dayConfigs,
      viewedMonth.monthRecords,
      viewedWeek.dayConfigs,
      viewedWeek.weekRecords,
    ],
  );

  const paintDates = useCallback(
    (dates: string[], patch: DayRulePatch, options?: PaintOptions) => {
      const walkthrough = walkthroughRef.current;
      if (walkthrough?.sandboxActive) {
        // The walkthrough script is written in preset keys, so map back.
        const presetKeyFor = (templateId: string | null | undefined) =>
          (templateId
            ? templatesById.get(templateId)?.presetKey
            : null) as WeekTemplateType | null | undefined;
        const weekPresetKey = presetKeyFor(options?.updateWeekTemplate);
        const dayPresetKey =
          weekPresetKey ?? presetKeyFor(options?.sourceTemplateId);
        if (
          walkthrough.currentStepId === "week-template" &&
          weekPresetKey &&
          walkthrough.tryInterceptWeekTemplateApply(weekPresetKey)
        ) {
          setPendingTemplateChange(null);
          return Promise.resolve(true);
        }
        if (
          walkthrough.currentStepId === "day-long-press" &&
          dayPresetKey &&
          walkthrough.tryInterceptDayPaint(dates, dayPresetKey, data.today)
        ) {
          return Promise.resolve(true);
        }
        // Sandbox steps only allow the guided intercept actions — never persist.
        return Promise.resolve(true);
      }

      const allowedDates = data.canPaintPastDays
        ? dates
        : dates.filter((date) =>
            canOfficerChangeTemplateForDate(date, data.today),
          );
      if (allowedDates.length === 0) {
        setError(t("scheduleFailed"));
        return Promise.resolve(false);
      }

      if (data.canPaintPastDays) {
        const pastDates = allowedDates.filter(
          (date) => !canOfficerChangeTemplateForDate(date, data.today),
        );
        if (pastDates.length > 0) {
          setPendingPastPaint({ dates: allowedDates, rules: patch, options });
          return Promise.resolve(false);
        }
      }

      return queueOrExecutePaint(allowedDates, patch, options);
    },
    [
      data.canPaintPastDays,
      data.today,
      queueOrExecutePaint,
      setError,
      setPendingPastPaint,
      setPendingTemplateChange,
      t,
    ],
  );

  /**
   * Apply a week preset. A preset is seven independent day rules, so dates are
   * grouped by the rule they resolve to and each group is one paint — there is
   * no composite expansion to get wrong.
   */
  const paintTemplate = useCallback(
    async (
      dates: string[],
      templateId: string,
      options?: { updateWeekTemplate?: boolean },
    ) => {
      const template = templatesById.get(templateId);
      if (!template) return false;

      const groups = new Map<string, { rules: DayRules; dates: string[] }>();
      for (const date of dates) {
        const rules = templateRulesForDate(template.days, date);
        const key = `${conductorRuleIdentity(rules.conductorRule)}|${vipRuleIdentity(rules.vipRule)}`;
        const group = groups.get(key);
        if (group) group.dates.push(date);
        else groups.set(key, { rules, dates: [date] });
      }

      let allOk = true;
      let first = true;
      for (const group of groups.values()) {
        const ok = await paintDates(group.dates, group.rules, {
          sourceTemplateId: templateId,
          preferredWeekTemplate: templateId,
          // Stamp the week's template once, on the first group.
          ...(first && options?.updateWeekTemplate
            ? { updateWeekTemplate: templateId }
            : {}),
        });
        first = false;
        if (!ok) allOk = false;
      }
      return allOk;
    },
    [paintDates, templatesById],
  );

  const handleTemplateClick = useCallback(
    (templateId: string) => {
      const weekPage =
        viewedWeek.weekStart === targetTrainWeekStart ? viewedWeek : weekViewSeed;
      const { weekStart, weekEnd, weekRecords } = weekPage;
      const display = resolveWeekTemplateDisplay(weekPage.dayConfigs);
      const currentTemplateId = display.mixed
        ? null
        : (display.templateId ??
          weekPage.templateId ??
          (weekStart === data.weekStart && data.schedule
            ? data.schedule.templateId
            : null));

      if (currentTemplateId === templateId) {
        // Draft week: Simple Mode stays on the template step until the schedule
        // row exists. Re-confirming the preview template must persist it.
        if (!data.schedulePersisted && weekStart === data.weekStart) {
          const dates = weekDatesInTrainWeek(weekStart, trainWeekConfig).filter(
            (date) => date >= data.today,
          );
          if (dates.length > 0) {
            void paintTemplate(dates, templateId, {
              updateWeekTemplate: true,
            });
          }
        }
        return;
      }

      const lockedThroughDate = latestLockedDateInWeek(
        weekRecords,
        weekStart,
        weekEnd,
      );

      setPendingTemplateChange({
        templateId,
        weekStart,
        weekEnd,
        lockedThroughDate,
      });
    },
    [
      data.schedule,
      data.schedulePersisted,
      data.today,
      data.weekStart,
      paintTemplate,
      setPendingTemplateChange,
      targetTrainWeekStart,
      trainWeekConfig,
      viewedWeek,
      weekViewSeed,
    ],
  );

  const confirmPendingTemplateChange = useCallback(
    (options: { dates: string[] }) => {
      if (!pendingTemplateChange) return;
      const { templateId } = pendingTemplateChange;
      const presetKey = templatesById.get(templateId)?.presetKey;
      const walkthrough = walkthroughRef.current;
      if (walkthrough?.sandboxActive) {
        if (
          presetKey &&
          walkthrough.tryInterceptWeekTemplateApply(
            presetKey as WeekTemplateType,
          ) &&
          options.dates.length > 0
        ) {
          setPendingTemplateChange(null);
          return;
        }
        setPendingTemplateChange(null);
        return;
      }
      setPendingTemplateChange(null);
      if (options.dates.length === 0) {
        setError(t("templateChangeConfirm.noDatesBody"));
        return;
      }
      void paintTemplate(options.dates, templateId, {
        updateWeekTemplate: true,
      });
    },
    [
      paintTemplate,
      pendingTemplateChange,
      setError,
      setPendingTemplateChange,
      t,
      templatesById,
    ],
  );

  const handlePivotToEconomy = useCallback(() => {
    const weekStart = data.weekStart;
    const weekEnd = data.weekEnd;
    const dates = pivotEconomyTargetDates(weekStart, weekEnd, trainWeekConfig).filter(
      (date) => date >= data.today,
    );
    if (dates.length === 0) return;

    const economyId = templateIdForPresetKey("economy_week");
    if (!economyId) return;

    setPivotBusy(true);
    void paintTemplate(dates, economyId).finally(() => setPivotBusy(false));
  }, [
    data.today,
    data.weekEnd,
    data.weekStart,
    paintTemplate,
    setPivotBusy,
    templateIdForPresetKey,
    trainWeekConfig,
  ]);

  async function confirmClearWeekSchedule() {
    if (!data.canClearWeekSchedule) return;
    setClearWeekBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/trains/schedule", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart: viewedWeek.weekStart, track: selectedTrackRef.current }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? t("clearWeekSchedule.failed"));
        return;
      }
      setClearWeekOpen(false);
      await refreshRef.current();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t("clearWeekSchedule.failed"),
      );
    } finally {
      setClearWeekBusy(false);
    }
  }

  const openPoolDetails = useCallback((poolType?: PoolType | null) => {
    setPoolDetailsInitialType(poolType ?? null);
    setPoolDetailsOpen(true);
  }, [setPoolDetailsInitialType, setPoolDetailsOpen]);

  const { registerPageHandler } = useHotkeys();

  const trainTemplateHotkeyIds = TRAINS_HOTKEY_ACTION_IDS.filter(
    (id): id is Extract<TrainsHotkeyActionId, `trains.template.${number}`> =>
      id.startsWith("trains.template."),
  );

  useEffect(() => {
    if (data.activeMemberCount === 0) return;

    const cleanups = [
      registerPageHandler("trains.spinWheel", () => {
        requestConductorSpinRef.current();
      }),
      registerPageHandler("trains.spinWeek", () => {
        document
          .querySelector<HTMLButtonElement>('[data-testid="trains-spin-week-btn"]')
          ?.click();
      }),
      registerPageHandler("trains.spinVip", () => {
        void runRollRef.current("vip");
      }),
      registerPageHandler("trains.pickConductor", () => {
        setPickRole("conductor");
        setPickOpen(true);
      }),
      registerPageHandler("trains.pickVip", () => {
        setPickRole("vip");
        setPickOpen(true);
      }),
      registerPageHandler("trains.lockConductor", () => {
        void lockConductor();
      }),
      registerPageHandler("trains.viewPool", () => {
        openPoolDetails("r3");
      }),
      registerPageHandler("trains.scheduleWeek", () => {
        handleScheduleViewChange("week");
      }),
      registerPageHandler("trains.scheduleMonth", () => {
        handleScheduleViewChange("month");
      }),
      registerPageHandler("trains.goToToday", goToToday),
      // Hotkeys paint a complete rule. A scoped board keeps the scope already
      // on the day when re-applied, and otherwise uses the palette default —
      // it can no longer silently drop Top 5 down to Top 10.
      ...DAY_RULE_PALETTE.slice(0, trainTemplateHotkeyIds.length).map(
        (entry, index) =>
          registerPageHandler(trainTemplateHotkeyIds[index]!, () => {
            if (!data.canManageTrains) return;
            // The event entry never paints a bare rule — it opens the same
            // event configuration the other surfaces use.
            if (paletteEntryOpensEventPicker(entry.id)) {
              openEventRuleConfig(
                dayMechanismPickerTargetDate(selectedDate),
                "conductor",
              );
              return;
            }
            const current = selectedDayConfig?.conductorRule ?? null;
            const keptScope =
              paletteIdForRule(current) === entry.id
                ? scopeForRule(current)
                : null;
            const rule = ruleForPaletteSelection(
              entry.id,
              keptScope ?? defaultScopeForPaletteId(entry.id),
            );
            void paintDates([selectedDate], { conductorRule: rule });
          }),
      ),
    ];

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [
    data.activeMemberCount,
    data.canManageTrains,
    goToToday,
    handleScheduleViewChange,
    lockConductor,
    openEventRuleConfig,
    openPoolDetails,
    paintDates,
    registerPageHandler,
    selectedDate,
    selectedDayConfig?.conductorRule,
    trainTemplateHotkeyIds,
  ]);

  const reseedPool = async (
    poolType: PoolType,
    options?: { respin?: "conductor" | "vip" },
  ) => {
    if (rollingRole || reseedingPool || conductorLockBusy) return;
    setError(null);
    setReseedingPool(poolType);
    try {
      const res = await fetch("/api/trains/pool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ poolType, date: selectedDate }),
      });
      const body = (await res.json()) as TrainRollErrorResponse;
      if (!res.ok) {
        const blocked = parseTrainRollError(body);
        if (isWheelBlockedError(blocked)) {
          setWheelBlocked(blocked);
          if (options?.respin) setWheelBlockedRole(options.respin);
          return;
        }
        setError(body.error ?? t("poolFailed"));
        setWheelBlocked(null);
        return;
      }
      setWheelBlocked(null);
      void refreshRef.current();
      if (options?.respin) {
        setReseedingPool(null);
        await runRollRef.current(options.respin);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t("poolFailed"));
      if (options?.respin) setWheelBlocked(null);
    } finally {
      setReseedingPool(null);
    }
  };

  const restorePreviousPoolGeneration = async (
    poolType: PoolType,
  ): Promise<boolean> => {
    if (rollingRole || reseedingPool || conductorLockBusy) return false;
    setError(null);
    setReseedingPool(poolType);
    try {
      const res = await fetch("/api/trains/pool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          poolType,
          action: "restorePreviousGeneration",
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? t("poolFailed"));
        return false;
      }
      void refreshRef.current();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : t("poolFailed"));
      return false;
    } finally {
      setReseedingPool(null);
    }
  };

  const trainQuickActionBusy =
    rollingRole !== null || reseedingPool !== null || conductorLockBusy !== null;

  const locked = Boolean(selectedRecord?.lockedAt);
  const pendingConfirmation =
    data.trainConductorConfirmationEnabled &&
    selectedRecord?.conductorNominationStatus === "pending_confirmation";
  const confirmationSatisfied = isConductorConfirmationSatisfied(
    data.trainConductorConfirmationEnabled,
    selectedRecord?.conductorNominationStatus,
  );
  const confirmationDeadlineLabel = useMemo(() => {
    const iso = selectedRecord?.confirmationDeadlineAt;
    if (!iso) return "—";
    return new Date(iso).toLocaleTimeString(locale, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Etc/GMT+2",
    });
  }, [locale, selectedRecord?.confirmationDeadlineAt]);
  const canUnlockSelected = Boolean(selectedRecord?.canUnlock);
  const copySelectedUnlockRequest = () => {
    const name = selectedRecord?.conductorMemberName?.trim() || selectedDate;
    void navigator.clipboard
      .writeText(t("unlockRequestClipboard", { name, date: selectedDate }))
      .catch(() => undefined);
    setUnlockRequestCopied(true);
  };
  const unlockOwnershipHint = !locked
    ? null
    : !canUnlockSelected
      ? t("unlockNeedsEscalation")
      : data.canUnlockConductor
        ? null
        : selectedDate < data.today
          ? t("unlockOwnedPast")
          : t("unlockUntilMidnight", { date: selectedDate });
  const unlockControls = locked ? (
    <div className="flex w-full flex-col gap-2" data-testid="trains-unlock-controls">
      {unlockOwnershipHint ? (
        <p className="text-xs text-hq-fg-muted">{unlockOwnershipHint}</p>
      ) : null}
      {canUnlockSelected ? (
        unlockConfirm ? (
          <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-hq-danger-emphasis/40 bg-hq-danger-emphasis/10 px-3 py-2">
            <span className="text-sm text-hq-danger">{t("unlockConfirm")}</span>
            <button
              type="button"
              onClick={() => setUnlockConfirm(false)}
              className="rounded-md border border-hq-border px-3 py-1.5 text-xs text-hq-fg hover:bg-hq-canvas"
            >
              {t("unlockCancel")}
            </button>
            <button
              type="button"
              disabled={trainQuickActionBusy}
              onClick={() => void unlockConductor()}
              className="rounded-md bg-hq-danger-emphasis px-3 py-1.5 text-xs font-medium text-white hover:bg-hq-danger disabled:opacity-50"
            >
              {conductorLockBusy === "unlock"
                ? t("unlocking")
                : t("unlockConfirmAction")}
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={trainQuickActionBusy}
            onClick={() => setUnlockConfirm(true)}
            className="rounded-lg border border-hq-danger-emphasis/60 bg-hq-danger-emphasis/10 px-4 py-2 text-sm font-medium text-hq-danger hover:bg-hq-danger-emphasis/20 disabled:opacity-50"
          >
            {conductorLockBusy === "unlock"
              ? t("unlocking")
              : t("unlockConductor")}
          </button>
        )
      ) : (
        <button
          type="button"
          onClick={copySelectedUnlockRequest}
          data-testid="trains-request-unlock"
          className="rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface"
        >
          {unlockRequestCopied
            ? t("unlockRequestCopied")
            : t("requestUnlockConductor")}
        </button>
      )}
    </div>
  ) : null;
  const ruleLabelForRule = useCallback(
    (rule: ConductorRule | null) => {
      const scope = scopeForRule(rule);
      const label = ruleLabelText(
        conductorRuleLabelKey(rule),
        tRules,
        tEventEvidence,
      );
      return scope != null ? `${label} ${scope}` : label;
    },
    [tRules, tEventEvidence],
  );
  const requestConductorSpin = () => {
    if (
      shouldConfirmEconomyWeekWithoutScores({
        rule: selectedConductorRule,
        vsDataStatus: vsDataStatusForSelectedDay,
      })
    ) {
      setEconomyScoresConfirmOpen(true);
      return;
    }
    void runRollRef.current("conductor");
  };
  useEffect(() => {
    requestConductorSpinRef.current = requestConductorSpin;
  });
  const conductorReseedPoolType = useMemo(
    (): PoolType | null => conductorRulePoolType(selectedConductorRule),
    [selectedConductorRule],
  );
  const canResetConductorPool =
    data.canManageTrains && conductorReseedPoolType != null;
  function closeShareExportPreview() {
    setShareExportPreview((prev) => {
      releaseConductorWheelSharePreview(prev);
      return null;
    });
  }

  async function handleShareExportImage() {
    if (
      !selectedRecord?.conductorMemberId ||
      !selectedRecord.conductorMemberName ||
      shareExportBusy
    ) {
      return;
    }
    setShareExportBusy(true);
    setShareExportError(null);
    try {
      const winner = {
        memberId: selectedRecord.conductorMemberId,
        memberName: selectedRecord.conductorMemberName,
      };
      const shareRule =
        selectedRecord.conductorRule ?? selectedConductorRule;
      const scoreProof = await fetchConductorShareScoreProof({
        trainDate: selectedDate,
        memberId: winner.memberId,
        rule: shareRule,
      });
      const evShare =
        shareRule?.kind === "economic_victory"
          ? await fetchEconomicVictoryShare(selectedDate)
          : null;
      const evWinner = evShare?.pool.find(
        (row) => row.memberId === winner.memberId,
      );
      const winnerWithScore = {
        ...winner,
        ...(evWinner != null
          ? {
              priorDayVsScore: evWinner.priorDayVsScore,
              ticketCount: 1,
            }
          : scoreProof.priorDayVsScore != null
            ? { priorDayVsScore: scoreProof.priorDayVsScore }
            : {}),
      };
      const viewportPool =
        evShare && evShare.pool.length > 0
          ? evShare.pool
          : scoreProof.leaderboard.length > 0
          ? scoreProof.leaderboard.map((row) => ({
              memberId: row.memberId,
              memberName: row.memberName,
            }))
          : data.roster;
      const viewport = buildShareViewportForWinner(winnerWithScore, viewportPool, {
        seed: `${selectedDate}:${winner.memberId}`,
      });
      const dayLabel = spinWeekDayLabel(selectedDate);
      const statsForShare =
        selectedDate === data.today &&
        selectedRecord.conductorMemberId ===
          data.conductorRecord?.conductorMemberId
          ? data.conductorStats
          : null;
      const statsLine =
        statsForShare != null
          ? t("wheel.share.statsLine", {
              lastDate: statsForShare.lastConductedDate ?? t("wheel.never"),
              count: statsForShare.conductsThisYear,
            })
          : null;
      const eligibilityLine = formatWheelShareEligibilityLine(
        resolveWheelShareEligibility({
          rule: shareRule,
          winner: winnerWithScore,
          leaderboardRank: scoreProof.leaderboardRank,
          winProbability: evShare
            ? winProbabilityFromTicketPool(evShare.pool, winner.memberId)
            : scoreProof.winProbability,
          poolSize: evShare ? evShare.pool.length : null,
        }),
        {
          vsMinimum: (score, minimum) =>
            t("wheel.share.eligibilityVsMinimum", { score, minimum }),
          tpif: (score, sweetSpot) =>
            t("wheel.share.eligibilityTpif", { score, sweetSpot }),
          tpifWithChance: (score, chance) =>
            t("wheel.share.eligibilityTpifWithChance", { score, chance }),
          economicVictory: (score, chance, poolSize) =>
            poolSize == null
              ? t("wheel.share.eligibilityEconomicVictory", { score, chance })
              : t("wheel.share.eligibilityEconomicVictoryPool", {
                  score,
                  chance,
                  count: poolSize,
                }),
          vsLeaderboardRank: (rank, score, suffix) =>
            t("wheel.share.eligibilityVsLeaderboardRank", {
              rank,
              score,
              suffix,
            }),
          vsLeaderboardScore: (score, suffix) =>
            t("wheel.share.eligibilityVsLeaderboardScore", { score, suffix }),
        },
        locale,
      );
      const evShareLine = evShare
        ? economicVictoryReportLine(evShare.report)
        : null;
      const evBoardRows =
        evShare && evShare.report.members.length > 0
          ? (wheelShareScoreBoard(
              shareRule,
              evShare.report.members.map((member) => ({
                memberId: member.memberId,
                memberName: member.memberName,
                priorDayVsScore: member.score,
              })),
              { economicShareLine: evShareLine },
            )?.rows ?? [])
          : [];
      const vsDayParts = evShare
        ? vsDayDisplayParts(evShare.report.scoreDate)
        : null;
      const vsDayLabel =
        evShare && vsDayParts?.dayKey
          ? formatQualifiedVsDayLabel(
              evShare.report.scoreDate,
              locale,
              t(
                `eligibility.vsWeekDays.${vsDayParts.dayKey}` as
                  | "eligibility.vsWeekDays.radarTraining"
                  | "eligibility.vsWeekDays.baseExpansion"
                  | "eligibility.vsWeekDays.ageOfScience"
                  | "eligibility.vsWeekDays.heroDay"
                  | "eligibility.vsWeekDays.totalMobilization"
                  | "eligibility.vsWeekDays.busterDay",
              ),
              ({ dayNumber, dayName, date }) =>
                t("wheel.share.vsDayDisplay", { dayNumber, dayName, date }),
            )
          : null;
      const blob = await renderConductorWheelSharePngBlob({
        title: t("wheel.title"),
        dayLabel,
        vsDayLabel,
        names: viewport.names,
        winnerIndex: viewport.winnerIndex,
        eligibilityLine,
        statsLine,
        locale,
        winnerScoreLabel:
          evWinner != null && evWinner.priorDayVsScore > 0
            ? `${formatWheelShareScore(evWinner.priorDayVsScore, locale)} VS`
            : scoreProof.priorDayVsScore != null &&
                scoreProof.priorDayVsScore > 0 &&
                (shareRule?.kind === "vs_top_n" || shareRule?.kind === "vr_top_n")
              ? `${formatWheelShareScore(scoreProof.priorDayVsScore, locale)} ${
                  shareRule.kind === "vr_top_n" ? "VR" : "VS"
                }`
              : null,
        leaderboard:
          evShare && evBoardRows.length > 0
            ? {
                title: t("wheel.share.drawTitle"),
                winnerMemberId: winner.memberId,
                rows: evBoardRows,
                scoreFormat: "compact" as const,
                shareLine: evShareLine,
                shareLineLabel:
                  evShareLine != null
                    ? t(
                        evShare.report.mode === "median"
                          ? "wheel.share.medianLineLabel"
                          : "wheel.share.shareLineLabel",
                        {
                          score: formatWheelShareScore(evShareLine, locale),
                        },
                      )
                    : null,
              }
            :
          scoreProof.leaderboard.length > 0 &&
          shareRule?.kind === "price_is_freight" &&
          shareRule.board === "weekday"
            ? {
                title: t("wheel.vsValidation.closestAboveCliffTitle", {
                  count: scoreProof.leaderboard.length,
                  cliff: formatWheelShareScore(
                    PRICE_IS_RIGHT_MIN_VS_SCORE,
                    locale,
                  ),
                }),
                winnerMemberId: winner.memberId,
                rows: scoreProof.leaderboard,
                scoreFormat: "tpif_delta" as const,
              }
            : scoreProof.leaderboard.length > 0 &&
          (shareRule?.kind === "vs_top_n" || shareRule?.kind === "vr_top_n")
            ? {
                title:
                  shareRule.kind === "vr_top_n"
                    ? t("wheel.vsValidation.topNVrTitle", {
                        count: scoreProof.leaderboard.length,
                      })
                    : scoreProof.leaderboard.length === 1
                      ? t("wheel.vsValidation.top1Title")
                      : t("wheel.vsValidation.topNVsTitle", {
                          count: scoreProof.leaderboard.length,
                        }),
                winnerMemberId: winner.memberId,
                rows: scoreProof.leaderboard,
              }
            : null,
      });
      const safeDate =
        dayLabel.replace(/[^\w-]+/g, "-").toLowerCase() || "conductor";
      const filename = `conductor-wheel-${safeDate}.png`;
      const url = URL.createObjectURL(blob);
      const reportBlob = evShare
        ? await renderEconomicVictoryReportPngBlob(
            evShare.report,
            {
              title: t("wheel.share.reportTitle"),
              economicVictory: t("wheel.share.economicVictory"),
              overshot: t("wheel.share.overshot"),
              overcooked: t("wheel.share.overcooked"),
              pyrrhic: t("wheel.share.pyrrhic"),
              noMatch: t("wheel.share.noMatch"),
              highFlyersEmpty:
                evShare.report.mode === "share"
                  ? t("wheel.share.highFlyersEmptyShare")
                  : t("wheel.share.highFlyersEmpty"),
              leftHangingEmpty: t("wheel.share.leftHangingEmpty"),
              andMore: (count) => t("wheel.share.andMore", { count }),
              distributionTitle: t("wheel.share.distributionTitle"),
              shareLineMarker: t("wheel.share.shareLineMarker"),
              medianMarker: t("wheel.share.medianMarker"),
              highFlyersCount: (count) =>
                t("wheel.share.highFlyersCount", { count }),
              leftHangingCount: (count) =>
                t("wheel.share.leftHangingCount", { count }),
              dayLabel,
              vsDayLabel,
            },
            locale,
          )
        : null;
      const companion = reportBlob
        ? {
            blob: reportBlob,
            url: URL.createObjectURL(reportBlob),
            filename: `economic-victory-${safeDate}.png`,
          }
        : null;
      setShareExportPreview((prev) => {
        releaseConductorWheelSharePreview(prev);
        return { blob, url, filename, companion };
      });
    } catch {
      setShareExportError(t("wheel.share.failed"));
    } finally {
      setShareExportBusy(false);
    }
  }

  const selectedEventRule =
    selectedConductorRule?.kind === "event_scores"
      ? selectedConductorRule
      : selectedVipRule?.kind === "event_scores"
        ? selectedVipRule
        : null;
  const eventRuleOccurrenceHref = selectedEventRule?.source.occurrenceId
    ? `/events/${selectedEventRule.source.occurrenceId}`
    : "/events";

  const eventRuleKey =
    selectedConductorRule?.kind === "event_scores"
      ? JSON.stringify(selectedConductorRule)
      : null;

  const eventRuleOccurrenceIds = useMemo(() => {
    const ids = new Set<string>();
    const collect = (configs: typeof data.dayConfigs) => {
      for (const day of configs) {
        for (const rule of [day.conductorRule, day.vipRule]) {
          if (rule?.kind === "event_scores" && rule.source.occurrenceId) {
            ids.add(rule.source.occurrenceId);
          }
        }
      }
    };
    collect(data.dayConfigs);
    collect(viewedWeek.dayConfigs);
    collect(viewedMonth.dayConfigs);
    return [...ids].sort().join(",");
  }, [data.dayConfigs, viewedWeek.dayConfigs, viewedMonth.dayConfigs]);

  const [eventRuleOccurrenceNames, setEventRuleOccurrenceNames] = useState<
    Record<
      string,
      { name: string; startDate: string | null; target: EventTarget | null }
    >
  >({});

  useEffect(() => {
    const ids = eventRuleOccurrenceIds.split(",").filter(Boolean);
    if (ids.length === 0) return;
    let cancelled = false;
    void Promise.all(
      ids.map(async (id) => {
        try {
          const res = await fetch(`/api/hq-events/${id}`, {
            cache: "no-store",
          });
          const body = await res.json().catch(() => null);
          if (!res.ok) return null;
          return {
            id,
            name: (body?.event?.name as string) ?? "",
            startDate: (body?.event?.startDate as string | null) ?? null,
            target: (body?.event?.eventFamily as EventTarget | null) ?? null,
          };
        } catch {
          return null;
        }
      }),
    ).then((rows) => {
      if (cancelled) return;
      setEventRuleOccurrenceNames((current) => {
        const next = { ...current };
        for (const row of rows) {
          if (row) next[row.id] = row;
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [eventRuleOccurrenceIds]);

  const eventRuleSummary = useCallback(
    (
      rule: ConductorRule | VipRule | null,
      sourceTemplateId?: string | null,
    ): string | null => {
      // Legacy event_top_x and unbound event_scores days surface a "choose
      // the event" state on every cell; template-painted intents get the
      // shared-template helper instead.
      const unboundKey = eventUnboundLabelKey(rule, sourceTemplateId);
      if (unboundKey) return tEventEvidence(unboundKey);
      if (rule?.kind !== "event_scores") return null;
      const occurrence = rule.source.occurrenceId
        ? eventRuleOccurrenceNames[rule.source.occurrenceId]
        : null;
      const familyKey = FAMILY_LABEL_KEY[rule.source.target];
      const familyLabel = familyKey
        ? familyKey.ns === "nav"
          ? tNav(familyKey.key)
          : tEventEvidence(familyKey.key)
        : tEventEvidence("title");
      const eventLabel = occurrence
        ? `${occurrence.name || familyLabel}${occurrence.startDate ? ` · ${occurrence.startDate}` : ""}`
        : familyLabel;
      const scope =
        rule.eligibility === "participants"
          ? tEventEvidence("allParticipants")
          : rule.topN === "all"
            ? tEventEvidence("allScored")
            : t("topNScope.scopeLabel", { count: rule.topN });
      return tRules("eventScoresSummary", {
        event: eventLabel,
        scope,
      });
    },
    [eventRuleOccurrenceNames, t, tEventEvidence, tNav, tRules],
  );

  useEffect(() => {
    if (!eventRuleKey || !data.canManageTrains) return;
    const ruleKey = eventRuleKey;
    let cancelled = false;
    fetch("/api/trains/event-eligibility", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: selectedDate,
        role: "conductor",
        rule: JSON.parse(eventRuleKey),
      }),
      cache: "no-store",
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as {
          preview?: EventEligibilityPreview;
        } | null;
        if (cancelled) return;
        if (!res.ok || !body?.preview) {
          setEventEvidenceGate({ ruleKey, ready: null, eventId: null });
          return;
        }
        setEventEvidenceGate({
          ruleKey,
          ready: body.preview.eligibility.ok,
          eventId: body.preview.sourceIdentity.occurrenceId,
        });
      })
      .catch(() => {
        if (!cancelled)
          setEventEvidenceGate({ ruleKey, ready: null, eventId: null });
      });
    return () => {
      cancelled = true;
    };
  }, [eventRuleKey, selectedDate, data.canManageTrains]);

  const canPaintTemplate =
    data.canPaintPastDays ||
    canOfficerChangeTemplateForDate(selectedDate, data.today);
  const canRoll = canRollForDate(selectedDate, data.today);
  const canPickConductor = !locked && canManualPickForDate();
  const canManualPickVip =
    Boolean(selectedRecord?.conductorMemberId) &&
    supportsManualVipPickForRule(selectedVipRule) &&
    canManualPickForDate();
  const rosterBlocking =
    Boolean(data.rosterDataStatus?.required) && !data.rosterDataStatus?.ready;
  const showQuickActions =
    data.canManageTrains &&
    (canRoll ||
      canPickConductor ||
      canManualPickVip ||
      Boolean(selectedRecord?.conductorMemberId) ||
      locked ||
      rosterBlocking ||
      !data.schedulePersisted);
  const selectedScoreDayRule = useMemo(
    () =>
      scoreDayRuleFromDayConfigs(
        selectedDate,
        data.trainConductorLeadTimeDays,
        activeDayConfigs,
      ),
    [selectedDate, data.trainConductorLeadTimeDays, activeDayConfigs],
  );
  const scoreLeaderboardKind = useMemo(
    () =>
      resolveScoreLeaderboardKind({
        rule: selectedConductorRule,
        trainDate: selectedDate,
        leadDays: data.trainConductorLeadTimeDays,
        scoreDayRule: selectedScoreDayRule,
      }),
    [
      selectedConductorRule,
      selectedDate,
      data.trainConductorLeadTimeDays,
      selectedScoreDayRule,
    ],
  );
  const hasValidConductor = hasValidConductorPickForDay({
    conductorMemberId: selectedRecord?.conductorMemberId,
    recordRule: selectedRecord?.conductorRule ?? null,
    dayRule: selectedConductorRule,
    recordHasRule: selectedRecord?.conductorRule != null,
  });
  const hasConductorForGuided = Boolean(
    hasValidConductor ||
      (selectedRecord && hasPendingNumberedConductorPick(selectedRecord)),
  );
  const canClearPending = canClearPendingConductor(selectedRecord);
  const announceOnLock =
    data.trainDiscordConfigured &&
    shouldAnnounceTrainLockForDate(selectedDate, data.today);
  const trainReadyAnnouncementText = useMemo(() => {
    const conductorName = selectedRecord?.conductorMemberName?.trim();
    if (!conductorName) return "";
    return formatTrainReadyMessage({
      conductorName,
      vipName: selectedRecord?.vipMemberName,
      date: selectedDate,
      trainsUrl: buildDiscordBotAppUrl(locale as DiscordBotLocale, "/trains"),
    });
  }, [
    locale,
    selectedDate,
    selectedRecord?.conductorMemberName,
    selectedRecord?.vipMemberName,
  ]);
  const lockConfirmBanner =
    trainReadyConfirm &&
    announceOnLock &&
    !locked &&
    hasValidConductor &&
    confirmationSatisfied ? (
      <TrainLockConfirmBanner
        message={t("trainIsReady.confirm", {
          name: selectedRecord?.conductorMemberName ?? "—",
          date: selectedDate,
        })}
        hint={t("trainIsReady.confirmHint")}
        announcementText={trainReadyAnnouncementText}
        announcementPreviewLabel={t("trainIsReady.announcePreviewLabel")}
        cancelLabel={t("trainIsReady.cancel")}
        confirmAnnounceLabel={t("trainIsReady.confirmAction")}
        lockOnlyLabel={t("trainIsReady.lockOnlyAction")}
        copyAnnouncementLabel={t("trainIsReady.copyAnnouncement")}
        copiedAnnouncementLabel={t("trainIsReady.copiedAnnouncement")}
        copyFailedLabel={t("common.copyFailed")}
        confirmingLabel={t("locking")}
        confirming={conductorLockBusy === "lock"}
        busy={trainQuickActionBusy}
        onCancel={() => setTrainReadyConfirm(false)}
        onConfirmAnnounce={() => {
          setTrainReadyConfirm(false);
          void lockConductor();
        }}
        onConfirmLockOnly={() => {
          setTrainReadyConfirm(false);
          void lockConductor(selectedDate, { announce: false });
        }}
      />
    ) : null;
  const pickRosterMembers = useMemo(() => {
    let list = data.roster;
    // Rank-band days: only list members who match the day's rule (Officer
    // Rotation → R4+; R3 lottery / Recognition → R3). Wrong-rank picks never
    // belong in this menu — pool overrides stay for already-awarded / not-in-pool.
    if (pickRole === "conductor" && selectedConductorRule) {
      list = list.filter((member) =>
        isMemberEligibleForConductorRule({
          memberId: member.memberId,
          onRoster: true,
          allianceRank: member.allianceRank,
          rule: selectedConductorRule,
        }),
      );
    }
    return [...list].sort((a, b) =>
      a.memberName.localeCompare(b.memberName, undefined, {
        sensitivity: "base",
      }),
    );
  }, [data.roster, pickRole, selectedConductorRule]);
  useEffect(() => {
    if (!pickOpen || pickRole !== "conductor" || !conductorReseedPoolType) {
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/trains/pool?poolType=${encodeURIComponent(conductorReseedPoolType)}&date=${encodeURIComponent(selectedDate)}`,
        );
        const body = (await res.json()) as {
          entries?: Array<{ memberId: string; selectedAt: string | null }>;
        };
        if (!cancelled && res.ok && body.entries) {
          setPickPoolPickedMemberIds(
            new Set(
              body.entries
                .filter((entry) => entry.selectedAt != null)
                .map((entry) => entry.memberId),
            ),
          );
          setPickPoolUnselectedMemberIds(
            new Set(
              body.entries
                .filter((entry) => entry.selectedAt == null)
                .map((entry) => entry.memberId),
            ),
          );
        }
      } catch {
        // Pool hints are optional for the pick modal.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pickOpen, pickRole, conductorReseedPoolType, selectedDate]);
  useEffect(() => {
    if (!pickOpen || pickRole !== "conductor") return;

    let cancelled = false;
    void (async () => {
      setPickHintsLoading(true);
      try {
        const res = await fetch(
          `/api/trains/conductor/pick-hints?date=${encodeURIComponent(selectedDate)}`,
        );
        const body = (await res.json()) as {
          members?: Record<
            string,
            { lastConductedDate: string; conductorMechanism: string | null }
          >;
        };
        if (!cancelled && res.ok && body.members) {
          setPickHintsRaw(body.members);
        }
      } finally {
        if (!cancelled) setPickHintsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pickOpen, pickRole, selectedDate]);
  const pickMemberHints = useMemo((): Record<
    string,
    ConductorPickMemberHint
  > | undefined => {
    if (pickRole !== "conductor" || !pickOpen) return undefined;

    const hints: Record<string, ConductorPickMemberHint> = {};
    for (const member of pickRosterMembers) {
      const raw = pickHintsRaw[member.memberId];
      hints[member.memberId] = {
        relativeLastConducted: formatRelativeConductorLastConducted(
          raw?.lastConductedDate ?? null,
          selectedDate,
          relativeConductLabels,
        ),
        mechanismLabel: resolveConductorMechanismLabel(
          raw?.conductorMechanism ?? null,
          conductorMechanismLabels,
        ),
      };
    }
    return hints;
  }, [
    pickRole,
    pickOpen,
    pickRosterMembers,
    pickHintsRaw,
    selectedDate,
    relativeConductLabels,
    conductorMechanismLabels,
  ]);
  const pickEligibilityOverrideMemberIds = useMemo(() => {
    const ids = new Set<string>();
    if (pickRole !== "conductor") return ids;
    // Rank band is already applied in `pickRosterMembers`. Overrides here are
    // for members missing from the current unselected set (not_in_pool).
    // Already-awarded reuse uses `sameGenerationMemberIds` instead.
    for (const member of pickRosterMembers) {
      if (pickPoolPickedMemberIds.has(member.memberId)) continue;
      if (
        pickPoolUnselectedMemberIds &&
        !pickPoolUnselectedMemberIds.has(member.memberId)
      ) {
        ids.add(member.memberId);
      }
    }
    return ids;
  }, [
    pickRole,
    pickRosterMembers,
    pickPoolPickedMemberIds,
    pickPoolUnselectedMemberIds,
  ]);
  const canSpinConductorWheel =
    canRoll &&
    canSpinConductorForRule(selectedConductorRule, locked);
  const canSpinVipWheel =
    canRoll && canSpinVip(selectedVipRule, hasValidConductor);
  const guidedHasVip =
    Boolean(selectedRecord?.vipMemberId) ||
    Boolean(selectedRecord && hasPendingNumberedVipPick(selectedRecord));
  const guidedVipAbsent = Boolean(selectedRecord?.noVip);
  const guidedStep = currentGuidedStep({
    hasConductor: hasConductorForGuided,
    hasVip: guidedHasVip || guidedVipAbsent,
    locked,
    rosterDataRequired:
      selectedDate === data.today ? data.rosterDataStatus?.required : false,
    rosterDataReady:
      selectedDate === data.today ? data.rosterDataStatus?.ready : true,
    vsDataRequired: Boolean(vsDataStatusForSelectedDay?.required),
    vsDataReady: vsDataStatusForSelectedDay?.ready ?? true,
    conductorManualPickAvailable: canPickConductor,
  });
  const showConductorCard =
    !data.simpleModeEnabled || guidedStep === "done";
  const conductorNickname = selectedRecord?.conductorMemberName?.trim() ?? "";
  const vipRosterName = selectedRecord?.vipMemberName?.trim() ?? "";
  const conductorProfile = selectedRecord?.conductorMemberId
    ? data.memberInviteProfiles[selectedRecord.conductorMemberId]
    : undefined;
  const vipProfile = selectedRecord?.vipMemberId
    ? data.memberInviteProfiles[selectedRecord.vipMemberId]
    : undefined;
  const conductorInvite =
    conductorNickname && vipRosterName ? (
      <ConductorInviteMessage
        conductorNickname={conductorNickname}
        vipName={vipProfile?.name?.trim() || vipRosterName}
        conductorPowerM={conductorProfile?.powerM ?? null}
        vipPowerM={vipProfile?.powerM ?? null}
        savedTemplate={data.conductorInviteTemplate}
        canEdit={data.canManageTrains}
        onSaveTemplate={saveConductorInviteTemplate}
      />
    ) : null;
  const selectedConductorSpinSource = useMemo(
    () =>
      conductorSpinSourceForTrainDay({
        trainRule: selectedConductorRule,
        leadDays: data.trainConductorLeadTimeDays,
        scoreDayRule: selectedScoreDayRule,
      }),
    [
      selectedConductorRule,
      data.trainConductorLeadTimeDays,
      selectedScoreDayRule,
    ],
  );
  const selectedVipSpinSource = spinSourceForVipRule(selectedVipRule);
  const spinWeekContext = useMemo(() => {
    if (viewedWeek.weekStart === targetTrainWeekStart) {
      return {
        weekStart: viewedWeek.weekStart,
        weekEnd: viewedWeek.weekEnd,
        dayConfigs: viewedWeek.dayConfigs,
        weekRecords: viewedWeek.weekRecords,
      };
    }

    return {
      weekStart: targetTrainWeekStart,
      weekEnd: targetTrainWeekEnd,
      dayConfigs: weekViewSeed.dayConfigs,
      weekRecords: weekViewSeed.weekRecords,
    };
  }, [targetTrainWeekEnd, targetTrainWeekStart, viewedWeek, weekViewSeed]);
  const selectedPoolDetailOptions = useMemo((): PoolDetailsOption[] => {
    const options: PoolDetailsOption[] = [];
    // event_scores rules preview through the event pool endpoint.
    const poolTypeForSource = (source: SpinSource): PoolType | null =>
      source?.kind === "event_leaderboard"
        ? "event_top_x"
        : isPoolSpinSource(source)
          ? source.poolType
          : null;
    const conductorPoolType = poolTypeForSource(selectedConductorSpinSource);
    const vipPoolType = poolTypeForSource(selectedVipSpinSource);
    if (conductorPoolType) {
      options.push({ role: "conductor", poolType: conductorPoolType });
    }
    if (vipPoolType) {
      options.push({ role: "vip", poolType: vipPoolType });
    }
    return options;
  }, [selectedConductorSpinSource, selectedVipSpinSource]);
  const selectedStats =
    selectedDate === data.today &&
    selectedRecord?.conductorMemberId === data.conductorRecord?.conductorMemberId
      ? data.conductorStats
      : null;
  const nextInSequence = useMemo(() => {
    if (
      !isPoolSpinSource(selectedConductorSpinSource) ||
      selectedConductorSpinSource.poolType !== "r4_plus"
    ) {
      return null;
    }
    return data.pools.r4_plus?.nextInSequence ?? null;
  }, [data.pools.r4_plus?.nextInSequence, selectedConductorSpinSource]);
  const showPivotBanner =
    data.canManageTrains &&
    data.weekStart === viewedWeek.weekStart &&
    activeWeekTemplate?.presetKey === "vs_push_week" &&
    !data.schedule?.isPivot &&
    isWithinPivotWindow();
  const showPlanWeekBanner =
    data.canManageTrains &&
    data.activeMemberCount > 0 &&
    !data.schedulePersisted &&
    data.weekStart === viewedWeek.weekStart;
  const viewedWeekHasPersistedSchedule = viewedWeek.dayConfigs.some(
    (day) => !isProvisionalDayConfig(day.id),
  );
  const showClearWeekSchedule =
    data.canClearWeekSchedule && viewedWeekHasPersistedSchedule;
  const historyMechanismLabels = useMemo(
    () => ({ ...conductorShortLabels, ...vipShortLabels }),
    [conductorShortLabels, vipShortLabels],
  );

  const rosterRankLabel =
    data.rosterDataStatus?.poolType != null
      ? t(`guidedFlow.steps.roster.rankLabels.${data.rosterDataStatus.poolType}`)
      : null;
  const rosterBannerBodyKey =
    data.rosterDataStatus?.blockerKind === "conductor_minimums"
      ? "guidedFlow.steps.roster.bodyConductorMinimums"
      : data.rosterDataStatus?.blockerKind === "missing_rank_pool"
        ? "rosterSyncBanner.bodyMissingRanks"
        : data.rosterDataStatus?.activeMemberCount === 0
          ? "rosterSyncBanner.bodyEmpty"
          : "rosterSyncBanner.bodyEmpty";
  const canInPageRosterSync =
    data.rosterDataStatus != null &&
    rosterSyncCapabilityAllowsInPageSync(data.rosterDataStatus.syncCapability);
  const canOfferRosterSync =
    canInPageRosterSync &&
    (data.rosterDataStatus?.blockerKind === "empty_roster" ||
      data.rosterDataStatus?.blockerKind === "missing_rank_pool");
  const showRosterBannerSync = canOfferRosterSync;
  const showWheelRosterSync =
    canOfferRosterSync ||
    (canInPageRosterSync &&
      wheelBlocked?.code === "POOL_EMPTY" &&
      (wheelBlocked.poolType === "r3" ||
        wheelBlocked.poolType === "r4_plus"));
  const guidedVideoUploadHref = useMemo(
    () =>
      buildTrainsGuidedVideoUploadHref({
        trainDate: selectedDate,
        scoreDate: selectedDayScoreStats?.scoreDate,
        vsDataStatus: vsDataStatusForSelectedDay,
        leadDays: data.trainConductorLeadTimeDays,
        returnTo: true,
      }),
    [
      selectedDate,
      selectedDayScoreStats?.scoreDate,
      vsDataStatusForSelectedDay,
      data.trainConductorLeadTimeDays,
    ],
  );
  const selectedPendingVsVideo = useMemo(() => {
    const scoreDate =
      selectedDayScoreStats?.scoreDate ??
      vsDataStatusForSelectedDay?.scoreDate ??
      null;
    if (!scoreDate) return null;
    return data.pendingVsVideoByScoreDate?.[scoreDate] ?? null;
  }, [
    selectedDayScoreStats?.scoreDate,
    vsDataStatusForSelectedDay?.scoreDate,
    data.pendingVsVideoByScoreDate,
  ]);
  /** Banner / guided prerequisites — confirm dialog on return. */
  const missingScoresBannerCta = useMemo(
    () =>
      buildPendingVsVideoCta({
        pending: selectedPendingVsVideo,
        trainDate: selectedDate,
        returnMode: "scoresReady",
        uploadHref: guidedVideoUploadHref,
      }),
    [selectedPendingVsVideo, selectedDate, guidedVideoUploadHref],
  );
  /** Spin / wheel-blocked — auto-start the wheel on return. */
  const missingScoresSpinCta = useMemo(
    () =>
      buildPendingVsVideoCta({
        pending: selectedPendingVsVideo,
        trainDate: selectedDate,
        returnMode: "autoSpin",
        uploadHref: guidedVideoUploadHref,
      }),
    [selectedPendingVsVideo, selectedDate, guidedVideoUploadHref],
  );
  const wheelBlockedUploadLabelKey =
    missingScoresSpinCta.kind === "finalize"
      ? "wheelBlocked.finalizeScores"
      : missingScoresSpinCta.kind === "processing"
        ? "wheelBlocked.viewVideoJob"
        : "wheelBlocked.uploadScoreVideo";
  const conductorMinimumsDataStatus =
    data.weekConductorMinimumsDataStatus?.[selectedDate] ?? null;
  const conductorMinimumsUploadHref = useMemo(() => {
    if (!conductorMinimumsDataStatus?.missingVsScores) {
      return guidedVideoUploadHref;
    }
    return buildTrainsGuidedVideoUploadHref({
      trainDate: selectedDate,
      scoreDate: conductorMinimumsDataStatus.uploadScoreDate,
      leadDays: data.trainConductorLeadTimeDays,
      returnTo: true,
    });
  }, [
    conductorMinimumsDataStatus,
    guidedVideoUploadHref,
    selectedDate,
    data.trainConductorLeadTimeDays,
  ]);

  // VS video upload only — VR prerequisites must not get this uploader.
  // Prefer Finalize / Video Queue when a pending job already covers the day.
  const inlineScoreUpload =
    selectedPendingVsVideo == null &&
    selectedDate === data.today &&
    data.vsDataStatus?.required &&
    data.vsDataStatus.kind === "prior_day_vs" &&
    !data.vsDataStatus.ready ? (
      <TrainsInlineVsUpload
        trainDate={selectedDate}
        recordedDate={
          selectedDayScoreStats?.scoreDate ?? data.vsDataStatus.scoreDate ?? null
        }
        canProcess={videoUpload?.canProcess ?? false}
        ashedConnected={videoUpload?.ashedConnected ?? false}
        memberName={videoUpload?.memberName ?? null}
      />
    ) : null;

  return (
    <MonthPaintLeaveProvider>
    <MonthPaintLeaveBridge requestRef={monthPaintLeaveRequestRef} />
    <TrainsWalkthroughProvider
      active={walkthroughOpen}
      contextRef={walkthroughRef}
      onSandboxVisualChange={setWalkthroughSandbox}
    >
    <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-6 p-4 sm:p-6">
      {coverageDialog}
      {data.canManageTrains && selectedRecord?.lockedAt && <TrainBoardingTiming key={`${selectedRecord.id}:${selectedRecord.lockedAt}`} recordId={selectedRecord.id} lockedAt={selectedRecord.lockedAt} canBegin={selectedDate === data.today} />}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold text-foreground">{t("title")}</h1>
          <p className="mt-1 text-sm text-hq-fg-muted">{t("subtitle")}</p>
          <TrainsServerTimeClock
            selectedDate={selectedDate}
            today={data.today}
            lockedAt={selectedRecord?.lockedAt ?? null}
          />
        </div>
        <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:items-end">
          <div className="flex items-center justify-end gap-2">
            <TrainsHelpPanel
              showTakeTour={data.canManageTrains && data.activeMemberCount > 0}
              onTakeTour={() => {
                setWalkthroughKey((key) => key + 1);
                setWalkthroughOpen(true);
              }}
            />
            <TrainsUserSettingsMenu
              displayWeekStartDow={displayWeekStartDow}
              wheelSpinSpeed={wheelSpinSpeed}
              simpleModeEnabled={data.simpleModeEnabled}
              canEdit
              onPreferencesChange={({
                displayWeekStartDow: nextDow,
                wheelSpinSpeed: nextSpeed,
                simpleModeEnabled: nextSimpleModeEnabled,
              }) => {
                setData((current) => ({
                  ...current,
                  displayWeekStartDow: nextDow,
                  wheelSpinSpeed: nextSpeed,
                  simpleModeEnabled: nextSimpleModeEnabled,
                }));
              }}
              onError={setError}
            />
          </div>
          {data.activeMemberCount > 0 && scheduleView === "week" ? (
            <div
              className="flex w-full min-w-0 flex-col gap-1 sm:min-w-[15rem]"
              data-testid="trains-template-selector"
            >
              <span
                id="trains-week-template-label"
                className="text-[10px] font-medium uppercase tracking-wide text-hq-fg-muted"
              >
                {t("templateSelectLabel")}
              </span>
              <button
                type="button"
                id="trains-week-template-select"
                disabled={!data.canManageTrains}
                aria-labelledby="trains-week-template-label"
                aria-haspopup="dialog"
                aria-expanded={templatePickerOpen}
                data-testid="trains-week-template-button"
                onClick={() => setTemplatePickerOpen(true)}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-hq-border bg-hq-surface px-3 py-2 text-left text-sm text-hq-fg hover:bg-hq-canvas disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="min-w-0 truncate font-medium">
                  {activeWeekTemplateMixed
                    ? t("weekTemplateMixed")
                    : (templateDisplayName(activeWeekTemplate) ??
                      t("weekTemplateNone"))}
                </span>
                <ChevronDown
                  className="h-4 w-4 shrink-0 text-hq-fg-muted"
                  aria-hidden
                />
              </button>
            </div>
          ) : null}
        </div>
      </header>

      {error ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hq-danger/40 bg-hq-danger/10 px-3 py-2 text-sm text-hq-danger"
          role="alert"
          data-testid="trains-error-banner"
        >
          <p className="min-w-0 flex-1">{error}</p>
          <button
            type="button"
            className="shrink-0 text-xs underline opacity-80 hover:opacity-100"
            onClick={() => setError(null)}
          >
            {t("errorBanner.dismiss")}
          </button>
        </div>
      ) : null}

      {autoRollNotice && autoRollNotice.date === selectedDate ? (
        <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100">
          {t("autoRollSuccess", {
            name: autoRollNotice.memberName,
            role:
              autoRollNotice.role === "vip"
                ? t("quickActionsVip")
                : t("quickActionsConductor"),
          })}
          <button
            type="button"
            className="ml-2 text-xs underline opacity-80 hover:opacity-100"
            onClick={() => setAutoRollNotice(null)}
          >
            {t("autoRollDismiss")}
          </button>
        </p>
      ) : null}

      {showPlanWeekBanner ? (
        <TrainPlanWeekBanner
          onChooseTemplate={() => setTemplatePickerOpen(true)}
        />
      ) : null}

      {showPivotBanner ? (
        <TrainPivotBanner onPivot={handlePivotToEconomy} busy={pivotBusy} />
      ) : null}

      {data.activeMemberCount > 0 ? (
        <section
          className="flex flex-col gap-4 rounded-2xl border border-hq-border bg-hq-surface/40 p-4"
          data-testid="trains-schedule-section"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-medium text-hq-fg-muted">
              {t("scheduleSection")}
            </h2>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {showClearWeekSchedule ? (
                <button
                  type="button"
                  onClick={() => setClearWeekOpen(true)}
                  data-testid="trains-clear-week-btn"
                  className="rounded-lg border border-hq-danger-emphasis/50 bg-hq-danger-emphasis/10 px-3 py-1.5 text-xs font-medium text-[#ff7b72] hover:bg-hq-danger-emphasis/20"
                >
                  <span className="mr-1.5 rounded bg-hq-danger-emphasis/25 px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#ff7b72]">
                    {t("clearWeekSchedule.preprodBadge")}
                  </span>
                  {t("clearWeekSchedule.action")}
                </button>
              ) : null}
              <TrainScheduleViewToggle
                view={scheduleView}
                weekLabel={t("viewWeek")}
                monthLabel={t("viewMonth")}
                onChange={handleScheduleViewChange}
              />
              <button
                type="button"
                onClick={() => goToToday()}
                disabled={isOnTodayView}
                aria-label={t("goToTodayAria")}
                className="rounded-lg border border-hq-border bg-hq-canvas px-3 py-1.5 text-xs font-medium text-hq-fg hover:bg-hq-surface disabled:cursor-default disabled:opacity-50"
              >
                {t("goToToday")}
              </button>
            </div>
          </div>

          {data.simpleModeEnabled &&
          scheduleView === "week" &&
          data.canManageTrains ? (
            <p
              className="text-xs text-hq-fg-muted"
              data-testid="trains-day-template-hold-hint"
            >
              {t("dayTemplateMenu.holdHint")}
            </p>
          ) : null}

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-hq-fg">
              <label className="flex items-center gap-2">
                <span>{t("tracks.switchLabel")}</span>
                <select
                  value={selectedTrack}
                  data-testid="trains-track-switch"
                  className="rounded-lg border border-hq-border bg-hq-canvas px-2 py-1"
                  onChange={(event) => {
                    const nextTrack = parseTrainTrack(event.target.value);
                    monthPaintLeaveRequestRef.current(() => {
                      selectDate(selectedDate, nextTrack);
                    });
                  }}
                >
                  <option value={1}>{t("tracks.weekRow", { n: 1 })}</option>
                  <option value={2}>{t("tracks.weekRow", { n: 2 })}</option>
                </select>
              </label>
              {([1, 2] as const).map((track) => (
                <span
                  key={track}
                  className="flex items-center gap-1.5 text-xs font-medium text-hq-fg-muted"
                >
                  <span>{t("tracks.weekRow", { n: track })}</span>
                  <TrackDepartTimeButton
                    track={track}
                    minutes={
                      (data.trackDepartMinutes ?? defaultTrackDepartMinutes())[
                        track
                      ]
                    }
                    canEdit={data.canManageTrains}
                    busy={trackDepartTimesBusy}
                    onSave={saveTrackDepartTime}
                  />
                </span>
              ))}
            </div>
          </div>

          {scheduleView === "week" ? (
            <WeekScheduleStrip
              today={data.today}
              initialWeekStart={weekViewSeed.weekStart}
              initialWeekEnd={weekViewSeed.weekEnd}
              initialDayConfigs={weekViewSeed.dayConfigs}
              initialWeekRecords={weekViewSeed.weekRecords}
              selectedDate={selectedDate}
              selectedTrack={selectedTrack}
              trackDepartMinutes={
                data.trackDepartMinutes ?? defaultTrackDepartMinutes()
              }
              canEditTrackDepartTimes={data.canManageTrains}
              trackDepartTimesBusy={trackDepartTimesBusy}
              onSaveTrackDepartTime={saveTrackDepartTime}
              displayWeekStartDow={displayWeekStartDow}
              ruleTextLabels={ruleTextLabels}
              ruleLabels={ruleLabels}
              eventRuleSummary={eventRuleSummary}
              onConfigureEvent={(date, options) =>
                openEventRuleConfig(date, options?.role ?? "conductor", {
                  pendingConductorRule: options?.pendingConductorRule,
                  paintBoth: options?.paintBoth,
                })
              }
              canPaintDays={data.canManageTrains}
              isDatePaintable={(date) =>
                data.canPaintPastDays ||
                canOfficerChangeTemplateForDate(date, data.today)
              }
              vrReporterCount={data.vrReporterCount}
              onPaintDate={(date, patch) => {
                const weekStart = getTrainWeekStart(date, trainWeekConfig);
                const weekPage =
                  viewedWeek.weekStart === weekStart ? viewedWeek : weekViewSeed;
                void paintDates([date], patch, {
                  preferredWeekTemplate: weekPage.templateId,
                });
              }}
              navLabels={{
                previousWeek: t("weekNavPrevious"),
                nextWeek: t("weekNavNext"),
                previousDay: t("dayNavPrevious"),
                nextDay: t("dayNavNext"),
              }}
              draftScheduleAriaLabel={t("previewDraftAriaLabel")}
              trainWeekConfig={trainWeekConfig}
              externalWeek={viewedWeek}
              onSelectDate={selectDate}
              onWeekChange={handleWeekChange}
              onWeekLoadError={handleWeekLoadError}
            />
          ) : (
            <TrainMonthCalendar
              today={data.today}
              initialMonthKey={getMonthKey(selectedDate)}
              initialDayConfigs={data.dayConfigs}
              initialMonthRecords={data.weekRecords}
              selectedDate={selectedDate}
              displayWeekStartDow={displayWeekStartDow}
              canPaint={data.canManageTrains && canPaintTemplate}
              ruleTextLabels={ruleTextLabels}
              ruleLabels={ruleLabels}
              eventRuleSummary={eventRuleSummary}
              vrReporterCount={data.vrReporterCount}
              navLabels={{
                previousMonth: t("monthNavPrevious"),
                nextMonth: t("monthNavNext"),
                paletteTitle: t("paintPaletteTitle"),
                paletteHint: t("paintPaletteHint"),
                weekdayHeaders: weekdayHeaderLabels,
                previewLegend: t("previewLegend"),
                draftScheduleAriaLabel: t("previewDraftAriaLabel"),
              }}
              externalMonth={viewedMonth}
              track={selectedTrack}
              onSelectDate={selectDate}
              onMonthChange={handleMonthChange}
              onMonthLoadError={() => setError(t("monthLoadFailed"))}
              onPaintDates={(dates, rule) =>
                paintDates(dates, { conductorRule: rule })
              }
              monthToolbar={{
                onConfigureEvent: (date) =>
                  openEventRuleConfig(date, "conductor"),
                today: data.today,
                canUnlock: Boolean(
                  [
                    ...viewedMonth.monthRecords,
                    ...viewedWeek.weekRecords,
                    ...data.weekRecords,
                  ].find((row) => row.date === selectedDate)?.canUnlock,
                ),
                canShareImage:
                  !data.simpleModeEnabled && hasValidConductor,
                busy:
                  trainQuickActionBusy ||
                  rollingRole != null ||
                  conductorLockBusy != null,
                spinDisabledReason: t("spinWeek.disabledReason.noEligibleDays"),
                canSpinDates: (dates) =>
                  spinWheelDatesFromList({
                    today: data.today,
                    dates,
                    dayConfigs: viewedMonth.dayConfigs,
                    weekRecords: viewedMonth.monthRecords,
                  }).length > 0,
                onSpinSelected: (dates) => {
                  const eligible = spinWheelDatesFromList({
                    today: data.today,
                    dates,
                    dayConfigs: viewedMonth.dayConfigs,
                    weekRecords: viewedMonth.monthRecords,
                  });
                  monthSpinFlowRef.current?.spinDates(eligible);
                },
                onManualPick: (date) => {
                  selectDate(date);
                  setPickRole("conductor");
                  setPickOpen(true);
                },
                onManualPickVip: (date) => {
                  selectDate(date);
                  setPickRole("vip");
                  setPickOpen(true);
                },
                onLockUnlock: (date, isLocked) => {
                  selectDate(date);
                  if (!isLocked) {
                    void lockConductor(date);
                    return;
                  }
                  const record = [
                    ...viewedMonth.monthRecords,
                    ...viewedWeek.weekRecords,
                    ...data.weekRecords,
                  ].find((row) => row.date === date);
                  if (record?.canUnlock) {
                    void unlockConductor(date);
                    return;
                  }
                  const name = record?.conductorMemberName?.trim() || date;
                  void navigator.clipboard
                    .writeText(
                      t("unlockRequestClipboard", { name, date }),
                    )
                    .catch(() => undefined);
                  setUnlockRequestCopied(true);
                },
                onClearPending: (date) => {
                  selectDate(date);
                  void clearPendingConductor(date);
                },
                onShareImage: () => void handleShareExportImage(),
                onViewHistory: (record) => {
                  setHistoryDialogMemberId(record.conductorMemberId);
                  setHistoryDialogMemberName(record.conductorMemberName);
                  setConductorHistoryOpen(true);
                },
                onViewPool: () => {
                  if (isPoolSpinSource(selectedConductorSpinSource)) {
                    openPoolDetails(selectedConductorSpinSource.poolType);
                  } else if (scoreLeaderboardKind) {
                    openPoolDetails(null);
                  }
                },
              }}
            />
          )}

          {showConductorCard ? (
            <>
            <TodayConductorCard
              record={selectedRecord}
              stats={selectedStats}
              dayLabel={
                selectedDate === data.today
                  ? t("todayConductor")
                  : t("selectedDayConductor", { date: selectedDate.slice(5) })
              }
              labels={{
                awaiting: t("awaitingConductor"),
                vip: t("todayVip"),
                guardian: t("guardian"),
                guardianIsVip: t("guardianIsVipHint"),
                guardianIsConductor: t("guardianIsConductorHint"),
                locked: t("locked"),
                unlocked: t("unlocked"),
                lastConducted: t("lastConducted"),
                conductsThisYear: t("conductsThisYear"),
                noneYet: t("noneYet"),
                noVip: tRules("vipNone"),
              }}
              substituteBadge={
                selectedRecord?.substituteForMemberName
                  ? t("swap.substitutingFor", {
                      name: selectedRecord.substituteForMemberName,
                    })
                  : null
              }
              overrideBadge={
                selectedRecord?.eligibilityOverridden
                  ? t("conductorEligibilityOverrideBadge")
                  : null
              }
              overrideHint={
                selectedRecord?.eligibilityOverridden
                  ? t("conductorEligibilityOverrideHint")
                  : null
              }
              shareActionLabel={
                !data.simpleModeEnabled && hasValidConductor
                  ? t("wheel.share.action")
                  : undefined
              }
              shareBusyLabel={t("wheel.share.exporting")}
              shareBusy={shareExportBusy}
              onShareImage={
                !data.simpleModeEnabled && hasValidConductor
                  ? () => void handleShareExportImage()
                  : undefined
              }
              data-testid="trains-conductor-card"
            />
            {conductorInvite}
            </>
          ) : null}
          {shareExportError ? (
            <p
              className="text-sm text-hq-danger"
              role="alert"
              data-testid="trains-share-export-error"
            >
              {shareExportError}
            </p>
          ) : null}

          {/* Pending numbered-spin rank (awaiting scores for auto-backfill) */}
          {(selectedRecord?.conductorNumberedRank != null &&
            selectedRecord?.conductorNumberedPoolSize != null &&
            !selectedRecord?.conductorMemberId) ||
          (selectedRecord?.vipNumberedRank != null &&
            selectedRecord?.vipNumberedPoolSize != null &&
            !selectedRecord?.vipMemberId) ? (
            <div
              className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-100"
              data-testid="trains-numbered-spin-pending"
            >
              {selectedRecord?.conductorNumberedRank != null &&
              selectedRecord?.conductorNumberedPoolSize != null &&
              !selectedRecord?.conductorMemberId ? (
                <span>
                  {t("numberedSpin.pendingBadge", {
                    rank: selectedRecord.conductorNumberedRank,
                    total: selectedRecord.conductorNumberedPoolSize,
                  })}
                </span>
              ) : null}
              {selectedRecord?.vipNumberedRank != null &&
              selectedRecord?.vipNumberedPoolSize != null &&
              !selectedRecord?.vipMemberId ? (
                <span>
                  {t("numberedSpin.pendingBadge", {
                    rank: selectedRecord.vipNumberedRank,
                    total: selectedRecord.vipNumberedPoolSize,
                  })}
                </span>
              ) : null}
            </div>
          ) : null}

          {/* Quick actions */}
          {showQuickActions ? (
            data.simpleModeEnabled ? (
              <>
              <TrainsGuidedConductorFlow
                conductorRule={selectedConductorRule}
                onConfigureEvent={() =>
                  openEventRuleConfig(
                    dayMechanismPickerTargetDate(selectedDate),
                    "conductor",
                  )
                }
                eventSourceTemplateId={
                  selectedDayConfig?.sourceTemplateId ?? null
                }
                eventEvidence={
                  selectedConductorRule?.kind === "event_scores"
                    ? (eventEvidenceGateState?.ruleKey === eventRuleKey
                        ? {
                            ready: eventEvidenceGateState.ready,
                            eventId: eventEvidenceGateState.eventId,
                          }
                        : { ready: null, eventId: null })
                    : null
                }
                vsDataStatus={vsDataStatusForSelectedDay}
                conductorMinimumsDataStatus={conductorMinimumsDataStatus}
                conductorMinimumsUploadHref={conductorMinimumsUploadHref}
                scoreStats={selectedDayScoreStats}
                rosterDataStatus={
                  selectedDate === data.today ? data.rosterDataStatus : null
                }
                hasConductor={hasConductorForGuided}
                readyToLock={hasValidConductor}
                conductorName={
                  selectedRecord?.conductorMemberName ??
                  (selectedRecord?.conductorNumberedRank != null &&
                  selectedRecord?.conductorNumberedPoolSize != null
                    ? t("numberedSpin.pendingBadge", {
                        rank: selectedRecord.conductorNumberedRank,
                        total: selectedRecord.conductorNumberedPoolSize,
                      })
                    : null)
                }
                eligibilityOverridden={Boolean(
                  selectedRecord?.eligibilityOverridden,
                )}
                hasVip={guidedHasVip}
                vipAbsent={guidedVipAbsent}
                vipName={
                  selectedRecord?.vipMemberName ??
                  (selectedRecord?.vipNumberedRank != null &&
                  selectedRecord?.vipNumberedPoolSize != null
                    ? t("numberedSpin.pendingBadge", {
                        rank: selectedRecord.vipNumberedRank,
                        total: selectedRecord.vipNumberedPoolSize,
                      })
                    : null)
                }
                conductorInvite={showConductorCard ? null : conductorInvite}
                locked={locked}
                canRoll={canRoll}
                canManualPick={canPickConductor}
                canManualPickVip={canManualPickVip}
                canSpinConductorWheel={canSpinConductorWheel}
                drawsPairedVip={conductorRuleDrawsPairedVip({
                  conductorRule: selectedConductorRule,
                  vipRule: selectedVipRule,
                })}
                canSpinVipWheel={canSpinVipWheel}
                busy={trainQuickActionBusy}
                onChangeTemplate={() => setDayMechanismPickerOpen(true)}
                onRollConductor={requestConductorSpin}
                onPickTopScorer={() => void runRoll("conductor")}
                onPickConductorManual={() => {
                  setPickRole("conductor");
                  setPickOpen(true);
                }}
                onClearPendingConductor={
                  canClearPending
                    ? () => void clearPendingConductor()
                    : undefined
                }
                onRollVip={() => void runRoll("vip")}
                onPickVipManual={() => {
                  setPickRole("vip");
                  setPickOpen(true);
                }}
                onMarkNoVip={
                  hasValidConductor ? () => void markNoVip() : undefined
                }
                onLock={() => {
                  if (announceOnLock) {
                    setTrainReadyConfirm(true);
                    return;
                  }
                  void lockConductor();
                }}
                pendingConfirmation={pendingConfirmation}
                canConfirmNomination={data.canManageTrains}
                confirmationDeadlineLabel={confirmationDeadlineLabel}
                onConfirmNomination={() => void confirmConductorNomination()}
                confirmNominationBusy={conductorLockBusy === "confirm"}
                rosterSyncBusy={rosterSyncBusy}
                rosterSyncNotice={rosterSyncNotice}
                rosterSyncNoticeTone={rosterSyncNoticeTone}
                onSyncRoster={() => void handleRosterSync()}
                onShareImage={
                  hasValidConductor
                    ? () => void handleShareExportImage()
                    : undefined
                }
                shareBusy={shareExportBusy}
                lockConfirm={lockConfirmBanner}
                poolPanel={
                  isPoolSpinSource(selectedConductorSpinSource) ||
                  isPoolSpinSource(selectedVipSpinSource) ? (
                    <TrainSpinSourcePanel
                      conductorSource={selectedConductorSpinSource}
                      vipSource={selectedVipSpinSource}
                      pools={data.pools}
                      showConductorSpin={isPoolSpinSource(
                        selectedConductorSpinSource,
                      )}
                      showVipSpin={isPoolSpinSource(selectedVipSpinSource)}
                      onViewPool={openPoolDetails}
                    />
                  ) : null
                }
                advancedActions={
                  <>
                    <SpinWeekConductorFlow
                      weekStart={spinWeekContext.weekStart}
                      weekEnd={spinWeekContext.weekEnd}
                      today={data.today}
                      dayConfigs={spinWeekContext.dayConfigs}
                      weekRecords={spinWeekContext.weekRecords}
                      canManageTrains={data.canManageTrains}
                      canSpinViewedWeek={spinWeekContext.weekEnd >= data.today}
                      wheelSpeedMultiplier={spinWheelAnimMultiplier}
                      snapshotRef={snapshotRef}
                      applySnapshot={applySnapshot}
                      presentPoolRefreshedHints={presentPoolRefreshedHints}
                      onError={setError}
                      onWheelBlocked={(details) => {
                        setWheelBlocked(details);
                        setWheelBlockedRole("conductor");
                      }}
                      onRefresh={refresh}
                      vsDataStatus={data.vsDataStatus}
                      videoUploadHref={guidedVideoUploadHref}
                      onSpinBatchComplete={() => {
                        walkthroughRef.current?.emitAction({
                          type: "spin-week-finished",
                        });
                      }}
                    />
                    {canStartConductorSwap(selectedRecord) ? (
                      <button
                        type="button"
                        onClick={() => setSwapOpen(true)}
                        className="rounded-lg border border-[#8957e5]/50 bg-[#8957e5]/10 px-4 py-2 text-sm font-medium text-[#d2a8ff] hover:bg-[#8957e5]/20 w-full sm:w-auto"
                      >
                        {t("swap.action")}
                      </button>
                    ) : null}
                    {unlockControls}
                  </>
                }
                videoUploadHref={guidedVideoUploadHref}
                pendingVsVideoCta={missingScoresBannerCta}
                scoreUpload={inlineScoreUpload}
              />
              </>
            ) : (
            <div
              className="flex flex-col gap-3 border-t border-hq-border pt-4"
              data-testid="trains-quick-actions"
            >
              <h3 className="text-sm font-medium text-hq-fg-muted">
                {t("quickActions")}
              </h3>
              {selectedDate === data.today &&
              rosterBlocking &&
              !locked ? (
                <div
                  className="flex flex-col gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/5 px-3 py-2.5"
                  data-testid="trains-roster-sync-banner"
                >
                  <p className="text-sm text-hq-fg">
                    {t(rosterBannerBodyKey, {
                      rankLabel: rosterRankLabel ?? "",
                    })}
                  </p>
                  {showRosterBannerSync ? (
                    <button
                      type="button"
                      disabled={rosterSyncBusy}
                      onClick={() => void handleRosterSync()}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-400 disabled:opacity-50 sm:w-auto"
                    >
                      {rosterSyncBusy
                        ? t("guidedFlow.steps.roster.syncing")
                        : data.rosterDataStatus?.syncCapability === "native_reload"
                          ? t("guidedFlow.steps.roster.refreshNative")
                          : t("guidedFlow.steps.roster.syncAshed")}
                    </button>
                  ) : (
                    <Link
                      href="/members"
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-400 sm:w-auto"
                    >
                      {t("guidedFlow.steps.roster.goToMembers")} →
                    </Link>
                  )}
                </div>
              ) : null}
              {canSpinConductorWheel &&
              vsDataStatusForSelectedDay?.required &&
              vsDataStatusForSelectedDay.kind === "prior_day_vs" &&
              !vsDataStatusForSelectedDay.ready &&
              !locked ? (
                <div
                  className="flex flex-col gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/5 px-3 py-2.5"
                  data-testid="trains-upload-scores-banner"
                >
                  <p className="text-sm text-hq-fg">
                    {missingScoresBannerCta.kind === "finalize"
                      ? t("uploadScoresBanner.bodyPendingReview")
                      : missingScoresBannerCta.kind === "processing"
                        ? t("uploadScoresBanner.bodyProcessing")
                        : t("uploadScoresBanner.body")}
                  </p>
                  {selectedDayScoreStats ? (
                    <TrainDayScoreStatsSummary stats={selectedDayScoreStats} />
                  ) : null}
                  {inlineScoreUpload ?? (
                    <Link
                      href={missingScoresBannerCta.href}
                      data-testid={
                        missingScoresBannerCta.kind === "finalize"
                          ? "trains-upload-scores-banner-review"
                          : missingScoresBannerCta.kind === "processing"
                            ? "trains-upload-scores-banner-processing"
                            : "trains-upload-scores-banner-upload"
                      }
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-400 sm:w-auto"
                    >
                      {missingScoresBannerCta.kind === "finalize"
                        ? t("uploadScoresBanner.linkReview")
                        : missingScoresBannerCta.kind === "processing"
                          ? t("uploadScoresBanner.linkProcessing")
                          : t("uploadScoresBanner.link")}
                    </Link>
                  )}
                </div>
              ) : null}
              {(canRoll || canPickConductor || canManualPickVip) &&
              (selectedConductorSpinSource != null || selectedVipSpinSource != null) ? (
                <>
                  {selectedDayScoreStats ? (
                    <TrainDayScoreStatsSummary
                      stats={selectedDayScoreStats}
                      className="px-1"
                    />
                  ) : null}
                  <TrainSpinSourcePanel
                    conductorSource={selectedConductorSpinSource}
                    vipSource={selectedVipSpinSource}
                    pools={data.pools}
                    showConductorSpin={selectedConductorSpinSource != null}
                    showVipSpin={selectedVipSpinSource != null}
                    onViewPool={openPoolDetails}
                  />
                </>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <SpinWeekConductorFlow
                  weekStart={spinWeekContext.weekStart}
                  weekEnd={spinWeekContext.weekEnd}
                  today={data.today}
                  dayConfigs={spinWeekContext.dayConfigs}
                  weekRecords={spinWeekContext.weekRecords}
                  canManageTrains={data.canManageTrains}
                  canSpinViewedWeek={spinWeekContext.weekEnd >= data.today}
                  wheelSpeedMultiplier={spinWheelAnimMultiplier}
                  snapshotRef={snapshotRef}
                  applySnapshot={applySnapshot}
                  presentPoolRefreshedHints={presentPoolRefreshedHints}
                  onError={setError}
                  onWheelBlocked={(details) => {
                    setWheelBlocked(details);
                    setWheelBlockedRole("conductor");
                  }}
                  onRefresh={refresh}
                  vsDataStatus={data.vsDataStatus}
                  videoUploadHref={guidedVideoUploadHref}
                />
                {canRoll && canSpinConductorWheel ? (
                  <button
                    type="button"
                    disabled={trainQuickActionBusy}
                    onClick={requestConductorSpin}
                    className="rounded-lg bg-[#8957e5] px-4 py-2 text-sm font-medium text-white hover:bg-[#9d6ff0] disabled:opacity-50 w-full sm:w-auto"
                  >
                    {rollingRole === "conductor"
                      ? t("spinning")
                      : selectedConductorRule?.kind === "rank_pool" &&
                          selectedConductorRule.pool === "r4_plus" &&
                          nextInSequence
                        ? t("assignNextInSequence", {
                            name: nextInSequence.memberName,
                          })
                        : conductorRuleDrawsPairedVip({
                              conductorRule: selectedConductorRule,
                              vipRule: selectedVipRule,
                            })
                          ? t("spinConductorAndVip")
                          : hasValidConductor
                            ? t("wheel.spinAgain")
                            : t("spinWheel")}
                  </button>
                ) : null}
                {canRoll && conductorRuleIsAutomatic(selectedConductorRule) ? (
                  <button
                    type="button"
                    disabled={locked || trainQuickActionBusy}
                    onClick={() => void runRoll("conductor")}
                    className="rounded-lg bg-hq-success px-4 py-2 text-sm font-medium text-white hover:bg-hq-success-hover disabled:opacity-50 w-full sm:w-auto"
                  >
                    {rollingRole === "conductor" ? t("spinning") : t("pickTopScorer")}
                  </button>
                ) : null}
                {canPickConductor ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPickRole("conductor");
                      setPickOpen(true);
                    }}
                    className="rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface w-full sm:w-auto"
                  >
                    {t("pickConductorManually")}
                  </button>
                ) : null}
                {canStartConductorSwap(selectedRecord) ? (
                  <button
                    type="button"
                    onClick={() => setSwapOpen(true)}
                    className="rounded-lg border border-[#8957e5]/50 bg-[#8957e5]/10 px-4 py-2 text-sm font-medium text-[#d2a8ff] hover:bg-[#8957e5]/20 w-full sm:w-auto"
                  >
                    {t("swap.action")}
                  </button>
                ) : null}
                {canClearPending && rankPoolForSkip(selectedConductorRule) ? (
                  <button
                    type="button"
                    disabled={trainQuickActionBusy}
                    data-testid="trains-skip-pending-conductor"
                    onClick={() => {
                      const poolType = rankPoolForSkip(selectedConductorRule);
                      const name = selectedRecord?.conductorMemberName;
                      if (!poolType || !name) return;
                      setConductorLockBusy("clear");
                      void (async () => {
                        try {
                          const res = await fetch("/api/trains/pool/skip", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              poolType,
                              memberIds: [selectedRecord?.conductorMemberId],
                              date: selectedDate,
                              track: selectedTrack,
                            }),
                          });
                          if (!res.ok) {
                            setError(t("pool.actionFailed"));
                          } else {
                            await refreshRef.current();
                          }
                        } catch {
                          setError(t("pool.actionFailed"));
                        } finally {
                          setConductorLockBusy(null);
                        }
                      })();
                    }}
                    className="rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface disabled:opacity-50 w-full sm:w-auto"
                  >
                    {t("pool.skipTurn")}
                  </button>
                ) : null}
                {canClearPending && rankPoolForSkip(selectedConductorRule) ? (
                  <button
                    type="button"
                    disabled={trainQuickActionBusy}
                    data-testid="trains-skip-permanent-conductor"
                    onClick={() => {
                      const poolType = rankPoolForSkip(selectedConductorRule);
                      const name = selectedRecord?.conductorMemberName;
                      const memberId = selectedRecord?.conductorMemberId;
                      if (!poolType || !name || !memberId) return;
                      setConductorLockBusy("clear");
                      void (async () => {
                        try {
                          const res = await fetch("/api/trains/pool/skip-permanent", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              poolType,
                              members: [{ memberId, memberName: name }],
                              date: selectedDate,
                              track: selectedTrack,
                            }),
                          });
                          if (!res.ok) {
                            setError(t("pool.actionFailed"));
                          } else {
                            await refreshRef.current();
                          }
                        } catch {
                          setError(t("pool.actionFailed"));
                        } finally {
                          setConductorLockBusy(null);
                        }
                      })();
                    }}
                    className="rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface disabled:opacity-50 w-full sm:w-auto"
                  >
                    {t("pool.skipUntilReleased", {
                      name: selectedRecord?.conductorMemberName ?? "",
                    })}
                  </button>
                ) : null}
                {canClearPending ? (
                  <button
                    type="button"
                    disabled={trainQuickActionBusy}
                    data-testid="trains-clear-pending-conductor"
                    onClick={() => void clearPendingConductor()}
                    className="rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface disabled:opacity-50 w-full sm:w-auto"
                  >
                    {conductorLockBusy === "clear"
                      ? t("clearingPendingConductor")
                      : t("clearPendingConductor")}
                  </button>
                ) : null}
                {canRoll && canSpinVip(selectedVipRule, hasValidConductor) ? (
                  <button
                    type="button"
                    disabled={trainQuickActionBusy}
                    onClick={() => void runRoll("vip")}
                    className="rounded-lg bg-[#bf8700] px-4 py-2 text-sm font-medium text-white hover:bg-[#d29922] disabled:opacity-50 w-full sm:w-auto"
                  >
                    {rollingRole === "vip" ? t("spinning") : t("spinVipWheel")}
                  </button>
                ) : null}
                {canManualPickVip ? (
                  <button
                    type="button"
                    data-testid="trains-pick-vip-manually"
                    onClick={() => {
                      setPickRole("vip");
                      setPickOpen(true);
                    }}
                    className="rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface w-full sm:w-auto"
                  >
                    {t("pickVipManually")}
                  </button>
                ) : null}
                {!locked && pendingConfirmation && data.canManageTrains ? (
                  <div
                    className="flex w-full flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2"
                    data-testid="trains-conductor-pending-confirmation"
                  >
                    <p className="text-sm text-hq-fg">
                      {t("conductorConfirmation.pending", {
                        name:
                          selectedRecord?.conductorMemberName?.trim() || "—",
                        time: confirmationDeadlineLabel,
                      })}
                    </p>
                    <button
                      type="button"
                      disabled={trainQuickActionBusy}
                      onClick={() => void confirmConductorNomination()}
                      className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-400 disabled:opacity-50 w-full sm:w-auto"
                    >
                      {conductorLockBusy === "confirm"
                        ? t("conductorConfirmation.confirming")
                        : t("conductorConfirmation.confirmButton")}
                    </button>
                  </div>
                ) : null}
                {!locked && hasValidConductor && confirmationSatisfied ? (
                  announceOnLock ? (
                    trainReadyConfirm ? (
                      lockConfirmBanner
                    ) : (
                      <button
                        type="button"
                        onClick={() => setTrainReadyConfirm(true)}
                        className="rounded-lg bg-hq-success px-4 py-2 text-sm font-medium text-white hover:bg-hq-success-hover w-full sm:w-auto"
                      >
                        {t("trainIsReady.action")}
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      disabled={trainQuickActionBusy}
                      onClick={() => void lockConductor()}
                      className="rounded-lg bg-hq-success px-4 py-2 text-sm font-medium text-white hover:bg-hq-success-hover disabled:opacity-50 w-full sm:w-auto"
                    >
                      {conductorLockBusy === "lock"
                        ? t("locking")
                        : guidedHasVip
                          ? t("guidedFlow.steps.lock.lockWithVip")
                          : t("guidedFlow.steps.lock.lockCta")}
                    </button>
                  )
                ) : null}
                {unlockControls}
              </div>
            </div>
            )
          ) : null}

          {scoreLeaderboardKind ? (
            <ScoreLeaderboardPodium
              trainDate={selectedDate}
              kind={scoreLeaderboardKind}
            />
          ) : null}

          {conductorRuleUsesPriceIsFreightRoll(selectedConductorRule) ? (
            <PriceIsRightTicketsPanel
              trainDate={selectedDate}
              uploadHref={guidedVideoUploadHref}
            />
          ) : null}
        </section>
      ) : null}

      {data.canManageTrains || data.conductorHistory.length > 0 ? (
        <ConductorHistorySection
          initialRows={data.conductorHistory}
          roster={data.roster.map((member) => ({
            memberId: member.memberId,
            memberName: member.memberName,
            allianceRank: member.allianceRank,
          }))}
          mechanismLabels={historyMechanismLabels}
          canManageTrains={data.canManageTrains}
          onOpenFullHistory={() => {
            setHistoryDialogMemberId(null);
            setHistoryDialogMemberName(null);
            setConductorHistoryOpen(true);
          }}
          historyImportHref="/trains/history-import"
          historyImportLabel={
            data.conductorHistory.length === 0
              ? t("historyImport.emptyCta")
              : t("historyImport.openAction")
          }
        />
      ) : null}

      <ConductorPickModal
        error={error}
        open={pickOpen}
        members={pickRosterMembers}
        memberHints={pickMemberHints}
        hintsLoading={pickHintsLoading}
        hintsLoadingLabel={t("pickConductorLastConducted.loading")}
        title={
          pickRole === "vip"
            ? t("pickVipTitle", { date: selectedDate.slice(5) })
            : t("pickConductorTitle", { date: selectedDate.slice(5) })
        }
        searchPlaceholder={
          pickRole === "vip"
            ? t("pickVipSearch")
            : t("pickConductorSearch")
        }
        emptyLabel={
          pickRole === "vip" ? t("pickVipEmpty") : t("pickConductorEmpty")
        }
        cancelLabel={
          pickRole === "vip" ? t("pickVipCancel") : t("pickConductorCancel")
        }
        confirmLabel={
          pickRole === "vip" ? t("pickVipConfirm") : t("pickConductorConfirm")
        }
        sameGenerationMemberIds={
          pickRole === "conductor" ? pickPoolPickedMemberIds : undefined
        }
        sameGenerationWarningLabel={t("pickConductorSameGenerationWarning")}
        eligibilityOverrideMemberIds={
          pickRole === "conductor" ? pickEligibilityOverrideMemberIds : undefined
        }
        eligibilityOverrideWarningLabel={t(
          "pickConductorEligibilityOverrideWarning",
        )}
        forceEligibilityMemberId={
          pickRole === "conductor" ? pickEligibilityOverrideMemberId : null
        }
        showGuardianToggle={pickRole === "vip"}
        guardianIsVipLabel={
          pickRole === "vip" ? t("guardianIsVip") : undefined
        }
        onClose={closePickModal}
        onPick={(member, guardianIsVip, options) =>
          void (pickRole === "vip"
            ? pickVip(member, guardianIsVip)
            : pickConductor(member, options))
        }
      />

      <ConductorWheelModal
        open={wheelOpen}
        candidates={wheelCandidates}
        winner={wheelWinner}
        stats={wheelStats ?? null}
        qualification={wheelQualification}
        dayLabel={wheelDayLabel}
        rule={wheelRule}
        roleLabel={wheelRoleLabel}
        numberedSpinPoolSize={wheelNumberedPoolSize}
        report={wheelReport}
        speedMultiplier={wheelAnimMultiplier}
        onClose={handleWheelClose}
        onSpinAgain={handleWheelSpinAgain}
        onOverride={(reason) => void handleWheelOverride(reason)}
      />

      <SpinWeekConductorFlow
        ref={monthSpinFlowRef}
        showTrigger={false}
        weekStart={viewedMonth.monthStart}
        weekEnd={viewedMonth.monthEnd}
        today={data.today}
        dayConfigs={viewedMonth.dayConfigs}
        weekRecords={viewedMonth.monthRecords}
        canManageTrains={data.canManageTrains}
        canSpinViewedWeek={true}
        wheelSpeedMultiplier={spinWheelAnimMultiplier}
        snapshotRef={snapshotRef}
        applySnapshot={applySnapshot}
        presentPoolRefreshedHints={presentPoolRefreshedHints}
        onError={setError}
        onWheelBlocked={(details) => {
          setWheelBlocked(details);
          setWheelBlockedRole("conductor");
        }}
        onRefresh={refresh}
        vsDataStatus={data.vsDataStatus}
        videoUploadHref={guidedVideoUploadHref}
      />

      <ConductorHistoryDialog
        key={`${historyDialogMemberId ?? "all"}:${conductorHistoryOpen}`}
        open={conductorHistoryOpen}
        onOpenChange={setConductorHistoryOpen}
        mechanismLabels={historyMechanismLabels}
        roster={data.roster.map((member) => ({
          memberId: member.memberId,
          name: member.memberName,
          allianceRank: member.allianceRank ?? null,
        }))}
        initialMemberId={historyDialogMemberId}
        initialMemberName={historyDialogMemberName}
      />

      <ConductorWheelSharePreviewDialog
        open={shareExportPreview != null}
        preview={shareExportPreview}
        onClose={closeShareExportPreview}
        zIndexClassName="z-[200]"
      />

      <Dialog
        open={recognitionPickPrompt != null}
        onOpenChange={(open) => {
          if (!open) {
            setRecognitionPickPrompt(null);
            setRecognitionNoteDraft("");
          }
        }}
        title={t("recognition.noteLabel")}
      >
        {recognitionPickPrompt ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const pending = recognitionPickPrompt;
              setRecognitionPickPrompt(null);
              void pickConductor(pending.member, {
                ...pending.options,
                recognitionNote: recognitionNoteDraft,
                recognitionPromptDone: true,
              });
              setRecognitionNoteDraft("");
            }}
          >
            <p className="text-sm text-hq-fg-muted">
              {t("recognition.noteHint")}
            </p>
            <label className="block text-sm text-hq-fg">
              <span className="sr-only">{t("recognition.noteLabel")}</span>
              <textarea
                value={recognitionNoteDraft}
                onChange={(e) => setRecognitionNoteDraft(e.target.value)}
                rows={3}
                maxLength={500}
                className="mt-1 w-full rounded-lg border border-hq-border bg-hq-bg px-3 py-2 text-sm text-hq-fg"
                data-testid="trains-recognition-note"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-md border border-hq-border px-3 py-1.5 text-sm text-hq-fg"
                onClick={() => {
                  setRecognitionPickPrompt(null);
                  setRecognitionNoteDraft("");
                }}
              >
                {t("pickConductorCancel")}
              </button>
              <button
                type="submit"
                className="rounded-md bg-hq-accent px-3 py-1.5 text-sm font-medium text-hq-accent-fg"
                data-testid="trains-recognition-note-confirm"
              >
                {t("pickConductorConfirm")}
              </button>
            </div>
          </form>
        ) : null}
      </Dialog>

      <Dialog
        open={conductorDisqualified != null}
        onOpenChange={(open) => {
          if (!open) {
            setConductorDisqualified(null);
            pendingWheelRollRef.current = null;
          }
        }}
        title={t("wheel.disqualifiedTitle")}
      >
        {conductorDisqualified?.qualification ? (
          <div className="flex flex-col gap-4">
            <div className="space-y-2 text-sm text-hq-fg">
              <p>
                <span className="font-medium text-hq-danger">
                  {conductorDisqualified.memberName}
                </span>{" "}
                {t("wheel.disqualifiedBody")}
              </p>
              {conductorDisqualified.qualification.vs.minimum > 0 ? (
                <p className="text-xs text-hq-fg-muted">
                  {t("wheel.vsShortfall", {
                    score: formatTrainPointCount(
                      conductorDisqualified.qualification.vs.score,
                      locale,
                    ),
                    required: formatTrainPointCount(
                      conductorDisqualified.qualification.vs.effectiveMinimum,
                      locale,
                    ),
                    shortfall: formatTrainPointCount(
                      conductorDisqualified.qualification.vs.shortfall,
                      locale,
                    ),
                  })}
                </p>
              ) : null}
              {conductorDisqualified.qualification.donation.minimum > 0 ? (
                <p className="text-xs text-hq-fg-muted">
                  {t("wheel.donationShortfall", {
                    score: formatTrainPointCount(
                      conductorDisqualified.qualification.donation.score,
                      locale,
                    ),
                    required: formatTrainPointCount(
                      conductorDisqualified.qualification.donation
                        .effectiveMinimum,
                      locale,
                    ),
                    shortfall: formatTrainPointCount(
                      conductorDisqualified.qualification.donation.shortfall,
                      locale,
                    ),
                  })}
                </p>
              ) : null}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  setConductorDisqualified(null);
                  pendingWheelRollRef.current = null;
                }}
                className="rounded-lg border border-hq-border px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-canvas"
              >
                {t("autoDq.close")}
              </button>
              {canPickConductor ? (
                <button
                  type="button"
                  onClick={() => {
                    setConductorDisqualified(null);
                    pendingWheelRollRef.current = null;
                    setPickRole("conductor");
                    setPickOpen(true);
                  }}
                  className="rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface"
                >
                  {t("autoDq.pickManually")}
                </button>
              ) : null}
              <button
                type="button"
                disabled={trainQuickActionBusy}
                onClick={() => {
                  setConductorDisqualified(null);
                  pendingWheelRollRef.current = null;
                  void runRollRef.current("conductor");
                }}
                className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-sm font-medium text-cyan-100 hover:bg-cyan-500/20 disabled:opacity-50"
              >
                {t("autoDq.spinAgain")}
              </button>
              <button
                type="button"
                disabled={trainQuickActionBusy}
                onClick={() => void handleWheelOverride("")}
                className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-400 disabled:opacity-50"
              >
                {t("autoDq.override")}
              </button>
            </div>
          </div>
        ) : null}
      </Dialog>

      <EconomyWeekScoresOptionalDialog
        open={economyScoresConfirmOpen}
        uploadHref={guidedVideoUploadHref}
        onCancel={() => setEconomyScoresConfirmOpen(false)}
        onContinue={() => {
          setEconomyScoresConfirmOpen(false);
          void runRollRef.current("conductor");
        }}
      />

      <ScoresReadySpinDialog
        open={scoresReadyOpen}
        onDismiss={dismissScoresReadyPrompt}
        onSpin={spinFromScoresReadyPrompt}
      />

      <Dialog
        open={pollFallbackConfirm != null}
        onOpenChange={(next) => {
          if (!next) setPollFallbackConfirm(null);
        }}
        title={tEventEvidence("title")}
      >
        {pollFallbackConfirm ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm leading-relaxed text-hq-fg">
              {tEventEvidence("confirmPollFallback", {
                count: pollFallbackConfirm.count,
              })}
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setPollFallbackConfirm(null)}
                className="rounded-lg border border-hq-border px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-canvas"
              >
                {t("templatePicker.cancel")}
              </button>
              <button
                type="button"
                data-testid="trains-event-fallback-confirm"
                onClick={() => {
                  const role = pollFallbackConfirm.role;
                  setPollFallbackConfirm(null);
                  void runRollRef.current(role, {
                    acknowledgePollFallback: true,
                  });
                }}
                className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-400"
              >
                {t("templatePicker.apply")}
              </button>
            </div>
          </div>
        ) : null}
      </Dialog>

      <WheelBlockedDialog
        open={wheelBlocked != null}
        details={wheelBlocked}
        uploadHref={missingScoresSpinCta.href}
        uploadLabelKey={wheelBlockedUploadLabelKey}
        rule={
          wheelBlockedRole === "vip" ? selectedVipRule : selectedConductorRule
        }
        eventHref={eventRuleOccurrenceHref}
        onConfigureEvent={() =>
          openEventRuleConfig(
            dayMechanismPickerTargetDate(selectedDate),
            wheelBlockedRole === "vip" ? "vip" : "conductor",
          )
        }
        fallbackPoolType={
          wheelBlockedRole === "vip" &&
          isPoolSpinSource(selectedVipSpinSource)
            ? selectedVipSpinSource.poolType
            : isPoolSpinSource(selectedConductorSpinSource)
              ? selectedConductorSpinSource.poolType
              : isPoolSpinSource(selectedVipSpinSource)
                ? selectedVipSpinSource.poolType
                : null
        }
        busy={reseedingPool != null || rosterSyncBusy}
        rosterSyncBusy={rosterSyncBusy}
        rosterSyncNotice={rosterSyncNotice}
        rosterSyncNoticeTone={rosterSyncNoticeTone}
        canPickManually={
          wheelBlockedRole === "vip" ? canManualPickVip : canPickConductor
        }
        onClose={() => {
          if (reseedingPool == null && !rosterSyncBusy) {
            setWheelBlocked(null);
            setRosterSyncNotice(null);
          }
        }}
        onReseedAndRespin={(poolType) => {
          if (wheelBlocked?.spinBlockReason === "spin_again_last_remaining") {
            void runRollRef.current("conductor", {
              confirmSkipLastAndReseed: true,
            });
            return;
          }
          void reseedPool(poolType, { respin: wheelBlockedRole });
        }}
        onPickManually={() => {
          setPickRole(wheelBlockedRole);
          setPickOpen(true);
        }}
        onRetrySpin={() => void runRollRef.current(wheelBlockedRole)}
        onSpinNumbered={() =>
          void runRollRef.current(wheelBlockedRole, { numberedFallback: true })
        }
        canSyncRoster={showWheelRosterSync}
        onSyncRoster={() => void handleRosterSync()}
        onSwitchToSaveDay={() => {
          void paintDates([selectedDate], {
            conductorRule: {
              kind: "rank_pool",
              pool: "r3",
              draw: "wheel",
            },
          });
        }}
      />

      <EconomicVictoryMissingOpponentDialog
        open={evMissingOpponentOpen}
        busy={rollingRole != null}
        uploadHref={missingScoresSpinCta.href}
        onClose={() => setEvMissingOpponentOpen(false)}
        onContinueAnyway={() => {
          setEvMissingOpponentOpen(false);
          void runRollRef.current(evMissingOpponentRole, {
            acknowledgeMissingOpponent: true,
          });
        }}
        onSaveTotals={async ({ ourScore, opponentScore }) => {
          const res = await coverageFetch(
            "/api/trains/economic-victory/day-totals",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                trainDate: selectedDate,
                ourScore,
                opponentScore,
              }),
            },
          );
          if (!res.ok) return false;
          setEvMissingOpponentOpen(false);
          void runRollRef.current(evMissingOpponentRole, {
            acknowledgeMissingOpponent: true,
          });
          return true;
        }}
      />

      <TrainEligibilityDialog
        open={poolDetailsOpen}
        options={selectedPoolDetailOptions}
        initialPoolType={poolDetailsInitialType}
        trainDate={selectedDate}
        scoreLeaderboardKind={scoreLeaderboardKind}
        canResetPool={canResetConductorPool}
        resetBusy={reseedingPool != null}
        canRestorePreviousGeneration={data.canManageTrains}
        restoreBusy={reseedingPool != null}
        canPickConductor={canPickConductor}
        pickBusy={trainQuickActionBusy}
        onPickConductor={(member) => {
          setPoolDetailsOpen(false);
          setPoolDetailsInitialType(null);
          void pickConductor(member);
        }}
        onRestorePreviousGeneration={(poolType) =>
          restorePreviousPoolGeneration(poolType)
        }
        onResetPool={() => {
          if (conductorReseedPoolType) {
            void reseedPool(conductorReseedPoolType);
          }
        }}
        onOpenReseedHint={() => setReseedHintOpen(true)}
        onClose={() => {
          setPoolDetailsOpen(false);
          setPoolDetailsInitialType(null);
        }}
      />

      <DayMechanismPickerDialog
        key={
          dayMechanismPickerOpen
            ? `day-mechanism-picker:open:${conductorRuleIdentity(
                pendingMenuConductorRule !== undefined
                  ? pendingMenuConductorRule
                  : selectedConductorRule,
              )}:${dayMechanismPickerTargetDate(dayMechanismPickerDate ?? selectedDate)}:${dayMechanismPickerEventRole ?? "none"}`
            : "day-mechanism-picker:closed"
        }
        open={dayMechanismPickerOpen}
        currentRule={
          pendingMenuConductorRule !== undefined
            ? pendingMenuConductorRule
            : selectedConductorRule
        }
        currentVipRule={selectedVipRule}
        leadDays={data.trainConductorLeadTimeDays}
        date={dayMechanismPickerTargetDate(
          dayMechanismPickerDate ?? selectedDate,
        )}
        initialEventRole={dayMechanismPickerEventRole}
        initialTarget={
          dayMechanismPaintBoth ||
          pendingMenuConductorRule !== undefined ||
          dayMechanismPickerEventRole === "vip"
            ? "both"
            : "conductor"
        }
        vrReporterCount={data.vrReporterCount}
        disabled={!data.canManageTrains}
        weightingEnabled={data.priceIsRightWeightingEnabled}
        onWeightingEnabledChange={handleWeightingEnabledChange}
        onClose={() => {
          setDayMechanismPickerOpen(false);
          setDayMechanismPickerEventRole(null);
          setDayMechanismPickerDate(null);
          setPendingMenuConductorRule(undefined);
          setDayMechanismPaintBoth(false);
        }}
        initialEventId={initialEventId}
        onSelect={(patch) => {
          setDayMechanismPickerOpen(false);
          setDayMechanismPickerEventRole(null);
          const target = dayMechanismPickerTargetDate(
            dayMechanismPickerDate ?? selectedDate,
          );
          setDayMechanismPickerDate(null);
          const seeded =
            pendingMenuConductorRule !== undefined &&
            patch.conductorRule === undefined
              ? { ...patch, conductorRule: pendingMenuConductorRule }
              : patch;
          setPendingMenuConductorRule(undefined);
          setDayMechanismPaintBoth(false);
          void paintDates([target], seeded);
        }}
      />

      <WeekTemplatePickerDialog
        key={
          templatePickerOpen
            ? `template-picker:open:${activeWeekTemplateId ?? "none"}`
            : "template-picker:closed"
        }
        open={templatePickerOpen}
        templates={selectableTemplates}
        currentTemplateId={activeWeekTemplateId}
        ruleTextLabels={ruleTextLabels}
        templateName={(template) => templateDisplayName(template) ?? template.name}
        disabled={!data.canManageTrains}
        weightingEnabled={data.priceIsRightWeightingEnabled}
        onWeightingEnabledChange={handleWeightingEnabledChange}
        onClose={() => setTemplatePickerOpen(false)}
        onSelect={(templateId) => {
          setTemplatePickerOpen(false);
          handleTemplateClick(templateId);
        }}
      />

      <WeekTemplateChangeDialog
        key={
          pendingTemplateChange
            ? `template-change:${pendingTemplateChange.weekStart}:${pendingTemplateChange.templateId}`
            : "template-change:closed"
        }
        open={pendingTemplateChange != null}
        templateLabel={
          pendingTemplateChange
            ? (templateDisplayName(
                templatesById.get(pendingTemplateChange.templateId),
              ) ?? null)
            : null
        }
        weekStart={pendingTemplateChange?.weekStart ?? null}
        weekEnd={pendingTemplateChange?.weekEnd ?? null}
        today={data.today}
        lockedThroughDate={pendingTemplateChange?.lockedThroughDate ?? null}
        trainWeekConfig={trainWeekConfig}
        onConfirm={confirmPendingTemplateChange}
        onClose={() => setPendingTemplateChange(null)}
      />

      {pendingPastPaint ? (
        <PastTemplatePaintConfirmDialog
          open
          dates={pendingPastPaint.dates.filter(
            (date) => !canOfficerChangeTemplateForDate(date, data.today),
          )}
          ruleLabel={ruleLabelForRule(
            pendingPastPaint.rules.conductorRule ?? null,
          )}
          busy={pastPaintBusy}
          onCancel={() => {
            if (!pastPaintBusy) setPendingPastPaint(null);
          }}
          onConfirm={() => {
            if (pastPaintBusy || !pendingPastPaint) return;
            setPastPaintBusy(true);
            void queueOrExecutePaint(
              pendingPastPaint.dates,
              pendingPastPaint.rules,
              pendingPastPaint.options,
            )
              .then((ok) => {
                if (ok) setPendingPastPaint(null);
              })
              .finally(() => setPastPaintBusy(false));
          }}
        />
      ) : null}

      {pendingPaintRuleGate ? (
        <PaintRuleConductorGateDialog
          open
          kind={pendingPaintRuleGate.kind}
          blockers={pendingPaintRuleGate.blockers}
          ruleLabel={ruleLabelForRule(
            pendingPaintRuleGate.rules.conductorRule ?? null,
          )}
          busy={paintRuleGateBusy}
          onCancel={() => {
            if (!paintRuleGateBusy) setPendingPaintRuleGate(null);
          }}
          onConfirmClear={() => {
            if (paintRuleGateBusy || !pendingPaintRuleGate) return;
            setPaintRuleGateBusy(true);
            const lockedDates = pendingPaintRuleGate.blockers
              .filter((row) => row.locked)
              .map((row) => row.date);
            void (async () => {
              try {
                for (const date of lockedDates) {
                  await unlockConductor(date);
                }
                const ok = await executePaintDates(
                  pendingPaintRuleGate.dates,
                  pendingPaintRuleGate.rules,
                  pendingPaintRuleGate.options,
                );
                if (ok) setPendingPaintRuleGate(null);
              } finally {
                setPaintRuleGateBusy(false);
              }
            })();
          }}
          onRequestUnlock={() => {
            if (!pendingPaintRuleGate) return;
            const rule = ruleLabelForRule(
              pendingPaintRuleGate.rules.conductorRule ?? null,
            );
            const text = pendingPaintRuleGate.blockers
              .map((row) =>
                t("paintRuleGate.requestUnlockClipboard", {
                  name: row.conductorName,
                  date: row.date,
                  rule,
                }),
              )
              .join("\n");
            void navigator.clipboard.writeText(text).catch(() => undefined);
          }}
        />
      ) : null}

      <Dialog
        open={reseedHintOpen}
        onOpenChange={setReseedHintOpen}
        title={t("reseedPoolHint.title")}
      >
        <div className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold text-hq-fg">
              {t("reseedPoolHint.title")}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-hq-fg-muted">
              {t("reseedPoolHint.body")}
            </p>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setReseedHintOpen(false)}
              className="rounded-lg border border-hq-border px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-canvas"
            >
              {t("reseedPoolHint.close")}
            </button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={poolRefreshedHint != null}
        onOpenChange={(open) => {
          if (!open) dismissPoolRefreshedHint();
        }}
        title={t("poolRefreshedHint.title")}
      >
        {poolRefreshedHint ? (
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="text-lg font-semibold text-hq-fg">
                {t("poolRefreshedHint.title")}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-hq-fg-muted">
                {poolRefreshedHint.role === "vip"
                  ? t("poolRefreshedHint.vipBody", {
                      poolName: t(
                        `spinSource.poolTypes.${poolRefreshedHint.poolType}`,
                      ),
                    })
                  : t("poolRefreshedHint.conductorBody", {
                      poolName: t(
                        `spinSource.poolTypes.${poolRefreshedHint.poolType}`,
                      ),
                    })}
              </p>
              <p className="mt-2 text-sm text-hq-fg-muted">
                {t("poolRefreshedHint.generationLine", {
                  generation: poolRefreshedHint.generation,
                  count: poolRefreshedHint.memberCount,
                })}
              </p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={dismissPoolRefreshedHint}
                className="rounded-lg border border-hq-border px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-canvas"
              >
                {t("poolRefreshedHint.close")}
              </button>
            </div>
          </div>
        ) : null}
      </Dialog>

      {hasValidConductor && selectedRecord ? (
        <ConductorSwapDialog
          error={error}
          open={swapOpen}
          sourceDate={selectedDate}
          today={data.today}
          sourceRecord={selectedRecord}
          weekRecords={spinWeekContext.weekRecords}
          busy={swapBusy}
          onConfirm={(targetDate) => void confirmConductorSwap(targetDate)}
          onClose={() => setSwapOpen(false)}
        />
      ) : null}

      <ClearWeekScheduleDialog
        open={clearWeekOpen}
        weekStart={viewedWeek.weekStart}
        weekEnd={viewedWeek.weekEnd}
        busy={clearWeekBusy}
        onConfirm={() => void confirmClearWeekSchedule()}
        onCancel={() => {
          if (!clearWeekBusy) setClearWeekOpen(false);
        }}
      />

      <TrainsWalkthroughOverlay
        key={walkthroughKey}
        open={walkthroughOpen}
        dashboardReady={data.activeMemberCount > 0}
        today={data.today}
        onComplete={() => {
          setWalkthroughSandbox({ weekTemplate: null, dayOverrides: {} });
          setWalkthroughOpen(false);
        }}
      />
    </div>
    </TrainsWalkthroughProvider>
    </MonthPaintLeaveProvider>
  );
}
