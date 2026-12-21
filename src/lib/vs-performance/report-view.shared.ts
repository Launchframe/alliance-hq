/**
 * Assemble a VS report view model from the week payload + member week rows.
 * Client-safe.
 */

import {
  policyFloorForKind,
  policyKindForRule,
  type VsPolicyKind,
} from "@/lib/vs-performance/policy-score.shared";
import {
  ascendingScores,
  attachDeltaTone,
  buildScatterPoints,
  contributionCurve,
  dayPointValue,
  periodDeltaPercent,
  resolveReportTarget,
  scanAttention,
  summarizeDayStats,
  weeklyEffectiveness,
  type VsReportAttentionItem,
  type VsReportCallout,
  type VsReportMemberScore,
  type VsReportOutcome,
  type VsReportPeriodDelta,
  type VsReportScatterPoint,
  type VsReportStat,
} from "@/lib/vs-performance/report.shared";
import type { VsMemberRow } from "@/lib/vs-performance/member-performance.shared";
import { vsDatesForWeek } from "@/lib/vs-performance/weekly-plan.shared";
import type { VsWeekPayload } from "@/lib/vs-performance/weekly-view.shared";

export type VsReportScope = "week" | string; // "week" or YYYY-MM-DD

export type VsReportDayStripCell = {
  date: string;
  dayIndex: number;
  pointValue: number;
  ourPoints: number | null;
  opponentPoints: number | null;
  outcome: VsReportOutcome;
};

export type VsReportViewModel = {
  scope: VsReportScope;
  weekStart: string;
  titleKind: "daily" | "weekly";
  date: string;
  outcome: VsReportOutcome;
  ourTotal: string | null;
  opponentTotal: string | null;
  pointValue: number | null;
  strategyLabelKey: string | null;
  policyKind: VsPolicyKind;
  target: number | null;
  floor: number | null;
  waitingOpponent: boolean;
  hasScores: boolean;
  chartMode: "scatter" | "distribution" | "mixed";
  scatter: VsReportScatterPoint[];
  distribution: number[];
  contribution: ReturnType<typeof contributionCurve>;
  stats: Array<
    VsReportStat & {
      weekDelta: VsReportPeriodDelta | null;
      monthDelta: VsReportPeriodDelta | null;
    }
  >;
  attention: VsReportAttentionItem[];
  weekStrip: VsReportDayStripCell[];
  weekEffectiveness: number | null;
  mixedWeek: boolean;
  callouts: Array<{ kind: VsReportCallout; names: string[] }>;
  promotionNames: string[];
  demotionNames: string[];
  consistentlyHigh: string[];
  letDown: string[];
};

function memberScoresForDate(
  rows: readonly VsMemberRow[],
  date: string,
): VsReportMemberScore[] {
  return rows.map((row) => {
    const day = row.days.find((d) => d.date === date);
    const raw = day?.score;
    const score =
      raw == null || raw === ""
        ? null
        : Number.isFinite(Number(raw))
          ? Number(raw)
          : null;
    return { memberId: row.memberId, name: row.name, score };
  });
}

function parseScoreBigInt(raw: string | null | undefined): bigint | null {
  if (raw == null || raw === "") return null;
  try {
    const value = BigInt(raw);
    return value < BigInt(0) ? null : value;
  } catch {
    return null;
  }
}

function sumMemberScoresForDate(
  rows: readonly VsMemberRow[],
  date: string,
): string | null {
  let sum = BigInt(0);
  let any = false;
  for (const row of rows) {
    const raw = row.days.find((d) => d.date === date)?.score;
    const value = parseScoreBigInt(raw);
    if (value == null) continue;
    sum += value;
    any = true;
  }
  return any ? sum.toString() : null;
}

function resolveDayFloor(
  rows: readonly VsMemberRow[],
  date: string,
  kind: VsPolicyKind,
  economyThresholdPoints: number | null | undefined,
): number | null {
  for (const row of rows) {
    const day = row.days.find((d) => d.date === date);
    if (day && day.policyFloor !== undefined) return day.policyFloor;
  }
  return policyFloorForKind(kind, economyThresholdPoints);
}

export function attentionDatesForScope(
  dates: readonly string[],
  scope: VsReportScope,
  today: string,
): string[] {
  const end = scope === "week" ? today : scope;
  return dates.filter((date) => date <= end && date <= today);
}

function attentionMembers(
  rows: readonly VsMemberRow[],
  payload: VsWeekPayload,
  dates: readonly string[],
  economyThresholdPoints: number | null | undefined,
) {
  return rows.map((row) => ({
    memberId: row.memberId,
    name: row.name,
    days: dates.map((d) => {
      const day = row.days.find((x) => x.date === d);
      const plan = payload.days.find((x) => x.scoreDate === d);
      const dayKind = policyKindForRule(plan?.currentRule ?? null);
      const dayFloor = resolveDayFloor(
        rows,
        d,
        dayKind,
        economyThresholdPoints,
      );
      const raw = day?.score;
      const score =
        raw == null || raw === ""
          ? null
          : Number.isFinite(Number(raw))
            ? Number(raw)
            : null;
      return { score, floor: dayFloor };
    }),
  }));
}

function dayOutcome(
  payload: VsWeekPayload,
  date: string,
): {
  outcome: VsReportOutcome;
  ourTotal: string | null;
  opponentTotal: string | null;
} {
  const saved = payload.matchup?.days.find((d) => d.recordedDate === date);
  if (
    saved?.finality === "final" &&
    saved.totals?.ourScore != null &&
    saved.totals.ourScore !== "" &&
    saved.totals?.opponentScore != null &&
    saved.totals.opponentScore !== ""
  ) {
    return {
      outcome:
        saved.outcome === "won" || saved.outcome === "lost"
          ? saved.outcome
          : "pending",
      ourTotal: saved.totals.ourScore,
      opponentTotal: saved.totals.opponentScore,
    };
  }
  const idx = vsDatesForWeek(payload.weekStart).indexOf(date);
  const opp =
    idx >= 0 ? payload.matchup?.opponentDailyScores?.[idx] ?? null : null;
  return {
    outcome: "pending",
    ourTotal: null,
    opponentTotal: opp != null ? String(opp) : null,
  };
}

function strategyLabelKey(
  kind: VsPolicyKind,
  strategy: string | undefined,
): string | null {
  if (kind === "price_is_freight") return "plan.hardSave";
  if (kind === "economic_victory") return "plan.economicVictory";
  if (kind === "hard_push") return "plan.push";
  if (strategy === "unrestricted") return "plan.unrestricted";
  if (strategy === "soft_save") return "plan.softSave";
  if (strategy === "undecided") return "plan.undecided";
  return null;
}

function buildWeekStrip(payload: VsWeekPayload): VsReportDayStripCell[] {
  const dates = vsDatesForWeek(payload.weekStart);
  return dates.map((date, dayIndex) => {
    const saved = payload.matchup?.days.find((d) => d.recordedDate === date);
    const outcome: VsReportOutcome =
      saved?.finality === "final" && saved.outcome !== "pending"
        ? saved.outcome
        : "pending";
    const pointValue = dayPointValue(dayIndex);
    return {
      date,
      dayIndex,
      pointValue,
      ourPoints: outcome === "won" ? pointValue : outcome === "lost" ? 0 : null,
      opponentPoints:
        outcome === "lost" ? pointValue : outcome === "won" ? 0 : null,
      outcome,
    };
  });
}

export function buildVsReportView(input: {
  payload: VsWeekPayload;
  rows: readonly VsMemberRow[];
  scope: VsReportScope;
  /** Prior same-scope stats for WoW tiles (same weekday or whole prior week). */
  priorWeekStats?: readonly VsReportStat[] | null;
  /** Stats from ~4 weeks earlier for MoM tiles. */
  priorMonthStats?: readonly VsReportStat[] | null;
  economyThresholdPoints?: number | null;
}): VsReportViewModel {
  const { payload, rows, scope } = input;
  const dates = vsDatesForWeek(payload.weekStart);
  const weekStrip = buildWeekStrip(payload);
  const mixedWeek = (() => {
    const kinds = new Set<VsPolicyKind>();
    for (const day of payload.days) {
      const kind = policyKindForRule(day.currentRule);
      if (kind !== "none") kinds.add(kind);
    }
    return kinds.size > 1;
  })();

  if (scope === "week") {
    return buildWeeklyReport({
      payload,
      rows,
      dates,
      weekStrip,
      mixedWeek,
      priorWeekStats: input.priorWeekStats,
      priorMonthStats: input.priorMonthStats,
      economyThresholdPoints: input.economyThresholdPoints ?? null,
    });
  }

  const date = scope;
  const dayIndex = dates.indexOf(date);
  const planDay = payload.days.find((d) => d.scoreDate === date);
  const kind = policyKindForRule(planDay?.currentRule ?? null);
  const floor = resolveDayFloor(
    rows,
    date,
    kind,
    input.economyThresholdPoints ?? null,
  );
  const dayMeta = dayOutcome(payload, date);
  const members = memberScoresForDate(rows, date);
  const knownScores = members.filter((m) => m.score != null);
  const hasScores = knownScores.length > 0;
  const eligibleCount = knownScores.filter(
    (m) => floor == null || (m.score != null && m.score >= floor),
  ).length;
  const target = resolveReportTarget({
    kind,
    opponentTotal: dayMeta.opponentTotal,
    eligibleCount,
  });
  const waitingOpponent =
    kind === "economic_victory" &&
    (dayMeta.opponentTotal == null || dayMeta.opponentTotal === "");
  const chartMode: VsReportViewModel["chartMode"] =
    kind === "price_is_freight" || kind === "economic_victory"
      ? waitingOpponent
        ? "distribution"
        : "scatter"
      : "distribution";

  const scatter =
    chartMode === "scatter" && target != null
      ? buildScatterPoints({ members, target, floor })
      : [];
  const distribution = ascendingScores(members);
  const oppExact = parseScoreBigInt(dayMeta.opponentTotal);
  const contribution = contributionCurve({
    scores: distribution,
    opponentTotal:
      oppExact != null && oppExact <= BigInt(Number.MAX_SAFE_INTEGER)
        ? Number(oppExact)
        : null,
  });

  const baseStats = summarizeDayStats(members);
  const stats = attachPeriodDeltas(
    baseStats,
    input.priorWeekStats,
    input.priorMonthStats,
  );

  const attention = scanAttention({
    members: attentionMembers(
      rows,
      payload,
      attentionDatesForScope(dates, scope, payload.today),
      input.economyThresholdPoints ?? null,
    ),
  });

  const callouts = groupCallouts(scatter);
  const { promotionNames, demotionNames, consistentlyHigh, letDown } =
    memberLists(rows, dates, kind, floor);

  return {
    scope,
    weekStart: payload.weekStart,
    titleKind: "daily",
    date,
    outcome: dayMeta.outcome,
    ourTotal: dayMeta.ourTotal ?? sumMemberScoresForDate(rows, date),
    opponentTotal: dayMeta.opponentTotal,
    pointValue: dayIndex >= 0 ? dayPointValue(dayIndex) : null,
    strategyLabelKey: strategyLabelKey(kind, planDay?.strategy),
    policyKind: kind,
    target,
    floor,
    waitingOpponent,
    hasScores,
    chartMode,
    scatter,
    distribution,
    contribution,
    stats,
    attention,
    weekStrip,
    weekEffectiveness: null,
    mixedWeek,
    callouts,
    promotionNames,
    demotionNames,
    consistentlyHigh,
    letDown,
  };
}

function buildWeeklyReport(input: {
  payload: VsWeekPayload;
  rows: readonly VsMemberRow[];
  dates: string[];
  weekStrip: VsReportDayStripCell[];
  mixedWeek: boolean;
  priorWeekStats?: readonly VsReportStat[] | null;
  priorMonthStats?: readonly VsReportStat[] | null;
  economyThresholdPoints: number | null;
}): VsReportViewModel {
  const { payload, rows, dates, weekStrip, mixedWeek } = input;
  const kinds = new Set<VsPolicyKind>();
  for (const day of payload.days) {
    const kind = policyKindForRule(day.currentRule);
    if (kind !== "none") kinds.add(kind);
  }
  const primaryKind: VsPolicyKind =
    kinds.size === 1 ? [...kinds][0]! : kinds.has("economic_victory")
      ? "economic_victory"
      : kinds.has("price_is_freight")
        ? "price_is_freight"
        : kinds.has("hard_push")
          ? "hard_push"
          : "none";

  // Average score per member across scored days (zeros included).
  const members: VsReportMemberScore[] = rows.map((row) => {
    const scores: number[] = [];
    for (const date of dates) {
      const day = row.days.find((d) => d.date === date);
      if (day?.score == null || day.score === "") continue;
      const n = Number(day.score);
      if (!Number.isFinite(n) || n < 0) continue;
      scores.push(n);
    }
    const score =
      scores.length === 0
        ? null
        : scores.reduce((a, b) => a + b, 0) / scores.length;
    return { memberId: row.memberId, name: row.name, score };
  });

  const hasScores = members.some((m) => m.score != null);
  const weekOutcome: VsReportOutcome =
    payload.points.victory === "alliance"
      ? "won"
      : payload.points.victory === "opponent"
        ? "lost"
        : "pending";

  // Effectiveness only across target days.
  const effDays: Array<{ score: number | null; target: number; weight: number }> =
    [];
  const dayTargets = new Map<string, number>();
  for (let i = 0; i < dates.length; i++) {
    const date = dates[i]!;
    const planDay = payload.days.find((d) => d.scoreDate === date);
    const kind = policyKindForRule(planDay?.currentRule ?? null);
    if (kind !== "price_is_freight" && kind !== "economic_victory") continue;
    const meta = dayOutcome(payload, date);
    const floor = resolveDayFloor(
      rows,
      date,
      kind,
      input.economyThresholdPoints,
    );
    const dayMembers = memberScoresForDate(rows, date);
    const eligible = dayMembers.filter(
      (m) => m.score != null && (floor == null || m.score >= floor),
    ).length;
    const target = resolveReportTarget({
      kind,
      opponentTotal: meta.opponentTotal,
      eligibleCount: eligible,
    });
    if (target == null) continue;
    dayTargets.set(date, target);
    for (const m of dayMembers) {
      if (m.score == null) continue;
      effDays.push({
        score: m.score,
        target,
        weight: kind === "economic_victory" ? target : 1,
      });
    }
  }
  // Per-member weekly effectiveness for scatter: average score vs ideal.
  const weekEff = weeklyEffectiveness({ days: effDays });

  const chartMode: VsReportViewModel["chartMode"] = mixedWeek
    ? "mixed"
    : primaryKind === "hard_push" || primaryKind === "none"
      ? "distribution"
      : "scatter";

  // Weekly scatter compares each member with that day's own target, then
  // plots the average target-relative result against the mean daily target.
  let scatter: VsReportScatterPoint[] = [];
  let target: number | null = null;
  if (chartMode === "scatter" && dayTargets.size > 0) {
    const axisTarget =
      [...dayTargets.values()].reduce((sum, value) => sum + value, 0) /
      dayTargets.size;
    target = axisTarget;
    const scatterMembers: VsReportMemberScore[] = rows.map((row) => {
      let effectiveness = 0;
      let counted = 0;
      for (const [date, dayTarget] of dayTargets) {
        const day = row.days.find((d) => d.date === date);
        const raw = day?.score;
        if (raw == null || raw === "") continue;
        const score = Number(raw);
        if (!Number.isFinite(score)) continue;
        effectiveness += score - dayTarget;
        counted += 1;
      }
      return {
        memberId: row.memberId,
        name: row.name,
        score: counted === 0 ? null : axisTarget + effectiveness / counted,
      };
    });
    scatter = buildScatterPoints({
      members: scatterMembers,
      target: axisTarget,
      floor: resolveDayFloor(
        rows,
        dates[0]!,
        primaryKind,
        input.economyThresholdPoints,
      ),
    });
  }

  const distribution = ascendingScores(members);
  const weeklyTotals: number[] = [];
  for (const row of rows) {
    let sum = BigInt(0);
    let any = false;
    for (const date of dates) {
      const value = parseScoreBigInt(
        row.days.find((d) => d.date === date)?.score,
      );
      if (value == null) continue;
      sum += value;
      any = true;
    }
    if (any && sum <= BigInt(Number.MAX_SAFE_INTEGER)) {
      weeklyTotals.push(Number(sum));
    }
  }
  let opponentWeek: bigint | null = BigInt(0);
  for (const date of dates) {
    const meta = dayOutcome(payload, date);
    const value = parseScoreBigInt(meta.opponentTotal);
    if (value == null) {
      opponentWeek = null;
      break;
    }
    opponentWeek += value;
  }
  const contribution = contributionCurve({
    scores: weeklyTotals,
    opponentTotal:
      opponentWeek != null && opponentWeek <= BigInt(Number.MAX_SAFE_INTEGER)
        ? Number(opponentWeek)
        : null,
  });
  const baseStats = summarizeDayStats(members);
  const stats = attachPeriodDeltas(
    baseStats,
    input.priorWeekStats,
    input.priorMonthStats,
  );
  const attention = scanAttention({
    members: attentionMembers(
      rows,
      payload,
      attentionDatesForScope(dates, "week", payload.today),
      input.economyThresholdPoints,
    ),
  });

  const { promotionNames, demotionNames, consistentlyHigh, letDown } =
    memberLists(
      rows,
      dates,
      primaryKind,
      resolveDayFloor(
        rows,
        dates[0]!,
        primaryKind,
        input.economyThresholdPoints,
      ),
    );

  return {
    scope: "week",
    weekStart: payload.weekStart,
    titleKind: "weekly",
    date: payload.weekStart,
    outcome: weekOutcome,
    ourTotal: null,
    opponentTotal: null,
    pointValue: null,
    strategyLabelKey: mixedWeek
      ? null
      : strategyLabelKey(primaryKind, undefined),
    policyKind: primaryKind,
    target,
    floor: resolveDayFloor(
      rows,
      dates[0]!,
      primaryKind,
      input.economyThresholdPoints,
    ),
    waitingOpponent: false,
    hasScores,
    chartMode,
    scatter,
    distribution,
    contribution,
    stats,
    attention,
    weekStrip,
    weekEffectiveness: weekEff,
    mixedWeek,
    callouts: groupCallouts(scatter),
    promotionNames,
    demotionNames,
    consistentlyHigh,
    letDown,
  };
}

function attachPeriodDeltas(
  stats: readonly VsReportStat[],
  priorWeek: readonly VsReportStat[] | null | undefined,
  priorMonth: readonly VsReportStat[] | null | undefined,
) {
  return stats.map((stat) => {
    const weekPrior = priorWeek?.find((s) => s.key === stat.key)?.value;
    const monthPrior = priorMonth?.find((s) => s.key === stat.key)?.value;
    const weekRaw = periodDeltaPercent(stat.value, weekPrior);
    const monthRaw = periodDeltaPercent(stat.value, monthPrior);
    return {
      ...stat,
      weekDelta: weekRaw
        ? attachDeltaTone(weekRaw, stat.worseWhenHigher)
        : null,
      monthDelta: monthRaw
        ? attachDeltaTone(monthRaw, stat.worseWhenHigher)
        : null,
    };
  });
}

function groupCallouts(
  scatter: readonly VsReportScatterPoint[],
): Array<{ kind: VsReportCallout; names: string[] }> {
  const map = new Map<VsReportCallout, string[]>();
  for (const point of scatter) {
    if (!point.callout) continue;
    const list = map.get(point.callout) ?? [];
    list.push(point.name);
    map.set(point.callout, list);
  }
  return [...map.entries()].map(([kind, names]) => ({ kind, names }));
}

function memberLists(
  rows: readonly VsMemberRow[],
  dates: readonly string[],
  kind: VsPolicyKind,
  floor: number | null,
) {
  const promotionNames: string[] = [];
  const demotionNames: string[] = [];
  const consistentlyHigh: string[] = [];
  const letDown: string[] = [];

  for (const row of rows) {
    if (row.signal.kind === "promotion") promotionNames.push(row.name);
    if (
      row.signal.kind === "removal_review" ||
      row.signal.kind === "leadership_review"
    ) {
      demotionNames.push(row.name);
    }

    let zeros = 0;
    let below = 0;
    let highDays = 0;
    let scoredDays = 0;
    for (const date of dates) {
      const day = row.days.find((d) => d.date === date);
      if (day?.score == null || day.score === "") continue;
      const n = Number(day.score);
      if (!Number.isFinite(n) || n < 0) continue;
      scoredDays += 1;
      if (n === 0) zeros += 1;
      if (floor != null && n < floor) below += 1;
      if (floor != null && n >= floor * 1.5) highDays += 1;
    }
    if (scoredDays >= 3 && highDays >= Math.ceil(scoredDays * 0.6)) {
      consistentlyHigh.push(row.name);
    }
    if (zeros > 1 || (floor != null && below >= 2)) {
      letDown.push(row.name);
    }
  }

  void kind;
  return { promotionNames, demotionNames, consistentlyHigh, letDown };
}
