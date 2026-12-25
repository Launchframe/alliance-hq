import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";

describe("internal e2e oauth-link complete route guard", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("404s when E2E_TEST is true but VERCEL_ENV is production", async () => {
    vi.stubEnv("E2E_TEST", "true");
    vi.stubEnv("VERCEL_ENV", "production");
    const res = await GET(
      new Request(
        "http://localhost/api/internal/e2e/oauth-link/complete?provider=google&providerAccountId=acct-1",
      ),
    );
    expect(res.status).toBe(404);
  });

  it("returns 400 for missing input when the harness is enabled", async () => {
    vi.stubEnv("E2E_TEST", "true");
    vi.stubEnv("VERCEL_ENV", "");
    const res = await GET(
      new Request("http://localhost/api/internal/e2e/oauth-link/complete"),
    );
    expect(res.status).toBe(400);
  });
});