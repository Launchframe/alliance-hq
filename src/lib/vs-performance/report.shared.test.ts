import { describe, expect, it } from "vitest";

import {
  ascendingScores,
  attachDeltaTone,
  buildScatterPoints,
  classifyReportCallout,
  contributionCurve,
  distributionDomain,
  periodDeltaPercent,
  vsReportDeltaMessageKey,
  scanAttention,
  signedEffectiveness,
  summarizeDayStats,
  weeklyEffectiveness,
} from "./report.shared";

describe("signedEffectiveness", () => {
  it("is score minus target", () => {
    expect(signedEffectiveness(8_000_000, 7_200_000)).toBe(800_000);
    expect(signedEffectiveness(6_000_000, 7_200_000)).toBe(-1_200_000);
  });
});

describe("classifyReportCallout", () => {
  it("flags no-show before below-minimum", () => {
    expect(
      classifyReportCallout({
        score: 0,
        target: 7_200_000,
        floor: 7_200_000,
        qualifiedScores: [7_200_000],
        packMedianEffectiveness: 0,
      }),
    ).toBe("no_show");
  });

  it("flags below minimum under the floor", () => {
    expect(
      classifyReportCallout({
        score: 1_000_000,
        target: 7_200_000,
        floor: 7_200_000,
        qualifiedScores: [7_200_000, 7_500_000],
        packMedianEffectiveness: -100_000,
      }),
    ).toBe("below_minimum");
  });

  it("flags high-flyer past target + 2σ", () => {
    // Qualified pack clustered near 7.2M → small σ; 20M is far past 2σ.
    const qualified = Array.from({ length: 20 }, () => 7_200_000);
    expect(
      classifyReportCallout({
        score: 20_000_000,
        target: 7_200_000,
        floor: 7_200_000,
        qualifiedScores: [...qualified, 20_000_000],
        packMedianEffectiveness: 0,
      }),
    ).toBe("high_flyer");
  });

  it("flags on_target near the crosshair", () => {
    const qualified = [7_100_000, 7_200_000, 7_300_000];
    expect(
      classifyReportCallout({
        score: 7_200_000,
        target: 7_200_000,
        floor: 7_200_000,
        qualifiedScores: qualified,
        packMedianEffectiveness: 0,
      }),
    ).toBe("on_target");
  });

  it("flags outsized share when pack is left of goal", () => {
    expect(
      classifyReportCallout({
        score: 9_000_000,
        target: 7_200_000,
        floor: 7_200_000,
        // Wide pack so 9M is not a high-flyer (2σ cutoff sits higher).
        qualifiedScores: [7_200_000, 8_000_000, 9_000_000, 10_000_000, 6_000_000],
        packMedianEffectiveness: -500_000,
      }),
    ).toBe("outsized_share");
  });
});

describe("buildScatterPoints", () => {
  it("places points on the score = target + x diagonal", () => {
    const points = buildScatterPoints({
      target: 100,
      floor: 50,
      members: [
        { memberId: "a", name: "A", score: 80 },
        { memberId: "b", name: "B", score: 120 },
      ],
    });
    expect(points).toHaveLength(2);
    for (const point of points) {
      expect(point.score).toBe(100 + point.effectiveness);
    }
  });
});

describe("distributionDomain", () => {
  it("maps linear scores into 0..1", () => {
    const domain = distributionDomain([0, 50, 100], "linear");
    expect(domain.map(0)).toBe(0);
    expect(domain.map(100)).toBe(1);
    expect(domain.map(50)).toBeCloseTo(0.5);
  });

  it("keeps zeros visible on a log scale", () => {
    const domain = distributionDomain([0, 1_000_000, 10_000_000], "log");
    expect(domain.map(0)).toBeGreaterThanOrEqual(0);
    expect(domain.map(10_000_000)).toBeCloseTo(1);
    expect(domain.map(1_000_000)).toBeLessThan(1);
  });
});

describe("periodDeltaPercent", () => {
  it("computes percent of the stat itself", () => {
    const delta = periodDeltaPercent(16, 14);
    expect(delta).toEqual({
      percent: expect.closeTo((2 / 14) * 100, 5),
      direction: "up",
      worse: false,
    });
  });

  it("omits when prior is missing or zero", () => {
    expect(periodDeltaPercent(16, null)).toBeNull();
    expect(periodDeltaPercent(16, 0)).toBeNull();
    expect(periodDeltaPercent(16, undefined)).toBeNull();
  });

  it("returns a flat tile for a real 0% change", () => {
    expect(periodDeltaPercent(10, 10)).toEqual({
      percent: 0,
      direction: "flat",
      worse: false,
    });
  });

  it("colors zeros worse when they rise", () => {
    const raw = periodDeltaPercent(16, 14)!;
    const toned = attachDeltaTone(raw, true);
    expect(toned.direction).toBe("up");
    expect(toned.worse).toBe(true);
  });

  it("colors scored worse when they fall", () => {
    const raw = periodDeltaPercent(80, 100)!;
    const toned = attachDeltaTone(raw, false);
    expect(toned.direction).toBe("down");
    expect(toned.worse).toBe(true);
  });
});

describe("vsReportDeltaMessageKey", () => {
  const flat = {
    percent: 0,
    direction: "flat" as const,
    worse: false,
  };

  it("returns flat week and month message keys", () => {
    expect(vsReportDeltaMessageKey(flat, true)).toBe("deltaFlatWeek");
    expect(vsReportDeltaMessageKey(flat, false)).toBe("deltaFlatMonth");
  });

  it("returns directional keys for non-flat deltas", () => {
    expect(
      vsReportDeltaMessageKey(
        { percent: 5, direction: "up", worse: false },
        true,
      ),
    ).toBe("deltaUpWeek");
    expect(
      vsReportDeltaMessageKey(
        { percent: 5, direction: "down", worse: true },
        false,
      ),
    ).toBe("deltaDownMonth");
  });
});

describe("scanAttention", () => {
  it("flags below-floor and zero streaks and multi-zero weeks", () => {
    const items = scanAttention({
      members: [
        {
          memberId: "a",
          name: "Ada",
          days: [
            { score: 1_000_000, floor: 7_200_000 },
            { score: 2_000_000, floor: 7_200_000 },
            { score: 3_000_000, floor: 7_200_000 },
            { score: null, floor: 7_200_000 },
            { score: 0, floor: 7_200_000 },
            { score: 0, floor: 7_200_000 },
          ],
        },
        {
          memberId: "b",
          name: "Bea",
          days: [
            { score: 8_000_000, floor: 7_200_000 },
            { score: 8_000_000, floor: 7_200_000 },
            { score: 0, floor: 7_200_000 },
            { score: 8_000_000, floor: 7_200_000 },
            { score: 0, floor: 7_200_000 },
            { score: 8_000_000, floor: 7_200_000 },
          ],
        },
      ],
    });
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          memberId: "a",
          kind: "zero_streak",
          count: 2,
        }),
        expect.objectContaining({
          memberId: "a",
          kind: "multi_zero",
          count: 2,
        }),
        // Two ending zeros also count as a below-floor streak (0 < floor).
        expect.objectContaining({
          memberId: "a",
          kind: "below_streak",
          count: 2,
        }),
        expect.objectContaining({
          memberId: "b",
          kind: "multi_zero",
          count: 2,
        }),
      ]),
    );
  });

  it("counts a continuing below-floor streak at week end", () => {
    const items = scanAttention({
      members: [
        {
          memberId: "c",
          name: "Cid",
          days: [
            { score: 8_000_000, floor: 7_200_000 },
            { score: 8_000_000, floor: 7_200_000 },
            { score: 8_000_000, floor: 7_200_000 },
            { score: 1_000_000, floor: 7_200_000 },
            { score: 2_000_000, floor: 7_200_000 },
            { score: 3_000_000, floor: 7_200_000 },
          ],
        },
      ],
    });
    expect(items).toContainEqual({
      memberId: "c",
      name: "Cid",
      kind: "below_streak",
      count: 3,
    });
  });
});

describe("weeklyEffectiveness", () => {
  it("is 100% when every counted day hits target", () => {
    expect(
      weeklyEffectiveness({
        days: [
          { score: 7_200_000, target: 7_200_000, weight: 1 },
          { score: 7_200_000, target: 7_200_000, weight: 1 },
        ],
      }),
    ).toBeCloseTo(100);
  });

  it("includes a zero day (pulls effectiveness down)", () => {
    const withZero = weeklyEffectiveness({
      days: [
        { score: 7_200_000, target: 7_200_000, weight: 1 },
        { score: 0, target: 7_200_000, weight: 1 },
      ],
    });
    expect(withZero).not.toBeNull();
    expect(withZero!).toBeLessThan(100);
    expect(withZero!).toBeCloseTo(50);
  });

  it("target-weights EV days so larger targets matter more", () => {
    const even = weeklyEffectiveness({
      days: [
        { score: 0, target: 10_000_000, weight: 10_000_000 },
        { score: 5_000_000, target: 5_000_000, weight: 5_000_000 },
      ],
    });
    const unweighted = weeklyEffectiveness({
      days: [
        { score: 0, target: 10_000_000, weight: 1 },
        { score: 5_000_000, target: 5_000_000, weight: 1 },
      ],
    });
    expect(even!).toBeLessThan(unweighted!);
  });
});

describe("contributionCurve / ascendingScores / summarizeDayStats", () => {
  it("builds a high-to-low running sum", () => {
    const curve = contributionCurve({
      scores: [10, 30, 20],
      opponentTotal: 50,
    });
    expect(curve.map((c) => c.score)).toEqual([30, 20, 10]);
    expect(curve.map((c) => c.running)).toEqual([30, 50, 60]);
  });

  it("summarizes scored / zero / missing without inventing roster math", () => {
    const stats = summarizeDayStats([
      { memberId: "a", name: "A", score: 10 },
      { memberId: "b", name: "B", score: 0 },
      { memberId: "c", name: "C", score: null },
      { memberId: "d", name: "D", score: 20 },
    ]);
    expect(stats.find((s) => s.key === "scored")?.value).toBe(3);
    expect(stats.find((s) => s.key === "zeros")?.value).toBe(1);
    expect(stats.find((s) => s.key === "missing")?.value).toBe(1);
    expect(ascendingScores([
      { memberId: "a", name: "A", score: 10 },
      { memberId: "b", name: "B", score: 0 },
      { memberId: "c", name: "C", score: null },
      { memberId: "d", name: "D", score: 20 },
    ])).toEqual([0, 10, 20]);
  });
});
