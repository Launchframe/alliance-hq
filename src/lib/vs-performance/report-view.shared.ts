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

function dayOutcome(
  payload: VsWeekPayload,
  date: string,
): {
  outcome: VsReportOutcome;
  ourTotal: string | null;
  opponentTotal: string | null;
} {
  const saved = payload.matchup?.days.find((d) => d.recordedDate === date);
  if (saved?.finality === "final" && saved.outcome !== "pending") {
    return {
      outcome: saved.outcome,
      ourTotal: saved.totals?.ourScore ?? null,
      opponentTotal: saved.totals?.opponentScore ?? null,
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
  const floor = policyFloorForKind(kind, input.economyThresholdPoints ?? null);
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
  const ourSum = knownScores.reduce((sum, m) => sum + (m.score ?? 0), 0);
  const oppNum =
    dayMeta.opponentTotal != null && dayMeta.opponentTotal !== ""
      ? Number(dayMeta.opponentTotal)
      : null;
  const contribution = contributionCurve({
    scores: distribution,
    opponentTotal:
      oppNum != null && Number.isFinite(oppNum) ? oppNum : null,
  });

  const baseStats = summarizeDayStats(members);
  const stats = attachPeriodDeltas(
    baseStats,
    input.priorWeekStats,
    input.priorMonthStats,
  );

  const attention = scanAttention({
    members: rows.map((row) => ({
      memberId: row.memberId,
      name: row.name,
      days: dates.map((d) => {
        const day = row.days.find((x) => x.date === d);
        const plan = payload.days.find((x) => x.scoreDate === d);
        const dayKind = policyKindForRule(plan?.currentRule ?? null);
        const dayFloor = policyFloorForKind(
          dayKind,
          input.economyThresholdPoints ?? null,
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
    })),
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
    ourTotal:
      dayMeta.ourTotal ??
      (hasScores ? String(Math.round(ourSum)) : null),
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
  for (let i = 0; i < dates.length; i++) {
    const date = dates[i]!;
    const planDay = payload.days.find((d) => d.scoreDate === date);
    const kind = policyKindForRule(planDay?.currentRule ?? null);
    if (kind !== "price_is_freight" && kind !== "economic_victory") continue;
    const meta = dayOutcome(payload, date);
    const floor = policyFloorForKind(kind, input.economyThresholdPoints);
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

  // Weekly scatter uses (week effectiveness proxy, average score).
  // For a single-target week, use the first resolved target as the axis origin.
  let scatter: VsReportScatterPoint[] = [];
  let target: number | null = null;
  if (chartMode === "scatter") {
    const firstTargetDay = payload.days.find((d) => {
      const k = policyKindForRule(d.currentRule);
      return k === "price_is_freight" || k === "economic_victory";
    });
    if (firstTargetDay) {
      const kind = policyKindForRule(firstTargetDay.currentRule);
      const meta = dayOutcome(payload, firstTargetDay.scoreDate);
      const floor = policyFloorForKind(kind, input.economyThresholdPoints);
      const dayMembers = memberScoresForDate(rows, firstTargetDay.scoreDate);
      const eligible = dayMembers.filter(
        (m) => m.score != null && (floor == null || m.score >= floor),
      ).length;
      target = resolveReportTarget({
        kind,
        opponentTotal: meta.opponentTotal,
        eligibleCount: eligible,
      });
      if (target != null) {
        scatter = buildScatterPoints({
          members,
          target,
          floor: policyFloorForKind(primaryKind, input.economyThresholdPoints),
        });
      }
    }
  }

  const distribution = ascendingScores(members);
  const contribution = contributionCurve({
    scores: distribution.map((s) => s),
    opponentTotal: null,
  });
  const baseStats = summarizeDayStats(members);
  const stats = attachPeriodDeltas(
    baseStats,
    input.priorWeekStats,
    input.priorMonthStats,
  );
  const attention = scanAttention({
    members: rows.map((row) => ({
      memberId: row.memberId,
      name: row.name,
      days: dates.map((d) => {
        const day = row.days.find((x) => x.date === d);
        const plan = payload.days.find((x) => x.scoreDate === d);
        const dayKind = policyKindForRule(plan?.currentRule ?? null);
        const dayFloor = policyFloorForKind(
          dayKind,
          input.economyThresholdPoints,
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
    })),
  });

  const { promotionNames, demotionNames, consistentlyHigh, letDown } =
    memberLists(
      rows,
      dates,
      primaryKind,
      policyFloorForKind(primaryKind, input.economyThresholdPoints),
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
    floor: policyFloorForKind(primaryKind, input.economyThresholdPoints),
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
