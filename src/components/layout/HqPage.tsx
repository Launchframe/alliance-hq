import type { ReactNode } from "react";

import {
  HQ_PAGE_STACK,
  HQ_PAGE_WIDTH,
  type HqPageWidth,
} from "@/components/layout/hq-layout.shared";

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

type Props = {
  children: ReactNode;
  className?: string;
  width?: HqPageWidth;
  id?: string;
};

/** Canonical page content column inside `AshedShell` main. */
export function HqPage({
  children,
  className,
  width = "full",
  id,
}: Props) {
  return (
    <div
      id={id}
      className={cn(
        "mx-auto min-w-0 w-full",
        HQ_PAGE_WIDTH[width],
        HQ_PAGE_STACK,
        className,
      )}
    >
      {children}
    </div>
  );
}