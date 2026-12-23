"use client";

import type { EconomicVictoryReport } from "@/lib/trains/economic-victory-report.shared";

export type EconomicVictorySharePayload = {
  report: EconomicVictoryReport;
  pool: Array<{
    memberId: string;
    memberName: string;
    priorDayVsScore: number;
    ticketCount: number;
  }>;
};

export async function fetchEconomicVictoryShare(
  trainDate: string,
): Promise<EconomicVictorySharePayload | null> {
  try {
    const res = await fetch(
      `/api/trains/economic-victory/report?date=${encodeURIComponent(trainDate)}`,
    );
    if (!res.ok) return null;
    const body = (await res.json()) as EconomicVictorySharePayload;
    if (!body?.report || !Array.isArray(body.pool) || !Array.isArray(body.report.members)) {
      return null;
    }
    return body;
  } catch {
    return null;
  }
}
