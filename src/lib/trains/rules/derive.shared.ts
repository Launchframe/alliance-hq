import type { PoolType } from "@/lib/trains/types";
import { getServerDayOfWeek } from "@/lib/trains/game-time";
import {
  clampTrainConductorLeadTimeDays,
  vsScoreReferenceDate,
} from "@/lib/trains/vs-week-days.shared";
import type { ConductorRule, VipRule } from "@/lib/trains/rules/catalog.shared";

/**
 * Everything derived from a rule lives here: which day supplies its data,
 * whether it can be satisfied at all, what the wheel spins, and who is
 * eligible. Callers ask this module instead of re-deriving from mechanism
 * strings, paint templates, and weekday special cases.
 */

export type PoolSpinSource = { kind: "pool"; poolType: PoolType };
export type VsLeaderboardSpinSource = { kind: "vs_leaderboard"; topN: number };
/** Everyone above a prior-day VS score (VIP only). */
export type VsMinScoreSpinSource = { kind: "vs_min_score"; minScore: number };
export type VrLeaderboardSpinSource = { kind: "vr_leaderboard"; topN: number };
export type DonationsLeaderboardSpinSource = {
  kind: "donations_leaderboard";
  rank: 1 | 2;
};
export type DonationsTopNSpinSource = {
  kind: "donations_top_n";
  topN: number;
  window: "previous_week" | "score_day";
};
export type ThpWeekGainSpinSource = { kind: "thp_week_gain" };
export type ThpWeekPctGainSpinSource = {
  kind: "thp_week_pct_gain";
  topN: 1 | 3 | 5 | 10;
};
export type StormTopSpinSource = {
  kind: "storm_top";
  event: "desert_storm" | "canyon_storm";
  team: "A" | "B";
  category: "total" | "capture" | "gathering" | "kills";
  topN: 1;
};
/** Equal raffle above the median of members who cleared the alliance VS minimum. */
export type EconomicVictorySpinSource = { kind: "economic_victory" };
/**
 * Event-rules board. Carries the full source/policy identity so two rules
 * pointing at different occurrences, boards, teams, or scopes never share a
 * candidate set.
 */
export type EventLeaderboardSpinSource = {
  kind: "event_leaderboard";
  rule: Extract<ConductorRule | VipRule, { kind: "event_scores" }>;
};
/** Price Is Freight weekday raffle — with replacement, not a depleting pool. */
export type PriceIsRightWeekdaySpinSource = { kind: "price_is_right_raffle" };
/** Price Is Freight max-ticket draw — with replacement, not a depleting pool. */
export type PriceIsRightHeavyHitterSpinSource = {
  kind: "price_is_right_heavy_hitter";
};

export type SpinSource =
  | PoolSpinSource
  | VsLeaderboardSpinSource
  | VsMinScoreSpinSource
  | VrLeaderboardSpinSource
  | DonationsLeaderboardSpinSource
  | DonationsTopNSpinSource
  | ThpWeekGainSpinSource
  | ThpWeekPctGainSpinSource
  | StormTopSpinSource
  | EconomicVictorySpinSource
  | EventLeaderboardSpinSource
  | PriceIsRightWeekdaySpinSource
  | PriceIsRightHeavyHitterSpinSource
  | null;

/** Sunday is the VS break — no match scores are produced. */
export const VS_BREAK_DOW = 0;

export function isVsMatchDay(dow: number): boolean {
  return dow >= 1 && dow <= 6;
}

export type RuleSourceDay =
  /** Rule reads a specific calendar day's scores (VS, donations). */
  | { kind: "score_day"; date: string }
  /** Rule reads roster / season state — no per-day source. */
  | { kind: "none" };

/** True when the rule's data comes from a VS match day's scores. */
export function conductorRuleUsesVsScores(
  rule: ConductorRule | null,
): boolean {
  if (!rule) return false;
  if (rule.kind === "week_role_branch" || rule.kind === "season_phase_branch") {
    return (
      conductorRuleUsesVsScores(rule.kind === "week_role_branch" ? rule.push : rule.season) ||
      conductorRuleUsesVsScores(
        rule.kind === "week_role_branch" ? rule.economy : rule.offSeason,
      )
    );
  }
  return (
    rule.kind === "vs_top_n" ||
    rule.kind === "price_is_freight" ||
    rule.kind === "economic_victory"
  );
}

/** True when the rule reads the prior scoring day at all (VS or donations). */
export function conductorRuleUsesScoreDay(rule: ConductorRule | null): boolean {
  if (!rule) return false;
  if (rule.kind === "donations_top") return true;
  if (rule.kind === "donations_top_n" && rule.window === "score_day") return true;
  return conductorRuleUsesVsScores(rule);
}

/**
 * Which calendar day supplies this rule's data.
 *
 * Lead time shifts the source day, never the rule's slot: with lead 0 a train
 * day reads T−1, with lead 1 it reads T−2. See `vsScoreReferenceDate`.
 */
export function conductorRuleSourceDay(
  rule: ConductorRule | null,
  trainDate: string,
  leadDays = 0,
): RuleSourceDay {
  if (!conductorRuleUsesScoreDay(rule)) return { kind: "none" };
  return { kind: "score_day", date: vsScoreReferenceDate(trainDate, leadDays) };
}

export function vipRuleSourceDay(
  rule: VipRule | null,
  trainDate: string,
  leadDays = 0,
): RuleSourceDay {
  if (!vipRuleUsesScoreDay(rule)) return { kind: "none" };
  return { kind: "score_day", date: vsScoreReferenceDate(trainDate, leadDays) };
}

export function vipRuleUsesVsScores(rule: VipRule | null): boolean {
  if (!rule) return false;
  if (rule.kind === "season_phase_branch") {
    return (
      vipRuleUsesVsScores(rule.season) || vipRuleUsesVsScores(rule.offSeason)
    );
  }
  return rule.kind === "vs_top_n" || rule.kind === "vs_min_score";
}

function vipRuleUsesScoreDay(rule: VipRule | null): boolean {
  if (!rule) return false;
  if (rule.kind === "donations_second") return true;
  if (rule.kind === "donations_top_n" && rule.window === "score_day") return true;
  if (rule.kind === "season_phase_branch") {
    return (
      vipRuleUsesScoreDay(rule.season) || vipRuleUsesScoreDay(rule.offSeason)
    );
  }
  return vipRuleUsesVsScores(rule);
}

export type RuleValidity =
  | { ok: true }
  | { ok: false; reason: "source_day_not_vs_day"; sourceDow: number };

/**
 * Can this rule be satisfied on this weekday, given the alliance's lead time?
 *
 * VS-sourced rules need their source day to be a VS match day. With lead 0 a
 * Monday train day reads Sunday and has no scores; with lead 1 the same gap
 * lands on Tuesday. This is computed, never encoded in a template name.
 *
 * Advisory only — officers may knowingly paint the day and pick manually.
 */
export function validateConductorRuleOnWeekday(
  rule: ConductorRule | null,
  trainDow: number,
  leadDays = 0,
): RuleValidity {
  if (!conductorRuleUsesVsScores(rule)) return { ok: true };
  const lead = clampTrainConductorLeadTimeDays(leadDays);
  const sourceDow = (((trainDow - 1 - lead) % 7) + 7) % 7;
  if (isVsMatchDay(sourceDow)) return { ok: true };
  return { ok: false, reason: "source_day_not_vs_day", sourceDow };
}

export function validateConductorRuleOnDate(
  rule: ConductorRule | null,
  trainDate: string,
  leadDays = 0,
): RuleValidity {
  return validateConductorRuleOnWeekday(
    rule,
    getServerDayOfWeek(trainDate),
    leadDays,
  );
}

export function spinSourceForConductorRule(
  rule: ConductorRule | null,
): SpinSource {
  if (!rule) return null;
  switch (rule.kind) {
    case "vs_top_n":
      return { kind: "vs_leaderboard", topN: rule.topN };
    case "vr_top_n":
      return { kind: "vr_leaderboard", topN: rule.topN };
    case "rank_pool":
      return { kind: "pool", poolType: rule.pool };
    case "price_is_freight":
      return rule.board === "heavy_hitter"
        ? { kind: "price_is_right_heavy_hitter" }
        : { kind: "price_is_right_raffle" };
    case "donations_top":
      return { kind: "donations_leaderboard", rank: 1 };
    case "donations_top_n":
      return {
        kind: "donations_top_n",
        topN: rule.topN,
        window: rule.window,
      };
    case "thp_week_gain":
      return { kind: "thp_week_gain" };
    case "thp_week_pct_gain":
      return { kind: "thp_week_pct_gain", topN: rule.topN };
    case "storm_top":
      return {
        kind: "storm_top",
        event: rule.event,
        team: rule.team,
        category: rule.category,
        topN: rule.topN,
      };
    case "economic_victory":
      return { kind: "economic_victory" };
    case "recognition":
    case "alliance_star_mvp":
    case "storm_award":
    case "week_role_branch":
    case "season_phase_branch":
      return null;
    case "event_top_x":
      return { kind: "pool", poolType: "event_top_x" };
    case "event_scores":
      return { kind: "event_leaderboard", rule };
  }
}

export function spinSourceForVipRule(rule: VipRule | null): SpinSource {
  if (!rule || rule.kind === "none") return null;
  if (rule.kind === "donations_second") {
    return { kind: "donations_leaderboard", rank: 2 };
  }
  if (rule.kind === "donations_top_n") {
    return {
      kind: "donations_top_n",
      topN: rule.topN,
      window: rule.window,
    };
  }
  if (rule.kind === "vs_top_n") {
    return { kind: "vs_leaderboard", topN: rule.topN };
  }
  if (rule.kind === "vs_min_score") {
    return { kind: "vs_min_score", minScore: rule.minScore };
  }
  if (rule.kind === "event_scores") {
    return { kind: "event_leaderboard", rule };
  }
  if (rule.kind === "thp_week_pct_gain") {
    return { kind: "thp_week_pct_gain", topN: rule.topN };
  }
  if (rule.kind === "storm_top") {
    return {
      kind: "storm_top",
      event: rule.event,
      team: rule.team,
      category: rule.category,
      topN: rule.topN,
    };
  }
  if (
    rule.kind === "storm_award" ||
    rule.kind === "recognition" ||
    rule.kind === "season_phase_branch"
  ) {
    return null;
  }
  return { kind: "pool", poolType: "event_top_x" };
}

/** Depleting pool backing this rule, when it has one. */
export function conductorRulePoolType(
  rule: ConductorRule | null,
): PoolType | null {
  if (!rule) return null;
  if (rule.kind === "rank_pool") return rule.pool;
  if (rule.kind === "event_top_x") return "event_top_x";
  return null;
}

export function vipRulePoolType(rule: VipRule | null): PoolType | null {
  return rule?.kind === "event_top_x" ? "event_top_x" : null;
}

/**
 * Price Is Freight draws with replacement — they never seed, mark, or reseed
 * `conductor_pool_entries`, unlike the depleting rank pools.
 */
export function conductorRuleUsesPriceIsFreightRoll(
  rule: ConductorRule | null,
): boolean {
  return rule?.kind === "price_is_freight";
}

/** Conductor VS/donation minimums apply to Price Is Freight paints only. */
export function conductorRuleAppliesMinimums(
  rule: ConductorRule | null,
): boolean {
  return conductorRuleUsesPriceIsFreightRoll(rule);
}

/** Top VS / VR scope 1 resolves to a single member — assigned, not spun. */
export function conductorRuleIsAutomatic(rule: ConductorRule | null): boolean {
  if (!rule) return false;
  if (rule.kind === "donations_top") return true;
  if (rule.kind === "thp_week_gain") return true;
  if (rule.kind === "thp_week_pct_gain" && rule.topN === 1) return true;
  if (rule.kind === "storm_top") return true;
  if (rule.kind === "donations_top_n" && rule.topN === 1) return true;
  return (
    (rule.kind === "vs_top_n" || rule.kind === "vr_top_n") && rule.topN === 1
  );
}

/** Officer award — no wheel. Recognition / Alliance Star / storm awards. */
export function conductorRuleIsManualAward(rule: ConductorRule | null): boolean {
  if (!rule) return false;
  if (rule.kind === "rank_pool" && rule.draw === "manual") return true;
  return (
    rule.kind === "recognition" ||
    rule.kind === "alliance_star_mvp" ||
    rule.kind === "storm_award"
  );
}

export function conductorRuleNeedsWheel(rule: ConductorRule | null): boolean {
  if (!rule) return false;
  if (conductorRuleIsAutomatic(rule)) return false;
  if (conductorRuleIsManualAward(rule)) return false;
  // Unresolved branches need an officer pick, not a wheel.
  if (rule.kind === "week_role_branch" || rule.kind === "season_phase_branch") {
    return false;
  }
  return true;
}

export function canSpinConductorForRule(
  rule: ConductorRule | null,
  locked: boolean,
): boolean {
  if (locked) return false;
  return conductorRuleNeedsWheel(rule);
}

/**
 * VS Save Days (Price Is Freight weekday) with a free-choice VIP:
 * one conductor spin also draws the VIP from that same list, before lock.
 */
export function conductorRuleDrawsPairedVip(input: {
  conductorRule: ConductorRule | null;
  vipRule: VipRule | null;
}): boolean {
  return (
    input.conductorRule?.kind === "price_is_freight" &&
    input.conductorRule.board === "weekday" &&
    input.vipRule == null
  );
}

/**
 * VIP wheel eligibility by rule. Requires an assigned conductor; manual VIP
 * pick uses the same gate via `hasValidConductor` at call sites.
 */
export function canSpinVipForRule(
  rule: VipRule | null,
  hasConductor = true,
): boolean {
  if (!hasConductor) return false;
  if (!rule || rule.kind === "none") return false;
  if (
    rule.kind === "storm_award" ||
    rule.kind === "recognition" ||
    rule.kind === "season_phase_branch"
  ) {
    return false;
  }
  return (
    rule.kind === "donations_second" ||
    rule.kind === "donations_top_n" ||
    rule.kind === "vs_top_n" ||
    rule.kind === "vs_min_score" ||
    rule.kind === "thp_week_pct_gain" ||
    rule.kind === "storm_top" ||
    rule.kind === "event_top_x" ||
    rule.kind === "event_scores"
  );
}

/**
 * Officer manual VIP pick is always available once a conductor is assigned.
 * A VIP rule only decides whether the wheel spins. Free choice and "no VIP
 * rule" still record a member, or an explicit absence.
 */
export function supportsManualVipPickForRule(_rule: VipRule | null): boolean {
  return true;
}

function rankEligibleForPool(pool: string, rank: number | null): boolean {
  if (pool === "heavy_hitter") return true;
  if (rank == null) return false;
  if (pool === "r3") return rank === 3;
  if (pool === "r4_plus") return rank >= 4;
  return false;
}

/**
 * Paint-time eligibility: may we keep an assigned conductor when the day's
 * rule changes?
 *
 * **Fail open.** Only rank is checked, and only when rank *is* the rule. A
 * leaderboard we cannot see (VS / VR / event / max-ticket list) must never
 * produce a false "this member is ineligible" gate — that regression pulled a
 * valid on-roster conductor off the day. Spin time still enforces the board.
 */
export function isMemberEligibleForConductorRule(input: {
  memberId: string | null | undefined;
  onRoster: boolean;
  allianceRank: number | null | undefined;
  rule: ConductorRule | null;
}): boolean {
  if (!input.memberId || !input.onRoster) return false;
  const rule = input.rule;
  if (!rule) return true;
  if (rule.kind === "rank_pool") {
    return rankEligibleForPool(rule.pool, input.allianceRank ?? null);
  }
  // Recognition is an R3 manual award — same band as the R3 lottery pool.
  if (rule.kind === "recognition") {
    return rankEligibleForPool("r3", input.allianceRank ?? null);
  }
  // Weekday Price Is Freight stays within R1–R3; the alliance min-rank
  // slider narrows further at spin time.
  if (rule.kind === "price_is_freight" && rule.board === "weekday") {
    const rank = input.allianceRank ?? null;
    return rank != null && rank >= 1 && rank <= 3;
  }
  return true;
}

export function isPoolSpinSource(source: SpinSource): source is PoolSpinSource {
  return source?.kind === "pool";
}

export function isPriceIsRightSpinSource(
  source: SpinSource,
): source is PriceIsRightWeekdaySpinSource | PriceIsRightHeavyHitterSpinSource {
  return (
    source?.kind === "price_is_right_raffle" ||
    source?.kind === "price_is_right_heavy_hitter"
  );
}
