import { describe, expect, it } from "vitest";

import {
  allianceHasMissingScores,
  closedDigestDates,
  expectedVsPeriod,
} from "./missing-score-digest.shared";

describe("missing score digest dates", () => {
  it("looks back over closed server days only", () => {
    expect(closedDigestDates("2026-09-07", 3)).toEqual([
      "2026-09-06",
      "2026-09-05",
      "2026-09-04",
    ]);
  });

  it("expects daily VS on match days and weekly totals on Sunday", () => {
    expect(expectedVsPeriod("2026-09-05")).toBe("daily");
    expect(expectedVsPeriod("2026-09-06")).toBe("weekly");
  });

  it("treats a blocked Ashed sync as a digest gap", () => {
    expect(
      allianceHasMissingScores({
        allianceId: "a1",
        allianceTag: "LFgo",
        missingVsDaily: [],
        missingVsWeekly: [],
        missingDonations: [],
        syncBlocked: true,
      }),
    ).toBe(true);
  });
});
