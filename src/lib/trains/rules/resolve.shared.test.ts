import { describe, expect, it } from "vitest";

import type {
  ConductorRule,
  VipRule,
} from "@/lib/trains/rules/catalog.shared";
import {
  resolveConductorRule,
  resolveVipRule,
  weekRoleForPresetKey,
} from "@/lib/trains/rules/resolve.shared";

const weekRoleBranch: ConductorRule = {
  kind: "week_role_branch",
  push: { kind: "thp_week_gain" },
  economy: { kind: "recognition" },
};

const seasonBranch: ConductorRule = {
  kind: "season_phase_branch",
  season: { kind: "donations_top" },
  offSeason: { kind: "recognition" },
};

describe("resolveConductorRule", () => {
  it("passes leaf rules and null through untouched", () => {
    const leaf: ConductorRule = { kind: "donations_top" };
    expect(
      resolveConductorRule(leaf, { previousWeekRole: null, seasonPhase: "season" }),
    ).toBe(leaf);
    expect(
      resolveConductorRule(null, { previousWeekRole: "push", seasonPhase: "season" }),
    ).toBeNull();
  });

  it("picks the week-role leaf from the previous week and never guesses", () => {
    expect(
      resolveConductorRule(weekRoleBranch, {
        previousWeekRole: "push",
        seasonPhase: "season",
      }),
    ).toEqual({ kind: "thp_week_gain" });
    expect(
      resolveConductorRule(weekRoleBranch, {
        previousWeekRole: "economy",
        seasonPhase: "season",
      }),
    ).toEqual({ kind: "recognition" });
    expect(
      resolveConductorRule(weekRoleBranch, {
        previousWeekRole: null,
        seasonPhase: "season",
      }),
    ).toBeNull();
  });

  it("picks the season-phase leaf", () => {
    expect(
      resolveConductorRule(seasonBranch, {
        previousWeekRole: null,
        seasonPhase: "season",
      }),
    ).toEqual({ kind: "donations_top" });
    expect(
      resolveConductorRule(seasonBranch, {
        previousWeekRole: null,
        seasonPhase: "off_season",
      }),
    ).toEqual({ kind: "recognition" });
  });
});

describe("resolveVipRule", () => {
  const branch: VipRule = {
    kind: "season_phase_branch",
    season: null,
    offSeason: { kind: "donations_second" },
  };

  it("returns a null leaf when the season branch leaves the VIP to the conductor", () => {
    expect(resolveVipRule(branch, { seasonPhase: "season" })).toBeNull();
    expect(resolveVipRule(branch, { seasonPhase: "off_season" })).toEqual({
      kind: "donations_second",
    });
  });

  it("passes plain rules through", () => {
    const rule: VipRule = { kind: "none" };
    expect(resolveVipRule(rule, { seasonPhase: "season" })).toBe(rule);
    expect(resolveVipRule(null, { seasonPhase: "season" })).toBeNull();
  });
});

describe("weekRoleForPresetKey", () => {
  it("marks VS push presets as push and save/economy presets as economy", () => {
    for (const key of [
      "competition_week",
      "vs_push_week",
      "vs_push_week_lead_time",
    ]) {
      expect(weekRoleForPresetKey(key), key).toBe("push");
    }
    for (const key of ["save_week", "economy_week"]) {
      expect(weekRoleForPresetKey(key), key).toBe("economy");
    }
  });

  it("leaves every other preset (and custom weeks) unmarked", () => {
    for (const key of [
      "price_is_right",
      "r3_recognition",
      "r4_train_week",
      "donations_week",
      "second_train_week",
      "custom",
      null,
      undefined,
    ]) {
      expect(weekRoleForPresetKey(key), String(key)).toBeNull();
    }
  });
});
