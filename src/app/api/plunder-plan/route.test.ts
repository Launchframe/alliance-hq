import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requirePlanWebActor: vi.fn(),
  loadPlunderPlan: vi.fn(),
}));

vi.mock("@/lib/plunder-plan/access.server", () => ({
  requirePlanWebActor: mocks.requirePlanWebActor,
}));

vi.mock("@/lib/plunder-plan/service.server", () => ({
  loadPlunderPlan: mocks.loadPlunderPlan,
  mutatePlunderPlan: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

import { GET } from "./route";
import { PlunderPlanError } from "@/lib/plunder-plan/types.shared";

describe("GET /api/plunder-plan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 for cookieless requests", async () => {
    mocks.requirePlanWebActor.mockRejectedValue(new PlunderPlanError("forbidden", 401));

    const response = await GET(new Request("http://localhost/api/plunder-plan"));

    expect(response.status).toBe(401);
    expect(mocks.loadPlunderPlan).not.toHaveBeenCalled();
  });
});