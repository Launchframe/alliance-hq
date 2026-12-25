import type { ReactNode } from "react";

import { hqCn } from "./hq-cn";

type Props = {
  icon?: ReactNode;
  label: ReactNode;
  subtitle?: ReactNode;
  badge?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  className?: string;
  /** Render as a button when onClick is provided (default). */
  as?: "div" | "button";
};

export function HqListRow({
  icon,
  label,
  subtitle,
  badge,
  trailing,
  onClick,
  className,
  as,
}: Props) {
  const interactive = onClick != null;
  const Comp = as ?? (interactive ? "button" : "div");

  return (
    <Comp
      type={Comp === "button" ? "button" : undefined}
      onClick={onClick}
      className={hqCn(
        "flex min-h-11 w-full items-center gap-3 rounded-hq-md border border-transparent px-3 py-2 text-left transition",
        interactive &&
          "cursor-pointer hover:border-hq-border hover:bg-hq-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hq-info",
        className,
      )}
    >
      {icon ? (
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-hq-md border border-hq-border bg-hq-surface-muted text-hq-fg shadow-[var(--hq-lift-subtle)]"
          aria-hidden={Comp === "button" ? true : undefined}
        >
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-hq-fg">
          {label}
        </span>
        {subtitle ? (
          <span className="block truncate text-xs text-hq-fg-muted">
            {subtitle}
          </span>
        ) : null}
      </span>
      {badge ? (
        <span className="shrink-0 rounded-full border border-hq-border bg-hq-pill px-2 py-0.5 text-xs font-semibold tabular-nums text-hq-pill-fg">
          {badge}
        </span>
      ) : null}
      {trailing ? <span className="shrink-0 text-hq-fg-muted">{trailing}</span> : null}
    </Comp>
  );
}