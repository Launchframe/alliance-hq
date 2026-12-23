import { NextResponse } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { GET } from "./route";

vi.mock("@/lib/session", () => ({
  requireApiSession: vi.fn().mockResolvedValue({ id: "sess-1", hqUserId: "hq-1" }),
}));

vi.mock("@/lib/rbac/require-permission", () => ({
  requireSessionPermission: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/trains/api-context", () => ({
  resolveTrainRequestContext: vi.fn().mockResolvedValue({
    sessionId: "sess-1",
    allianceId: "ally-1",
    operatingMode: "native",
  }),
}));

vi.mock("@/lib/trains/alliance-train-lead-time.server", () => ({
  loadAllianceTrainLeadTimeDays: vi.fn().mockResolvedValue(1),
}));

vi.mock("@/lib/trains/economic-victory-report.server", () => ({
  prepareEconomicVictoryDraw: vi.fn(),
}));

describe("economic victory report GET", () => {
  it("403s when scores:read is denied", async () => {
    const { requireSessionPermission } = await import(
      "@/lib/rbac/require-permission"
    );
    vi.mocked(requireSessionPermission).mockResolvedValueOnce(
      NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    );

    const res = await GET(
      new Request("http://localhost/api/trains/economic-victory/report?date=2026-06-10"),
    );
    expect(res.status).toBe(403);
    expect(requireSessionPermission).toHaveBeenCalledWith("sess-1", "scores:read");
  });

  it("400s when the date is missing", async () => {
    const res = await GET(
      new Request("http://localhost/api/trains/economic-victory/report"),
    );
    expect(res.status).toBe(400);
  });

  it("returns the day report for the session alliance", async () => {
    const { prepareEconomicVictoryDraw } = await import(
      "@/lib/trains/economic-victory-report.server"
    );
    vi.mocked(prepareEconomicVictoryDraw).mockResolvedValueOnce({
      status: "ok",
      scoreDate: "2026-06-09",
      pool: [
        {
          memberId: "mem-1",
          memberName: "Alpha",
          priorDayVsScore: 18_000_000,
          ticketCount: 1,
        },
      ],
      report: {
        scoreDate: "2026-06-09",
        mode: "median",
        floor: 15_000_000,
        median: 16_000_000,
        shareLine: null,
        match: null,
        highFlyers: [],
        leftHanging: [],
        members: [
          {
            memberId: "mem-1",
            memberName: "Alpha",
            score: 18_000_000,
          },
        ],
      },
    });

    const res = await GET(
      new Request("http://localhost/api/trains/economic-victory/report?date=2026-06-10"),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.report.scoreDate).toBe("2026-06-09");
    expect(body.pool).toEqual([
      {
        memberId: "mem-1",
        memberName: "Alpha",
        priorDayVsScore: 18_000_000,
        ticketCount: 1,
      },
    ]);
    expect(prepareEconomicVictoryDraw).toHaveBeenCalledWith({
      allianceId: "ally-1",
      trainDate: "2026-06-10",
      leadDays: 1,
    });
  });
});
