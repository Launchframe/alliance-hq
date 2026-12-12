import { describe, expect, it, vi } from "vitest";
import { CoverageConflictError } from "./coverage.server";

vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => `t:${key}` }));
vi.mock("@/lib/session", () => ({ requireApiSession: async () => ({ id: "sess", hqUserId: "officer" }) }));
vi.mock("@/lib/rbac/require-permission", () => ({ requireTrainOfficer: async () => null }));
vi.mock("@/lib/trains/api-context", () => ({ resolveTrainRequestContext: async () => ({ allianceId: "alliance" }) }));

import { withTrainCoverage } from "./train-coverage-route.server";

describe("withTrainCoverage", () => {
  it("returns staleEntry when coverage conflicts cleared before mutation", async () => {
    const wrapped = withTrainCoverage(async () => {
      throw new CoverageConflictError([]);
    });
    const res = await wrapped(
      new Request("http://localhost/api/trains/conductor/lock", {
        method: "POST",
        body: JSON.stringify({ coverage: { conflicts: [], note: "note", requestId: "request" } }),
      }),
    );
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({
      code: "coverage_conflict",
      error: "t:staleEntry",
      conflicts: [],
    });
  });
});