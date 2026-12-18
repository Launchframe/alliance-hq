import type {
  ConductorRule,
  LeafConductorRule,
  LeafVipRule,
  VipRule,
} from "@/lib/trains/rules/catalog.shared";

/** Prior week template role for Construction day branching. */
export type TrainWeekRole = "push" | "economy";

/** Alliance season phase for Buster day branching. */
export type TrainSeasonPhase = "season" | "off_season";

export type ConductorRuleResolveContext = {
  /** Previous Monday week's stamped role, when known. */
  previousWeekRole: TrainWeekRole | null;
  seasonPhase: TrainSeasonPhase;
};

/**
 * Unwrap week-role / season-phase branches into the leaf rule that applies
 * today. Unmarked previous-week roles leave `week_role_branch` unresolved
 * (null) so officers pick manually instead of guessing.
 */
export function resolveConductorRule(
  rule: ConductorRule | null,
  context: ConductorRuleResolveContext,
): LeafConductorRule | null {
  if (!rule) return null;
  if (rule.kind === "week_role_branch") {
    if (context.previousWeekRole === "push") return rule.push;
    if (context.previousWeekRole === "economy") return rule.economy;
    return null;
  }
  if (rule.kind === "season_phase_branch") {
    return context.seasonPhase === "off_season" ? rule.offSeason : rule.season;
  }
  return rule;
}

export function resolveVipRule(
  rule: VipRule | null,
  context: Pick<ConductorRuleResolveContext, "seasonPhase">,
): LeafVipRule | null {
  if (!rule) return null;
  if (rule.kind === "season_phase_branch") {
    const leaf =
      context.seasonPhase === "off_season" ? rule.offSeason : rule.season;
    return leaf;
  }
  return rule;
}

export function isWeekRoleBranch(
  rule: ConductorRule | null,
): rule is Extract<ConductorRule, { kind: "week_role_branch" }> {
  return rule?.kind === "week_role_branch";
}

export function isSeasonPhaseBranch(
  rule: ConductorRule | VipRule | null,
): rule is Extract<
  ConductorRule | VipRule,
  { kind: "season_phase_branch" }
> {
  return rule?.kind === "season_phase_branch";
}

export function weekRoleForPresetKey(
  presetKey: string | null | undefined,
): TrainWeekRole | null {
  if (
    presetKey === "competition_week" ||
    presetKey === "vs_push_week" ||
    presetKey === "vs_push_week_lead_time"
  ) {
    return "push";
  }
  if (presetKey === "save_week" || presetKey === "economy_week") {
    return "economy";
  }
  return null;
}
