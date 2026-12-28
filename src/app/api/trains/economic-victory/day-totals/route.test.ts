import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "./route";

const requireApiSession = vi.fn();
const requireAlliancePermission = vi.fn();
const saveEconomicVictoryDayTotals = vi.fn();

vi.mock("@/lib/session", () => ({
  requireApiSession: () => requireApiSession(),
}));

vi.mock("@/lib/rbac/require-permission", () => ({
  requireAlliancePermission: (
    sessionId: string,
    allianceId: string,
    permission: string,
  ) => requireAlliancePermission(sessionId, allianceId, permission),
}));

vi.mock("@/lib/trains/economic-victory-day-totals.server", () => ({
  saveEconomicVictoryDayTotals: (...args: unknown[]) =>
    saveEconomicVictoryDayTotals(...args),
}));

describe("POST /api/trains/economic-victory/day-totals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireApiSession.mockResolvedValue({
      id: "sess-1",
      hqUserId: "hq-1",
      currentAllianceId: "ally-target",
    });
    requireAlliancePermission.mockResolvedValue(null);
    saveEconomicVictoryDayTotals.mockResolvedValue({ scoreDate: "2026-06-10" });
  });

  it("checks trains:write on the actor alliance before saving totals", async () => {
    const res = await POST(
      new Request("http://localhost/api/trains/economic-victory/day-totals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trainDate: "2026-06-11",
          ourScore: "100",
          opponentScore: "50",
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(requireAlliancePermission).toHaveBeenCalledWith(
      "sess-1",
      "ally-target",
      "trains:write",
    );
    expect(saveEconomicVictoryDayTotals).toHaveBeenCalled();
  });

  it("does not persist when alliance permission is denied", async () => {
    requireAlliancePermission.mockResolvedValue(
      NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    );
    const res = await POST(
      new Request("http://localhost/api/trains/economic-victory/day-totals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trainDate: "2026-06-11",
          ourScore: "100",
          opponentScore: "50",
        }),
      }),
    );
    expect(res.status).toBe(403);
    expect(saveEconomicVictoryDayTotals).not.toHaveBeenCalled();
  });
});