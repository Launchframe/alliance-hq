import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  selectIndex: 0,
  deleteWhere: vi.fn(),
}));

function nextSelectResult() {
  const results = [
    [
      {
        id: "mem-1",
        allianceId: "ally-1",
        hqUserId: "target-user",
        roleId: "role-viewer",
        status: "active",
      },
    ],
    [{ count: 2 }],
    [{ id: "ally-2", tag: "B", slug: "b", ashedAllianceId: null }],
  ];
  const result = results[state.selectIndex] ?? [];
  state.selectIndex += 1;
  return result;
}

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    select: () => {
      const chain: Record<string, unknown> = {};
      const passthrough = () => chain;
      chain.from = passthrough;
      chain.innerJoin = passthrough;
      chain.where = passthrough;
      chain.orderBy = passthrough;
      chain.limit = () => Promise.resolve(nextSelectResult());
      chain.then = (resolve: (value: unknown) => void) =>
        resolve(nextSelectResult());
      return chain;
    },
    transaction: async (fn: (tx: unknown) => Promise<void>) => {
      const tx = {
        update: () => ({
          set: () => ({
            where: () => ({
              returning: () => Promise.resolve([{ id: "mem-1" }]),
            }),
          }),
        }),
        delete: () => ({
          where: (...args: unknown[]) => {
            state.deleteWhere(...args);
            return Promise.resolve(undefined);
          },
        }),
      };
      await fn(tx);
    },
  }),
  schema: {
    allianceMemberships: {
      id: "am.id",
      allianceId: "am.allianceId",
      hqUserId: "am.hqUserId",
      roleId: "am.roleId",
      status: "am.status",
    },
    allianceVideoProcessors: {
      allianceId: "avp.allianceId",
      hqUserId: "avp.hqUserId",
    },
    sessions: {
      hqUserId: "s.hqUserId",
      currentAllianceId: "s.currentAllianceId",
      allianceTag: "s.allianceTag",
      allianceId: "s.allianceId",
      updatedAt: "s.updatedAt",
    },
    alliances: {
      id: "alliances.id",
      tag: "alliances.tag",
      slug: "alliances.slug",
      ashedAllianceId: "alliances.ashedAllianceId",
    },
    roles: { name: "roles.name", id: "roles.id" },
  },
}));

vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => args,
  asc: (value: unknown) => value,
  eq: (left: unknown, right: unknown) => ({ left, right }),
  ne: (left: unknown, right: unknown) => ({ left, right }),
  sql: Object.assign(
    (strings: TemplateStringsArray, ...values: unknown[]) => ({
      strings,
      values,
    }),
    { raw: (value: string) => value },
  ),
}));

vi.mock("@/lib/bff/officer-action-audit.server", () => ({
  writeOfficerActionAudit: vi.fn(),
}));

vi.mock("@/lib/rbac/constants", () => ({
  ROLE_IDS: { owner: "role-owner" },
}));

import { revokeAllianceMembership } from "./revoke-alliance-membership.server";

describe("revokeAllianceMembership processor grants", () => {
  beforeEach(() => {
    state.selectIndex = 0;
    state.deleteWhere.mockClear();
  });

  it("removes video processor grants for the revoked alliance in the membership transaction", async () => {
    await revokeAllianceMembership({
      membershipId: "mem-1",
      actorHqUserId: "admin-1",
      actorSessionId: "sess-admin",
      actorSessionAllianceId: "ally-1",
      mode: "admin",
      expectedHqUserId: "target-user",
    });
    expect(state.deleteWhere).toHaveBeenCalled();
  });
});