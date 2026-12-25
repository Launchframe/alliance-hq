import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "./route";

const requireApiSession = vi.fn();
const requireSessionPermission = vi.fn();
const parseDailyTotalsForBatch = vi.fn();

vi.mock("@/lib/session", () => ({
  requireApiSession: () => requireApiSession(),
}));

vi.mock("@/lib/rbac/require-permission", () => ({
  requireSessionPermission: (sessionId: string, permission: string) =>
    requireSessionPermission(sessionId, permission),
}));

vi.mock("@/lib/vs-performance/vs-capture-ocr.server", () => ({
  parseDailyTotalsForBatch: (buffer: Buffer) => parseDailyTotalsForBatch(buffer),
}));

describe("POST /api/vs-performance/capture/daily-batch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireApiSession.mockResolvedValue({ id: "sess-1", hqUserId: "hq-1" });
    requireSessionPermission.mockResolvedValue(null);
    parseDailyTotalsForBatch.mockResolvedValue({
      candidate: { kind: "daily_totals" },
      leftLabel: "ours",
      rightLabel: "theirs",
    });
  });

  it("requires scores:write before running duel OCR", async () => {
    const png = new Uint8Array([137, 80, 78, 71]);
    const form = new FormData();
    form.set(
      "image",
      new File([png], "shot.png", { type: "image/png" }),
    );
    const res = await POST(
      new Request("http://localhost/api/vs-performance/capture/daily-batch", {
        method: "POST",
        body: form,
      }),
    );
    expect(res.status).toBe(200);
    expect(requireSessionPermission).toHaveBeenCalledWith("sess-1", "scores:write");
    expect(parseDailyTotalsForBatch).toHaveBeenCalled();
  });

  it("does not parse when permission is denied", async () => {
    requireSessionPermission.mockResolvedValue(
      NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    );
    const form = new FormData();
    form.set(
      "image",
      new File([new Uint8Array([1, 2, 3])], "shot.png", { type: "image/png" }),
    );
    const res = await POST(
      new Request("http://localhost/api/vs-performance/capture/daily-batch", {
        method: "POST",
        body: form,
      }),
    );
    expect(res.status).toBe(403);
    expect(parseDailyTotalsForBatch).not.toHaveBeenCalled();
  });
});