"use client";

import {
  Check,
  CircleDashed,
  CircleDot,
  CircleHelp,
  CircleSlash,
  Clock,
  Hourglass,
  Minus,
  TriangleAlert,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import {
  formatVsScore,
  vsMemberDayMessage,
} from "@/lib/vs-performance/member-performance-view.shared";
import type { VsMemberDay } from "@/lib/vs-performance/member-performance.shared";

const DAY_STATE_ICONS: Record<VsMemberDay["state"], typeof Check> = {
  open: CircleDashed,
  in_progress: Clock,
  met: Check,
  missed: X,
  excused: CircleSlash,
  pending_excusal: Hourglass,
  missing: Minus,
  conflict: TriangleAlert,
  unverified: CircleHelp,
  recorded: CircleDot,
};

/** Soft red under-floor / deep red no-show / red-orange high-flyer cell fills. */
export function policyCellShadeClass(
  attention: VsMemberDay["policyAttention"],
): string {
  if (attention === "no_show") {
    return "bg-red-600/35 dark:bg-red-700/45";
  }
  if (attention === "below_minimum") {
    return "bg-red-100/90 dark:bg-red-500/20";
  }
  if (attention === "high_flyer") {
    return "bg-orange-300/50 dark:bg-orange-500/30";
  }
  return "";
}

export function VsDayBadge({ day, dayName }: { day: VsMemberDay; dayName: string }) {
  const t = useTranslations("vsPerformance.members");
  const tPolicy = useTranslations("vsPerformance.scoreAttention");
  const locale = useLocale();
  const { key, args } = vsMemberDayMessage(day);
  const stateLabel = t(key, args.score !== undefined ? { score: formatVsScore(args.score, locale) } : {});
  const Icon = DAY_STATE_ICONS[day.state];

  const scoreLabel =
    day.score !== null ? formatVsScore(day.score, locale) : null;
  const minimumLabel =
    day.policyFloor != null
      ? formatVsScore(String(day.policyFloor), locale)
      : null;
  const targetLabel =
    day.policyTarget != null
      ? formatVsScore(String(Math.round(day.policyTarget)), locale)
      : null;

  let policyHint: string | null = null;
  if (day.policyAttention === "no_show") {
    policyHint = tPolicy("noShowHint");
  } else if (day.policyAttention === "below_minimum" && minimumLabel) {
    policyHint = tPolicy("belowMinimumHint", { minimum: minimumLabel });
  } else if (day.policyAttention === "high_flyer" && targetLabel) {
    policyHint = tPolicy("highFlyerHint", { target: targetLabel });
  }

  const title = policyHint ?? stateLabel;
  const accessibleLabel = `${t("dayCell", { day: dayName, state: stateLabel })}${
    day.source === "derived" ? ` — ${t("derived")}` : ""
  }${policyHint ? ` — ${policyHint}` : ""}`;

  return (
    <span
      className="inline-flex flex-col items-center"
      title={title}
      data-testid={
        day.policyAttention
          ? `vs-day-policy-${day.policyAttention}`
          : "vs-day-policy-none"
      }
    >
      <span aria-hidden className="inline-flex flex-col items-center">
        {scoreLabel !== null ? (
          <span className="tabular-nums text-hq-fg">{scoreLabel}</span>
        ) : (
          <span className="text-hq-fg-muted">—</span>
        )}
        <Icon className="h-3 w-3 text-hq-fg-muted" strokeWidth={2.5} />
      </span>
      <span className="sr-only">{accessibleLabel}</span>
    </span>
  );
}
