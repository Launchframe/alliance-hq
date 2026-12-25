"use client";

import * as React from "react";

export type ButtonVariant =
  | "default"
  | "primary"
  | "confirm"
  | "secondary"
  | "ghost"
  | "outline"
  | "destructive"
  | "discord";

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "default" | "icon" | "sm";
};

const tactileBase =
  "hq-btn-tactile inline-flex items-center justify-center font-medium transition disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hq-info focus-visible:ring-offset-2 focus-visible:ring-offset-hq-canvas";

const variantClasses: Record<ButtonVariant, string> = {
  default:
    "border border-transparent bg-hq-action text-hq-action-fg hover:bg-hq-action-hover active:bg-hq-action-active",
  primary:
    "border border-transparent bg-hq-action text-hq-action-fg hover:bg-hq-action-hover active:bg-hq-action-active",
  confirm:
    "border border-transparent bg-hq-success text-hq-action-fg hover:bg-hq-success-hover",
  secondary:
    "border border-hq-border bg-hq-surface-muted text-hq-fg hover:bg-hq-border/60",
  ghost:
    "border border-hq-border/70 bg-transparent text-hq-fg shadow-none hover:border-hq-border hover:bg-hq-surface-muted",
  outline:
    "border border-hq-border bg-transparent text-hq-fg shadow-none hover:bg-hq-surface-muted",
  destructive:
    "border border-transparent bg-hq-danger-fill text-white hover:bg-hq-danger-fill-hover",
  discord:
    "border border-transparent bg-hq-discord text-white hover:bg-hq-discord-hover",
};

const sizeClasses: Record<NonNullable<ButtonProps["size"]>, string> = {
  default: "min-h-[44px] px-4 py-2 text-sm",
  sm: "min-h-8 h-8 px-3 text-xs",
  icon: "min-h-[44px] h-11 w-11 p-0",
};

export function Button({
  variant = "default",
  size = "default",
  className = "",
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`${tactileBase} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    />
  );
}