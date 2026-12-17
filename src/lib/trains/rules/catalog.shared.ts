import { z } from "zod";

import {
  EVENT_FAMILY_POLICY,
  EVENT_TARGETS,
  EVENT_TEAM_SCOPES,
} from "@/lib/hq-events/event-types.shared";
import {
  VR_TOP_N_SCOPES,
  VS_TOP_N_SCOPES,
} from "@/lib/trains/conductor-top-n.shared";
import { STORM_TOP_CATEGORIES } from "@/lib/trains/storm-categories.shared";

/**
 * Typed conductor / VIP rules.
 *
 * One rule fully describes how a day's conductor (or VIP) is chosen. It
 * replaces the old triple of `conductor_mechanism` + `conductor_config.
 * paintTemplate` + `conductor_config.topN`, which required every caller to
 * reconcile three vocabularies before it could answer "what happens today".
 *
 * `null` means **free choice** — no rule, an officer assigns whoever they want.
 */

export const CONDUCTOR_RULE_KINDS = [
  "vs_top_n",
  "vr_top_n",
  "rank_pool",
  "price_is_freight",
  "donations_top",
  "donations_top_n",
  "thp_week_gain",
  "thp_week_pct_gain",
  "economic_victory",
  "recognition",
  "alliance_star_mvp",
  "storm_award",
  "storm_top",
  "week_role_branch",
  "season_phase_branch",
  "event_top_x",
  "event_scores",
] as const;

/** Donation board window for top-N raffles. */
export const DONATION_WINDOWS = ["previous_week", "score_day"] as const;
export type DonationWindow = (typeof DONATION_WINDOWS)[number];

export const DONATION_TOP_N_SCOPES = [1, 3, 5, 10] as const;
export type DonationTopN = (typeof DONATION_TOP_N_SCOPES)[number];

/** Officer-picked storm awards (capture points / MVP). */
export const STORM_AWARD_EVENTS = ["desert_storm", "canyon_storm"] as const;
export type StormAwardEvent = (typeof STORM_AWARD_EVENTS)[number];

export const STORM_AWARD_TEAMS = ["A", "B"] as const;
export type StormAwardTeam = (typeof STORM_AWARD_TEAMS)[number];

export const STORM_AWARD_ROLES = ["capture", "mvp"] as const;
export type StormAwardRole = (typeof STORM_AWARD_ROLES)[number];

export type ConductorRuleKind = (typeof CONDUCTOR_RULE_KINDS)[number];

/**
 * Depleting pools a conductor rule can draw from. `all_members` exists as a
 * `PoolType` for pool summaries but no rule draws from it.
 */
export const RANK_POOLS = ["r3", "r4_plus", "heavy_hitter"] as const;

export type RankPool = (typeof RANK_POOLS)[number];

/** `wheel` spins the pool; `manual` is an officer award pick (R3 recognition). */
export const RANK_POOL_DRAWS = ["wheel", "manual"] as const;

export type RankPoolDraw = (typeof RANK_POOL_DRAWS)[number];

/** Weekday raffle vs Saturday max-ticket draw — both with replacement. */
export const PRICE_IS_FREIGHT_BOARDS = ["weekday", "heavy_hitter"] as const;

export type PriceIsFreightBoard = (typeof PRICE_IS_FREIGHT_BOARDS)[number];

/**
 * Reviewed-event scopes. `all` is the participation board (leaderboard
 * members plus, for participants rules, Yes respondents); numeric scopes
 * rank only real scores — poll credits never fill slots.
 */
export const EVENT_SCORE_SCOPES = [1, 3, 5, 10, "all"] as const;

export type EventScoreScope = (typeof EVENT_SCORE_SCOPES)[number];

export const eventScoresSourceSchema = z.object({
  target: z.enum(EVENT_TARGETS),
  seriesId: z.string().max(128).nullable(),
  occurrenceId: z.string().max(128).nullable(),
  boardKey: z.string().max(128).nullable(),
  teamScope: z.enum(EVENT_TEAM_SCOPES).nullable(),
});

const eventScoresRuleShape = z.object({
  kind: z.literal("event_scores"),
  source: eventScoresSourceSchema.strict(),
  eligibility: z.enum(["scored", "participants"]),
  topN: z.union([
    z.literal(1),
    z.literal(3),
    z.literal(5),
    z.literal(10),
    z.literal("all"),
  ]),
  fallback: z.enum(["none", "confirmed_poll_yes"]),
}).strict();

export type EventScoresRule = z.infer<typeof eventScoresRuleShape>;

/**
 * Cross-field policy on an `event_scores` rule, shared by conductor and VIP:
 * participants mode is Warzone-only with `all` scope and no fallback; the
 * confirmed-empty poll fallback is a Warzone scored rule only; Storm targets
 * require a team scope and no other family carries one.
 */
function validateEventScoresRule(
  rule: { kind: string },
  ctx: z.RefinementCtx,
): void {
  if (rule.kind === "week_role_branch") {
    const branch = rule as unknown as {
      push: { kind: string };
      economy: { kind: string };
    };
    validateEventScoresRule(branch.push, ctx);
    validateEventScoresRule(branch.economy, ctx);
    return;
  }
  if (rule.kind === "season_phase_branch") {
    const branch = rule as unknown as {
      season: { kind: string } | null;
      offSeason: { kind: string } | null;
    };
    if (branch.season) validateEventScoresRule(branch.season, ctx);
    if (branch.offSeason) validateEventScoresRule(branch.offSeason, ctx);
    return;
  }
  if (rule.kind !== "event_scores") return;
  const eventRule = rule as EventScoresRule;
  const policy = EVENT_FAMILY_POLICY[eventRule.source.target];
  if (policy.teamScoped && eventRule.source.teamScope == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "storm targets require teamScope A, B, or both",
      path: ["source", "teamScope"],
    });
  }
  if (!policy.teamScoped && eventRule.source.teamScope != null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "teamScope applies only to storm events",
      path: ["source", "teamScope"],
    });
  }
  if (eventRule.eligibility === "participants") {
    if (
      eventRule.source.target !== "warzone-duel" ||
      eventRule.topN !== "all" ||
      eventRule.fallback !== "none"
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "participants mode requires the warzone-duel target, topN 'all', and fallback 'none'",
      });
    }
  }
  if (
    eventRule.fallback === "confirmed_poll_yes" &&
    (eventRule.source.target !== "warzone-duel" ||
      eventRule.eligibility !== "scored")
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message:
        "confirmed_poll_yes fallback requires the warzone-duel target and scored eligibility",
      path: ["fallback"],
    });
  }
}

const donationsTopNRuleShape = z.object({
  kind: z.literal("donations_top_n"),
  topN: z.union([
    z.literal(1),
    z.literal(3),
    z.literal(5),
    z.literal(10),
  ]),
  window: z.enum(DONATION_WINDOWS),
});

const stormAwardRuleShape = z.object({
  kind: z.literal("storm_award"),
  event: z.enum(STORM_AWARD_EVENTS),
  team: z.enum(STORM_AWARD_TEAMS),
  role: z.enum(STORM_AWARD_ROLES),
});

const thpWeekPctGainRuleShape = z.object({
  kind: z.literal("thp_week_pct_gain"),
  topN: z.union([
    z.literal(1),
    z.literal(3),
    z.literal(5),
    z.literal(10),
  ]),
});

/** Scored storm category board. Top 1 assigns automatically. */
const stormTopRuleShape = z.object({
  kind: z.literal("storm_top"),
  event: z.enum(STORM_AWARD_EVENTS),
  team: z.enum(STORM_AWARD_TEAMS),
  category: z.enum(STORM_TOP_CATEGORIES),
  topN: z.literal(1),
});

const vsTopNConductorShape = z.object({
  kind: z.literal("vs_top_n"),
  topN: z.union([
    z.literal(1),
    z.literal(3),
    z.literal(5),
    z.literal(10),
  ]),
});
const vrTopNConductorShape = z.object({
  kind: z.literal("vr_top_n"),
  topN: z.union([z.literal(3), z.literal(5), z.literal(10)]),
});
const rankPoolConductorShape = z.object({
  kind: z.literal("rank_pool"),
  pool: z.enum(RANK_POOLS),
  draw: z.enum(RANK_POOL_DRAWS),
});
const priceIsFreightConductorShape = z.object({
  kind: z.literal("price_is_freight"),
  board: z.enum(PRICE_IS_FREIGHT_BOARDS),
});
const eventTopXConductorShape = z.object({
  kind: z.literal("event_top_x"),
  eventKey: z.string().min(1).max(64),
  topN: z.number().int().min(1).max(100),
});

/**
 * Leaf conductor rules — no branches. Branch rules may only wrap leaves so
 * templates cannot nest week-role / season-phase decisions.
 */
const leafConductorRuleSchema = z.discriminatedUnion("kind", [
  vsTopNConductorShape,
  vrTopNConductorShape,
  rankPoolConductorShape,
  priceIsFreightConductorShape,
  z.object({ kind: z.literal("donations_top") }),
  donationsTopNRuleShape,
  z.object({ kind: z.literal("thp_week_gain") }),
  thpWeekPctGainRuleShape,
  z.object({ kind: z.literal("economic_victory") }),
  z.object({ kind: z.literal("recognition") }),
  z.object({ kind: z.literal("alliance_star_mvp") }),
  stormAwardRuleShape,
  stormTopRuleShape,
  eventTopXConductorShape,
  eventScoresRuleShape,
]);

export type LeafConductorRule = z.infer<typeof leafConductorRuleSchema>;

const weekRoleBranchConductorShape = z.object({
  kind: z.literal("week_role_branch"),
  push: leafConductorRuleSchema,
  economy: leafConductorRuleSchema,
});

const seasonPhaseBranchConductorShape = z.object({
  kind: z.literal("season_phase_branch"),
  season: leafConductorRuleSchema,
  offSeason: leafConductorRuleSchema,
});

export const conductorRuleSchema = z
  .union([
    leafConductorRuleSchema,
    weekRoleBranchConductorShape,
    seasonPhaseBranchConductorShape,
  ])
  .superRefine(validateEventScoresRule);

export type ConductorRule = z.infer<typeof conductorRuleSchema>;

/** Upper bound for a VIP VS threshold, in raw points (1 trillion). */
export const VIP_VS_MIN_SCORE_MAX = 1_000_000_000_000;

/**
 * VIP VS rules read the same prior-day VS board as the conductor rule and
 * always leave out the day's conductor, so Top 1 is the best non-conductor.
 */
const leafVipRuleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("donations_second") }),
  donationsTopNRuleShape,
  z.object({
    kind: z.literal("vs_top_n"),
    topN: z.union([
      z.literal(1),
      z.literal(3),
      z.literal(5),
      z.literal(10),
    ]),
  }),
  z.object({
    kind: z.literal("vs_min_score"),
    /** Raw VS points; members must score strictly above this. */
    minScore: z.number().int().positive().max(VIP_VS_MIN_SCORE_MAX),
  }),
  stormAwardRuleShape,
  stormTopRuleShape,
  thpWeekPctGainRuleShape,
  z.object({ kind: z.literal("recognition") }),
  z.object({
    kind: z.literal("event_top_x"),
    eventKey: z.string().min(1).max(64),
    topN: z.number().int().min(1).max(100),
  }),
  eventScoresRuleShape,
  /** VIP intentionally skipped for this day (old `vip_mechanism = "none"`). */
  z.object({ kind: z.literal("none") }),
]);

export type LeafVipRule = z.infer<typeof leafVipRuleSchema>;

const seasonPhaseBranchVipShape = z.object({
  kind: z.literal("season_phase_branch"),
  /** `null` = conductor's free VIP pick for that season phase. */
  season: leafVipRuleSchema.nullable(),
  offSeason: leafVipRuleSchema.nullable(),
});

export const vipRuleSchema = z
  .union([leafVipRuleSchema, seasonPhaseBranchVipShape])
  .superRefine((rule, ctx) => {
    validateEventScoresRule(rule, ctx);
    if (
      rule.kind === "event_scores" &&
      (rule as EventScoresRule).fallback !== "none"
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "poll fallback is a scored conductor rule only",
        path: ["fallback"],
      });
    }
  });

export type VipRule = z.infer<typeof vipRuleSchema>;

/** `null` = free choice: the officer (conductor, for VIP) picks anyone. */
export const nullableConductorRuleSchema = conductorRuleSchema.nullable();
export const nullableVipRuleSchema = vipRuleSchema.nullable();

export type DayRules = {
  conductorRule: ConductorRule | null;
  vipRule: VipRule | null;
};

export const dayRulesSchema = z.object({
  conductorRule: nullableConductorRuleSchema,
  vipRule: nullableVipRuleSchema,
});

export const FREE_CHOICE_DAY_RULES: DayRules = {
  conductorRule: null,
  vipRule: null,
};

export type DayRulePatch = {
  conductorRule?: ConductorRule | null;
  vipRule?: VipRule | null;
};

export function mergeDayRulePatch(
  current: DayRules,
  patch: DayRulePatch,
): DayRules {
  return {
    conductorRule:
      patch.conductorRule === undefined
        ? current.conductorRule
        : patch.conductorRule,
    vipRule: patch.vipRule === undefined ? current.vipRule : patch.vipRule,
  };
}

export function parseConductorRule(value: unknown): ConductorRule | null {
  if (value == null) return null;
  const parsed = conductorRuleSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseVipRule(value: unknown): VipRule | null {
  if (value == null) return null;
  const parsed = vipRuleSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * Stable identity for "did this day's draw change".
 * Replaces `conductorDrawIdentity`, which had to merge mechanism, paint
 * template, and topN and still reported false changes between the two
 * encodings of Top 10 VS.
 */
export function conductorRuleIdentity(rule: ConductorRule | null): string {
  if (!rule) return "free_choice";
  switch (rule.kind) {
    case "vs_top_n":
    case "vr_top_n":
      return `${rule.kind}:${rule.topN}`;
    case "rank_pool":
      return `rank_pool:${rule.pool}:${rule.draw}`;
    case "price_is_freight":
      return `price_is_freight:${rule.board}`;
    case "donations_top":
      return "donations_top";
    case "donations_top_n":
      return `donations_top_n:${rule.topN}:${rule.window}`;
    case "thp_week_gain":
      return "thp_week_gain";
    case "thp_week_pct_gain":
      return `thp_week_pct_gain:${rule.topN}`;
    case "economic_victory":
      return "economic_victory";
    case "recognition":
      return "recognition";
    case "alliance_star_mvp":
      return "alliance_star_mvp";
    case "storm_award":
      return `storm_award:${rule.event}:${rule.team}:${rule.role}`;
    case "storm_top":
      return `storm_top:${rule.event}:${rule.team}:${rule.category}:${rule.topN}`;
    case "week_role_branch":
      return `week_role_branch:push=${conductorRuleIdentity(rule.push)}:economy=${conductorRuleIdentity(rule.economy)}`;
    case "season_phase_branch":
      return `season_phase_branch:season=${conductorRuleIdentity(rule.season)}:off=${conductorRuleIdentity(rule.offSeason)}`;
    case "event_top_x":
      return `event_top_x:${rule.eventKey}:${rule.topN}`;
    case "event_scores":
      return eventScoresRuleIdentity(rule);
  }
}

/**
 * Event rule identity covers every source and policy field — a different
 * occurrence, board, team, eligibility mode, scope or fallback is a
 * different rule, never "the same event".
 */
function eventScoresRuleIdentity(rule: EventScoresRule): string {
  const source = rule.source;
  const parts = [
    source.target,
    source.seriesId ?? "",
    source.occurrenceId ?? "",
    source.boardKey ?? "",
    source.teamScope ?? "",
    rule.eligibility,
    String(rule.topN),
    rule.fallback,
  ];
  return `event_scores:${parts.join(":")}`;
}

export function vipRuleIdentity(rule: VipRule | null): string {
  if (!rule) return "free_choice";
  if (rule.kind === "event_top_x") {
    return `event_top_x:${rule.eventKey}:${rule.topN}`;
  }
  if (rule.kind === "event_scores") {
    return eventScoresRuleIdentity(rule);
  }
  if (rule.kind === "vs_top_n") return `vs_top_n:${rule.topN}`;
  if (rule.kind === "vs_min_score") return `vs_min_score:${rule.minScore}`;
  if (rule.kind === "donations_top_n") {
    return `donations_top_n:${rule.topN}:${rule.window}`;
  }
  if (rule.kind === "storm_award") {
    return `storm_award:${rule.event}:${rule.team}:${rule.role}`;
  }
  if (rule.kind === "storm_top") {
    return `storm_top:${rule.event}:${rule.team}:${rule.category}:${rule.topN}`;
  }
  if (rule.kind === "thp_week_pct_gain") {
    return `thp_week_pct_gain:${rule.topN}`;
  }
  if (rule.kind === "season_phase_branch") {
    return `season_phase_branch:season=${vipRuleIdentity(rule.season)}:off=${vipRuleIdentity(rule.offSeason)}`;
  }
  return rule.kind;
}

/** Millions typed by an officer (decimals allowed) → raw VS points. */
export function vsMillionsToPoints(input: string): number | null {
  const normalized = input.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  const points = Math.round(Number(normalized) * 1_000_000);
  if (!Number.isFinite(points) || points <= 0 || points > VIP_VS_MIN_SCORE_MAX) {
    return null;
  }
  return points;
}

/** Raw VS points → millions for display and editing (up to 2 decimals). */
export function vsPointsToMillions(points: number, locale = "en-US"): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(
    points / 1_000_000,
  );
}

export function conductorRuleChanged(
  before: ConductorRule | null,
  after: ConductorRule | null,
): boolean {
  return conductorRuleIdentity(before) !== conductorRuleIdentity(after);
}

/** i18n key suffix under `trains.rules.*` for labels and cell text. */
export function conductorRuleLabelKey(rule: ConductorRule | null): string {
  if (!rule) return "freeChoice";
  switch (rule.kind) {
    case "vs_top_n":
      return rule.topN === 1 ? "vsTop1" : "vsTopN";
    case "vr_top_n":
      return "vrTopN";
    case "rank_pool":
      if (rule.pool === "r3") {
        return rule.draw === "manual" ? "r3Award" : "r3Lottery";
      }
      return rule.pool === "r4_plus" ? "r4Rotation" : "heavyHitterPool";
    case "price_is_freight":
      return rule.board === "heavy_hitter"
        ? "priceIsFreightHeavyHitter"
        : "priceIsFreightWeekday";
    case "donations_top":
      return "donationsTop";
    case "donations_top_n":
      return "donationsTopN";
    case "thp_week_gain":
      return "thpWeekGain";
    case "thp_week_pct_gain":
      return "thpWeekPctGain";
    case "economic_victory":
      return "economicVictory";
    case "recognition":
      return "recognition";
    case "alliance_star_mvp":
      return "allianceStarMvp";
    case "storm_award":
      return rule.role === "capture" ? "stormAwardCapture" : "stormAwardMvp";
    case "storm_top":
      return "stormTop";
    case "week_role_branch":
      return "weekRoleBranch";
    case "season_phase_branch":
      return "seasonPhaseBranch";
    case "event_top_x":
      return "eventTopX";
    case "event_scores":
      return "eventScores";
  }
}

export function vipRuleLabelKey(rule: VipRule | null): string {
  if (!rule) return "vipConductorPick";
  switch (rule.kind) {
    case "donations_second":
      return "vipDonationsSecond";
    case "donations_top_n":
      return "donationsTopN";
    case "vs_top_n":
      return rule.topN === 1 ? "vsTop1" : "vsTopN";
    case "vs_min_score":
      return "vipVsMinScore";
    case "storm_award":
      return rule.role === "capture" ? "stormAwardCapture" : "stormAwardMvp";
    case "storm_top":
      return "stormTop";
    case "thp_week_pct_gain":
      return "thpWeekPctGain";
    case "recognition":
      return "recognition";
    case "season_phase_branch":
      return "seasonPhaseBranch";
    case "event_top_x":
      return "vipEventTopX";
    case "event_scores":
      return "eventScores";
    case "none":
      return "vipNone";
  }
}

/**
 * Label key that resolves outside `trains.rules`: `event_scores` reuses the
 * approved `eventEvidence.title` copy instead of a duplicated rules entry.
 */
export const EVENT_SCORES_LABEL_KEY = "eventScores";

/**
 * `eventEvidence` key for a day whose event rule still needs an occurrence.
 * Unbound `event_scores` intents painted from a template get the
 * shared-template helper; legacy `event_top_x` and directly-painted unbound
 * days keep `eventNotSelected`. `null` when the rule is bound or not an
 * event rule.
 */
export function eventUnboundLabelKey(
  rule: ConductorRule | VipRule | null,
  sourceTemplateId?: string | null,
): "eventNotSelected" | "importedEventNeedsSelection" | null {
  if (!rule) return null;
  if (rule.kind === "event_top_x") return "eventNotSelected";
  if (rule.kind !== "event_scores" || rule.source.occurrenceId) return null;
  return sourceTemplateId
    ? "importedEventNeedsSelection"
    : "eventNotSelected";
}

type RuleLabelTranslate = (key: string) => string;

/** Resolve a rule label key, routing `eventScores` to `eventEvidence.title`. */
export function ruleLabelText(
  labelKey: string,
  tRules: RuleLabelTranslate,
  tEventEvidence: RuleLabelTranslate,
): string {
  return labelKey === EVENT_SCORES_LABEL_KEY
    ? tEventEvidence("title")
    : tRules(labelKey);
}

export { VR_TOP_N_SCOPES, VS_TOP_N_SCOPES };
