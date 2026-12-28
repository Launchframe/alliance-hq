import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireApiSession = vi.fn();
const mockRequireSessionPermission = vi.fn();
const mockGetActivityPrincipalForSession = vi.fn();
const mockGetHqMemberLinkForUser = vi.fn();
const mockGetCommanderByAshedMemberId = vi.fn();
const mockSetWarRankVrBonus = vi.fn();

vi.mock("@/lib/session", () => ({
  requireApiSession: (...args: unknown[]) => mockRequireApiSession(...args),
}));

vi.mock("@/lib/rbac/require-permission", () => ({
  requireSessionPermission: (...args: unknown[]) =>
    mockRequireSessionPermission(...args),
}));

vi.mock("@/lib/activity/access.server", () => ({
  getActivityPrincipalForSession: (...args: unknown[]) =>
    mockGetActivityPrincipalForSession(...args),
}));

vi.mock("@/lib/member-link/repository.server", () => ({
  getHqMemberLinkForUser: (...args: unknown[]) =>
    mockGetHqMemberLinkForUser(...args),
}));

const mockResolveVrSeasonContext = vi.fn();

vi.mock("@/lib/vr/repository", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/lib/vr/repository")>();
  return {
    ...original,
    getCommanderByAshedMemberId: (...args: unknown[]) =>
      mockGetCommanderByAshedMemberId(...args),
    setWarRankVrBonus: (...args: unknown[]) => mockSetWarRankVrBonus(...args),
    resolveVrSeasonContext: (...args: unknown[]) =>
      mockResolveVrSeasonContext(...args),
  };
});

vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en-US"),
  getTranslations: () => Promise.resolve((key: string) => key),
}));

import { WAR_RANK_VR_BONUS_MAX } from "@/lib/vr/effective-vr.shared";
import { WarRankVrBonusTargetChangedError } from "@/lib/vr/repository";

import { POST } from "./route";

const SESSION = {
  id: "sess-1",
  hqUserId: "hq-1",
  currentAllianceId: "ally-1",
  allianceId: "ally-1",
  expiresAt: new Date(Date.now() + 60_000),
};

const PRINCIPAL = {
  hqUserId: "hq-1",
  sessionId: "sess-1",
  currentAllianceId: "ally-1",
  permissions: new Set(["members:read"]),
  isPlatformMaintainer: false,
  scopeFence: "",
};

function jsonRequest(body: unknown) {
  return new Request("http://localhost/api/vr/war-rank-bonus", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/vr/war-rank-bonus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireApiSession.mockResolvedValue(SESSION);
    mockRequireSessionPermission.mockResolvedValue(null);
    mockGetActivityPrincipalForSession.mockResolvedValue(PRINCIPAL);
    mockGetHqMemberLinkForUser.mockResolvedValue({ ashedMemberId: "member-1" });
    mockGetCommanderByAshedMemberId.mockResolvedValue({
      commanderId: "cmd-1",
      weeklyPassActive: true,
      warRankVrBonus: 0,
    });
    mockSetWarRankVrBonus.mockResolvedValue(true);
    mockResolveVrSeasonContext.mockResolvedValue({
      seasonKey: "6",
      isPostSeason: false,
      vrUpdatesLocked: false,
      vrSandboxActive: false,
      priorSeason: null,
    });
  });

  it("rejects anonymous requests", async () => {
    mockRequireApiSession.mockResolvedValue(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    );

    const res = await POST(jsonRequest({ warRankVrBonus: 500 }));

    expect(res.status).toBe(401);
    expect(mockSetWarRankVrBonus).not.toHaveBeenCalled();
  });

  it("rejects sessions without members:read", async () => {
    mockRequireSessionPermission.mockResolvedValue(
      NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    );

    const res = await POST(jsonRequest({ warRankVrBonus: 500 }));

    expect(res.status).toBe(403);
    expect(mockSetWarRankVrBonus).not.toHaveBeenCalled();
  });

  it("rejects sessions without a verified principal", async () => {
    mockGetActivityPrincipalForSession.mockResolvedValue(null);

    const res = await POST(jsonRequest({ warRankVrBonus: 500 }));

    expect(res.status).toBe(403);
    expect(mockSetWarRankVrBonus).not.toHaveBeenCalled();
  });

  it.each([
    { warRankVrBonus: -1 },
    { warRankVrBonus: 12.5 },
    { warRankVrBonus: WAR_RANK_VR_BONUS_MAX + 1 },
    { warRankVrBonus: "500" },
    {},
  ])("rejects invalid body %j", async (body) => {
    const res = await POST(jsonRequest(body));

    expect(res.status).toBe(400);
    expect(mockSetWarRankVrBonus).not.toHaveBeenCalled();
  });

  it("requires a linked commander", async () => {
    mockGetHqMemberLinkForUser.mockResolvedValue(null);

    const res = await POST(jsonRequest({ warRankVrBonus: 500 }));

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "member_link_required" });
    expect(mockSetWarRankVrBonus).not.toHaveBeenCalled();
  });

  it("saves the bonus for the caller's own linked commander only", async () => {
    const res = await POST(jsonRequest({ warRankVrBonus: 500 }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mockGetHqMemberLinkForUser).toHaveBeenCalledWith("ally-1", "hq-1");
    expect(mockSetWarRankVrBonus).toHaveBeenCalledWith({
      commanderId: "cmd-1",
      allianceId: "ally-1",
      ashedMemberId: "member-1",
      hqUserId: "hq-1",
      warRankVrBonus: 500,
      activity: { identity: { kind: "web", principal: PRINCIPAL } },
    });
  });

  it("rejects writes while post-season VR updates are locked", async () => {
    mockResolveVrSeasonContext.mockResolvedValue({
      seasonKey: "6",
      isPostSeason: true,
      vrUpdatesLocked: true,
      vrSandboxActive: false,
      priorSeason: "6",
    });

    const res = await POST(jsonRequest({ warRankVrBonus: 500 }));

    expect(res.status).toBe(403);
    expect(mockSetWarRankVrBonus).not.toHaveBeenCalled();
  });

  it("rejects writes while VR sandbox practice is active", async () => {
    mockResolveVrSeasonContext.mockResolvedValue({
      seasonKey: "sandbox:practice",
      isPostSeason: false,
      vrUpdatesLocked: false,
      vrSandboxActive: true,
      priorSeason: null,
    });

    const zero = await POST(jsonRequest({ warRankVrBonus: 0 }));
    expect(zero.status).toBe(403);
    expect(mockSetWarRankVrBonus).not.toHaveBeenCalled();
  });

  it("rejects a non-zero bonus before season 6", async () => {
    mockResolveVrSeasonContext.mockResolvedValue({
      seasonKey: "5",
      isPostSeason: false,
      vrUpdatesLocked: false,
      vrSandboxActive: false,
      priorSeason: null,
    });

    const res = await POST(jsonRequest({ warRankVrBonus: 500 }));

    expect(res.status).toBe(400);
    expect(mockSetWarRankVrBonus).not.toHaveBeenCalled();
  });

  it("maps a changed target to a 404", async () => {
    mockSetWarRankVrBonus.mockRejectedValue(new WarRankVrBonusTargetChangedError());

    const res = await POST(jsonRequest({ warRankVrBonus: 500 }));

    expect(res.status).toBe(404);
  });
});
