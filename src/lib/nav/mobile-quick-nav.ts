import type { NavVisibilityOptions } from "@/lib/nav/registry";
import { destinationById, destinationIsVisible } from "@/lib/nav/registry";

export type MobileQuickNavItem = {
  destinationId: string;
  href: string;
  labelKey: string;
  iconKey: string;
};

const MOBILE_QUICK_NAV_ORDER: Array<{
  destinationId: string;
  /** When set, skip this slot if the user lacks the permission. */
  requiredPermission?: string;
}> = [
  { destinationId: "dashboard" },
  { destinationId: "members" },
  { destinationId: "trains" },
  { destinationId: "vs-performance", requiredPermission: "scores:read" },
  { destinationId: "activity" },
];

export type MobileQuickNavOptions = NavVisibilityOptions;

export function resolveMobileQuickNav(
  options: MobileQuickNavOptions,
): MobileQuickNavItem[] {
  const permissions =
    options.permissions instanceof Set
      ? options.permissions
      : new Set(options.permissions);
  const result: MobileQuickNavItem[] = [];

  for (const slot of MOBILE_QUICK_NAV_ORDER) {
    if (
      slot.requiredPermission &&
      !permissions.has(slot.requiredPermission)
    ) {
      continue;
    }
    const destination = destinationById(slot.destinationId);
    if (!destination) continue;
    if (!destinationIsVisible(destination, options)) continue;
    result.push({
      destinationId: destination.id,
      href: destination.href,
      labelKey: destination.labelKey,
      iconKey: destination.iconKey,
    });
    if (result.length >= 4) break;
  }

  return result;
}
