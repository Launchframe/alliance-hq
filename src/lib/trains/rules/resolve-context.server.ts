import "server-only";

import { and, eq } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import { addCalendarDays } from "@/lib/trains/game-time";
import type {
  ConductorRule,
  LeafConductorRule,
  LeafVipRule,
  VipRule,
} from "@/lib/trains/rules/catalog.shared";
import {
  resolveConductorRule,
  resolveVipRule,
  type ConductorRuleResolveContext,
  type TrainSeasonPhase,
  type TrainWeekRole,
} from "@/lib/trains/rules/resolve.shared";
import {
  DEFAULT_TRAIN_TRACK,
  type TrainTrack,
} from "@/lib/trains/track.shared";
import { scheduleWeekStart } from "@/lib/trains/train-week-calendar.shared";

export function normalizeTrainSeasonPhase(
  value: string | null | undefined,
): TrainSeasonPhase {
  return value === "off_season" ? "off_season" : "season";
}

export function normalizeTrainWeekRole(
  value: string | null | undefined,
): TrainWeekRole | null {
  return value === "push" || value === "economy" ? value : null;
}

/** Alliance season phase for `season_phase_branch` rules. */
export async function loadAllianceTrainSeasonPhase(
  allianceId: string,
): Promise<TrainSeasonPhase> {
  const [row] = await getDb()
    .select({ phase: schema.alliances.trainSeasonPhase })
    .from(schema.alliances)
    .where(eq(schema.alliances.id, allianceId))
    .limit(1);
  return normalizeTrainSeasonPhase(row?.phase);
}

/**
 * Role stamped on the Monday-keyed week before `date`'s week, on the same
 * track. Null when that week has no persisted schedule or was never marked.
 */
export async function loadPreviousWeekRole(input: {
  allianceId: string;
  date: string;
  track?: TrainTrack;
}): Promise<TrainWeekRole | null> {
  const previousWeekStart = addCalendarDays(scheduleWeekStart(input.date), -7);
  const [row] = await getDb()
    .select({ weekRole: schema.trainWeekSchedules.weekRole })
    .from(schema.trainWeekSchedules)
    .where(
      and(
        eq(schema.trainWeekSchedules.allianceId, input.allianceId),
        eq(schema.trainWeekSchedules.weekStart, previousWeekStart),
        eq(
          schema.trainWeekSchedules.track,
          input.track ?? DEFAULT_TRAIN_TRACK,
        ),
      ),
    )
    .limit(1);
  return normalizeTrainWeekRole(row?.weekRole);
}

export type ResolvedRuleBranches = {
  conductorRule: LeafConductorRule | null;
  vipRule: LeafVipRule | null;
  /** True when the painted conductor rule was a branch that resolved to nothing. */
  conductorBranchUnresolved: boolean;
};

/**
 * Unwrap week-role / season-phase branches into the leaf rules that apply to
 * `date`. Only touches the database when a branch is actually painted, so
 * plain-rule days cost nothing extra.
 */
export async function resolveRuleBranchesForDate(input: {
  allianceId: string;
  date: string;
  track?: TrainTrack;
  conductorRule: ConductorRule | null;
  vipRule: VipRule | null;
}): Promise<ResolvedRuleBranches> {
  const needsWeekRole = input.conductorRule?.kind === "week_role_branch";
  const needsSeasonPhase =
    input.conductorRule?.kind === "season_phase_branch" ||
    input.vipRule?.kind === "season_phase_branch";

  const [previousWeekRole, seasonPhase] = await Promise.all([
    needsWeekRole
      ? loadPreviousWeekRole({
          allianceId: input.allianceId,
          date: input.date,
          track: input.track,
        })
      : Promise.resolve<TrainWeekRole | null>(null),
    needsSeasonPhase
      ? loadAllianceTrainSeasonPhase(input.allianceId)
      : Promise.resolve<TrainSeasonPhase>("season"),
  ]);

  const context: ConductorRuleResolveContext = {
    previousWeekRole,
    seasonPhase,
  };
  const conductorRule = resolveConductorRule(input.conductorRule, context);
  return {
    conductorRule,
    vipRule: resolveVipRule(input.vipRule, context),
    conductorBranchUnresolved:
      input.conductorRule != null && conductorRule == null,
  };
}
