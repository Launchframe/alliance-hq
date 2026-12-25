"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";

import { usePathname } from "@/i18n/navigation";
import {
  findActiveDestination,
  findActiveFamily,
  type NavContext,
} from "@/lib/nav/registry";

type Props = {
  context: NavContext;
};

export function ShellPageTitle({ context }: Props) {
  const pathname = usePathname();
  const tNav = useTranslations("nav");

  const { destination, familyLabel } = useMemo(() => {
    const destination = findActiveDestination(pathname, context);
    const family = destination?.familyId
      ? findActiveFamily(pathname, context)
      : null;
    return {
      destination,
      familyLabel: family ? tNav(family.labelKey) : null,
    };
  }, [pathname, context, tNav]);

  if (!destination) {
    return null;
  }

  const title = tNav(destination.labelKey);

  return (
    <div className="min-w-0 flex-1 lg:hidden">
      {familyLabel ? (
        <p className="truncate text-[11px] font-medium uppercase tracking-wide text-hq-fg-subtle">
          {familyLabel}
        </p>
      ) : null}
      <p className="truncate text-sm font-semibold text-hq-fg">{title}</p>
    </div>
  );
}