import { afterEach, describe, expect, it, vi } from "vitest";

import { POST } from "./route";

function postRequest(body: unknown): Request {
  return new Request("http://localhost/api/internal/e2e/oauth-link", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("internal e2e oauth-link route guard", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("404s when E2E_TEST is unset", async () => {
    vi.stubEnv("E2E_TEST", "");
    vi.stubEnv("VERCEL_ENV", "");
    const res = await POST(postRequest({ action: "resolve_owner", provider: "google", providerAccountId: "x" }));
    expect(res.status).toBe(404);
  });

  it("404s when E2E_TEST is true but VERCEL_ENV is production", async () => {
    vi.stubEnv("E2E_TEST", "true");
    vi.stubEnv("VERCEL_ENV", "production");
    const res = await POST(postRequest({ action: "resolve_owner", provider: "google", providerAccountId: "x" }));
    expect(res.status).toBe(404);
  });

  it("accepts requests under E2E_TEST outside production", async () => {
    vi.stubEnv("E2E_TEST", "true");
    vi.stubEnv("VERCEL_ENV", "");
    const res = await POST(
      postRequest({
        action: "not_a_real_action",
        provider: "google",
        providerAccountId: "acct-1",
      }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toEqual({ error: "invalid_action" });
  });
});