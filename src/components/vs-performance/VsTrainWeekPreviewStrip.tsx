"use client";

import { useTranslations } from "next-intl";

import {
  conductorRuleLabelKey,
  ruleLabelText,
} from "@/lib/trains/rules/catalog.shared";
import {
  RULE_PALETTE_SWATCHES,
  paletteIdForRule,
} from "@/lib/trains/rules/palette.shared";
import type { ConductorRule } from "@/lib/trains/rules/catalog.shared";
import type { VsPlanPreviewWeekDay } from "@/lib/vs-performance/weekly-view.shared";

type Props = {
  label: string;
  days: readonly VsPlanPreviewWeekDay[];
  side: "before" | "after";
};

function ruleTitle(
  rule: ConductorRule | null,
  tRules: ReturnType<typeof useTranslations>,
  tEventEvidence: ReturnType<typeof useTranslations>,
  freeChoice: string,
): string {
  if (rule == null) return freeChoice;
  return ruleLabelText(conductorRuleLabelKey(rule), tRules, tEventEvidence);
}

export function VsTrainWeekPreviewStrip({ label, days, side }: Props) {
  const t = useTranslations("vsPerformance");
  const tRules = useTranslations("trains.rules");
  const tEventEvidence = useTranslations("eventEvidence");
  const tWeekdays = useTranslations("trains.weekdays");
  const freeChoice = tRules("freeChoice");

  return (
    <div data-testid={`vs-train-week-preview-${side}`}>
      <p className="mb-2 text-xs font-medium text-hq-fg-muted">{label}</p>
      <div className="grid grid-cols-7 gap-1" role="list">
        {days.map((day) => {
          const rule = side === "before" ? day.before : day.after;
          const paletteId = paletteIdForRule(rule);
          const swatch =
            RULE_PALETTE_SWATCHES[paletteId]?.swatch ?? "bg-slate-500";
          const title = ruleTitle(rule, tRules, tEventEvidence, freeChoice);
          const dow = new Date(`${day.date}T12:00:00Z`).getUTCDay();
          const weekdayKey = (
            ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const
          )[dow];
          return (
            <div
              key={day.date}
              className="flex flex-col items-center gap-1"
              role="listitem"
              title={title}
              data-testid={`vs-train-week-preview-${side}-${day.date}`}
              data-rule={paletteId}
            >
              <div className={`h-6 w-full rounded-md ${swatch}`} />
              <span className="text-[9px] font-medium uppercase tracking-wide text-hq-fg-muted">
                {tWeekdays(weekdayKey)}
              </span>
            </div>
          );
        })}
      </div>
      <p className="sr-only">{t("sync.preview")}</p>
    </div>
  );
}
