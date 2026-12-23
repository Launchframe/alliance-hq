import type { VsMemberDay, VsMemberRow } from "@/lib/vs-performance/member-performance.shared";
import {
  classifyVsPolicyScore,
  policyFloorForKind,
  policyKindForRule,
  type VsPolicyFlag,
  type VsPolicyKind,
} from "@/lib/vs-performance/policy-score.shared";
import type { ConductorRule } from "@/lib/trains/rules/catalog.shared";

export type VsDayPolicyContext = {
  date: string;
  rule: ConductorRule | null | undefined;
  opponentTotal: string | null;
  economyThresholdPoints: number | null;
};

export type VsPolicyAttention = "below_minimum" | "high_flyer" | "no_show";

/** Attention kinds that get cell shading (sweet spot is not shaded). */
export function attentionFromFlags(
  flags: readonly VsPolicyFlag[],
): VsPolicyAttention | null {
  if (flags.includes("below_minimum")) return "below_minimum";
  if (flags.includes("high_flyer")) return "high_flyer";
  return null;
}

/** Recorded zero is a no-show — deeper red than under-floor. */
export function isNoShowScore(score: number): boolean {
  return Number.isFinite(score) && score === 0;
}

export function attachPolicyAttentionToRows(
  rows: readonly VsMemberRow[],
  dayContexts: readonly VsDayPolicyContext[],
): VsMemberRow[] {
  if (dayContexts.length === 0) return [...rows];

  const contextByDate = new Map(dayContexts.map((ctx) => [ctx.date, ctx]));
  const qualifiedByDate = new Map<string, number[]>();

  for (const ctx of dayContexts) {
    const kind = policyKindForRule(ctx.rule);
    const floor = policyFloorForKind(kind, ctx.economyThresholdPoints);
    if (kind === "none" || floor == null) continue;
    const scores: number[] = [];
    for (const row of rows) {
      const day = row.days.find((d) => d.date === ctx.date);
      if (day?.score == null) continue;
      const score = Number(day.score);
      if (!Number.isFinite(score) || score < floor) continue;
      scores.push(score);
    }
    qualifiedByDate.set(ctx.date, scores);
  }

  return rows.map((row) => ({
    ...row,
    days: row.days.map((day) =>
      enrichMemberDay(day, contextByDate.get(day.date), qualifiedByDate),
    ),
  }));
}

function enrichMemberDay(
  day: VsMemberDay,
  ctx: VsDayPolicyContext | undefined,
  qualifiedByDate: ReadonlyMap<string, number[]>,
): VsMemberDay {
  if (!ctx || day.score == null) {
    return { ...day, policyAttention: null, policyTarget: null, policyFloor: null };
  }
  const kind: VsPolicyKind = policyKindForRule(ctx.rule);
  const floor = policyFloorForKind(kind, ctx.economyThresholdPoints);
  const score = Number(day.score);
  if (!Number.isFinite(score)) {
    return { ...day, policyAttention: null, policyTarget: null, policyFloor: null };
  }
  if (isNoShowScore(score)) {
    return {
      ...day,
      policyAttention: "no_show",
      policyTarget: null,
      policyFloor: floor,
    };
  }
  const classified = classifyVsPolicyScore({
    score,
    kind,
    floor,
    qualifiedScores: qualifiedByDate.get(day.date) ?? [],
    opponentTotal: ctx.opponentTotal,
  });
  return {
    ...day,
    policyAttention: attentionFromFlags(classified.flags),
    policyTarget: classified.target,
    policyFloor: floor,
  };
}
