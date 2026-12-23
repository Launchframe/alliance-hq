import { describe, expect, it } from "vitest";

import {
  aroundShareLineWheelShareLeaderboard,
  formatWheelShareEligibilityLine,
  formatWheelShareScore,
  formatWheelShareWinChance,
  rankedWheelShareLeaderboard,
  resolveWheelShareEligibility,
  wheelShareScoreBoard,
  winProbabilityFromTicketPool,
} from "@/lib/trains/conductor-wheel-share.shared";

const labels = {
  vsMinimum: (score: string, minimum: string) =>
    `Eligible: ${score} (min ${minimum})`,
  tpif: (score: string, sweetSpot: string) =>
    `Prior-day VS ${score} — closest to ${sweetSpot}`,
  tpifWithChance: (score: string, chance: string) =>
    `Prior-day VS ${score} · ${chance} win chance`,
  economicVictory: (score: string, chance: string, poolSize: number | null) =>
    poolSize == null
      ? `${score} · ${chance} equal odds`
      : `${score} · ${chance} equal odds · ${poolSize} in the drawing pool`,
  vsLeaderboardRank: (rank: number, score: string, suffix: string) =>
    `#${rank} · ${score} ${suffix}`,
  vsLeaderboardScore: (score: string, suffix: string) => `${score} ${suffix}`,
};

describe("resolveWheelShareEligibility", () => {
  it("prefers qualified conductor minimums proof", () => {
    const eligibility = resolveWheelShareEligibility({
      rule: { kind: "rank_pool", pool: "r3", draw: "wheel" },
      winner: { memberId: "a", memberName: "Alpha", priorDayVsScore: 7_500_000 },
      qualification: {
        qualified: true,
        evaluationWindow: "weekly",
        periodStart: "2026-07-14",
        periodEnd: "2026-07-20",
        vs: {
          score: 7_500_000,
          minimum: 7_200_000,
          effectiveMinimum: 7_200_000,
          shortfall: 0,
        },
        donation: {
          score: 0,
          minimum: 0,
          effectiveMinimum: 0,
          shortfall: 0,
        },
      },
    });
    expect(eligibility).toEqual({
      kind: "vs_minimum",
      score: 7_500_000,
      minimum: 7_200_000,
    });
  });

  it("uses TPIF framing with win chance when provided", () => {
    const eligibility = resolveWheelShareEligibility({
      rule: { kind: "price_is_freight", board: "weekday" },
      winner: { memberId: "a", memberName: "Alpha", priorDayVsScore: 7_230_000 },
      winProbability: 0.127,
    });
    expect(eligibility).toEqual({
      kind: "tpif",
      score: 7_230_000,
      sweetSpot: 7_200_000,
      winProbability: 0.127,
    });
    expect(formatWheelShareEligibilityLine(eligibility, labels, "en-US")).toBe(
      "Prior-day VS +30,000 pts · 12.7% win chance",
    );
  });

  it("uses equal odds for an Economic Victory score", () => {
    const eligibility = resolveWheelShareEligibility({
      rule: { kind: "economic_victory" },
      winner: { memberId: "a", memberName: "Alpha", priorDayVsScore: 18_000_000 },
      winProbability: 1 / 40,
      poolSize: 40,
    });
    expect(eligibility).toMatchObject({
      kind: "economic_victory",
      score: 18_000_000,
      poolSize: 40,
    });
    expect(formatWheelShareEligibilityLine(eligibility, labels, "en-US")).toBe(
      "18M · 2.5% equal odds · 40 in the drawing pool",
    );
    expect(
      wheelShareScoreBoard(
        { kind: "economic_victory" },
        [
          { memberId: "a", memberName: "Alpha", priorDayVsScore: 18_000_000 },
          { memberId: "b", memberName: "Beta", priorDayVsScore: 22_000_000 },
        ],
        { economicShareLine: 20_000_000 },
      )?.kind,
    ).toBe("economic_draw");
  });

  it("uses VS leaderboard proof with explicit scoreboard rank only", () => {
    const eligibility = resolveWheelShareEligibility({
      rule: { kind: "vs_top_n", topN: 10 },
      winner: {
        memberId: "a",
        memberName: "Alpha",
        priorDayVsScore: 8_500_000,
      },
      leaderboardRank: 2,
    });
    expect(eligibility).toEqual({
      kind: "vs_leaderboard",
      score: 8_500_000,
      suffix: "VS",
      rank: 2,
    });
    expect(formatWheelShareEligibilityLine(eligibility, labels)).toBe(
      "#2 · 8.5M VS",
    );
  });

  it("keeps TPIF win-chance framing when conductor minimums also qualify", () => {
    const eligibility = resolveWheelShareEligibility({
      rule: { kind: "price_is_freight", board: "weekday" },
      winner: { memberId: "a", memberName: "Alpha", priorDayVsScore: 7_230_000 },
      winProbability: 0.127,
      qualification: {
        qualified: true,
        evaluationWindow: "weekly",
        periodStart: "2026-07-14",
        periodEnd: "2026-07-20",
        vs: {
          score: 45_000_000,
          minimum: 7_200_000,
          effectiveMinimum: 7_200_000,
          shortfall: 0,
        },
        donation: {
          score: 0,
          minimum: 0,
          effectiveMinimum: 0,
          shortfall: 0,
        },
      },
    });
    expect(eligibility).toEqual({
      kind: "tpif",
      score: 7_230_000,
      sweetSpot: 7_200_000,
      winProbability: 0.127,
    });
  });

  it("keeps VS leaderboard rank when conductor minimums also qualify", () => {
    const eligibility = resolveWheelShareEligibility({
      rule: { kind: "vs_top_n", topN: 10 },
      winner: {
        memberId: "a",
        memberName: "Alpha",
        priorDayVsScore: 8_500_000,
      },
      leaderboardRank: 2,
      qualification: {
        qualified: true,
        evaluationWindow: "weekly",
        periodStart: "2026-07-14",
        periodEnd: "2026-07-20",
        vs: {
          score: 45_000_000,
          minimum: 7_200_000,
          effectiveMinimum: 7_200_000,
          shortfall: 0,
        },
        donation: {
          score: 0,
          minimum: 0,
          effectiveMinimum: 0,
          shortfall: 0,
        },
      },
    });
    expect(eligibility).toEqual({
      kind: "vs_leaderboard",
      score: 8_500_000,
      suffix: "VS",
      rank: 2,
    });
  });

  it("does not treat alliance R-rank as scoreboard rank", () => {
    const eligibility = resolveWheelShareEligibility({
      rule: { kind: "vs_top_n", topN: 10 },
      winner: {
        memberId: "a",
        memberName: "Alpha",
        priorDayVsScore: 8_500_000,
      },
    });
    expect(eligibility).toEqual({
      kind: "vs_leaderboard",
      score: 8_500_000,
      suffix: "VS",
      rank: null,
    });
  });
});

describe("winProbabilityFromTicketPool", () => {
  it("returns null when the pool has no tickets", () => {
    expect(
      winProbabilityFromTicketPool(
        [{ memberId: "a", ticketCount: 0 }],
        "a",
      ),
    ).toBeNull();
  });

  it("computes winner share of total tickets", () => {
    expect(
      winProbabilityFromTicketPool(
        [
          { memberId: "a", ticketCount: 100 },
          { memberId: "b", ticketCount: 300 },
        ],
        "a",
      ),
    ).toBeCloseTo(0.25);
  });
});

describe("formatWheelShareScore", () => {
  it("formats millions with one decimal when needed", () => {
    expect(formatWheelShareScore(7_250_000)).toBe("7.3M");
    expect(formatWheelShareScore(7_200_000)).toBe("7.2M");
  });

  it("formats win chance as a percent", () => {
    expect(formatWheelShareWinChance(0.127, "en-US")).toBe("12.7%");
  });
});

describe("rankedWheelShareLeaderboard", () => {
  it("sorts by score and keeps member identity for winner highlighting", () => {
    expect(
      rankedWheelShareLeaderboard([
        { memberId: "b", memberName: "BOGGLE", priorDayVsScore: 39_100_000 },
        { memberId: "d", memberName: "Deanlinquent", priorDayVsScore: 39_400_000 },
        { memberId: "z", memberName: "Zero" },
        { memberId: "h", memberName: "Happytokill", priorDayVsScore: 64_900_000 },
      ]),
    ).toEqual([
      {
        memberId: "h",
        memberName: "Happytokill",
        rank: 1,
        score: 64_900_000,
      },
      {
        memberId: "d",
        memberName: "Deanlinquent",
        rank: 2,
        score: 39_400_000,
      },
      {
        memberId: "b",
        memberName: "BOGGLE",
        rank: 3,
        score: 39_100_000,
      },
    ]);
  });
});

describe("aroundShareLineWheelShareLeaderboard", () => {
  it("keeps the scores nearest the fair-share line instead of the top scorers", () => {
    const rows = aroundShareLineWheelShareLeaderboard(
      [
        { memberId: "whale", memberName: "Whale", priorDayVsScore: 85_500_000 },
        { memberId: "high", memberName: "High", priorDayVsScore: 55_500_000 },
        { memberId: "pass-a", memberName: "Pass A", priorDayVsScore: 29_100_000 },
        { memberId: "pass-b", memberName: "Pass B", priorDayVsScore: 28_000_000 },
        { memberId: "miss-a", memberName: "Miss A", priorDayVsScore: 26_800_000 },
        { memberId: "miss-b", memberName: "Miss B", priorDayVsScore: 25_100_000 },
        { memberId: "low", memberName: "Low", priorDayVsScore: 9_000_000 },
        { memberId: "zero", memberName: "Zero", priorDayVsScore: 0 },
      ],
      27_300_000,
      4,
    );
    expect(rows.map((row) => row.memberId)).toEqual([
      "pass-a",
      "pass-b",
      "miss-a",
      "miss-b",
    ]);
  });
});

describe("wheelShareScoreBoard", () => {
  const candidates = [
    { memberId: "top", memberName: "Top", priorDayVsScore: 8_500_000 },
    { memberId: "mid", memberName: "Mid", priorDayVsScore: 7_900_000 },
    { memberId: "low", memberName: "Low", priorDayVsScore: 7_250_000 },
    { memberId: "cliff", memberName: "Cliff", priorDayVsScore: 7_200_000 },
    { memberId: "under", memberName: "Under", priorDayVsScore: 7_100_000 },
  ];

  it("ranks Price Is Freight weekday from the cliff up", () => {
    const board = wheelShareScoreBoard(
      { kind: "price_is_freight", board: "weekday" },
      candidates,
    );
    expect(board?.kind).toBe("closest_above_cliff");
    expect(board?.rows.map((row) => [row.rank, row.memberId])).toEqual([
      [1, "cliff"],
      [2, "low"],
      [3, "mid"],
      [4, "top"],
    ]);
  });

  it("keeps Top VS boards highest first", () => {
    const board = wheelShareScoreBoard({ kind: "vs_top_n", topN: 10 }, candidates);
    expect(board?.kind).toBe("top");
    expect(board?.rows[0]?.memberId).toBe("top");
  });

  it("lists Economic Victory scores around the fair-share line", () => {
    const board = wheelShareScoreBoard(
      { kind: "economic_victory" },
      [
        { memberId: "whale", memberName: "Whale", priorDayVsScore: 85_500_000 },
        { memberId: "near", memberName: "Near", priorDayVsScore: 28_000_000 },
        { memberId: "line", memberName: "Line", priorDayVsScore: 27_300_000 },
        { memberId: "under", memberName: "Under", priorDayVsScore: 26_800_000 },
        { memberId: "zero", memberName: "Zero", priorDayVsScore: 0 },
      ],
      { economicShareLine: 27_300_000 },
    );
    expect(board?.kind).toBe("economic_draw");
    expect(board?.shareLine).toBe(27_300_000);
    expect(board?.rows.map((row) => row.memberId)).toEqual([
      "whale",
      "near",
      "line",
      "under",
      "zero",
    ]);
  });

  it("drops a uniform Price Is Freight draw that has no scores attached", () => {
    const board = wheelShareScoreBoard(
      { kind: "price_is_freight", board: "weekday" },
      [{ memberId: "m2", memberName: "Beta" }],
    );
    expect(board?.rows).toEqual([]);
  });

  it("has no board for rules without scores", () => {
    expect(
      wheelShareScoreBoard({ kind: "rank_pool", pool: "r3", draw: "wheel" }, candidates),
    ).toBeNull();
  });
});
