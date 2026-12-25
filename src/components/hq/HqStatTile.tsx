import type { ReactNode } from "react";

import { hqCn } from "./hq-cn";
import type { HqStatusPillVariant } from "./hq-status-pill.shared";
import { HqStatusPill } from "./HqStatusPill";

type DeltaProps =
  | { delta?: undefined; deltaVariant?: undefined }
  | {
      delta: ReactNode;
      deltaVariant?: HqStatusPillVariant;
    };

type Props = {
  label: ReactNode;
  value: ReactNode;
  className?: string;
  footer?: ReactNode;
} & DeltaProps;

export function HqStatTile({
  label,
  value,
  className,
  footer,
  delta,
  deltaVariant = "neutral",
}: Props) {
  return (
    <div
      className={hqCn(
        "flex min-w-0 flex-col gap-2 rounded-hq-xl border border-hq-border bg-hq-surface p-4 shadow-[var(--hq-lift-subtle)] sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p className="hq-type-micro-label text-hq-fg-muted">{label}</p>
        <p className="hq-type-hero-stat text-hq-fg">{value}</p>
        {footer ? <div className="hq-type-body-sm text-hq-fg-muted">{footer}</div> : null}
      </div>
      {delta != null ? (
        <div className="shrink-0 sm:text-right">
          <HqStatusPill variant={deltaVariant}>{delta}</HqStatusPill>
        </div>
      ) : null}
    </div>
  );
}