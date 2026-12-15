"use client";

import { ChevronLeft, ChevronRight, Check, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type {
  MonthSchedulePagePayload,
  WeekConductorRecordSummary,
  WeekScheduleDayConfig,
} from "@/lib/trains/load-dashboard";
import {
  addCalendarMonths,
  getMonthKey,
  monthEndFromKey,
  monthStartFromKey,
} from "@/lib/trains/game-time";
import { buildMonthGrid } from "@/lib/trains/trains-display-calendar.shared";
import type { TrainsDisplayWeekStartDow } from "@/lib/trains/trains-display-calendar.shared";
import { expandPaintRange } from "@/lib/trains/paint-range.shared";
import {
  conductorRuleIdentity,
  conductorRuleLabelKey,
  vipRuleLabelKey,
  type ConductorRule,
  type VipRule,
} from "@/lib/trains/rules/catalog.shared";
import {
  paletteIdForRule,
  ruleCellStyleClass,
  scopeForRule,
  type DayRulePaletteId,
} from "@/lib/trains/rules/palette.shared";
import {
  DEFAULT_TRAIN_TRACK,
  type TrainTrack,
} from "@/lib/trains/track.shared";
import {
  isProvisionalDayConfig,
  provisionalDayConfigClass,
} from "@/lib/trains/week-schedule-day-configs.shared";
import {
  TrainMonthToolbar,
  type MonthPaintBrush,
} from "@/components/trains/TrainMonthToolbar";
import { TrainEligibilityOverrideMark } from "@/components/trains/TrainEligibilityOverrideMark";

type Props = {
  today: string;
  initialMonthKey: string;
  initialDayConfigs: WeekScheduleDayConfig[];
  initialMonthRecords: WeekConductorRecordSummary[];
  selectedDate: string;
  displayWeekStartDow?: TrainsDisplayWeekStartDow;
  canPaint: boolean;
  /** `trains.rules.*` labels keyed by rule label key. */
  ruleTextLabels: Record<string, string>;
  /** Palette-row labels for the paint toolbar. */
  ruleLabels: Record<DayRulePaletteId, string>;
  /** Per-occurrence summary for `event_scores` cells (family/scope label). */
  eventRuleSummary?: (
    rule: ConductorRule | VipRule | null,
    sourceTemplateId?: string | null,
  ) => string | null;
  vrReporterCount?: number;
  navLabels: {
    previousMonth: string;
    nextMonth: string;
    paletteTitle: string;
    paletteHint: string;
    weekdayHeaders: string[];
    previewLegend?: string;
    draftScheduleAriaLabel?: string;
  };
  externalMonth?: MonthSchedulePagePayload;
  /** Selected train track — month fetches are single-track. */
  track?: TrainTrack;
  onSelectDate: (date: string) => void;
  onMonthChange?: (page: MonthSchedulePagePayload) => void;
  onMonthLoadError?: () => void;
  onPaintDates?: (
    dates: string[],
    rule: ConductorRule | null,
  ) => void | Promise<boolean | void>;
  monthToolbar?: {
    today: string;
    canUnlock: boolean;
    canShareImage: boolean;
    busy?: boolean;
    onSpinSelected: (dates: string[]) => void;
    onManualPick: (date: string) => void;
    onManualPickVip: (date: string) => void;
    onLockUnlock: (date: string, locked: boolean) => void;
    onClearPending: (date: string) => void;
    onShareImage: () => void;
    onViewHistory: (record: WeekConductorRecordSummary) => void;
    onViewPool: () => void;
    spinDisabledReason?: string | null;
    canSpinDates: (dates: string[]) => boolean;
    onConfigureEvent?: (date: string) => void;
  };
};

function recordForDate(
  records: WeekConductorRecordSummary[],
  date: string,
): WeekConductorRecordSummary | undefined {
  return records.find((r) => r.date === date);
}

function configForDate(
  dayConfigs: WeekScheduleDayConfig[],
  date: string,
): WeekScheduleDayConfig | undefined {
  return dayConfigs.find((d) => d.date === date);
}

function formatMonthLabel(monthKey: string): string {
  const anchor = new Date(`${monthKey}-15T12:00:00-02:00`);
  return anchor.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "Etc/GMT+2",
  });
}

export function TrainMonthCalendar({
  today,
  initialMonthKey,
  initialDayConfigs,
  initialMonthRecords,
  selectedDate,
  displayWeekStartDow,
  canPaint,
  ruleTextLabels,
  ruleLabels,
  eventRuleSummary,
  navLabels,
  externalMonth,
  track = DEFAULT_TRAIN_TRACK,
  onSelectDate,
  onMonthChange,
  onMonthLoadError,
  onPaintDates,
  monthToolbar,
  vrReporterCount = 0,
}: Props) {
  const tc = useTranslations("common");
  const tTrains = useTranslations("trains");
  const [viewMonthKey, setViewMonthKey] = useState(initialMonthKey);
  const [page, setPage] = useState<MonthSchedulePagePayload>({
    monthKey: initialMonthKey,
    monthStart: monthStartFromKey(initialMonthKey),
    monthEnd: monthEndFromKey(initialMonthKey),
    dayConfigs: initialDayConfigs,
    monthRecords: initialMonthRecords,
  });
  const [loading, setLoading] = useState(false);
  const [selectedRange, setSelectedRange] = useState<{
    anchor: string;
    focus: string;
  } | null>(null);
  const [brush, setBrush] = useState<MonthPaintBrush | null>(null);
  const [drafts, setDrafts] = useState<Map<string, ConductorRule | null>>(
    () => new Map(),
  );
  const [savingDrafts, setSavingDrafts] = useState(false);
  const brushRef = useRef<MonthPaintBrush | null>(null);
  const savingDraftsRef = useRef(false);
  const rangeAnchorRef = useRef<string | null>(null);
  const selectionDragActiveRef = useRef(false);
  const selectedRangeRef = useRef<{ anchor: string; focus: string } | null>(
    null,
  );
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    selectedRangeRef.current = selectedRange;
  }, [selectedRange]);

  useEffect(() => {
    if (!externalMonth) return;
    const selectedMonthKey = getMonthKey(selectedDate);
    if (externalMonth.monthKey !== selectedMonthKey) return;

    if (
      externalMonth.monthKey === viewMonthKey &&
      externalMonth.dayConfigs === page.dayConfigs &&
      externalMonth.monthRecords === page.monthRecords
    ) {
      return;
    }

    const id = setTimeout(() => {
      setViewMonthKey(externalMonth.monthKey);
      setPage(externalMonth);
    }, 0);
    return () => clearTimeout(id);
  }, [externalMonth, page.dayConfigs, page.monthRecords, selectedDate, viewMonthKey]);

  const selectionMode = Boolean(canPaint && onPaintDates && !savingDrafts);

  const applyPage = useCallback(
    (next: MonthSchedulePagePayload) => {
      setViewMonthKey(next.monthKey);
      setPage(next);
      onMonthChange?.(next);
    },
    [onMonthChange],
  );

  const loadMonth = useCallback(
    async (monthKey: string) => {
      setSelectedRange(null);
      selectedRangeRef.current = null;
      setDrafts(new Map());
      if (monthKey === initialMonthKey) {
        applyPage({
          monthKey: initialMonthKey,
          monthStart: monthStartFromKey(initialMonthKey),
          monthEnd: monthEndFromKey(initialMonthKey),
          dayConfigs: initialDayConfigs,
          monthRecords: initialMonthRecords,
        });
        return;
      }

      setLoading(true);
      try {
        const res = await fetch(
          `/api/trains/schedule/month?month=${encodeURIComponent(monthKey)}&track=${track}`,
        );
        const body = (await res.json()) as MonthSchedulePagePayload & {
          error?: string;
        };
        if (!res.ok) {
          onMonthLoadError?.();
          return;
        }
        applyPage(body);
      } catch {
        onMonthLoadError?.();
      } finally {
        setLoading(false);
      }
    },
    [
      applyPage,
      initialDayConfigs,
      initialMonthKey,
      initialMonthRecords,
      onMonthLoadError,
      track,
    ],
  );

  const resolvePaintDate = useCallback(
    (clientX: number, clientY: number): string | null => {
      const grid = gridRef.current;
      if (!grid) return null;

      const cells = grid.querySelectorAll<HTMLElement>(
        '[data-paint-date][data-in-month="true"]',
      );
      for (const cell of cells) {
        const rect = cell.getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          return cell.dataset.paintDate ?? null;
        }
      }
      return null;
    },
    [],
  );

  const resetSelectionDrag = useCallback(() => {
    selectionDragActiveRef.current = false;
  }, []);

  const updateSelectionFocus = useCallback((date: string) => {
    if (!selectedRangeRef.current || selectedRangeRef.current.focus === date) {
      return;
    }
    const next = { ...selectedRangeRef.current, focus: date };
    selectedRangeRef.current = next;
    setSelectedRange(next);
  }, []);

  const stampDraft = useCallback(
    (dates: string[], rule: ConductorRule | null) => {
      if (dates.length === 0 || savingDraftsRef.current) return;
      setDrafts((prev) => {
        const next = new Map(prev);
        for (const date of dates) next.set(date, rule);
        return next;
      });
    },
    [],
  );

  const commitSelectionRange = useCallback(
    (anchor: string, focus: string, shiftKey: boolean) => {
      const rangeAnchor = rangeAnchorRef.current ?? selectedDate;
      const next =
        shiftKey && anchor === focus
          ? { anchor: rangeAnchor, focus }
          : { anchor, focus };
      selectedRangeRef.current = next;
      setSelectedRange(next);
      rangeAnchorRef.current = focus;
      onSelectDate(focus);
      const armed = brushRef.current;
      if (armed) {
        stampDraft(expandPaintRange(next.anchor, next.focus), armed.rule);
      }
    },
    [onSelectDate, selectedDate, stampDraft],
  );

  const handleBrushChange = useCallback((next: MonthPaintBrush | null) => {
    // Arm or clear the brush only — paint happens on the next day/range
    // pointer interaction, not when the palette selection changes.
    brushRef.current = next;
    setBrush(next);
  }, []);

  const discardDrafts = useCallback(() => {
    if (savingDraftsRef.current) return;
    setDrafts(new Map());
  }, []);

  const saveDrafts = useCallback(async () => {
    if (drafts.size === 0 || !onPaintDates || savingDraftsRef.current) return;
    savingDraftsRef.current = true;
    setSavingDrafts(true);
    const snapshot = new Map(drafts);
    const groups = new Map<
      string,
      { rule: ConductorRule | null; dates: string[] }
    >();
    for (const [date, rule] of snapshot) {
      const key = conductorRuleIdentity(rule);
      const group = groups.get(key) ?? { rule, dates: [] };
      group.dates.push(date);
      groups.set(key, group);
    }
    const submitted = new Set<string>();
    try {
      for (const group of groups.values()) {
        const result = await onPaintDates(group.dates, group.rule);
        if (result === false) {
          // Confirmation / gate dialog is open — stop so later groups do not
          // overwrite pending dialog state. Leave unsubmitted drafts for retry.
          break;
        }
        for (const date of group.dates) submitted.add(date);
      }
      if (submitted.size > 0) {
        setDrafts((prev) => {
          const next = new Map(prev);
          for (const date of submitted) next.delete(date);
          return next;
        });
      }
    } finally {
      savingDraftsRef.current = false;
      setSavingDrafts(false);
    }
  }, [drafts, onPaintDates]);

  const handleSelectionPointerDown = useCallback(
    (date: string, event: ReactPointerEvent<HTMLButtonElement>) => {
      if (!selectionMode) return;

      event.preventDefault();

      selectionDragActiveRef.current = true;
      const next = { anchor: date, focus: date };
      selectedRangeRef.current = next;
      setSelectedRange(next);

      const pointerId = event.pointerId;
      let committed = false;

      const onMove = (e: PointerEvent) => {
        if (e.pointerId !== pointerId || !selectionDragActiveRef.current) {
          return;
        }
        const hit = resolvePaintDate(e.clientX, e.clientY);
        if (hit) updateSelectionFocus(hit);
      };

      const finish = (e: PointerEvent) => {
        if (e.pointerId !== pointerId || committed) return;
        committed = true;

        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", finish, true);
        window.removeEventListener("pointercancel", finish, true);

        if (!selectionDragActiveRef.current || !selectedRangeRef.current) {
          return;
        }

        const { anchor, focus } = selectedRangeRef.current;
        commitSelectionRange(anchor, focus, e.shiftKey);
        resetSelectionDrag();
      };

      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", finish, true);
      window.addEventListener("pointercancel", finish, true);
    },
    [
      selectionMode,
      resolvePaintDate,
      updateSelectionFocus,
      commitSelectionRange,
      resetSelectionDrag,
    ],
  );

  const handleDaySelect = useCallback(
    (date: string) => {
      rangeAnchorRef.current = date;
      onSelectDate(date);
    },
    [onSelectDate],
  );

  const displayPage =
    externalMonth?.monthKey === page.monthKey ? externalMonth : page;
  const { dayConfigs, monthRecords } = displayPage;
  const grid = buildMonthGrid(displayPage.monthKey, displayWeekStartDow);
  const selectionPreviewDates = useMemo(() => {
    if (!selectedRange) return null;
    return new Set(
      expandPaintRange(selectedRange.anchor, selectedRange.focus),
    );
  }, [selectedRange]);
  const hasProvisionalDays = useMemo(
    () => dayConfigs.some((day) => isProvisionalDayConfig(day.id)),
    [dayConfigs],
  );
  const draftAriaSuffix = navLabels.draftScheduleAriaLabel ?? "Draft schedule";
  const selectedDatesList = useMemo(
    () =>
      selectionPreviewDates
        ? [...selectionPreviewDates].sort()
        : selectedRange
          ? expandPaintRange(selectedRange.anchor, selectedRange.focus)
          : [selectedDate],
    [selectionPreviewDates, selectedDate, selectedRange],
  );
  const focusRecord = recordForDate(displayPage.monthRecords, selectedDate);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => void loadMonth(addCalendarMonths(viewMonthKey, -1))}
          disabled={loading}
          aria-label={navLabels.previousMonth}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-hq-border text-hq-fg hover:bg-hq-canvas disabled:opacity-50"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </button>
        <span className="min-w-0 truncate text-center text-sm font-medium tabular-nums text-hq-fg">
          {formatMonthLabel(displayPage.monthKey)}
        </span>
        <button
          type="button"
          onClick={() => void loadMonth(addCalendarMonths(viewMonthKey, 1))}
          disabled={loading}
          aria-label={navLabels.nextMonth}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-hq-border text-hq-fg hover:bg-hq-canvas disabled:opacity-50"
        >
          <ChevronRight className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {canPaint && monthToolbar ? (
        <TrainMonthToolbar
          selectedDates={selectedDatesList}
          focusDate={selectedDate}
          today={monthToolbar.today}
          hasConductor={Boolean(focusRecord?.conductorMemberId)}
          locked={Boolean(focusRecord?.lockedAt)}
          canUnlock={monthToolbar.canUnlock}
          canShareImage={monthToolbar.canShareImage}
          canSpinSelected={monthToolbar.canSpinDates(selectedDatesList)}
          spinDisabledReason={monthToolbar.spinDisabledReason}
          ruleLabels={ruleLabels}
          vrReporterCount={vrReporterCount}
          busy={Boolean(monthToolbar.busy) || savingDrafts}
          brush={brush}
          onBrushChange={handleBrushChange}
          draftCount={drafts.size}
          onSaveDraft={() => {
            void saveDrafts();
          }}
          onDiscardDraft={discardDrafts}
          onConfigureEvent={(date) => monthToolbar.onConfigureEvent?.(date)}
          onSpinSelected={() =>
            monthToolbar.onSpinSelected(selectedDatesList)
          }
          onManualPick={() => monthToolbar.onManualPick(selectedDate)}
          onManualPickVip={() => monthToolbar.onManualPickVip(selectedDate)}
          onLockUnlock={() =>
            monthToolbar.onLockUnlock(
              selectedDate,
              Boolean(focusRecord?.lockedAt),
            )
          }
          onClearPending={() => monthToolbar.onClearPending(selectedDate)}
          onShareImage={monthToolbar.onShareImage}
          onViewHistory={() => {
            if (focusRecord) monthToolbar.onViewHistory(focusRecord);
          }}
          onViewPool={monthToolbar.onViewPool}
        />
      ) : null}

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
        <div className="mb-1 grid grid-cols-7 gap-1">
          {navLabels.weekdayHeaders.map((label) => (
            <div
              key={label}
              className="text-center text-[10px] font-medium uppercase tracking-wide text-hq-fg-subtle"
            >
              {label}
            </div>
          ))}
        </div>

        <div
          ref={gridRef}
          className={`grid grid-cols-7 gap-1 ${selectionMode ? "touch-none select-none" : ""}`}
        >
          {grid.map(({ date, inMonth }) => {
            const day = configForDate(dayConfigs, date);
            const hasDraft = drafts.has(date);
            const conductorRule = hasDraft
              ? (drafts.get(date) ?? null)
              : (day?.conductorRule ?? null);
            const record = recordForDate(monthRecords, date);
            const isSelected = date === selectedDate;
            const isToday = date === today;
            const locked = Boolean(record?.lockedAt);
            const style = ruleCellStyleClass(conductorRule);
            const conductorName = record?.conductorMemberName;
            const vipName = record?.vipMemberName;
            const dayNumber = date.slice(8);
            const scope = scopeForRule(conductorRule);
            const mechLabel =
              hasDraft || day
                ? conductorRule?.kind === "event_scores" ||
                  conductorRule?.kind === "event_top_x"
                  ? (eventRuleSummary?.(
                      conductorRule,
                      day?.sourceTemplateId,
                    ) ??
                    ruleTextLabels[conductorRuleLabelKey(conductorRule)] ??
                    paletteIdForRule(conductorRule))
                  : `${
                      ruleTextLabels[conductorRuleLabelKey(conductorRule)] ??
                      paletteIdForRule(conductorRule)
                    }${scope != null ? ` ${scope}` : ""}`
                : null;
            const vipLabel =
              day && day.vipRule?.kind !== "none"
                ? ((day.vipRule?.kind === "event_scores" ||
                  day.vipRule?.kind === "event_top_x"
                    ? (eventRuleSummary?.(day.vipRule, day.sourceTemplateId) ?? null)
                    : null) ??
                  (ruleTextLabels[vipRuleLabelKey(day.vipRule ?? null)] ?? null))
                : null;

            const inSelectionPreview = Boolean(selectionPreviewDates?.has(date));
            const isSelectionActive = inSelectionPreview || isSelected;
            const selectionClass = inSelectionPreview
              ? "!bg-[#d29922]/30 border-[#d29922]"
              : isSelected
                ? "!bg-hq-accent/35 border-hq-accent"
                : "";
            const todayRingClass = isToday
              ? "ring-1 ring-hq-accent/60 ring-offset-1 ring-offset-hq-canvas"
              : "";

            const isProvisional =
              hasDraft || (day ? isProvisionalDayConfig(day.id) : false);
            const cellClass = `relative flex min-h-[4.75rem] min-w-0 flex-col rounded-lg border-2 p-1 text-left ${style} ${selectionClass} ${todayRingClass} ${provisionalDayConfigClass(isProvisional)} ${
              inMonth ? "opacity-100" : "pointer-events-none opacity-25"
            }`;

            const inner = (
              <>
                {isSelectionActive ? (
                  <span
                    className="absolute right-0.5 top-0.5 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-hq-accent text-white shadow-sm"
                    aria-hidden
                  >
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                ) : null}
                <div className="flex items-start justify-between gap-0.5">
                  <span className="flex items-center gap-0.5">
                    <span className="text-xs font-semibold tabular-nums">
                      {dayNumber}
                    </span>
                    {record?.eligibilityOverridden ? (
                      <TrainEligibilityOverrideMark
                        compact
                        label={tTrains("calendarEligibilityOverrideMark")}
                      />
                    ) : null}
                  </span>
                  {day?.isOverride ? (
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#f0883e]"
                      title="Override"
                    />
                  ) : null}
                </div>
                {inMonth && mechLabel ? (
                  <div className="truncate text-[9px] font-bold uppercase leading-tight opacity-90">
                    {mechLabel}
                    {vipLabel ? ` · ${vipLabel}` : ""}
                  </div>
                ) : null}
                {inMonth && conductorName ? (
                  <div
                    className={`truncate text-[10px] font-bold leading-tight ${
                      locked ? "text-white light:text-hq-fg" : "text-hq-fg-muted"
                    }`}
                    title={conductorName}
                  >
                    {conductorName}
                  </div>
                ) : null}
                {inMonth && vipName ? (
                  <div
                    className={`truncate text-[9px] leading-tight ${
                      locked ? "opacity-95" : "text-hq-fg-subtle"
                    }`}
                    title={vipName}
                  >
                    {vipName}
                  </div>
                ) : null}
              </>
            );

            if (!inMonth) {
              return (
                <div key={date} className={cellClass} aria-hidden>
                  {inner}
                </div>
              );
            }

            return (
              <button
                key={date}
                type="button"
                data-paint-date={date}
                data-in-month="true"
                onPointerDown={
                  selectionMode
                    ? (event) => handleSelectionPointerDown(date, event)
                    : undefined
                }
                onClick={
                  selectionMode ? undefined : () => handleDaySelect(date)
                }
                aria-pressed={isSelected}
                aria-label={
                  [
                    isProvisional ? `${date}, ${draftAriaSuffix}` : date,
                    record?.eligibilityOverridden
                      ? tTrains("calendarEligibilityOverrideMark")
                      : undefined,
                  ]
                    .filter(Boolean)
                    .join(", ")
                }
                className={`${cellClass} hover:opacity-95`}
              >
                {inner}
              </button>
            );
          })}
        </div>
        </div>
      </div>

      {(hasProvisionalDays || drafts.size > 0) && navLabels.previewLegend ? (
        <p className="text-[11px] leading-relaxed text-hq-fg-subtle">
          {navLabels.previewLegend}
        </p>
      ) : null}
    </div>
  );
}
