"use client";

import * as React from "react";

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "accent" | "ghost" | "outline" | "destructive";
  size?: "default" | "icon" | "sm";
};

const variantClasses: Record<NonNullable<ButtonProps["variant"]>, string> = {
  default: "bg-hq-success text-white shadow-sm hover:bg-hq-success-hover",
  accent: "bg-hq-accent text-white shadow-sm hover:opacity-90",
  ghost: "bg-transparent text-hq-fg shadow-none hover:bg-hq-surface-muted",
  outline:
    "border border-hq-border bg-hq-surface text-hq-fg shadow-none hover:bg-hq-surface-muted",
  destructive:
    "bg-hq-danger-emphasis text-white shadow-sm hover:bg-hq-danger",
};

const sizeClasses: Record<NonNullable<ButtonProps["size"]>, string> = {
  default: "min-h-11 px-4 py-2 text-sm",
  sm: "min-h-9 px-3 text-xs",
  icon: "h-11 w-11 p-0",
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
      className={`inline-flex items-center justify-center rounded-xl font-medium shadow-sm transition disabled:opacity-50 ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    />
  );
}
