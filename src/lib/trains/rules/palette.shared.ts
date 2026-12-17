import {
  VR_TOP_N_SCOPES,
  VS_TOP_N_SCOPES,
  type ConductorRule,
} from "@/lib/trains/rules/catalog.shared";

const THP_PCT_TOP_N_SCOPES = [1, 3, 5, 10] as const;

/**
 * The day-rule palette officers paint from.
 *
 * Every paint surface (guided picker, long-press menu, month toolbar,
 * hotkeys, week editor) renders this one list, so a rule can no longer be
 * half-specified by whichever control the officer happened to use. Scoped
 * entries carry their scope list; painting one without a scope is not
 * representable.
 *
 * Replaces `DAY_PAINT_TEMPLATES`, which mixed genuine day rules with
 * whole-week composites like `vs_push_weekdays` (a day-of-week table that
 * silently applied seven different rules when painted onto one day).
 */

export const DAY_RULE_PALETTE_IDS = [
  "free_choice",
  "vs_top_n",
  "vr_top_n",
  "r3_lottery",
  "r3_award",
  "pif_weekday",
  "pif_heavy_hitter",
  "r4_rotation",
  "heavy_hitter_pool",
  "donations_top",
  "donations_top_n",
  "thp_week_gain",
  "thp_week_pct_gain",
  "recognition",
  "alliance_star_mvp",
  "storm_award",
  "economic_victory",
  "storm_top",
  "event_top_x",
  "event_scores",
] as const;

export type DayRulePaletteId = (typeof DAY_RULE_PALETTE_IDS)[number];

export type DayRulePaletteEntry = {
  id: DayRulePaletteId;
  /** Fixed rule, or null when the officer must choose a scope first. */
  rule: ConductorRule | null;
  /** Present when the entry needs a scope before it can be painted. */
  scopes?: readonly number[];
  /** True for the "no rule" entry, which is a real choice, not an absence. */
  isFreeChoice?: boolean;
  /**
   * This entry never paints directly — it opens the event rule picker so the
   * officer binds an event (day mode) or a family/series intent (template
   * mode) through the same configuration UI everywhere.
   */
  opensEventPicker?: boolean;
};

// `event_scores` and legacy `event_top_x` keep palette ids so labels, styles
// and identities stay exhaustive. `event_top_x` stays decodable for history
// only — new days use `event_scores`. The `event_scores` palette entry never
// paints a rule by itself: selecting it opens the event rule picker, which is
// the only path that produces a bound (or template-intent) rule.
export const DAY_RULE_PALETTE: readonly DayRulePaletteEntry[] = [
  { id: "free_choice", rule: null, isFreeChoice: true },
  { id: "vs_top_n", rule: null, scopes: VS_TOP_N_SCOPES },
  { id: "vr_top_n", rule: null, scopes: VR_TOP_N_SCOPES },
  { id: "r3_lottery", rule: { kind: "rank_pool", pool: "r3", draw: "wheel" } },
  { id: "r3_award", rule: { kind: "rank_pool", pool: "r3", draw: "manual" } },
  { id: "pif_weekday", rule: { kind: "price_is_freight", board: "weekday" } },
  {
    id: "pif_heavy_hitter",
    rule: { kind: "price_is_freight", board: "heavy_hitter" },
  },
  {
    id: "r4_rotation",
    rule: { kind: "rank_pool", pool: "r4_plus", draw: "wheel" },
  },
  {
    id: "heavy_hitter_pool",
    rule: { kind: "rank_pool", pool: "heavy_hitter", draw: "wheel" },
  },
  { id: "donations_top", rule: { kind: "donations_top" } },
  {
    id: "donations_top_n",
    rule: { kind: "donations_top_n", topN: 10, window: "previous_week" },
  },
  { id: "thp_week_gain", rule: { kind: "thp_week_gain" } },
  {
    id: "thp_week_pct_gain",
    rule: null,
    scopes: THP_PCT_TOP_N_SCOPES,
  },
  { id: "recognition", rule: { kind: "recognition" } },
  { id: "alliance_star_mvp", rule: { kind: "alliance_star_mvp" } },
  {
    id: "storm_award",
    rule: {
      kind: "storm_award",
      event: "desert_storm",
      team: "A",
      role: "capture",
    },
  },
  { id: "economic_victory", rule: { kind: "economic_victory" } },
  {
    id: "storm_top",
    rule: {
      kind: "storm_top",
      event: "desert_storm",
      team: "A",
      category: "total",
      topN: 1,
    },
  },
  { id: "event_scores", rule: null, opensEventPicker: true },
];

/**
 * Officer-facing menu order. Hotkeys stay on `DAY_RULE_PALETTE` index, so
 * this list may differ from that array. `null` is the ungrouped top row.
 * Economic Victory is a VS-score raffle, so it sits with VS & Save Days.
 */
export const DAY_RULE_MENU_GROUPS = [
  { id: null, ruleIds: ["free_choice"] },
  {
    id: "vsSaveDays",
    ruleIds: ["vs_top_n", "pif_weekday", "economic_victory"],
  },
  {
    id: "power",
    ruleIds: ["thp_week_gain", "thp_week_pct_gain", "pif_heavy_hitter", "vr_top_n"],
  },
  {
    id: "rankPools",
    ruleIds: ["r4_rotation", "heavy_hitter_pool", "r3_lottery", "r3_award"],
  },
  { id: "donations", ruleIds: ["donations_top", "donations_top_n"] },
  { id: "awards", ruleIds: ["alliance_star_mvp", "recognition"] },
  { id: "storm", ruleIds: ["storm_award", "storm_top"] },
  { id: "events", ruleIds: ["event_scores"] },
] as const;

export type DayRuleMenuGroupId = Exclude<
  (typeof DAY_RULE_MENU_GROUPS)[number]["id"],
  null
>;

export function dayRuleMenuSections(): Array<{
  id: DayRuleMenuGroupId | null;
  entries: DayRulePaletteEntry[];
}> {
  return DAY_RULE_MENU_GROUPS.map((group) => ({
    id: group.id,
    entries: group.ruleIds.map((id) => {
      const entry = DAY_RULE_PALETTE.find((row) => row.id === id);
      if (!entry) {
        throw new Error(`day rule menu is missing palette entry ${id}`);
      }
      return entry;
    }),
  }));
}

export function paletteEntry(
  id: DayRulePaletteId,
): DayRulePaletteEntry | undefined {
  return DAY_RULE_PALETTE.find((entry) => entry.id === id);
}

export function paletteEntryRequiresScope(id: DayRulePaletteId): boolean {
  return (paletteEntry(id)?.scopes?.length ?? 0) > 0;
}

/** Entries that open the event rule picker instead of painting directly. */
export function paletteEntryOpensEventPicker(id: DayRulePaletteId): boolean {
  return paletteEntry(id)?.opensEventPicker === true;
}

/**
 * Scope to use when a surface paints a scoped board without an explicit pick
 * (hotkeys). Callers should prefer the scope already on the day.
 */
export function defaultScopeForPaletteId(
  id: DayRulePaletteId,
): number | null {
  if (id === "vs_top_n") return 10;
  if (id === "vr_top_n") return 3;
  if (id === "thp_week_pct_gain") return 1;
  return null;
}

/** Build the rule for a palette selection. Scoped entries require `topN`. */
export function ruleForPaletteSelection(
  id: DayRulePaletteId,
  topN?: number | null,
): ConductorRule | null {
  if (id === "vs_top_n") {
    const scope = VS_TOP_N_SCOPES.find((value) => value === topN);
    return scope ? { kind: "vs_top_n", topN: scope } : null;
  }
  if (id === "vr_top_n") {
    const scope = VR_TOP_N_SCOPES.find((value) => value === topN);
    return scope ? { kind: "vr_top_n", topN: scope } : null;
  }
  if (id === "thp_week_pct_gain") {
    const scope = THP_PCT_TOP_N_SCOPES.find((value) => value === topN);
    return scope ? { kind: "thp_week_pct_gain", topN: scope } : null;
  }
  return paletteEntry(id)?.rule ?? null;
}

/** Which palette row is highlighted for a day's current rule. */
export function paletteIdForRule(
  rule: ConductorRule | null,
): DayRulePaletteId {
  if (!rule) return "free_choice";
  switch (rule.kind) {
    case "vs_top_n":
      return "vs_top_n";
    case "vr_top_n":
      return "vr_top_n";
    case "rank_pool":
      if (rule.pool === "r3") {
        return rule.draw === "manual" ? "r3_award" : "r3_lottery";
      }
      return rule.pool === "r4_plus" ? "r4_rotation" : "heavy_hitter_pool";
    case "price_is_freight":
      return rule.board === "heavy_hitter"
        ? "pif_heavy_hitter"
        : "pif_weekday";
    case "donations_top":
      return "donations_top";
    case "donations_top_n":
      return "donations_top_n";
    case "thp_week_gain":
      return "thp_week_gain";
    case "thp_week_pct_gain":
      return "thp_week_pct_gain";
    case "economic_victory":
      return "economic_victory";
    case "recognition":
      return "recognition";
    case "alliance_star_mvp":
      return "alliance_star_mvp";
    case "storm_award":
      return "storm_award";
    case "storm_top":
      return "storm_top";
    case "week_role_branch":
    case "season_phase_branch":
      // Branches are template-only; paint UI shows free choice until resolved.
      return "free_choice";
    case "event_top_x":
      return "event_top_x";
    case "event_scores":
      return "event_scores";
  }
}

/** Scope currently applied, for pre-selecting the scope list. */
export function scopeForRule(rule: ConductorRule | null): number | null {
  if (
    rule?.kind === "vs_top_n" ||
    rule?.kind === "vr_top_n" ||
    rule?.kind === "thp_week_pct_gain"
  ) {
    return rule.topN;
  }
  return null;
}

/** Dual-mode cell styling, keyed by palette id. */
export const RULE_CELL_STYLES: Record<DayRulePaletteId, string> = {
  free_choice:
    "border-slate-500 bg-slate-500/15 text-slate-200 light:bg-slate-100 light:text-slate-700",
  vs_top_n:
    "border-blue-500 bg-blue-500/15 text-blue-200 light:bg-blue-100 light:text-blue-700",
  vr_top_n:
    "border-violet-500 bg-violet-500/15 text-violet-200 light:bg-violet-100 light:text-violet-800",
  r3_lottery:
    "border-red-500 bg-red-500/15 text-red-200 light:bg-red-100 light:text-red-800",
  r3_award:
    "border-emerald-500 bg-emerald-500/15 text-emerald-200 light:bg-emerald-100 light:text-emerald-800",
  pif_weekday:
    "border-cyan-500 bg-cyan-500/15 text-cyan-200 light:bg-cyan-100 light:text-cyan-800",
  pif_heavy_hitter:
    "border-cyan-400 bg-cyan-400/15 text-cyan-100 light:bg-cyan-100 light:text-cyan-800",
  r4_rotation:
    "border-purple-500 bg-purple-500/15 text-purple-200 light:bg-purple-100 light:text-purple-800",
  heavy_hitter_pool:
    "border-teal-500 bg-teal-500/15 text-teal-200 light:bg-teal-100 light:text-teal-800",
  donations_top:
    "border-amber-500 bg-amber-500/15 text-amber-200 light:bg-amber-100 light:text-amber-800",
  donations_top_n:
    "border-amber-400 bg-amber-400/15 text-amber-100 light:bg-amber-100 light:text-amber-800",
  thp_week_gain:
    "border-orange-500 bg-orange-500/15 text-orange-200 light:bg-orange-100 light:text-orange-800",
  thp_week_pct_gain:
    "border-orange-400 bg-orange-400/15 text-orange-100 light:bg-orange-50 light:text-orange-800",
  economic_victory:
    "border-lime-500 bg-lime-500/15 text-lime-200 light:bg-lime-100 light:text-lime-800",
  recognition:
    "border-emerald-400 bg-emerald-400/15 text-emerald-100 light:bg-emerald-50 light:text-emerald-800",
  alliance_star_mvp:
    "border-yellow-500 bg-yellow-500/15 text-yellow-100 light:bg-yellow-100 light:text-yellow-800",
  storm_award:
    "border-stone-500 bg-stone-500/15 text-stone-200 light:bg-stone-100 light:text-stone-800",
  storm_top:
    "border-stone-400 bg-stone-400/15 text-stone-100 light:bg-stone-50 light:text-stone-800",
  event_top_x:
    "border-pink-500 bg-pink-500/15 text-pink-200 light:bg-pink-100 light:text-pink-800",
  event_scores:
    "border-rose-500 bg-rose-500/15 text-rose-200 light:bg-rose-100 light:text-rose-800",
};

export const RULE_PALETTE_SWATCHES: Record<
  DayRulePaletteId,
  { swatch: string; ring: string }
> = {
  free_choice: { swatch: "bg-slate-500", ring: "ring-slate-500" },
  vs_top_n: { swatch: "bg-blue-500", ring: "ring-blue-500" },
  vr_top_n: { swatch: "bg-violet-500", ring: "ring-violet-500" },
  r3_lottery: { swatch: "bg-red-500", ring: "ring-red-500" },
  r3_award: { swatch: "bg-emerald-400", ring: "ring-emerald-400" },
  pif_weekday: { swatch: "bg-cyan-500", ring: "ring-cyan-500" },
  pif_heavy_hitter: { swatch: "bg-cyan-400", ring: "ring-cyan-400" },
  r4_rotation: { swatch: "bg-purple-500", ring: "ring-purple-500" },
  heavy_hitter_pool: { swatch: "bg-teal-500", ring: "ring-teal-500" },
  donations_top: { swatch: "bg-amber-500", ring: "ring-amber-500" },
  donations_top_n: { swatch: "bg-amber-400", ring: "ring-amber-400" },
  thp_week_gain: { swatch: "bg-orange-500", ring: "ring-orange-500" },
  thp_week_pct_gain: { swatch: "bg-orange-400", ring: "ring-orange-400" },
  economic_victory: { swatch: "bg-lime-500", ring: "ring-lime-500" },
  recognition: { swatch: "bg-emerald-400", ring: "ring-emerald-400" },
  alliance_star_mvp: { swatch: "bg-yellow-500", ring: "ring-yellow-500" },
  storm_award: { swatch: "bg-stone-500", ring: "ring-stone-500" },
  storm_top: { swatch: "bg-stone-400", ring: "ring-stone-400" },
  event_top_x: { swatch: "bg-pink-500", ring: "ring-pink-500" },
  event_scores: { swatch: "bg-rose-500", ring: "ring-rose-500" },
};

export function ruleCellStyleClass(rule: ConductorRule | null): string {
  return RULE_CELL_STYLES[paletteIdForRule(rule)];
}
