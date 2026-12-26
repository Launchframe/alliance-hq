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

import { schema } from "@/lib/db";
import {
  lockedAshedCredentialConflictsWithHqUser,
  requirePlanWebActor,
  type PlanTx,
} from "./access.server";
import { PlunderPlanError } from "./types.shared";

function makeShareSelectTx() {
  const shareCalls: string[] = [];
  const makeChain = (label: string, result: unknown) => {
    const forShare = vi.fn(async () => {
      shareCalls.push(label);
      return result;
    });
    return {
      where: vi.fn(() => ({ for: forShare })),
      innerJoin: vi.fn(() => ({
        where: vi.fn(() => ({ for: forShare })),
      })),
    };
  };
  const tx = {
    select: vi.fn(() => ({
      from: vi.fn((table: unknown) => {
        if (table === schema.ashedCredentials) {
          return makeChain("ashed_credentials", [{ userId: "ashed-a" }]);
        }
        if (table === schema.hqUsers) {
          return makeChain("hq_users", [{ userId: "ashed-b" }]);
        }
        return makeChain("other", []);
      }),
    })),
  } as unknown as PlanTx;
  return { tx, shareCalls };
}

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

  it("reads ashed credentials and hq user on the plan transaction with FOR SHARE", async () => {
    const { tx, shareCalls } = makeShareSelectTx();
    await expect(
      lockedAshedCredentialConflictsWithHqUser(tx, "sess-1", "hq-1"),
    ).resolves.toBe(true);
    expect(shareCalls).toEqual(["ashed_credentials", "hq_users"]);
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