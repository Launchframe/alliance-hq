export const HQ_STATUS_PILL_VARIANTS = [
  "active",
  "attention",
  "strike1",
  "strike2",
  "away",
  "locked",
  "pending",
  "neutral",
  "deltaFlat",
] as const;

export type HqStatusPillVariant = (typeof HQ_STATUS_PILL_VARIANTS)[number];

/** Tailwind classes tuned for AA on card + muted control surfaces (light + dark). */
export const HQ_STATUS_PILL_VARIANT_CLASSES: Record<HqStatusPillVariant, string> =
  {
    active:
      "border-emerald-700/35 bg-emerald-700/12 text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-950/50 dark:text-emerald-200",
    attention:
      "border-amber-700/35 bg-amber-700/12 text-amber-900 dark:border-amber-300/30 dark:bg-amber-950/45 dark:text-amber-100",
    strike1:
      "border-red-700/40 bg-red-700/12 text-red-800 dark:border-red-400/30 dark:bg-red-950/50 dark:text-red-200",
    strike2:
      "border-red-800/45 bg-red-800/18 text-red-900 dark:border-red-300/35 dark:bg-red-900/55 dark:text-red-100",
    away: "border-hq-border bg-hq-pill text-hq-pill-fg",
    locked:
      "border-violet-700/35 bg-violet-700/12 text-violet-900 dark:border-violet-300/30 dark:bg-violet-950/45 dark:text-violet-100",
    pending:
      "border-amber-800/40 bg-amber-800/14 text-amber-950 dark:border-hq-warning/35 dark:bg-hq-warning/15 dark:text-hq-warning-ink",
    neutral: "border-hq-pill-border bg-hq-pill text-hq-pill-fg",
    deltaFlat:
      "border-hq-border bg-hq-surface-muted text-hq-fg-muted font-variant-numeric tabular-nums",
  };

export function hqStatusPillClassName(
  variant: HqStatusPillVariant,
  className?: string,
): string {
  return [
    "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold leading-tight",
    HQ_STATUS_PILL_VARIANT_CLASSES[variant],
    className?.trim(),
  ]
    .filter(Boolean)
    .join(" ");
}