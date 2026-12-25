import type { ReactNode } from "react";

import { hqCn } from "./hq-cn";

type Props = {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
};

export function HqPageHeader({
  title,
  description,
  actions,
  className,
}: Props) {
  return (
    <header
      className={hqCn(
        "flex flex-wrap items-start justify-between gap-4",
        className,
      )}
    >
      <div className="min-w-0 space-y-1">
        <h1 className="hq-type-display font-display text-hq-fg">{title}</h1>
        {description ? (
          <p className="hq-type-body max-w-3xl text-hq-fg-muted">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}