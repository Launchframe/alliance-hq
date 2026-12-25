import { describe, expect, it } from "vitest";

import { resolveMobileQuickNav } from "@/lib/nav/mobile-quick-nav";

const baseVisibility = {
  permissions: new Set(["members:read", "scores:read", "members:write"]),
  hasAllianceMemberLink: true,
  operatingMode: "ashed" as const,
  canUseAshedEmbeds: true,
  showAshedPages: true,
  showVideoQueue: false,
  showVideoJobsOps: false,
  showVideoProcessorsNav: false,
  showTeamAccess: false,
  showAdminPortal: false,
  isPlatformMaintainer: false,
};

describe("resolveMobileQuickNav", () => {
  it("returns up to four quick links in guild-friendly order", () => {
    const items = resolveMobileQuickNav(baseVisibility);
    expect(items.map((item) => item.destinationId)).toEqual([
      "dashboard",
      "members",
      "trains",
      "vs-performance",
    ]);
  });

  it("omits VS when scores:read is missing", () => {
    const items = resolveMobileQuickNav({
      ...baseVisibility,
      permissions: new Set(["members:read"]),
    });
    expect(items.map((item) => item.destinationId)).toEqual([
      "dashboard",
      "members",
      "trains",
      "activity",
    ]);
  });
});