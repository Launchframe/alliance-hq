import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireApiSession: vi.fn(),
  sessionHasPermissionForAlliance: vi.fn(),
}));

vi.mock("@/lib/session", () => ({
  requireApiSession: mocks.requireApiSession,
}));

vi.mock("@/lib/rbac/context", () => ({
  sessionHasPermissionForAlliance: mocks.sessionHasPermissionForAlliance,
}));

import { requirePlanWebActor } from "./access.server";
import { PlunderPlanError } from "./types.shared";

describe("requirePlanWebActor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sessionHasPermissionForAlliance.mockResolvedValue(true);
  });

  it("forwards requireApiSession 401 instead of mapping cookieless access to 403", async () => {
    mocks.requireApiSession.mockResolvedValue(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    );

    await expect(requirePlanWebActor()).rejects.toMatchObject({
      code: "forbidden",
      status: 401,
    });
    expect(mocks.sessionHasPermissionForAlliance).not.toHaveBeenCalled();
  });

  it("returns a web actor for an authenticated session", async () => {
    mocks.requireApiSession.mockResolvedValue({
      id: "sess-1",
      hqUserId: "hq-1",
      currentAllianceId: "alliance-1",
    });

    await expect(requirePlanWebActor()).resolves.toEqual({
      kind: "web",
      allianceId: "alliance-1",
      hqUserId: "hq-1",
      sessionId: "sess-1",
    });
  });

  it("still maps an authenticated session without alliance context to 403", async () => {
    mocks.requireApiSession.mockResolvedValue({
      id: "sess-1",
      hqUserId: "hq-1",
      currentAllianceId: null,
    });

    await expect(requirePlanWebActor()).rejects.toBeInstanceOf(PlunderPlanError);
    await expect(requirePlanWebActor()).rejects.toMatchObject({ status: 403 });
  });
});