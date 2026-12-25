import type { ReactNode } from "react";

import {
  hqStatusPillClassName,
  type HqStatusPillVariant,
} from "./hq-status-pill.shared";

type Props = {
  variant: HqStatusPillVariant;
  children: ReactNode;
  className?: string;
};

export function HqStatusPill({ variant, children, className }: Props) {
  return (
    <span className={hqStatusPillClassName(variant, className)}>
      {children}
    </span>
  );
}