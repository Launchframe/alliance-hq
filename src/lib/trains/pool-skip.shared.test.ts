import { describe, expect, it } from "vitest";

import {
  isRankPoolSkipType,
  omitPermanentlySkippedCandidates,
  rankPoolForSkip,
  sequencePositionsAfterMax,
} from "@/lib/trains/pool-skip.shared";

describe("rank pool skip", () => {
  it("allows rank pools and refuses event scores", () => {
    expect(rankPoolForSkip({ kind: "rank_pool", pool: "r3", draw: "wheel" })).toBe(
      "r3",
    );
    expect(rankPoolForSkip({ kind: "vs_top_n", topN: 1 })).toBeNull();
    expect(rankPoolForSkip({ kind: "price_is_freight", board: "weekday" })).toBeNull();
    expect(isRankPoolSkipType("heavy_hitter")).toBe(true);
    expect(isRankPoolSkipType("event_top_x")).toBe(false);
  });

  it("appends unskipped members after the current maximum sequence", () => {
    expect(sequencePositionsAfterMax(4, 3)).toEqual([5, 6, 7]);
    expect(sequencePositionsAfterMax(0, 1)).toEqual([1]);
  });

  it("drops permanently skipped members before a generation is seeded", () => {
    expect(
      omitPermanentlySkippedCandidates(
        [{ memberId: "a" }, { memberId: "b" }],
        new Set(["b"]),
      ),
    ).toEqual([{ memberId: "a" }]);
  });
});
