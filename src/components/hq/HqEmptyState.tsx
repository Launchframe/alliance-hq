import type { ReactNode } from "react";

import { hqCn } from "./hq-cn";

type Props = {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
};

export function HqEmptyState({
  icon,
  title,
  description,
  action,
  className,
}: Props) {
  return (
    <div
      className={hqCn(
        "flex flex-col items-center justify-center rounded-hq-xl border border-dashed border-hq-border bg-hq-surface/80 px-6 py-10 text-center shadow-[var(--hq-lift-subtle)]",
        className,
      )}
    >
      {icon ? (
        <div
          className="mb-4 flex h-12 w-12 items-center justify-center rounded-hq-md border border-hq-border bg-hq-surface-muted text-hq-fg-muted"
          aria-hidden
        >
          {icon}
        </div>
      ) : null}
      <h2 className="hq-type-card-title font-display text-hq-fg">{title}</h2>
      {description ? (
        <p className="mt-2 max-w-md hq-type-body text-hq-fg-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}