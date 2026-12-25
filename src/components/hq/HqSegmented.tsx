"use client";

import { hqCn } from "./hq-cn";

export type HqSegmentedOption<T extends string> = {
  value: T;
  label: string;
};

type Props<T extends string> = {
  value: T;
  options: HqSegmentedOption<T>[];
  onChange: (next: T) => void;
  ariaLabel: string;
  fullWidth?: boolean;
  className?: string;
};

export function HqSegmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  fullWidth = false,
  className,
}: Props<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={hqCn(
        "inline-flex gap-1 rounded-hq-md border border-hq-border bg-hq-canvas p-1 shadow-[var(--hq-lift-subtle)]",
        fullWidth && "flex w-full",
        className,
      )}
    >
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={hqCn(
              "hq-btn-tactile min-h-10 rounded-[calc(var(--hq-radius-md)-2px)] px-4 text-sm font-semibold transition",
              fullWidth && "flex-1",
              active
                ? "bg-hq-action text-hq-action-fg shadow-[var(--hq-lift-subtle)]"
                : "bg-transparent text-hq-fg-muted shadow-none hover:bg-hq-surface-muted hover:text-hq-fg",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}