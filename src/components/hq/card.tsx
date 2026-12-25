import type { HTMLAttributes, ReactNode } from "react";

import { hqCn } from "./hq-cn";

type CardProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  /** When true, omit default inner padding (caller controls spacing). */
  bare?: boolean;
};

const cardShell = "hq-surface-card text-hq-fg";

export function Card({
  children,
  className,
  bare = false,
  ...props
}: CardProps) {
  return (
    <div
      className={hqCn(cardShell, !bare && "p-5", className)}
      {...props}
    >
      {children}
    </div>
  );
}

/** Raised Alliance HQ surface — same tokens as Card with stronger lift shadow. */
export function HqCard({
  children,
  className,
  bare = false,
  ...props
}: CardProps) {
  return (
    <div
      className={hqCn(
        cardShell,
        "shadow-[var(--hq-lift)]",
        !bare && "p-5",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}