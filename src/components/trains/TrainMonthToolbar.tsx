"use client";

import {
  Crown,
  History,
  ImageDown,
  Lock,
  LockOpen,
  Palette,
  UserRoundPen,
  UserRoundX,
  Users,
  Wand2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import { RulePaletteBadge } from "@/components/trains/TemplatePaletteBadge";
import { TopNScopePicker } from "@/components/trains/TopNScopePicker";
import type { ConductorRule } from "@/lib/trains/rules/catalog.shared";
import {
  RULE_PALETTE_SWATCHES,
  dayRuleMenuSections,
  paletteEntryOpensEventPicker,
  paletteEntryRequiresScope,
  ruleForPaletteSelection,
  type DayRulePaletteId,
} from "@/lib/trains/rules/palette.shared";

export type MonthPaintBrush = {
  paletteId: DayRulePaletteId;
  /** Null is Free choice — a real rule, not an empty brush. */
  rule: ConductorRule | null;
};

type Props = {
  selectedDates: string[];
  focusDate: string;
  today: string;
  hasConductor: boolean;
  locked: boolean;
  canUnlock: boolean;
  canShareImage: boolean;
  canSpinSelected: boolean;
  spinDisabledReason?: string | null;
  ruleLabels: Record<DayRulePaletteId, string>;
  vrReporterCount: number;
  busy?: boolean;
  brush: MonthPaintBrush | null;
  onBrushChange: (brush: MonthPaintBrush | null) => void;
  draftCount: number;
  onSaveDraft: () => void;
  onDiscardDraft: () => void;
  /** Event results opens the shared event rule picker for the focus date. */
  onConfigureEvent?: (focusDate: string) => void;
  onSpinSelected: () => void;
  onManualPick: () => void;
  onManualPickVip: () => void;
  onLockUnlock: () => void;
  onClearPending: () => void;
  onShareImage: () => void;
  onViewHistory: () => void;
  onViewPool: () => void;
};

function ToolbarIconButton({
  label,
  disabled,
  busy,
  active,
  testId,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  busy?: boolean;
  active?: boolean;
  testId: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled || busy}
      data-testid={testId}
      onClick={onClick}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active
          ? "border-hq-accent bg-hq-accent/15 text-hq-accent"
          : "border-hq-border bg-hq-surface text-hq-fg hover:bg-hq-canvas"
      }`}
    >
      {children}
    </button>
  );
}

export function TrainMonthToolbar({
  selectedDates,
  focusDate,
  today,
  hasConductor,
  locked,
  canUnlock,
  canShareImage,
  canSpinSelected,
  spinDisabledReason,
  ruleLabels,
  vrReporterCount,
  busy = false,
  brush,
  onBrushChange,
  draftCount,
  onSaveDraft,
  onDiscardDraft,
  onConfigureEvent,
  onSpinSelected,
  onManualPick,
  onManualPickVip,
  onLockUnlock,
  onClearPending,
  onShareImage,
  onViewHistory,
  onViewPool,
}: Props) {
  const t = useTranslations("trains.monthToolbar");
  const tDayMenu = useTranslations("trains.dayTemplateMenu");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pendingScopeBoard, setPendingScopeBoard] = useState<
    "vs_top_n" | "vr_top_n" | null
  >(null);
  const activePaletteId = brush?.paletteId ?? null;

  const selectedCount = selectedDates.length;
  const singleDay = selectedCount === 1;

  const canManualPick = singleDay && !locked;
  const canManualPickVip = singleDay && hasConductor;
  const canClearPending = singleDay && hasConductor && !locked;
  const canLockUnlock =
    singleDay &&
    hasConductor &&
    (locked || focusDate <= today);
  const canHistory = singleDay && hasConductor;
  const canPool = singleDay;

  function handlePaletteClick(paletteId: DayRulePaletteId) {
    // Scoped boards must pick a scope first — the brush can never be a
    // Top VS / Top VR rule without one.
    if (paletteEntryRequiresScope(paletteId)) {
      setPendingScopeBoard(paletteId as "vs_top_n" | "vr_top_n");
      return;
    }
    if (paletteEntryOpensEventPicker(paletteId)) {
      setPaletteOpen(false);
      setPendingScopeBoard(null);
      onConfigureEvent?.(focusDate);
      return;
    }
    if (brush?.paletteId === paletteId) {
      onBrushChange(null);
    } else {
      onBrushChange({
        paletteId,
        rule: ruleForPaletteSelection(paletteId),
      });
    }
    setPaletteOpen(false);
    setPendingScopeBoard(null);
  }

  function handleScopeSelect(topN: number) {
    if (!pendingScopeBoard) return;
    onBrushChange({
      paletteId: pendingScopeBoard,
      rule: ruleForPaletteSelection(pendingScopeBoard, topN),
    });
    setPendingScopeBoard(null);
    setPaletteOpen(false);
  }

  return (
    <div
      className="rounded-xl border border-hq-border bg-hq-surface/60 p-3 shadow-sm"
      data-testid="trains-month-toolbar"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-hq-fg-muted">{t("title")}</p>
          <p className="mt-0.5 text-[10px] text-hq-fg-subtle">{t("hint")}</p>
        </div>
        {draftCount > 0 ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <span
              className="text-[10px] font-medium text-hq-fg-muted"
              data-testid="trains-month-toolbar-draft-count"
            >
              {t("draftCount", { count: draftCount })}
            </span>
            <div className="hidden items-center gap-1.5 md:flex">
              <button
                type="button"
                data-testid="trains-month-toolbar-discard"
                disabled={busy}
                onClick={onDiscardDraft}
                className="rounded-md border border-hq-border px-2 py-1 text-[11px] font-medium text-hq-fg hover:bg-hq-canvas disabled:opacity-40"
              >
                {t("discard")}
              </button>
              <button
                type="button"
                data-testid="trains-month-toolbar-save"
                disabled={busy}
                onClick={onSaveDraft}
                className="rounded-md bg-hq-accent px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-40"
              >
                {t("save")}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <div className="relative flex items-center gap-1">
          <ToolbarIconButton
            label={t("palette")}
            busy={busy}
            active={paletteOpen || activePaletteId != null}
            testId="trains-month-toolbar-palette"
            onClick={() => setPaletteOpen((open) => !open)}
          >
            <Palette className="h-4 w-4" aria-hidden />
          </ToolbarIconButton>
          {activePaletteId ? (
            <span
              className="inline-flex items-center gap-1 rounded-md border border-hq-border px-1.5 py-0.5 text-[10px] font-medium text-hq-fg-muted"
              data-testid="trains-month-toolbar-active-rule"
            >
              <RulePaletteBadge paletteId={activePaletteId} shape="square" />
              {ruleLabels[activePaletteId] ?? activePaletteId}
            </span>
          ) : null}
        </div>

        <ToolbarIconButton
          label={
            spinDisabledReason && !canSpinSelected
              ? spinDisabledReason
              : t("spinSelected")
          }
          disabled={!canSpinSelected}
          busy={busy}
          testId="trains-month-toolbar-spin"
          onClick={onSpinSelected}
        >
          <Wand2 className="h-4 w-4" aria-hidden />
        </ToolbarIconButton>

        <ToolbarIconButton
          label={t("manualPick")}
          disabled={!canManualPick}
          busy={busy}
          testId="trains-month-toolbar-manual-pick"
          onClick={onManualPick}
        >
          <UserRoundPen className="h-4 w-4" aria-hidden />
        </ToolbarIconButton>

        <ToolbarIconButton
          label={t("manualPickVip")}
          disabled={!canManualPickVip}
          busy={busy}
          testId="trains-month-toolbar-manual-pick-vip"
          onClick={onManualPickVip}
        >
          <Crown className="h-4 w-4" aria-hidden />
        </ToolbarIconButton>

        <ToolbarIconButton
          label={
            locked
              ? canUnlock
                ? t("unlock")
                : t("requestUnlock")
              : t("lock")
          }
          disabled={!canLockUnlock}
          busy={busy}
          testId="trains-month-toolbar-lock"
          onClick={onLockUnlock}
        >
          {locked ? (
            <LockOpen className="h-4 w-4" aria-hidden />
          ) : (
            <Lock className="h-4 w-4" aria-hidden />
          )}
        </ToolbarIconButton>

        <ToolbarIconButton
          label={t("clearPending")}
          disabled={!canClearPending}
          busy={busy}
          testId="trains-month-toolbar-clear-pending"
          onClick={onClearPending}
        >
          <UserRoundX className="h-4 w-4" aria-hidden />
        </ToolbarIconButton>

        <ToolbarIconButton
          label={t("shareImage")}
          disabled={!canShareImage}
          busy={busy}
          testId="trains-month-toolbar-share"
          onClick={onShareImage}
        >
          <ImageDown className="h-4 w-4" aria-hidden />
        </ToolbarIconButton>

        <ToolbarIconButton
          label={t("viewHistory")}
          disabled={!canHistory}
          busy={busy}
          testId="trains-month-toolbar-history"
          onClick={onViewHistory}
        >
          <History className="h-4 w-4" aria-hidden />
        </ToolbarIconButton>

        <ToolbarIconButton
          label={t("viewEligibility")}
          disabled={!canPool}
          busy={busy}
          testId="trains-month-toolbar-pool"
          onClick={onViewPool}
        >
          <Users className="h-4 w-4" aria-hidden />
        </ToolbarIconButton>
      </div>

      {paletteOpen ? (
        <div
          className="mt-2 space-y-2"
          data-testid="trains-month-toolbar-palette-menu"
        >
          {dayRuleMenuSections().map((section) => (
            <div key={section.id ?? "ungrouped"}>
              {section.id ? (
                <p
                  className="mb-1 text-[10px] font-medium uppercase tracking-wide text-hq-fg-muted"
                  data-testid={`trains-month-rule-group-${section.id}`}
                >
                  {tDayMenu(`ruleGroups.${section.id}`)}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-1.5">
                {section.entries.map((entry) => {
                  const palette = RULE_PALETTE_SWATCHES[entry.id];
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      data-testid={`trains-month-paint-${entry.id}`}
                      onClick={() => handlePaletteClick(entry.id)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors border-hq-border text-hq-fg hover:bg-hq-canvas hover:ring-1 ${palette.ring}`}
                    >
                      <RulePaletteBadge paletteId={entry.id} shape="square" />
                      {ruleLabels[entry.id] ?? entry.id}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {pendingScopeBoard ? (
        <div
          className="mt-2 overflow-hidden rounded-lg border border-hq-border bg-hq-surface"
          data-testid="trains-month-topn-scope"
        >
          <TopNScopePicker
            board={pendingScopeBoard}
            vrReporterCount={vrReporterCount}
            onBack={() => setPendingScopeBoard(null)}
            onSelect={handleScopeSelect}
          />
        </div>
      ) : null}
    </div>
  );
}
