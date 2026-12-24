import { describe, expect, it } from "vitest";

import { normalizeVsResult } from "@/lib/vs-performance/match-results.shared";

describe("economic victory day totals normalization", () => {
  it("derives won/lost outcomes for unequal final totals", () => {
    const normalized = normalizeVsResult({
      totals: { ourScore: "200", opponentScore: "100" },
      reportedOutcome: null,
      finality: "final",
    });
    expect(normalized.outcome).toBe("won");
    expect(
      normalizeVsResult({
        totals: { ourScore: "50", opponentScore: "90" },
        reportedOutcome: null,
        finality: "final",
      }).outcome,
    ).toBe("lost");
  });

  it("keeps pending only for tied final totals", () => {
    expect(
      normalizeVsResult({
        totals: { ourScore: "100", opponentScore: "100" },
        reportedOutcome: null,
        finality: "final",
      }).outcome,
    ).toBe("pending");
  });
});