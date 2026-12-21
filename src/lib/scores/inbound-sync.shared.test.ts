import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  inboundScoreSyncBlocked,
  inboundScoreSyncIsFresh,
} from "./inbound-sync.shared";

describe("inbound score sync freshness", () => {
  const now = Date.parse("2026-12-21T02:20:00.000Z");

  it("treats a recent successful nightly sync as fresh", () => {
    expect(
      inboundScoreSyncIsFresh(
        { status: "synced", syncedAt: new Date("2026-12-21T02:12:00.000Z") },
        now,
      ),
    ).toBe(true);
  });

  it("retries when the last sync failed or is older than the digest window", () => {
    expect(
      inboundScoreSyncIsFresh(
        { status: "failed", syncedAt: new Date("2026-12-21T02:12:00.000Z") },
        now,
      ),
    ).toBe(false);
    expect(
      inboundScoreSyncIsFresh(
        { status: "synced", syncedAt: new Date("2026-12-20T02:12:00.000Z") },
        now,
      ),
    ).toBe(false);
    expect(inboundScoreSyncBlocked("credentials_required")).toBe(true);
    expect(inboundScoreSyncBlocked("synced")).toBe(false);
  });
});

describe("inbound score sync cron", () => {
  it("runs nightly after server midnight and before the missing-score digest", () => {
    const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      crons: Array<{ path: string; schedule: string }>;
    };
    const inbound = vercel.crons.find(
      (cron) => cron.path === "/api/internal/scores/inbound-sync",
    );
    const digest = vercel.crons.find(
      (cron) => cron.path === "/api/internal/ops/missing-score-digest",
    );
    expect(inbound?.schedule).toBe("10 2 * * *");
    expect(digest?.schedule).toBe("20 2 * * *");
  });
});
