import { describe, expect, it } from "vitest";

import { parseAshedTimestamp } from "./ashed-timestamp.shared";

describe("parseAshedTimestamp", () => {
  it("anchors calendar dates at game-server midnight (UTC−2 → 02:00Z)", () => {
    const parsed = parseAshedTimestamp("2026-03-15");
    expect(parsed?.toISOString()).toBe("2026-03-15T02:00:00.000Z");
  });

  it("parses timezone-less datetimes as UTC", () => {
    const parsed = parseAshedTimestamp("2026-03-15 18:30:00");
    expect(parsed?.toISOString()).toBe("2026-03-15T18:30:00.000Z");
  });

  it("preserves explicit offsets", () => {
    const parsed = parseAshedTimestamp("2026-03-15T18:30:00-03:00");
    expect(parsed?.toISOString()).toBe("2026-03-15T21:30:00.000Z");
  });
});