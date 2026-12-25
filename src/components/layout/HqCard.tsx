import type { ReactNode } from "react";

import { HQ_CARD_SURFACE } from "@/components/layout/hq-layout.shared";

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

type Props = {
  children: ReactNode;
  className?: string;
  /** When true, omit default padding (for tables or full-bleed media). */
  bleed?: boolean;
  as?: "div" | "section" | "article";
};

export function HqCard({
  children,
  className,
  bleed = false,
  as: Component = "div",
}: Props) {
  return (
    <Component
      className={cn(
        HQ_CARD_SURFACE,
        !bleed && "p-4 sm:p-5",
        className,
      )}
    >
      {children}
    </Component>
  );
}