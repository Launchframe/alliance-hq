import { describe, expect, it } from "vitest";

import {
  DAY_RULE_MENU_GROUPS,
  DAY_RULE_PALETTE,
  dayRuleMenuSections,
} from "@/lib/trains/rules/palette.shared";

const MENU_ORDER = [
  "free_choice",
  "vs_top_n",
  "pif_weekday",
  "economic_victory",
  "thp_week_gain",
  "thp_week_pct_gain",
  "pif_heavy_hitter",
  "vr_top_n",
  "r4_rotation",
  "heavy_hitter_pool",
  "r3_lottery",
  "r3_award",
  "donations_top",
  "donations_top_n",
  "alliance_star_mvp",
  "recognition",
  "storm_award",
  "storm_top",
  "event_scores",
] as const;

describe("day rule menu groups", () => {
  it("lists every paintable rule once, in the officer menu order", () => {
    const ids = dayRuleMenuSections().flatMap((section) =>
      section.entries.map((entry) => entry.id),
    );
    expect(ids).toEqual([...MENU_ORDER]);
    expect(new Set(ids)).toEqual(new Set(DAY_RULE_PALETTE.map((entry) => entry.id)));
  });

  it("keeps Free choice ungrouped and names the rest", () => {
    expect(DAY_RULE_MENU_GROUPS[0]?.id).toBeNull();
    expect(
      DAY_RULE_MENU_GROUPS.slice(1).map((group) => group.id),
    ).toEqual([
      "vsSaveDays",
      "power",
      "rankPools",
      "donations",
      "awards",
      "storm",
      "events",
    ]);
  });
});
