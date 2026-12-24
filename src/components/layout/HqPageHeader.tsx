import type { ReactNode } from "react";

import { Link } from "@/i18n/navigation";

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

type Props = {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  backHref?: string;
  backLabel?: string;
  className?: string;
};

export function HqPageHeader({
  title,
  description,
  actions,
  backHref,
  backLabel,
  className,
}: Props) {
  return (
    <header
      className={cn(
        "flex min-w-0 flex-col gap-3 border-b border-hq-border pb-4 sm:flex-row sm:items-start sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0 flex-1 space-y-1">
        {backHref ? (
          <Link
            href={backHref}
            className="inline-flex text-sm font-medium text-hq-accent hover:underline"
          >
            {backLabel ?? "←"}
          </Link>
        ) : null}
        <h1 className="text-xl font-semibold tracking-tight text-hq-fg sm:text-2xl">
          {title}
        </h1>
        {description ? (
          <p className="text-sm leading-relaxed text-hq-fg-muted">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}