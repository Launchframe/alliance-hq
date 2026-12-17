"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { EventRulePicker } from "@/components/trains/EventRulePicker";
import { TopNScopePicker } from "@/components/trains/TopNScopePicker";
import { RulePaletteOptionLabel } from "@/components/trains/TemplatePaletteBadge";
import { Dialog } from "@/components/ui/dialog";
import type { ConductorTopN } from "@/lib/trains/conductor-top-n.shared";
import {
  conductorRuleLabelKey,
  ruleLabelText,
  vipRuleIdentity,
  vipRuleLabelKey,
  vsMillionsToPoints,
  vsPointsToMillions,
  type ConductorRule,
  type DayRulePatch,
  type EventScoresRule,
  type VipRule,
} from "@/lib/trains/rules/catalog.shared";
import { validateConductorRuleOnDate } from "@/lib/trains/rules/derive.shared";
import {
  dayRuleMenuSections,
  defaultScopeForPaletteId,
  paletteEntryOpensEventPicker,
  paletteEntryRequiresScope,
  paletteIdForRule,
  ruleForPaletteSelection,
  scopeForRule,
  type DayRulePaletteId,
} from "@/lib/trains/rules/palette.shared";

type PaintTarget = "conductor" | "vip" | "both";

const VIP_CHOICES: Array<VipRule | null> = [
  null,
  { kind: "none" },
  { kind: "donations_second" },
  { kind: "donations_top_n", topN: 10, window: "previous_week" },
  { kind: "recognition" },
];

type Props = {
  open: boolean;
  /** Rule currently painted on this date; null is free choice. */
  currentRule: ConductorRule | null;
  currentVipRule: VipRule | null;
  date: string;
  leadDays?: number;
  vrReporterCount?: number;
  disabled?: boolean;
  weightingEnabled: boolean;
  onWeightingEnabledChange: (next: boolean) => void | Promise<void>;
  onClose: () => void;
  onSelect: (patch: DayRulePatch) => void;
  /** Prefill occurrence when arriving from the event workspace. */
  initialEventId?: string | null;
  /** Open straight into the event rule picker for this role. */
  initialEventRole?: "conductor" | "vip" | null;
  /** Initial Change target (Conductor / VIP / Both). */
  initialTarget?: PaintTarget;
};

export function DayMechanismPickerDialog({
  open,
  currentRule,
  currentVipRule,
  date,
  leadDays = 0,
  vrReporterCount = 0,
  disabled = false,
  weightingEnabled,
  onWeightingEnabledChange,
  onClose,
  onSelect,
  initialEventId = null,
  initialEventRole = null,
  initialTarget = "conductor",
}: Props) {
  const t = useTranslations("trains");
  const tRules = useTranslations("trains.rules");
  const tDayMenu = useTranslations("trains.dayTemplateMenu");
  const tEventEvidence = useTranslations("eventEvidence");
  const [target, setTarget] = useState<PaintTarget>(
    initialTarget ??
      (initialEventRole === "vip"
        ? "both"
        : initialEventRole === "conductor"
          ? "conductor"
          : "conductor"),
  );
  const [selected, setSelected] = useState<ConductorRule | null>(currentRule);
  const [selectedVip, setSelectedVip] = useState<VipRule | null>(
    currentVipRule,
  );
  const [scopeBoard, setScopeBoard] = useState<
    "vs_top_n" | "vr_top_n" | "thp_week_pct_gain" | null
  >(null);
  const [eventPickerRole, setEventPickerRole] = useState<
    "conductor" | "vip" | null
  >(initialEventRole);
  const [vipScopeOpen, setVipScopeOpen] = useState(false);
  const [vsMinScoreEditing, setVsMinScoreEditing] = useState(
    currentVipRule?.kind === "vs_min_score",
  );
  const [vsMinScoreInput, setVsMinScoreInput] = useState(
    currentVipRule?.kind === "vs_min_score"
      ? String(currentVipRule.minScore / 1_000_000)
      : "",
  );
  const [weightingBusy, setWeightingBusy] = useState(false);
  const locale = useLocale();
  const tTopN = useTranslations("trains.topNScope");
  const vsMinScorePoints = vsMillionsToPoints(vsMinScoreInput);
  const vsMinScoreInvalid =
    target !== "conductor" && vsMinScoreEditing && vsMinScorePoints == null;

  async function setDrawMode(nextWeightingEnabled: boolean) {
    if (disabled || weightingBusy) return;
    if (nextWeightingEnabled === weightingEnabled) return;
    setWeightingBusy(true);
    try {
      await onWeightingEnabledChange(nextWeightingEnabled);
    } finally {
      setWeightingBusy(false);
    }
  }

  const selectedPaletteId = paletteIdForRule(selected);
  const selectedVipIdentity = vipRuleIdentity(selectedVip);
  const showConductor = target !== "vip";
  const showVip = target !== "conductor";
  const sourceDayInvalid =
    showConductor &&
    !validateConductorRuleOnDate(selected, date, leadDays).ok;

  function labelFor(paletteId: DayRulePaletteId): string {
    if (paletteEntryOpensEventPicker(paletteId)) {
      return tEventEvidence("title");
    }
    const rule = ruleForPaletteSelection(
      paletteId,
      paletteId === selectedPaletteId
        ? (scopeForRule(selected) ?? defaultScopeForPaletteId(paletteId))
        : defaultScopeForPaletteId(paletteId),
    );
    if (paletteId === "free_choice") return tRules("freeChoice");
    return ruleLabelText(conductorRuleLabelKey(rule), tRules, tEventEvidence);
  }

  function apply() {
    const patch: DayRulePatch = {};
    if (showConductor) patch.conductorRule = selected;
    if (showVip) {
      if (vsMinScoreEditing) {
        if (vsMinScorePoints == null) return;
        patch.vipRule = { kind: "vs_min_score", minScore: vsMinScorePoints };
      } else {
        patch.vipRule = selectedVip;
      }
    }
    onSelect(patch);
  }

  function selectVip(rule: VipRule | null) {
    setVsMinScoreEditing(false);
    setSelectedVip(rule);
  }

  function updateVsMinScore(input: string) {
    setVsMinScoreInput(input);
    const points = vsMillionsToPoints(input);
    if (points != null) setSelectedVip({ kind: "vs_min_score", minScore: points });
  }

  const vipVsTopSelected =
    !vsMinScoreEditing && selectedVip?.kind === "vs_top_n";

  const targets: Array<{ id: PaintTarget; label: string }> = [
    { id: "conductor", label: tDayMenu("targetConductor") },
    { id: "vip", label: tDayMenu("targetVip") },
    { id: "both", label: tDayMenu("targetBoth") },
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setScopeBoard(null);
          setVipScopeOpen(false);
          setEventPickerRole(null);
          onClose();
        }
      }}
      title={tDayMenu("title")}
      className="max-w-lg p-0"
    >
      <div className="flex flex-col">
        <div className="border-b border-hq-border px-5 py-4">
          <h2 className="text-lg font-semibold text-hq-fg">
            {tDayMenu("title")}
          </h2>
          <p className="mt-1 text-xs text-hq-fg-muted">
            {tDayMenu("dialogSubtitle")}
          </p>
          <p className="mt-0.5 text-[10px] tabular-nums text-hq-fg-subtle">
            {date}
          </p>
        </div>

        {eventPickerRole ? (
          <div className="max-h-[min(70vh,560px)] overflow-y-auto overscroll-contain px-5 py-4">
            <EventRulePicker
              role={eventPickerRole}
              date={date}
              initialRule={
                eventPickerRole === "vip"
                  ? selectedVip?.kind === "event_scores"
                    ? selectedVip
                    : null
                  : selected?.kind === "event_scores"
                    ? selected
                    : null
              }
              initialEventId={initialEventId}
              disabled={disabled}
              onApplyBoth={(patch) => {
                onSelect(patch);
                onClose();
              }}
              onApply={(rule: EventScoresRule) => {
                if (eventPickerRole === "vip") {
                  selectVip(rule);
                } else {
                  setSelected(rule);
                }
                setEventPickerRole(null);
              }}
              onBack={() => setEventPickerRole(null)}
            />
          </div>
        ) : scopeBoard ? (
          <TopNScopePicker
            board={scopeBoard}
            vrReporterCount={vrReporterCount}
            onBack={() => setScopeBoard(null)}
            onSelect={(topN: ConductorTopN) => {
              setSelected(ruleForPaletteSelection(scopeBoard, topN));
              setScopeBoard(null);
            }}
          />
        ) : vipScopeOpen ? (
          <TopNScopePicker
            board="vs_top_n"
            vrReporterCount={vrReporterCount}
            onBack={() => setVipScopeOpen(false)}
            onSelect={(topN: ConductorTopN) => {
              if (topN === 1 || topN === 3 || topN === 5 || topN === 10) {
                selectVip({ kind: "vs_top_n", topN });
              }
              setVipScopeOpen(false);
            }}
          />
        ) : (
          <>
            <div className="border-b border-hq-border px-5 py-3">
              <p className="text-[10px] font-medium uppercase tracking-wide text-hq-fg-muted">
                {tDayMenu("targetLabel")}
              </p>
              <div
                className="mt-2 grid grid-cols-3 gap-1 rounded-lg border border-hq-border bg-hq-canvas p-1"
                role="radiogroup"
                aria-label={tDayMenu("targetLabel")}
              >
                {targets.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={target === option.id}
                    disabled={disabled}
                    data-testid={`trains-day-mechanism-target-${option.id}`}
                    onClick={() => setTarget(option.id)}
                    className={`rounded-md px-2 py-2 text-center text-xs font-medium disabled:opacity-50 ${
                      target === option.id
                        ? "bg-cyan-500 text-white"
                        : "text-hq-fg-muted hover:text-hq-fg"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              className="max-h-[min(55vh,420px)] overflow-y-auto overscroll-contain px-3 py-2"
              data-testid="trains-day-mechanism-picker-list"
            >
              {showConductor ? (
                <>
                  {showVip ? (
                    <p className="px-1 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-hq-fg-muted">
                      {tDayMenu("conductorSection")}
                    </p>
                  ) : null}
                  <div role="listbox" aria-label={tDayMenu("conductorSection")}>
                    {dayRuleMenuSections().map((section) => (
                      <div
                        key={section.id ?? "ungrouped"}
                        role="group"
                        aria-label={
                          section.id
                            ? tDayMenu(`ruleGroups.${section.id}`)
                            : undefined
                        }
                      >
                        {section.id ? (
                          <p
                            className="px-1 pb-1 pt-3 text-[10px] font-medium uppercase tracking-wide text-hq-fg-muted"
                            data-testid={`trains-day-rule-group-${section.id}`}
                          >
                            {tDayMenu(`ruleGroups.${section.id}`)}
                          </p>
                        ) : null}
                    {section.entries.map((entry) => {
                      const isSelected = selectedPaletteId === entry.id;
                      const scope = isSelected ? scopeForRule(selected) : null;
                      const detailKey = `ruleDetails.${entry.id}` as const;
                      const detail =
                        entry.id === "event_scores"
                          ? tEventEvidence("chooseOccurrenceHint")
                          : t.has(detailKey)
                            ? t(detailKey)
                            : null;

                      return (
                        <div
                          key={entry.id}
                          className={`rounded-lg border px-3 py-3 transition-colors ${
                            isSelected
                              ? "border-cyan-500/50 bg-cyan-500/10"
                              : "border-transparent hover:bg-hq-canvas"
                          }`}
                        >
                          <button
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            disabled={disabled}
                            data-testid={`trains-day-rule-row-${entry.id}`}
                            onClick={() => {
                              if (paletteEntryRequiresScope(entry.id)) {
                                setScopeBoard(
                                  entry.id as
                                    | "vs_top_n"
                                    | "vr_top_n"
                                    | "thp_week_pct_gain",
                                );
                                return;
                              }
                              if (paletteEntryOpensEventPicker(entry.id)) {
                                setEventPickerRole("conductor");
                                return;
                              }
                              setSelected(ruleForPaletteSelection(entry.id));
                            }}
                            className="w-full text-left disabled:opacity-50"
                          >
                            <RulePaletteOptionLabel
                              paletteId={entry.id}
                              label={
                                scope != null
                                  ? `${labelFor(entry.id)} · ${scope}`
                                  : labelFor(entry.id)
                              }
                            />
                            {isSelected && detail ? (
                              <p className="mt-2 text-xs leading-relaxed text-hq-fg-muted">
                                {detail}
                              </p>
                            ) : null}
                          </button>

                          {isSelected && entry.id === "pif_weekday" ? (
                            <div
                              className="mt-3 border-t border-hq-border/60 pt-3"
                              data-testid="trains-day-mechanism-picker-pir-mode"
                              onClick={(event) => event.stopPropagation()}
                              onKeyDown={(event) => event.stopPropagation()}
                            >
                              <p className="text-[10px] font-medium uppercase tracking-wide text-hq-fg-muted">
                                {t("templatePicker.drawModeLabel")}
                              </p>
                              <div
                                className="mt-2 grid grid-cols-2 gap-1 rounded-lg border border-hq-border bg-hq-canvas p-1"
                                role="radiogroup"
                                aria-label={t("templatePicker.drawModeLabel")}
                              >
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={!weightingEnabled}
                                  disabled={disabled || weightingBusy}
                                  data-testid="trains-day-pir-mode-equal-chance"
                                  onClick={() => void setDrawMode(false)}
                                  className={`rounded-md px-2 py-2 text-center text-xs font-medium disabled:opacity-50 ${
                                    !weightingEnabled
                                      ? "bg-cyan-500 text-white"
                                      : "text-hq-fg-muted hover:text-hq-fg"
                                  }`}
                                >
                                  {t("templatePicker.equalChance")}
                                </button>
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={weightingEnabled}
                                  disabled={disabled || weightingBusy}
                                  data-testid="trains-day-pir-mode-closer-is-better"
                                  onClick={() => void setDrawMode(true)}
                                  className={`rounded-md px-2 py-2 text-center text-xs font-medium disabled:opacity-50 ${
                                    weightingEnabled
                                      ? "bg-cyan-500 text-white"
                                      : "text-hq-fg-muted hover:text-hq-fg"
                                  }`}
                                >
                                  {t("templatePicker.closerIsBetter")}
                                </button>
                              </div>
                              <p className="mt-2 text-xs leading-relaxed text-hq-fg-muted">
                                {weightingEnabled
                                  ? t("templatePicker.closerIsBetterHint")
                                  : t("templatePicker.equalChanceHint")}
                              </p>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                      </div>
                    ))}
                  </div>
                  {selected?.kind === "event_top_x" ? (
                    <div
                      className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2"
                      data-testid="trains-day-rule-legacy-event"
                    >
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        {tEventEvidence("eventNotSelected")}
                      </p>
                      <button
                        type="button"
                        disabled={disabled}
                        data-testid="trains-day-rule-legacy-event-configure"
                        onClick={() => setEventPickerRole("conductor")}
                        className="mt-1.5 rounded-md border border-hq-border px-2.5 py-1 text-xs font-medium text-hq-fg hover:bg-hq-canvas disabled:opacity-50"
                      >
                        {tEventEvidence("chooseEvent")}
                      </button>
                    </div>
                  ) : null}
                </>
              ) : null}

              {showVip ? (
                <>
                  {showConductor ? (
                    <p className="px-1 pb-1 pt-3 text-[10px] font-medium uppercase tracking-wide text-hq-fg-muted">
                      {tDayMenu("vipSection")}
                    </p>
                  ) : null}
                  <div role="listbox" aria-label={tDayMenu("vipSection")}>
                    {VIP_CHOICES.map((rule) => {
                      const isSelected =
                        !vsMinScoreEditing &&
                        selectedVipIdentity === vipRuleIdentity(rule);
                      return (
                        <div
                          key={vipRuleIdentity(rule)}
                          className={`rounded-lg border px-3 py-3 transition-colors ${
                            isSelected
                              ? "border-cyan-500/50 bg-cyan-500/10"
                              : "border-transparent hover:bg-hq-canvas"
                          }`}
                        >
                          <button
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            disabled={disabled}
                            data-testid={`trains-day-vip-row-${vipRuleIdentity(rule)}`}
                            onClick={() => selectVip(rule)}
                            className="w-full text-left text-sm font-medium text-hq-fg disabled:opacity-50"
                          >
                            {ruleLabelText(vipRuleLabelKey(rule), tRules, tEventEvidence)}
                          </button>
                        </div>
                      );
                    })}
                    <div
                      className={`rounded-lg border px-3 py-3 transition-colors ${
                        vipVsTopSelected
                          ? "border-cyan-500/50 bg-cyan-500/10"
                          : "border-transparent hover:bg-hq-canvas"
                      }`}
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={vipVsTopSelected}
                        disabled={disabled}
                        data-testid="trains-day-vip-row-vs_top_n"
                        onClick={() => setVipScopeOpen(true)}
                        className="w-full text-left disabled:opacity-50"
                      >
                        <span className="text-sm font-medium text-hq-fg">
                          {vipVsTopSelected && selectedVip?.kind === "vs_top_n"
                            ? `${tRules("vsTopN")} · ${tTopN("scopeLabel", { count: selectedVip.topN })}`
                            : tRules("vsTopN")}
                        </span>
                        {vipVsTopSelected ? (
                          <p className="mt-2 text-xs leading-relaxed text-hq-fg-muted">
                            {tDayMenu("vipVsTopHint")}
                          </p>
                        ) : null}
                      </button>
                    </div>
                    <div
                      className={`rounded-lg border px-3 py-3 transition-colors ${
                        vsMinScoreEditing
                          ? "border-cyan-500/50 bg-cyan-500/10"
                          : "border-transparent hover:bg-hq-canvas"
                      }`}
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={vsMinScoreEditing}
                        disabled={disabled}
                        data-testid="trains-day-vip-row-vs_min_score"
                        onClick={() => {
                          setVsMinScoreEditing(true);
                          if (vsMinScorePoints != null) {
                            setSelectedVip({
                              kind: "vs_min_score",
                              minScore: vsMinScorePoints,
                            });
                          }
                        }}
                        className="w-full text-left text-sm font-medium text-hq-fg disabled:opacity-50"
                      >
                        {vsMinScoreEditing && vsMinScorePoints != null
                          ? tRules("vipVsMinScoreValue", {
                              score: vsPointsToMillions(vsMinScorePoints, locale),
                            })
                          : tRules("vipVsMinScore")}
                      </button>
                      {vsMinScoreEditing ? (
                        <div className="mt-3 border-t border-hq-border/60 pt-3">
                          <label
                            htmlFor="trains-day-vip-vs-min-score"
                            className="text-[10px] font-medium uppercase tracking-wide text-hq-fg-muted"
                          >
                            {tDayMenu("vipVsMinScoreLabel")}
                          </label>
                          <input
                            id="trains-day-vip-vs-min-score"
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            disabled={disabled}
                            value={vsMinScoreInput}
                            placeholder={tDayMenu("vipVsMinScorePlaceholder")}
                            onChange={(event) => updateVsMinScore(event.target.value)}
                            data-testid="trains-day-vip-vs-min-score-input"
                            aria-invalid={vsMinScoreInvalid && vsMinScoreInput !== ""}
                            className="mt-1.5 w-full rounded-md border border-hq-border bg-hq-canvas px-3 py-2 text-sm text-hq-fg focus:border-cyan-500 focus:outline-none disabled:opacity-50"
                          />
                          <p
                            className={`mt-2 text-xs leading-relaxed ${
                              vsMinScoreInvalid && vsMinScoreInput !== ""
                                ? "text-amber-600 dark:text-amber-400"
                                : "text-hq-fg-muted"
                            }`}
                          >
                            {vsMinScoreInvalid && vsMinScoreInput !== ""
                              ? tDayMenu("vipVsMinScoreInvalid")
                              : tDayMenu("vipVsMinScoreHint")}
                          </p>
                        </div>
                      ) : null}
                    </div>
                    <div
                      className={`rounded-lg border px-3 py-3 transition-colors ${
                        !vsMinScoreEditing && selectedVip?.kind === "event_scores"
                          ? "border-cyan-500/50 bg-cyan-500/10"
                          : "border-transparent hover:bg-hq-canvas"
                      }`}
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={
                          !vsMinScoreEditing && selectedVip?.kind === "event_scores"
                        }
                        disabled={disabled}
                        data-testid="trains-day-vip-row-event_scores"
                        onClick={() => setEventPickerRole("vip")}
                        className="w-full text-left text-sm font-medium text-hq-fg disabled:opacity-50"
                      >
                        {tEventEvidence("title")}
                      </button>
                    </div>
                  </div>
                  {selectedVip?.kind === "event_top_x" ? (
                    <div
                      className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2"
                      data-testid="trains-day-vip-legacy-event"
                    >
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        {tEventEvidence("eventNotSelected")}
                      </p>
                      <button
                        type="button"
                        disabled={disabled}
                        data-testid="trains-day-vip-legacy-event-configure"
                        onClick={() => setEventPickerRole("vip")}
                        className="mt-1.5 rounded-md border border-hq-border px-2.5 py-1 text-xs font-medium text-hq-fg hover:bg-hq-canvas disabled:opacity-50"
                      >
                        {tEventEvidence("chooseEvent")}
                      </button>
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>

            <div className="border-t border-hq-border px-5 py-4">
              {sourceDayInvalid ? (
                <p
                  className="mb-3 text-xs leading-relaxed text-amber-600 dark:text-amber-400"
                  data-testid="trains-day-mechanism-source-day-warning"
                >
                  {tDayMenu("sourceDayWarning")}
                </p>
              ) : null}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-hq-border px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-canvas"
                >
                  {t("templatePicker.cancel")}
                </button>
                <button
                  type="button"
                  disabled={disabled || vsMinScoreInvalid}
                  data-testid="trains-day-mechanism-picker-apply"                  onClick={apply}
                  className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-400 disabled:opacity-50"
                >
                  {t("templatePicker.apply")}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
