import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getDb,
  provisionAllianceMembership,
  isCommanderReservedByPendingClaim,
  getHqMemberLinkByAllianceAndMember,
} = vi.hoisted(() => ({
  getDb: vi.fn(),
  provisionAllianceMembership: vi.fn(),
  isCommanderReservedByPendingClaim: vi.fn(),
  getHqMemberLinkByAllianceAndMember: vi.fn(),
}));

vi.mock("./claim-seat-reservation.server", () => ({
  isCommanderReservedByPendingClaim,
}));

vi.mock("./claim-seat-accept-lock.server", () => ({
  withClaimSeatAcceptLock: vi.fn(
    async (
      _allianceId: string,
      _ashedMemberId: string,
      run: (tx: {
        execute: ReturnType<typeof vi.fn>;
        update: ReturnType<typeof vi.fn>;
        insert: ReturnType<typeof vi.fn>;
      }) => Promise<unknown>,
    ) => {
      const db = getDb();
      return db.transaction(async (tx: unknown) => {
        const lockedTx = {
          ...(tx as object),
          execute: vi.fn().mockResolvedValue(undefined),
        };
        return run(lockedTx as never);
      });
    },
  ),
}));

vi.mock("./provision-membership", () => ({
  provisionAllianceMembership,
}));

vi.mock("@/lib/member-link/repository.server", () => ({
  getHqMemberLinkByAllianceAndMember,
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  return {
    ...actual,
    getDb,
  };
});

import { ROLE_IDS } from "@/lib/rbac/constants";

import { redeemAllianceJoinCode } from "./join-codes";

function joinCodeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "jc-1",
    allianceId: "a1",
    roleId: ROLE_IDS.owner,
    targetAshedMemberId: "m-r5",
    codeHash: "hash",
    revokedAt: null,
    expiresAt: new Date(Date.now() + 60_000),
    redemptionCount: 0,
    maxRedemptions: 1,
    ...overrides,
  };
}

describe("redeemAllianceJoinCode claim-bound RBAC defer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    provisionAllianceMembership.mockResolvedValue({
      allianceId: "a1",
      allianceTag: "LFgo",
      allianceName: "Test",
      hqUserId: "u1",
      roleName: "member",
    });
    isCommanderReservedByPendingClaim.mockResolvedValue(false);
    getHqMemberLinkByAllianceAndMember.mockResolvedValue(null);
  });

  it("provisions member (not invite role) when a claim target is pending", async () => {
    const joinCode = joinCodeRow();
    const txInsert = vi.fn().mockResolvedValue(undefined);
    const selectResults = [
      [joinCode],
      [] as unknown[],
      [{ email: "u1@example.com" }],
    ];
    getDb.mockReturnValue({
      select: vi.fn(() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(selectResults.shift() ?? []),
          }),
        }),
      })),
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<void>) => {
        const tx = {
          execute: vi.fn().mockResolvedValue(undefined),
          update: vi.fn(() => ({
            set: () => ({
              where: () => ({
                returning: () => Promise.resolve([{ id: joinCode.id }]),
              }),
            }),
          })),
          insert: () => ({ values: txInsert }),
        };
        await fn(tx);
      }),
    });

    await redeemAllianceJoinCode({
      code: "LFGO-TESTCODE",
      hqUserId: "u1",
      sessionId: "sess-1",
    });

    expect(provisionAllianceMembership).toHaveBeenCalledWith(
      expect.objectContaining({
        roleId: ROLE_IDS.member,
        ownerEmail: null,
      }),
    );
  });

  it("rejects redeem when another acceptor reserved the claim seat", async () => {
    const joinCode = joinCodeRow();
    const transaction = vi.fn(async (fn: (tx: unknown) => Promise<void>) => {
      await fn({
        execute: vi.fn().mockResolvedValue(undefined),
        update: vi.fn(),
        insert: vi.fn(),
      });
    });
    const selectResults = [[joinCode], [] as unknown[]];
    getDb.mockReturnValue({
      select: vi.fn(() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(selectResults.shift() ?? []),
          }),
        }),
      })),
      transaction,
    });
    isCommanderReservedByPendingClaim.mockResolvedValue(true);

    await expect(
      redeemAllianceJoinCode({
        code: "LFGO-TESTCODE",
        hqUserId: "u1",
        sessionId: "sess-1",
      }),
    ).rejects.toMatchObject({ code: "commander_already_claimed" });
    expect(transaction).toHaveBeenCalled();
    expect(provisionAllianceMembership).not.toHaveBeenCalled();
  });

  it("keeps re-redeem deferred to member while the claim is pending", async () => {
    const joinCode = joinCodeRow({ redemptionCount: 1 });
    const selectResults = [[joinCode], [{ id: "red-1" }]];
    getDb.mockReturnValue({
      select: vi.fn(() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(selectResults.shift() ?? []),
          }),
        }),
      })),
    });

    await redeemAllianceJoinCode({
      code: "LFGO-TESTCODE",
      hqUserId: "u1",
      sessionId: "sess-1",
    });

    expect(getHqMemberLinkByAllianceAndMember).toHaveBeenCalledWith(
      "a1",
      "m-r5",
    );
    expect(provisionAllianceMembership).toHaveBeenCalledWith(
      expect.objectContaining({
        roleId: ROLE_IDS.member,
        rolePolicy: "preserve_existing",
      }),
    );
  });
});
