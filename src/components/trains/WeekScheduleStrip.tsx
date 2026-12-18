"use client";

import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { TrainDayScoreStatsSummary } from "@/components/trains/TrainDayScoreStatsSummary";
import { TrainEligibilityOverrideMark } from "@/components/trains/TrainEligibilityOverrideMark";
import { TrackDepartTimeButton } from "@/components/trains/TrackDepartTimeButton";
import type { TrainDayScoreStats } from "@/lib/trains/day-score-stats.shared";
import type {
  WeekConductorRecordSummary,
  WeekScheduleDayConfig,
  WeekSchedulePagePayload,
} from "@/lib/trains/load-dashboard";
import { addCalendarDays, isCalendarDateOnOrAfter } from "@/lib/trains/game-time";
import {
  DEFAULT_TRAIN_TRACK,
  defaultTrackDepartMinutes,
  formatTrackDepartTime,
  type TrackDepartMinutes,
  type TrainTrack,
} from "@/lib/trains/track.shared";
import {
  DEFAULT_ALLIANCE_TRAIN_WEEK,
  getTrainWeekStart,
  weekDatesInTrainWeek,
  type AllianceTrainWeekConfig,
} from "@/lib/trains/train-week-calendar.shared";
import { buildProvisionalWeekPage } from "@/lib/client/week-schedule-provisional";
import { useCoverFlowCarousel } from "@/lib/client/use-cover-flow-carousel";
import { useLongPress } from "@/lib/client/use-long-press";
import {
  useWeekScheduleInfiniteDays,
  weekRangeForDate,
  type WeekCarouselDayEntry,
} from "@/lib/client/use-week-schedule-infinite-days";
import {
  conductorRuleLabelKey,
  vipRuleIdentity,
  vipRuleLabelKey,
  type ConductorRule,
  type VipRule,
} from "@/lib/trains/rules/catalog.shared";
import {
  RULE_CELL_STYLES,
  paletteIdForRule,
  scopeForRule,
  type DayRulePaletteId,
} from "@/lib/trains/rules/palette.shared";
import {
  isProvisionalDayConfig,
  provisionalDayConfigClass,
} from "@/lib/trains/week-schedule-day-configs.shared";
import {
  canSpinConductorForRule,
  canSpinVipForRule,
} from "@/lib/trains/conductor-mechanism.shared";
import { effectiveConductorRuleForTrainDate } from "@/lib/trains/vs-score-scope.shared";
import { coverFlowItemStyle } from "@/lib/client/cover-flow-carousel.shared";
import {
  DayTemplateContextMenu,
  type DayTemplateMenuAnchor,
} from "@/components/trains/DayTemplateContextMenu";

type Props = {
  today: string;
  initialWeekStart: string;
  initialWeekEnd: string;
  initialDayConfigs: WeekScheduleDayConfig[];
  initialWeekRecords: WeekConductorRecordSummary[];
  selectedDate: string;
  /** `trains.rules.*` labels keyed by rule label key. */
  ruleTextLabels: Record<string, string>;
  /** Palette-row labels for the day-rule menu. */
  ruleLabels?: Record<DayRulePaletteId, string>;
  /** Per-occurrence summary for `event_scores` cells (family/scope label). */
  eventRuleSummary?: (
    rule: ConductorRule | VipRule | null,
    sourceTemplateId?: string | null,
  ) => string | null;
  /** Officers/admins may open the day-template menu. */
  canPaintDays?: boolean;
  /** Per-date gate (today/future for officers; admins may paint past). */
  isDatePaintable?: (date: string) => boolean;
  onPaintDate?: (
    date: string,
    patch: { conductorRule: ConductorRule | null; vipRule: VipRule | null },
  ) => void;
  /** Event results menu entries open the shared event rule picker. */
  onConfigureEvent?: (
    date: string,
    options?: {
      role?: "conductor" | "vip";
      pendingConductorRule?: ConductorRule | null;
      paintBoth?: boolean;
    },
  ) => void;
  vrReporterCount?: number;
  navLabels: {
    previousWeek: string;
    nextWeek: string;
    previousDay?: string;
    nextDay?: string;
  };
  displayWeekStartDow?: number;
  trainWeekConfig?: AllianceTrainWeekConfig;
  externalWeek?: WeekSchedulePagePayload;
  selectedTrack?: TrainTrack;
  trackDepartMinutes?: TrackDepartMinutes;
  canEditTrackDepartTimes?: boolean;
  trackDepartTimesBusy?: boolean;
  onSaveTrackDepartTime?: (
    track: TrainTrack,
    nextMinutes: number,
  ) => Promise<boolean>;
  onSelectDate: (date: string, track?: TrainTrack) => void;
  onWeekChange?: (page: WeekSchedulePagePayload) => void;
  onWeekLoadError?: (message: string) => void;
  draftScheduleAriaLabel?: string;
};

const WEEK_CAROUSEL_VIEWPORT_HEIGHT_PX = 156;
const WEEK_CAROUSEL_PIXELS_PER_ITEM = 92;
const WEEK_CAROUSEL_VISIBLE_RANGE = 2;
const WEEK_CAROUSEL_TRANSLATE_X_PERCENT = 72;

function recordForDate(
  weekRecords: WeekConductorRecordSummary[],
  date: string,
): WeekConductorRecordSummary | undefined {
  return weekRecords.find((r) => r.date === date);
}

function weekPageFingerprint(page: WeekSchedulePagePayload): string {
  return JSON.stringify({
    templateId: page.templateId,
    dayConfigs: page.dayConfigs,
    weekRecords: page.weekRecords,
    tracks: page.tracks.map((row) => ({
      track: row.track,
      templateId: row.templateId,
      dayConfigs: row.dayConfigs,
      weekRecords: row.weekRecords,
    })),
  });
}

function formatWeekRange(weekStart: string, weekEnd: string): string {
  const fmt = (date: string) =>
    new Date(`${date}T12:00:00-02:00`).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      timeZone: "Etc/GMT+2",
    });
  return `${fmt(weekStart)} – ${fmt(weekEnd)}`;
}

function weekdayLabel(date: string): string {
  return new Date(`${date}T12:00:00-02:00`).toLocaleDateString(undefined, {
    weekday: "short",
    timeZone: "Etc/GMT+2",
  });
}

type DayCellOptions = {
  day: WeekScheduleDayConfig;
  weekRecords: WeekConductorRecordSummary[];
  today: string;
  weekStart: string;
  weekEnd: string;
  showDetail: boolean;
  ruleTextLabels: Record<string, string>;
  eventRuleSummary?: (
    rule: ConductorRule | VipRule | null,
    sourceTemplateId?: string | null,
  ) => string | null;
  scoreStats?: TrainDayScoreStats | null;
  className?: string;
  layout?: "grid" | "carousel";
  onSelect?: () => void;
  draftScheduleAriaLabel?: string;
  canPaint?: boolean;
  onOpenTemplateMenu?: (anchor: DayTemplateMenuAnchor) => void;
};

function WeekScheduleDayCell({
  day,
  weekRecords,
  today,
  weekStart,
  weekEnd,
  showDetail,
  ruleTextLabels,
  eventRuleSummary,
  scoreStats = null,
  className = "",
  layout = "grid",
  onSelect,
  draftScheduleAriaLabel,
  canPaint = false,
  onOpenTemplateMenu,
}: DayCellOptions) {
  const tTrains = useTranslations("trains");
  const isProvisional = isProvisionalDayConfig(day.id);
  const isToday = day.date === today;
  const selectable =
    isCalendarDateOnOrAfter(day.date, weekStart) &&
    isCalendarDateOnOrAfter(weekEnd, day.date);
  const displayRule = effectiveConductorRuleForTrainDate({
    trainRule: day.conductorRule,
  });
  const baseStyle = RULE_CELL_STYLES[paletteIdForRule(displayRule)];
  const style =
    layout === "carousel"
      ? `${baseStyle
          .replace(/\blight:bg-[\w-]+(?:\/[\d.]+)?\b/g, "")
          .replace(/\bbg-[\w-]+(?:\/[\d.]+)?\b/g, "")
          .replace(/\s+/g, " ")
          .trim()} bg-hq-surface`
      : baseStyle;
  const weekday = weekdayLabel(day.date);
  const vipLabel =
    day.vipRule?.kind !== "none"
      ? (day.vipRule?.kind === "event_scores" ||
        day.vipRule?.kind === "event_top_x"
          ? (eventRuleSummary?.(day.vipRule, day.sourceTemplateId) ?? null)
          : null) ??
        (ruleTextLabels[vipRuleLabelKey(day.vipRule ?? null)] ?? null)
      : null;
  const displayScope = scopeForRule(displayRule);
  const conductorLineLabel =
    displayRule?.kind === "event_scores" || displayRule?.kind === "event_top_x"
      ? (eventRuleSummary?.(displayRule, day.sourceTemplateId) ??
        ruleTextLabels[conductorRuleLabelKey(displayRule)] ??
        paletteIdForRule(displayRule))
      : `${
          ruleTextLabels[conductorRuleLabelKey(displayRule)] ??
          paletteIdForRule(displayRule)
        }${displayScope != null ? ` ${displayScope}` : ""}`;
  const record = recordForDate(weekRecords, day.date);
  const locked = Boolean(record?.lockedAt);
  const conductorName = record?.conductorMemberName;
  const vipName = record?.vipMemberName;

  const ringClass = showDetail
    ? "ring-2 ring-hq-accent ring-offset-1 ring-offset-hq-canvas"
    : isToday
      ? "ring-1 ring-hq-accent/50 ring-offset-1 ring-offset-hq-canvas"
      : "";

  const cellButtonRef = useRef<HTMLButtonElement>(null);

  const openMenuFromEvent = useCallback(
    (clientX: number, clientY: number) => {
      if (!canPaint || !onOpenTemplateMenu) return;
      onSelect?.();
      onOpenTemplateMenu({
        date: day.date,
        x: clientX,
        y: clientY,
        returnFocus: () => {
          cellButtonRef.current?.focus({ preventScroll: true });
        },
      });
    },
    [canPaint, day.date, onOpenTemplateMenu, onSelect],
  );

  const longPress = useLongPress({
    disabled: !canPaint || !onOpenTemplateMenu,
    onLongPress: (event) => {
      openMenuFromEvent(event.clientX, event.clientY);
    },
  });

  const mechanismSummary = showDetail
    ? `${conductorLineLabel}${vipLabel ? ` · ${vipLabel}` : ""}`
    : conductorLineLabel;

  const cellInner = (
    <>
      <div className="min-w-0">
        <div className="truncate text-[10px] font-medium uppercase tracking-wide opacity-80">
          {weekday}
        </div>
        <div className="flex items-center gap-1">
          <div className="text-xs font-semibold tabular-nums">
            {day.date.slice(5)}
          </div>
          {record?.eligibilityOverridden ? (
            <TrainEligibilityOverrideMark
              compact
              label={tTrains("calendarEligibilityOverrideMark")}
            />
          ) : null}
        </div>
      </div>
      <div className="min-w-0 space-y-0.5">
        <div
          className={`truncate uppercase leading-tight ${
            showDetail
              ? "text-[9px] font-medium opacity-75"
              : "text-[10px] font-bold"
          }`}
        >
          {mechanismSummary}
        </div>
        {conductorName ? (
          <div
            className={`truncate text-[11px] font-bold leading-tight ${
              locked ? "text-white light:text-hq-fg" : "text-hq-fg-muted"
            }`}
            title={conductorName}
            data-testid={`trains-week-day-conductor-${day.date}`}
          >
            {conductorName}
          </div>
        ) : (
          <div
            className="truncate text-[10px] italic leading-tight text-hq-fg-muted"
            data-testid={`trains-week-day-conductor-${day.date}`}
          >
            —
          </div>
        )}
        {vipName ? (
          <div
            className={`truncate text-[9px] font-medium leading-tight ${
              locked ? "opacity-95" : "text-hq-fg-subtle"
            }`}
            title={vipName}
          >
            {vipName}
          </div>
        ) : !showDetail && vipLabel ? (
          <div className="truncate text-[9px] font-medium uppercase leading-tight opacity-90">
            {vipLabel}
          </div>
        ) : null}
        {scoreStats ? (
          <TrainDayScoreStatsSummary stats={scoreStats} variant="compact" />
        ) : null}
      </div>
    </>
  );

  const baseClass = `flex flex-col justify-between rounded-lg border-2 text-left ${style} ${ringClass} ${provisionalDayConfigClass(isProvisional)} ${className} ${
    layout === "carousel"
      ? "min-h-[7.25rem] w-[min(10.75rem,calc(100vw-8.5rem))] p-2.5"
      : "min-h-[7.25rem] w-[min(17rem,calc(100vw-4.5rem))] p-2.5"
  }`;

  if (selectable && onSelect) {
    return (
      <button
        ref={cellButtonRef}
        type="button"
        onClick={() => {
          if (longPress.didFireLongPress()) {
            longPress.clearLongPressFlag();
            return;
          }
          onSelect();
        }}
        onContextMenu={(event) => {
          if (!canPaint || !onOpenTemplateMenu) return;
          event.preventDefault();
          openMenuFromEvent(event.clientX, event.clientY);
        }}
        onPointerDown={longPress.onPointerDown}
        onPointerMove={longPress.onPointerMove}
        onPointerUp={longPress.onPointerUp}
        onPointerCancel={longPress.onPointerCancel}
        aria-pressed={showDetail}
        aria-haspopup={canPaint ? "menu" : undefined}
        aria-label={
          [
            weekday,
            day.date.slice(5),
            conductorName ?? undefined,
            record?.eligibilityOverridden
              ? tTrains("calendarEligibilityOverrideMark")
              : undefined,
            isProvisional ? draftScheduleAriaLabel : undefined,
          ]
            .filter(Boolean)
            .join(", ")
        }
        data-testid={`trains-week-day-${day.date}`}
        className={`${baseClass} transition-opacity hover:opacity-95`}
      >
        {cellInner}
      </button>
    );
  }

  return (
    <div className={`${baseClass} opacity-90`} aria-hidden={!selectable}>
      {cellInner}
    </div>
  );
}

type CarouselProps = {
  seedPage: WeekSchedulePagePayload;
  liveWeek?: WeekSchedulePagePayload;
  today: string;
  selectedDate: string;
  ruleTextLabels: Record<string, string>;
  eventRuleSummary?: (
    rule: ConductorRule | VipRule | null,
    sourceTemplateId?: string | null,
  ) => string | null;
  canPaintDays?: boolean;
  isDatePaintable?: (date: string) => boolean;
  onOpenTemplateMenu?: (anchor: DayTemplateMenuAnchor) => void;
  navLabels: Props["navLabels"];
  trainWeekConfig?: AllianceTrainWeekConfig;
  onSelectDate: (date: string) => void;
  onWeekChange?: (page: WeekSchedulePagePayload) => void;
  onWeekLoadError?: (message: string) => void;
  onCarouselWeekLabelChange: (weekStart: string, weekEnd: string) => void;
  draftScheduleAriaLabel?: string;
};

function WeekScheduleInfiniteDayCarousel({
  seedPage,
  liveWeek,
  today,
  selectedDate,
  ruleTextLabels,
  eventRuleSummary,
  canPaintDays = false,
  isDatePaintable,
  onOpenTemplateMenu,
  navLabels,
  trainWeekConfig = DEFAULT_ALLIANCE_TRAIN_WEEK,
  onSelectDate,
  onWeekChange,
  onWeekLoadError,
  onCarouselWeekLabelChange,
  draftScheduleAriaLabel,
}: CarouselProps) {
  const lastWeekStartRef = useRef<string | null>(null);
  const syncingDateRef = useRef(false);
  const daysRef = useRef<WeekCarouselDayEntry[]>([]);
  const bufferSyncRef = useRef(0);

  const {
    days,
    bootstrapping,
    ensureBuffer,
    ensureDateInBuffer,
    getPageForWeek,
    findIndexForDate,
    resolveIndexForDate,
    rememberPage,
  } = useWeekScheduleInfiniteDays({
    seedPage,
    trainWeekConfig,
    onWeekLoadError,
  });

  useEffect(() => {
    if (liveWeek) {
      rememberPage(liveWeek);
    }
  }, [liveWeek, rememberPage]);

  const [carouselFallbackIndex, setCarouselFallbackIndex] = useState(0);

  useEffect(() => {
    daysRef.current = days;
  }, [days]);

  const dateIndex = findIndexForDate(selectedDate);
  const carouselSelectedIndex =
    dateIndex >= 0 ? dateIndex : carouselFallbackIndex;

  const notifyWeekForDate = useCallback(
    (date: string) => {
      const { weekStart, weekEnd } = weekRangeForDate(date, trainWeekConfig);
      onCarouselWeekLabelChange(weekStart, weekEnd);
      if (lastWeekStartRef.current === weekStart) return;
      lastWeekStartRef.current = weekStart;
      const page = getPageForWeek(weekStart);
      if (page) onWeekChange?.(page);
    },
    [getPageForWeek, onCarouselWeekLabelChange, onWeekChange, trainWeekConfig],
  );

  const handleIndexChange = useCallback(
    (index: number) => {
      if (syncingDateRef.current) return;
      const entry = daysRef.current[index];
      if (!entry) return;
      notifyWeekForDate(entry.day.date);
      onSelectDate(entry.day.date);
    },
    [notifyWeekForDate, onSelectDate],
  );

  const {
    position,
    interacting,
    isAnimating,
    viewportHandlers,
    setIndex,
    shiftPosition,
    stopMomentum,
    stopSnap,
  } = useCoverFlowCarousel({
    itemCount: days.length,
    selectedIndex: carouselSelectedIndex,
    pixelsPerItem: WEEK_CAROUSEL_PIXELS_PER_ITEM,
    onSelectedIndexChange: handleIndexChange,
  });

  const syncCarouselToSelectedDate = useCallback(async () => {
    if (bootstrapping) return;

    syncingDateRef.current = true;
    let index = resolveIndexForDate(selectedDate);
    if (index < 0) {
      index = await ensureDateInBuffer(selectedDate);
    }
    if (index >= 0) {
      index = await ensureBuffer(selectedDate, shiftPosition);
    }
    if (index >= 0) {
      setCarouselFallbackIndex(index);
      setIndex(index);
      notifyWeekForDate(selectedDate);
    }
    syncingDateRef.current = false;
  }, [
    bootstrapping,
    ensureBuffer,
    ensureDateInBuffer,
    notifyWeekForDate,
    resolveIndexForDate,
    selectedDate,
    setIndex,
    shiftPosition,
  ]);

  useEffect(() => {
    if (interacting || isAnimating) return;
    const syncId = ++bufferSyncRef.current;
    void (async () => {
      await syncCarouselToSelectedDate();
      if (syncId !== bufferSyncRef.current) return;
    })();
  }, [interacting, isAnimating, selectedDate, days.length, syncCarouselToSelectedDate]);

  const navigateByCalendarDay = useCallback(
    (delta: number) => {
      stopMomentum();
      stopSnap();
      const target = addCalendarDays(selectedDate, delta);
      onSelectDate(target);
    },
    [onSelectDate, selectedDate, stopMomentum, stopSnap],
  );

  const renderEntry = (entry: WeekCarouselDayEntry, index: number) => {
    const offset = index - position;
    if (Math.abs(offset) > WEEK_CAROUSEL_VISIBLE_RANGE) return null;

    const itemStyle = coverFlowItemStyle(
      offset,
      interacting,
      WEEK_CAROUSEL_VISIBLE_RANGE,
      WEEK_CAROUSEL_TRANSLATE_X_PERCENT,
    );
    const showDetail = entry.day.date === selectedDate;
    const selectable =
      isCalendarDateOnOrAfter(entry.day.date, entry.weekStart) &&
      isCalendarDateOnOrAfter(entry.weekEnd, entry.day.date);
    const record =
      liveWeek?.weekStart === entry.weekStart
        ? liveWeek.weekRecords.find((row) => row.date === entry.day.date)
        : entry.record;

    return (
      <div
        key={entry.day.date}
        className={`absolute left-1/2 top-1/2 ${
          // Keep the selected/center day hittable during snap so long-press
          // handlers stay mounted (toggling onSelect remounts button→div).
          selectable && (!isAnimating || showDetail)
            ? ""
            : "pointer-events-none"
        } ${interacting ? "" : "transition-transform duration-300"}`}
        style={{
          ...itemStyle,
          transformStyle: "preserve-3d",
        }}
      >
        <WeekScheduleDayCell
          day={entry.day}
          weekRecords={record ? [record] : []}
          today={today}
          weekStart={entry.weekStart}
          weekEnd={entry.weekEnd}
          showDetail={showDetail}
          ruleTextLabels={ruleTextLabels}
          eventRuleSummary={eventRuleSummary}
          scoreStats={entry.scoreStats}
          layout="carousel"
          draftScheduleAriaLabel={draftScheduleAriaLabel}
          onSelect={
            selectable
              ? () => {
                  if (isAnimating) return;
                  setIndex(index);
                }
              : undefined
          }
          canPaint={
            canPaintDays &&
            (isDatePaintable ? isDatePaintable(entry.day.date) : true)
          }
          onOpenTemplateMenu={onOpenTemplateMenu}
        />
      </div>
    );
  };

  return (
    <div
      className={`flex flex-col gap-2 ${bootstrapping ? "opacity-50" : ""}`}
      data-testid="trains-week-carousel"
      data-ready={bootstrapping ? "false" : "true"}
    >
      <div
        className="relative touch-none select-none overflow-hidden rounded-xl border border-hq-border bg-hq-canvas/40"
        style={{ height: `${WEEK_CAROUSEL_VIEWPORT_HEIGHT_PX}px` }}
      >
        <div
          className="relative mx-auto h-full w-full"
          style={{ perspective: "800px" }}
          {...viewportHandlers}
        >
          {days.map(renderEntry)}
        </div>
      </div>

      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => navigateByCalendarDay(-1)}
          aria-label={navLabels.previousDay ?? "Previous day"}
          className="rounded px-2 py-1 text-xs text-hq-fg-muted hover:text-hq-fg"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => navigateByCalendarDay(1)}
          aria-label={navLabels.nextDay ?? "Next day"}
          className="rounded px-2 py-1 text-xs text-hq-fg-muted hover:text-hq-fg"
        >
          <ChevronRight className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

export function WeekScheduleStrip({
  today,
  initialWeekStart,
  initialWeekEnd,
  initialDayConfigs,
  initialWeekRecords,
  selectedDate,
  selectedTrack = DEFAULT_TRAIN_TRACK,
  trackDepartMinutes = defaultTrackDepartMinutes(),
  canEditTrackDepartTimes = false,
  trackDepartTimesBusy = false,
  onSaveTrackDepartTime,
  ruleTextLabels,
  ruleLabels,
  eventRuleSummary,
  canPaintDays = false,
  isDatePaintable,
  onPaintDate,
  onConfigureEvent,
  vrReporterCount = 0,
  navLabels,
  trainWeekConfig = DEFAULT_ALLIANCE_TRAIN_WEEK,
  externalWeek,
  onSelectDate,
  onWeekChange,
  onWeekLoadError,
  draftScheduleAriaLabel,
}: Props) {
  const tc = useTranslations("common");
  const tTracks = useTranslations("trains.tracks");
  const [viewWeekStart, setViewWeekStart] = useState(initialWeekStart);
  const lastNotifiedWeekStartRef = useRef(initialWeekStart);
  const [page, setPage] = useState<WeekSchedulePagePayload>({
    weekStart: initialWeekStart,
    weekEnd: initialWeekEnd,
    templateId: externalWeek?.templateId ?? null,
    dayConfigs: initialDayConfigs,
    weekRecords: initialWeekRecords,
    dayScoreStats: externalWeek?.dayScoreStats ?? {},
    tracks: externalWeek?.tracks ?? [],
  });
  const [loading, setLoading] = useState(false);
  const selectedWeekRange = weekRangeForDate(selectedDate, trainWeekConfig);
  const [carouselWeekStart, setCarouselWeekStart] = useState(
    selectedWeekRange.weekStart,
  );
  const [carouselWeekEnd, setCarouselWeekEnd] = useState(selectedWeekRange.weekEnd);
  const [mobileSeedPage] = useState<WeekSchedulePagePayload>(() => ({
    weekStart: initialWeekStart,
    weekEnd: initialWeekEnd,
    templateId: externalWeek?.templateId ?? null,
    dayConfigs: initialDayConfigs,
    weekRecords: initialWeekRecords,
    dayScoreStats: externalWeek?.dayScoreStats ?? {},
    tracks: externalWeek?.tracks ?? [],
  }));
  const [templateMenuAnchor, setTemplateMenuAnchor] =
    useState<DayTemplateMenuAnchor | null>(null);

  const handleOpenTemplateMenu = useCallback((anchor: DayTemplateMenuAnchor) => {
    setTemplateMenuAnchor(anchor);
  }, []);

  const handleCloseTemplateMenu = useCallback(() => {
    setTemplateMenuAnchor(null);
  }, []);

  const handlePaintTemplate = useCallback(
    (selection: {
      conductorRule: ConductorRule | null;
      vipRule: VipRule | null;
    }) => {
      if (!templateMenuAnchor || !onPaintDate) return;
      onPaintDate(templateMenuAnchor.date, selection);
    },
    [onPaintDate, templateMenuAnchor],
  );

  const dateCanPaint = useCallback(
    (date: string) =>
      canPaintDays && (isDatePaintable ? isDatePaintable(date) : true),
    [canPaintDays, isDatePaintable],
  );

  const menuDayConfig =
    templateMenuAnchor == null
      ? null
      : (externalWeek?.dayConfigs.find((d) => d.date === templateMenuAnchor.date) ??
        page.dayConfigs.find((d) => d.date === templateMenuAnchor.date) ??
        null);

  const handleCarouselWeekLabelChange = useCallback(
    (weekStart: string, weekEnd: string) => {
      setCarouselWeekStart(weekStart);
      setCarouselWeekEnd(weekEnd);
    },
    [],
  );

  useEffect(() => {
    if (!externalWeek) return;
    const id = setTimeout(() => {
      lastNotifiedWeekStartRef.current = externalWeek.weekStart;
      if (externalWeek.weekStart !== viewWeekStart) {
        setViewWeekStart(externalWeek.weekStart);
        setPage(externalWeek);
        return;
      }
      setPage((prev) =>
        weekPageFingerprint(prev) === weekPageFingerprint(externalWeek)
          ? prev
          : externalWeek,
      );
    }, 0);
    return () => clearTimeout(id);
  }, [externalWeek, viewWeekStart]);
  const applyPage = useCallback(
    (next: WeekSchedulePagePayload) => {
      setViewWeekStart(next.weekStart);
      setPage(next);
      if (lastNotifiedWeekStartRef.current !== next.weekStart) {
        lastNotifiedWeekStartRef.current = next.weekStart;
        onWeekChange?.(next);
      }
    },
    [onWeekChange],
  );

  const loadWeek = useCallback(
    async (weekStart: string) => {
      if (weekStart === initialWeekStart) {
        applyPage(
          externalWeek?.weekStart === initialWeekStart
            ? externalWeek
            : {
                weekStart: initialWeekStart,
                weekEnd: initialWeekEnd,
                templateId: null,
                dayConfigs: initialDayConfigs,
                weekRecords: initialWeekRecords,
                dayScoreStats: externalWeek?.dayScoreStats ?? {},
                tracks: externalWeek?.tracks ?? [],
              },
        );
        return;
      }

      setLoading(true);
      try {
        const res = await fetch(
          `/api/trains/schedule/week?weekStart=${encodeURIComponent(weekStart)}&track=${selectedTrack}`,
        );
        const body = (await res.json()) as WeekSchedulePagePayload & {
          error?: string;
        };
        if (!res.ok) {
          onWeekLoadError?.(body.error ?? "Could not load week.");
          return;
        }
        applyPage(body);
      } catch {
        onWeekLoadError?.("Could not load week.");
      } finally {
        setLoading(false);
      }
    },
    [
      applyPage,
      externalWeek,
      initialWeekStart,
      initialWeekEnd,
      initialDayConfigs,
      initialWeekRecords,
      onWeekLoadError,
      selectedTrack,
    ],
  );

  const shiftWeek = (direction: -1 | 1) => {
    const nextStart = getTrainWeekStart(
      addCalendarDays(viewWeekStart, direction * 7),
      trainWeekConfig,
    );
    const weekDates = weekDatesInTrainWeek(viewWeekStart, trainWeekConfig);
    const dayIndex = weekDates.indexOf(selectedDate);
    const nextSelectedDate =
      dayIndex >= 0
        ? addCalendarDays(nextStart, dayIndex)
        : nextStart;
    onSelectDate(nextSelectedDate);
    void loadWeek(nextStart);
  };

  const resolvedPage =
    page.dayConfigs.length > 0
      ? page
      : buildProvisionalWeekPage(viewWeekStart);

  const displayPage =
    externalWeek &&
    externalWeek.weekStart === resolvedPage.weekStart &&
    externalWeek.dayConfigs.length > 0
      ? externalWeek
      : resolvedPage;
  const { weekStart, weekEnd, dayConfigs, weekRecords, dayScoreStats } =
    displayPage;

  // Always render each track from `tracks[]`. Do not overlay the selected
  // track with flat page fields — that raced with track switches and painted
  // track 1's tiles onto track 2 until reload.
  const trackRows =
    displayPage.tracks.length > 0
      ? displayPage.tracks
      : [
          {
            track: DEFAULT_TRAIN_TRACK,
            templateId: displayPage.templateId,
            dayConfigs,
            weekRecords,
            dayScoreStats,
          },
        ];
  const dayGrid = (
    <div className="hidden flex-col gap-2 week-schedule-grid:flex">
      {trackRows.map((row) => (
        <div key={row.track} className="flex flex-col gap-1">
          <p
            data-testid={`trains-week-track-${row.track}`}
            className={`text-xs font-medium ${
              row.track === selectedTrack ? "text-hq-fg" : "text-hq-fg-muted"
            }`}
          >
            {tTracks("weekRow", { n: row.track })}
            {" · "}
            {onSaveTrackDepartTime ? (
              <TrackDepartTimeButton
                track={row.track}
                minutes={trackDepartMinutes[row.track]}
                canEdit={canEditTrackDepartTimes}
                busy={trackDepartTimesBusy}
                onSave={onSaveTrackDepartTime}
              />
            ) : (
              formatTrackDepartTime(trackDepartMinutes[row.track])
            )}
          </p>
          <div className="grid grid-cols-7 gap-1.5">
            {row.dayConfigs.map((day) => {
              const isSelected =
                day.date === selectedDate && row.track === selectedTrack;
              const selectable =
                isCalendarDateOnOrAfter(day.date, weekStart) &&
                isCalendarDateOnOrAfter(weekEnd, day.date);
              return (
                <WeekScheduleDayCell
                  key={`${row.track}-${day.id}`}
                  day={day}
                  weekRecords={row.weekRecords}
                  today={today}
                  weekStart={weekStart}
                  weekEnd={weekEnd}
                  showDetail={isSelected}
                  ruleTextLabels={ruleTextLabels}
                  eventRuleSummary={eventRuleSummary}
                  scoreStats={row.dayScoreStats?.[day.date] ?? null}
                  className="aspect-square min-w-0 p-1.5 min-h-0 w-auto"
                  onSelect={
                    selectable
                      ? () => onSelectDate(day.date, row.track)
                      : undefined
                  }
                  draftScheduleAriaLabel={draftScheduleAriaLabel}
                  canPaint={dateCanPaint(day.date)}
                  onOpenTemplateMenu={handleOpenTemplateMenu}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-2">
      <p className="text-center text-xs font-medium tabular-nums text-hq-fg-muted week-schedule-grid:hidden">
        {formatWeekRange(carouselWeekStart, carouselWeekEnd)}
      </p>

      <div className="hidden items-center justify-between gap-2 week-schedule-grid:flex">
        <button
          type="button"
          onClick={() => shiftWeek(-1)}
          disabled={loading}
          aria-label={navLabels.previousWeek}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-hq-border text-hq-fg hover:bg-hq-canvas disabled:opacity-50"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </button>
        <span className="min-w-0 truncate text-center text-xs font-medium tabular-nums text-hq-fg-muted">
          {formatWeekRange(displayPage.weekStart, weekEnd)}
        </span>
        <button
          type="button"
          onClick={() => shiftWeek(1)}
          disabled={loading}
          aria-label={navLabels.nextWeek}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-hq-border text-hq-fg hover:bg-hq-canvas disabled:opacity-50"
        >
          <ChevronRight className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div className="relative">
        {loading ? (
          <div
            className="absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-hq-canvas/70"
            aria-busy="true"
            role="status"
            aria-label={tc("loading")}
          >
            <Loader2 className="h-5 w-5 animate-spin text-hq-accent" aria-hidden />
            <span className="sr-only">{tc("loading")}</span>
          </div>
        ) : null}

        <div className={loading ? "pointer-events-none" : undefined}>
          <div className="week-schedule-grid:hidden">
            <WeekScheduleInfiniteDayCarousel
              seedPage={mobileSeedPage}
              liveWeek={displayPage}
              today={today}
              selectedDate={selectedDate}
              ruleTextLabels={ruleTextLabels}
          eventRuleSummary={eventRuleSummary}
              canPaintDays={canPaintDays}
              isDatePaintable={isDatePaintable}
              onOpenTemplateMenu={handleOpenTemplateMenu}
              navLabels={navLabels}
              onSelectDate={onSelectDate}
              onWeekChange={onWeekChange}
              onWeekLoadError={onWeekLoadError}
              onCarouselWeekLabelChange={handleCarouselWeekLabelChange}
              trainWeekConfig={trainWeekConfig}
              draftScheduleAriaLabel={draftScheduleAriaLabel}
            />
          </div>

          {dayGrid}
        </div>
      </div>

      <DayTemplateContextMenu
        key={
          templateMenuAnchor == null
            ? "closed"
            : `${templateMenuAnchor.date}:${vipRuleIdentity(menuDayConfig?.vipRule ?? null)}`
        }
        open={templateMenuAnchor != null}
        anchor={templateMenuAnchor}
        currentRule={menuDayConfig?.conductorRule ?? null}
        currentVipRule={menuDayConfig?.vipRule ?? null}
        ruleLabels={ruleLabels ?? ({} as Record<DayRulePaletteId, string>)}
        vrReporterCount={vrReporterCount}
        onSelect={handlePaintTemplate}
        onConfigureEvent={onConfigureEvent}
        onClose={handleCloseTemplateMenu}
      />
    </div>
  );
}

export function canSpinConductor(
  rule: ConductorRule | null,
  locked: boolean,
): boolean {
  return canSpinConductorForRule(rule, locked);
}

export { canSpinVipForRule as canSpinVip };
