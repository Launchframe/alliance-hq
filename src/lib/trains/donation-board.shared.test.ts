import { describe, expect, it } from "vitest";

import {
  donationCandidateAtRank,
  donationDateRangeForTrainDate,
  rankDonationBoard,
  selectDonationTopN,
} from "@/lib/trains/donation-board.shared";

const roster = new Map([
  ["a", { memberName: "Alpha", allianceRank: 3 }],
  ["b", { memberName: "Bravo", allianceRank: 2 }],
  ["c", { memberName: "Charlie", allianceRank: 3 }],
  ["d", { memberName: "Delta", allianceRank: 4 }],
]);

describe("donationDateRangeForTrainDate", () => {
  it("uses the previous Monday–Sunday week for the previous_week window", () => {
    expect(
      donationDateRangeForTrainDate({
        window: "previous_week",
        trainDate: "2026-07-29",
      }),
    ).toEqual({ startDate: "2026-07-20", endDate: "2026-07-26" });
  });

  it("uses the score reference day (train day − 1 − lead) for score_day", () => {
    expect(
      donationDateRangeForTrainDate({
        window: "score_day",
        trainDate: "2026-07-29",
        leadDays: 0,
      }),
    ).toEqual({ startDate: "2026-07-28", endDate: "2026-07-28" });
    expect(
      donationDateRangeForTrainDate({
        window: "score_day",
        trainDate: "2026-07-29",
        leadDays: 1,
      }),
    ).toEqual({ startDate: "2026-07-27", endDate: "2026-07-27" });
  });
});

describe("rankDonationBoard", () => {
  it("sorts by total descending and drops zero, negative, and non-roster donors", () => {
    const board = rankDonationBoard({
      totals: new Map([
        ["a", 500],
        ["b", 900],
        ["c", 0],
        ["departed", 10_000],
        ["d", -5],
      ]),
      roster,
    });
    expect(board.map((row) => [row.memberId, row.donationScore])).toEqual([
      ["b", 900],
      ["a", 500],
    ]);
  });

  it("breaks ties by name so the board is deterministic", () => {
    const board = rankDonationBoard({
      totals: new Map([
        ["c", 700],
        ["a", 700],
      ]),
      roster,
    });
    expect(board.map((row) => row.memberId)).toEqual(["a", "c"]);
  });

  it("applies the eligibility predicate before ranking so excluded donors take no slot", () => {
    const board = rankDonationBoard({
      totals: new Map([
        ["d", 5_000],
        ["a", 500],
        ["b", 900],
      ]),
      roster,
      isEligible: (memberId) => roster.get(memberId)?.allianceRank !== 4,
    });
    expect(board.map((row) => row.memberId)).toEqual(["b", "a"]);
  });
});

describe("selectDonationTopN", () => {
  const board = rankDonationBoard({
    totals: new Map([
      ["a", 400],
      ["b", 900],
      ["c", 700],
      ["d", 100],
    ]),
    roster,
  });

  it("scopes to the top N", () => {
    const { scoped, available } = selectDonationTopN({ board, topN: 2 });
    expect(scoped.map((row) => row.memberId)).toEqual(["b", "c"]);
    expect(available).toEqual(scoped);
  });

  it("excludes the conductor before taking the top N", () => {
    const { scoped } = selectDonationTopN({
      board,
      topN: 2,
      excludeMemberId: "b",
    });
    expect(scoped.map((row) => row.memberId)).toEqual(["c", "a"]);
  });

  it("drops members on time off after scoping, without backfilling", () => {
    const { scoped, available } = selectDonationTopN({
      board,
      topN: 2,
      awayMemberIds: new Set(["b"]),
    });
    expect(scoped.map((row) => row.memberId)).toEqual(["b", "c"]);
    expect(available.map((row) => row.memberId)).toEqual(["c"]);
  });
});

describe("donationCandidateAtRank", () => {
  const board = rankDonationBoard({
    totals: new Map([
      ["a", 400],
      ["b", 900],
    ]),
    roster,
  });

  it("returns the 1-based position", () => {
    expect(donationCandidateAtRank(board, 1)?.memberId).toBe("b");
    expect(donationCandidateAtRank(board, 2)?.memberId).toBe("a");
  });

  it("returns null when the board is shorter than the position", () => {
    expect(donationCandidateAtRank(board.slice(0, 1), 2)).toBeNull();
  });
});
