import { describe, expect, it } from "vitest";

import {
  rankThpWeekGainBoard,
  thpWeekGain,
  topThpGainCandidates,
} from "@/lib/trains/thp-week-gain.shared";

describe("thpWeekGain", () => {
  it("is the last in-week total minus the last total before the week", () => {
    expect(thpWeekGain({ lastInWeek: 1_500, lastBefore: 1_000 })).toBe(500);
  });

  it("is null when either snapshot is missing or unusable", () => {
    expect(thpWeekGain({ lastInWeek: 1_500 })).toBeNull();
    expect(thpWeekGain({ lastBefore: 1_000 })).toBeNull();
    expect(thpWeekGain(null)).toBeNull();
    expect(
      thpWeekGain({ lastInWeek: Number.NaN, lastBefore: 1_000 }),
    ).toBeNull();
  });

  it("keeps a flat or negative week as a real (non-positive) gain", () => {
    expect(thpWeekGain({ lastInWeek: 1_000, lastBefore: 1_000 })).toBe(0);
    expect(thpWeekGain({ lastInWeek: 900, lastBefore: 1_000 })).toBe(-100);
  });
});

describe("rankThpWeekGainBoard", () => {
  it("ranks by gain and omits members without both snapshots", () => {
    const board = rankThpWeekGainBoard([
      {
        memberId: "a",
        memberName: "Alpha",
        snapshots: { lastInWeek: 1_200, lastBefore: 1_000 },
      },
      {
        memberId: "b",
        memberName: "Bravo",
        snapshots: { lastInWeek: 2_000, lastBefore: 1_000 },
      },
      {
        memberId: "new",
        memberName: "New member",
        snapshots: { lastInWeek: 5_000 },
      },
      { memberId: "none", memberName: "No data", snapshots: null },
    ]);
    expect(board.map((row) => [row.memberId, row.thpWeekGain])).toEqual([
      ["b", 1_000],
      ["a", 200],
    ]);
  });
});

describe("topThpGainCandidates", () => {
  const entry = (memberId: string, memberName: string, gain: number) => ({
    memberId,
    memberName,
    snapshots: { lastInWeek: 1_000 + gain, lastBefore: 1_000 },
  });

  it("returns the single highest gainer", () => {
    const board = rankThpWeekGainBoard([
      entry("a", "Alpha", 100),
      entry("b", "Bravo", 300),
    ]);
    expect(topThpGainCandidates(board).map((row) => row.memberId)).toEqual([
      "b",
    ]);
  });

  it("returns every member tied at the top so the wheel can break the tie", () => {
    const board = rankThpWeekGainBoard([
      entry("a", "Alpha", 300),
      entry("b", "Bravo", 300),
      entry("c", "Charlie", 100),
    ]);
    expect(topThpGainCandidates(board).map((row) => row.memberId)).toEqual([
      "a",
      "b",
    ]);
  });

  it("returns nobody when the best gain is not positive", () => {
    expect(topThpGainCandidates([])).toEqual([]);
    expect(
      topThpGainCandidates(
        rankThpWeekGainBoard([entry("a", "Alpha", 0), entry("b", "Bravo", -5)]),
      ),
    ).toEqual([]);
  });
});
