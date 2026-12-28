/**
 * Shared layout class strings for Alliance HQ pages.
 * Shell chrome (`AshedShell`) owns outer padding; pages use these for width and rhythm only.
 */

export const HQ_PAGE_WIDTH = {
  full: "max-w-none",
  wide: "max-w-7xl",
  content: "max-w-5xl",
  reading: "max-w-3xl",
  narrow: "max-w-lg",
} as const;

export type HqPageWidth = keyof typeof HQ_PAGE_WIDTH;

export const HQ_PAGE_STACK = "flex min-w-0 w-full flex-col gap-6";

export const HQ_CARD_SURFACE =
  "rounded-xl border border-hq-border bg-hq-surface shadow-sm";

export const HQ_TOUCH_TARGET =
  "inline-flex min-h-11 min-w-11 items-center justify-center";