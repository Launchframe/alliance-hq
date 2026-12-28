"use client";

import { createElement, useMemo } from "react";
import { LayoutGrid, Menu } from "lucide-react";
import { useLinkStatus } from "next/link";
import { useTranslations } from "next-intl";

import { useBeginNavigation } from "@/components/ashed-shell/ShellActivityProvider";
import { Link, usePathname } from "@/i18n/navigation";
import { navPageIcon } from "@/lib/nav/icons";
import {
  findActiveDestination,
  type NavContext,
} from "@/lib/nav/registry";
import {
  resolveMobileQuickNav,
  type MobileQuickNavOptions,
} from "@/lib/nav/mobile-quick-nav";

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

type QuickLinkProps = {
  href: string;
  label: string;
  iconKey: string;
  active: boolean;
};

function QuickLink({ href, label, iconKey, active }: QuickLinkProps) {
  const beginNavigation = useBeginNavigation();
  const { pending } = useLinkStatus();
  const icon = navPageIcon(iconKey);

  return (
    <Link
      href={href}
      onClick={() => beginNavigation()}
      className={cn(
        "flex min-h-[var(--hq-mobile-nav-height)] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium leading-tight transition-colors",
        active
          ? "text-hq-accent"
          : "text-hq-fg-muted hover:text-hq-fg",
        pending && !active && "opacity-70",
      )}
      aria-current={active ? "page" : undefined}
    >
      {icon
        ? createElement(icon, {
            className: cn("h-5 w-5 shrink-0", active && "stroke-[2.25]"),
            "aria-hidden": true,
          })
        : createElement(LayoutGrid, { className: "h-5 w-5", "aria-hidden": true })}
      <span className="max-w-[4.5rem] truncate">{label}</span>
    </Link>
  );
}

type Props = MobileQuickNavOptions & {
  context: NavContext;
  onOpenMenu: () => void;
  menuActive?: boolean;
};

export function MobileBottomNav({
  context,
  onOpenMenu,
  menuActive = false,
  ...visibilityOptions
}: Props) {
  const pathname = usePathname();
  const t = useTranslations("shell");
  const tNav = useTranslations("nav");

  const items = useMemo(
    () => resolveMobileQuickNav(visibilityOptions),
    [visibilityOptions],
  );

  const activeDestination = useMemo(
    () => findActiveDestination(pathname, context),
    [pathname, context],
  );

  if (context === "admin" || items.length === 0) {
    return null;
  }

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-hq-border bg-hq-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      aria-label={t("mobileNavLabel")}
    >
      <div className="mx-auto flex max-w-lg items-stretch justify-around">
        {items.map((item) => (
          <QuickLink
            key={item.destinationId}
            href={item.href}
            label={tNav(item.labelKey)}
            iconKey={item.iconKey}
            active={activeDestination?.id === item.destinationId}
          />
        ))}
        <button
          type="button"
          onClick={onOpenMenu}
          className={cn(
            "flex min-h-[var(--hq-mobile-nav-height)] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium leading-tight transition-colors",
            menuActive
              ? "text-hq-accent"
              : "text-hq-fg-muted hover:text-hq-fg",
          )}
          aria-label={t("openMenu")}
          aria-expanded={menuActive}
          aria-controls="hq-app-shell"
        >
          <Menu className="h-5 w-5 shrink-0" aria-hidden />
          <span>{t("mobileNavMore")}</span>
        </button>
      </div>
    </nav>
  );
}