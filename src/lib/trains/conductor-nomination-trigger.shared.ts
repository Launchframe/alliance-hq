/**
 * When auto-nomination may run for a train day.
 * Distinct from classifyVsDataNeed (guided upload UX).
 */

import type { ConductorRule } from "@/lib/trains/rules/catalog.shared";
import {
  conductorRuleIsManualAward,
} from "@/lib/trains/rules/derive.shared";
import {
  resolveNominationTopBoard,
  scoreDateForTrainDay,
} from "@/lib/trains/train-day-context.shared";

export type ConductorNominationTrigger =
  | { mode: "score_upload"; kind: "prior_day_vs" | "vr"; scoreDate: string }
  | { mode: "scheduled_reset"; anchor: "day_before_train" }
  | { mode: "manual" };

export type ResolveConductorNominationTriggerInput = {
  /**
   * Prefer a resolved leaf rule. Callers that still hold a painted
   * `week_role_branch` / `season_phase_branch` should unwrap first — unresolved
   * branches are treated as officer-driven.
   */
  rule: ConductorRule | null;
  trainDate: string;
  leadDays?: number;
  /** Rule painted on the VS score reference date when lead time ≥ 1. */
  scoreDayRule?: ConductorRule | null;
};

export function resolveConductorNominationTrigger(
  input: ResolveConductorNominationTriggerInput,
): ConductorNominationTrigger {
  const leadDays = input.leadDays ?? 0;
  const rule = input.rule;

  // Free choice, manual awards, and donation boards are officer-driven.
  if (!rule) return { mode: "manual" };
  if (conductorRuleIsManualAward(rule)) return { mode: "manual" };
  if (rule.kind === "donations_top" || rule.kind === "donations_top_n") {
    return { mode: "manual" };
  }
  // Unresolved week/season branches need an officer (or a resolved leaf).
  if (rule.kind === "week_role_branch" || rule.kind === "season_phase_branch") {
    return { mode: "manual" };
  }

  const scoreDate = scoreDateForTrainDay(input.trainDate, leadDays);
  const topBoard = resolveNominationTopBoard({
    trainRule: rule,
    leadDays,
    scoreDayRule: input.scoreDayRule,
  });
  if (topBoard?.kind === "vr") {
    return { mode: "score_upload", kind: "vr", scoreDate };
  }
  if (topBoard?.kind === "vs" || rule.kind === "economic_victory") {
    return { mode: "score_upload", kind: "prior_day_vs", scoreDate };
  }

  // Pools, Price Is Freight, and THP week gain: winner is not VS/VR
  // score-upload gated, so nomination runs on the scheduled reset.
  return { mode: "scheduled_reset", anchor: "day_before_train" };
}
