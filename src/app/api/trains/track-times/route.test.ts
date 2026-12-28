import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET, PATCH } from "./route";

vi.mock("@/lib/session", () => ({
  requireApiSession: vi.fn().mockResolvedValue({ id: "sess-1", hqUserId: "hq-1" }),
}));

const requireAlliancePermission = vi.fn();

vi.mock("@/lib/rbac/require-permission", () => ({
  requireSessionPermission: vi.fn().mockResolvedValue(null),
  requireAlliancePermission: (
    sessionId: string,
    allianceId: string,
    permission: string,
  ) => requireAlliancePermission(sessionId, allianceId, permission),
}));

vi.mock("@/lib/trains/api-context", () => ({
  resolveTrainRequestContext: vi.fn().mockResolvedValue({
    sessionId: "sess-1",
    allianceId: "ally-1",
    operatingMode: "native",
  }),
}));

vi.mock("@/lib/trains/alliance-track-depart.server", () => ({
  loadAllianceTrackDepartMinutes: vi.fn().mockResolvedValue({ 1: 0, 2: 720 }),
  saveAllianceTrackDepartMinutes: vi.fn().mockResolvedValue({ 1: 60, 2: 780 }),
}));

vi.mock("@/lib/bff/audit", () => ({
  writeAuditLog: vi.fn().mockResolvedValue(undefined),
}));

describe("train track-times", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAlliancePermission.mockResolvedValue(null);
  });

  it("GET returns formatted times and canManage when trains:write is allowed", async () => {
    const { requireSessionPermission } = await import("@/lib/rbac/require-permission");
    vi.mocked(requireSessionPermission)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);

    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      track1: string;
      track2: string;
      canManage: boolean;
    };
    expect(body.track1).toBe("00:00");
    expect(body.track2).toBe("12:00");
    expect(body.canManage).toBe(true);
    expect(requireSessionPermission).toHaveBeenCalledWith("sess-1", "scores:read");
    expect(requireSessionPermission).toHaveBeenCalledWith("sess-1", "trains:write");
  });

  it("GET sets canManage false when trains:write is denied", async () => {
    const { requireSessionPermission } = await import("@/lib/rbac/require-permission");
    vi.mocked(requireSessionPermission)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(
        NextResponse.json({ error: "Forbidden" }, { status: 403 }),
      );

    const res = await GET();
    const body = (await res.json()) as { canManage: boolean };
    expect(body.canManage).toBe(false);
  });

  it("PATCH 403s when trains:write is denied for the resolved alliance", async () => {
    requireAlliancePermission.mockResolvedValueOnce(
      NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    );

    const res = await PATCH(
      new Request("http://localhost/api/trains/track-times", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ track1: "01:00", track2: "13:00" }),
      }),
    );
    expect(res.status).toBe(403);
    expect(requireAlliancePermission).toHaveBeenCalledWith(
      "sess-1",
      "ally-1",
      "trains:write",
    );
  });

  it("PATCH saves both track times and audits changes", async () => {
    const { saveAllianceTrackDepartMinutes } = await import(
      "@/lib/trains/alliance-track-depart.server"
    );
    const { writeAuditLog } = await import("@/lib/bff/audit");

    const res = await PATCH(
      new Request("http://localhost/api/trains/track-times", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ track1: "01:00", track2: "13:00" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(requireAlliancePermission).toHaveBeenCalledWith(
      "sess-1",
      "ally-1",
      "trains:write",
    );
    expect(saveAllianceTrackDepartMinutes).toHaveBeenCalledWith("ally-1", {
      1: 60,
      2: 780,
    });
    expect(writeAuditLog).toHaveBeenCalled();
  });

  it("PATCH 400s invalid time strings", async () => {
    const res = await PATCH(
      new Request("http://localhost/api/trains/track-times", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ track1: "nope", track2: "12:00" }),
      }),
    );
    expect(res.status).toBe(400);
  });
});