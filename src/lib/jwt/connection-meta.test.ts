import { describe, expect, it } from "vitest";

import { buildAshedConnectionMeta } from "@/lib/jwt/connection-meta";

describe("buildAshedConnectionMeta", () => {
  it("formats token expiry without throwing when dateStyle is long", () => {
    const meta = buildAshedConnectionMeta(
      {
        tokenExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        expiryReminderDays: 14,
      },
      "en-US",
    );

    expect(meta.tokenExpiresAtFormatted).toBeTruthy();
    expect(meta.isTokenExpired).toBe(false);
  });
});
