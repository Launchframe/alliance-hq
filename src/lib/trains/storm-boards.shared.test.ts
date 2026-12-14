import { describe, expect, it } from "vitest";

import {
  rankStormCategoryBoard,
  selectStormTopN,
  stormCategoryBoardKeys,
  stormLedgerBoardKey,
} from "@/lib/trains/storm-boards.shared";

describe("storm category boards", () => {
  it("keeps legacy team keys only for the total board", () => {
    expect(stormCategoryBoardKeys("A", "total")).toEqual([
      "a:total",
      "a",
      "team_a",
      "team-a",
    ]);
    expect(stormCategoryBoardKeys("B", "kills")).toEqual(["b:kills"]);
  });

  it("writes category screenshots to a category key and leaves total on the team board", () => {
    expect(
      stormLedgerBoardKey({ team: "A", category: "capture" }),
    ).toBe("a:capture");
    expect(stormLedgerBoardKey({ team: "A", category: "total" })).toBeNull();
    expect(
      stormLedgerBoardKey({
        team: "A",
        category: "capture",
        explicitBoardKey: "custom",
      }),
    ).toBe("custom");
  });

  it("ranks positive scores with exact integer comparison", () => {
    const board = rankStormCategoryBoard([
      { memberId: "small", memberName: "Small", score: "10" },
      { memberId: "big", memberName: "Big", score: "9007199254740993" },
      { memberId: "zero", memberName: "Zero", score: "0" },
    ]);
    expect(board.map((row) => row.memberId)).toEqual(["big", "small"]);
  });

  it("leaves the conductor out of the top slot", () => {
    const board = rankStormCategoryBoard([
      { memberId: "a", memberName: "A", score: "9" },
      { memberId: "b", memberName: "B", score: "4" },
    ]);
    const { available } = selectStormTopN({
      board,
      topN: 1,
      excludeMemberId: "a",
    });
    expect(available.map((row) => row.memberId)).toEqual(["b"]);
  });
});
