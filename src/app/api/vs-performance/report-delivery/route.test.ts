import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PUT } from "./route";

const requireApiSession = vi.fn();
const requireAlliancePermission = vi.fn();
const setVsReportDeliveryPrefs = vi.fn();

vi.mock("@/lib/session", () => ({
  requireApiSession: () => requireApiSession(),
}));

vi.mock("@/lib/rbac/require-permission", () => ({
  requireSessionPermission: vi.fn(),
  requireAlliancePermission: (
    sessionId: string,
    allianceId: string,
    permission: string,
  ) => requireAlliancePermission(sessionId, allianceId, permission),
}));

vi.mock("@/lib/vs-performance/report-delivery.server", () => ({
  getVsReportDeliveryPrefs: vi.fn(),
  setVsReportDeliveryPrefs: (...args: unknown[]) =>
    setVsReportDeliveryPrefs(...args),
}));

describe("PUT /api/vs-performance/report-delivery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireApiSession.mockResolvedValue({
      id: "sess-a",
      hqUserId: "hq-1",
      currentAllianceId: "ally-write",
    });
    requireAlliancePermission.mockResolvedValue(null);
    setVsReportDeliveryPrefs.mockResolvedValue(undefined);
  });

  it("authorizes trains:write for the captured actor alliance before saving prefs", async () => {
    const res = await PUT(
      new Request("http://localhost/api/vs-performance/report-delivery", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ daily: true, weekly: false }),
      }),
    );
    expect(res.status).toBe(200);
    expect(requireAlliancePermission).toHaveBeenCalledWith(
      "sess-a",
      "ally-write",
      "trains:write",
    );
    expect(setVsReportDeliveryPrefs).toHaveBeenCalledWith("ally-write", {
      daily: true,
      weekly: false,
    });
  });

  it("returns 403 when the write-target alliance lacks trains:write", async () => {
    requireAlliancePermission.mockResolvedValue(
      NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    );
    const res = await PUT(
      new Request("http://localhost/api/vs-performance/report-delivery", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ daily: false, weekly: true }),
      }),
    );
    expect(res.status).toBe(403);
    expect(setVsReportDeliveryPrefs).not.toHaveBeenCalled();
  });
});