import "server-only";

import { eq } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import { loadVsMatchup } from "@/lib/vs-performance/match-results.repository.server";
import {
  attachPolicyAttentionToRows,
  type VsDayPolicyContext,
} from "@/lib/vs-performance/policy-attention.shared";
import type { VsMemberRow } from "@/lib/vs-performance/member-performance.shared";
import { loadVsWeekPlan, planDraftFromRow } from "@/lib/vs-performance/weekly-plan.repository.server";
import {
  conductorRuleForVsPlanDay,
  vsDatesForWeek,
} from "@/lib/vs-performance/weekly-plan.shared";

export async function enrichMemberRowsWithPolicyAttention(
  allianceId: string,
  weekStart: string,
  rows: readonly VsMemberRow[],
): Promise<VsMemberRow[]> {
  const [planRow, matchup, alliance] = await Promise.all([
    loadVsWeekPlan(allianceId, weekStart),
    loadVsMatchup(allianceId, weekStart),
    getDb()
      .select({
        economyThreshold: schema.alliances.trainEconomyThresholdPoints,
      })
      .from(schema.alliances)
      .where(eq(schema.alliances.id, allianceId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  const economyThresholdPoints =
    alliance?.economyThreshold == null
      ? null
      : Number(alliance.economyThreshold);
  const draft = planRow ? planDraftFromRow(planRow) : null;
  const dates = vsDatesForWeek(weekStart);
  const opponentScores = matchup?.opponentDailyScores ?? null;

  const dayContexts: VsDayPolicyContext[] = dates.map((date, index) => {
    const planDay = draft?.days[index];
    const rule = planDay ? conductorRuleForVsPlanDay(planDay) : null;
    const opponentTotal =
      opponentScores && opponentScores[index] != null
        ? String(opponentScores[index])
        : null;
    return {
      date,
      rule: rule ?? null,
      opponentTotal,
      economyThresholdPoints:
        economyThresholdPoints != null && Number.isFinite(economyThresholdPoints)
          ? economyThresholdPoints
          : null,
    };
  });

  return attachPolicyAttentionToRows(rows, dayContexts);
}
