import { describe, expect, it } from "vitest";

import { PRICE_IS_RIGHT_MIN_VS_SCORE } from "@/lib/trains/train-economy-threshold.shared";

import {
  classifyVsPolicyScore,
  countFloorQualifiedScores,
  economicVictoryIndividualTarget,
  policyFloorForKind,
  policyKindForRule,
  rankClosestToTarget,
  rankTopScores,
} from "./policy-score.shared";

describe("economicVictoryIndividualTarget", () => {
  it("divides opponent total by eligible player count", () => {
    expect(economicVictoryIndividualTarget("72000000", 10)).toBe(7_200_000);
    expect(economicVictoryIndividualTarget(BigInt(15), 2)).toBe(7);
  });

  it("returns null for non-positive eligible counts", () => {
    expect(economicVictoryIndividualTarget("100", 0)).toBeNull();
    expect(economicVictoryIndividualTarget("100", -1)).toBeNull();
  });

  it("returns null when a valid 30-digit total yields a target above MAX_SAFE_INTEGER", () => {
    const opponent = "9".repeat(30);
    expect(economicVictoryIndividualTarget(opponent, 1)).toBeNull();
    expect(() =>
      classifyVsPolicyScore({
        score: 8_000_000,
        kind: "economic_victory",
        floor: 7_000_000,
        qualifiedScores: [8_000_000],
        opponentTotal: opponent,
      }),
    ).not.toThrow();
  });

  it("rejects negative opponent totals", () => {
    expect(() => economicVictoryIndividualTarget("-1", 2)).toThrow();
  });
});

describe("policyKindForRule / policyFloorForKind", () => {
  it("maps conductor rules to policy kinds", () => {
    expect(policyKindForRule({ kind: "economic_victory" })).toBe(
      "economic_victory",
    );
    expect(
      policyKindForRule({ kind: "price_is_freight", board: "weekday" }),
    ).toBe("price_is_freight");
    expect(policyKindForRule({ kind: "vs_top_n", topN: 10 })).toBe("hard_push");
    expect(policyKindForRule(null)).toBe("none");
  });

  it("uses 7.2M for PIF and economy threshold for EV / hard push", () => {
    expect(policyFloorForKind("price_is_freight", 8_500_000)).toBe(
      PRICE_IS_RIGHT_MIN_VS_SCORE,
    );
    expect(policyFloorForKind("economic_victory", 8_500_000)).toBe(8_500_000);
    expect(policyFloorForKind("hard_push", null)).toBeNull();
  });
});

describe("classifyVsPolicyScore", () => {
  it("flags below-minimum before other bands", () => {
    const result = classifyVsPolicyScore({
      score: 1_000_000,
      kind: "price_is_freight",
      floor: PRICE_IS_RIGHT_MIN_VS_SCORE,
      qualifiedScores: [7_200_000, 7_300_000],
    });
    expect(result.flags).toEqual(["below_minimum"]);
  });

  it("flags EV sweet spot near opponent-derived target", () => {
    const qualified = [7_200_000, 7_200_000, 7_200_000, 7_200_000];
    const target = economicVictoryIndividualTarget("28800000", 4)!;
    expect(target).toBe(7_200_000);
    const result = classifyVsPolicyScore({
      score: 7_200_000,
      kind: "economic_victory",
      floor: 7_000_000,
      qualifiedScores: qualified,
      opponentTotal: "28800000",
    });
    expect(result.target).toBe(7_200_000);
    expect(result.flags).toContain("sweet_spot");
  });

  it("flags EV high-flyers above target + 2σ", () => {
    const qualified = [8_000_000, 8_100_000, 8_200_000, 20_000_000];
    const result = classifyVsPolicyScore({
      score: 20_000_000,
      kind: "economic_victory",
      floor: 7_000_000,
      qualifiedScores: qualified,
      opponentTotal: String(8_100_000 * 4),
    });
    expect(result.flags).toContain("high_flyer");
  });

  it("hard push only flags below minimum", () => {
    const result = classifyVsPolicyScore({
      score: 50_000_000,
      kind: "hard_push",
      floor: 7_200_000,
      qualifiedScores: [50_000_000],
    });
    expect(result.flags).toEqual([]);
  });
});

describe("rankClosestToTarget / rankTopScores", () => {
  it("ranks by absolute distance to target", () => {
    const ranked = rankClosestToTarget({
      members: [
        { memberId: "a", memberName: "A", score: 9_000_000 },
        { memberId: "b", memberName: "B", score: 7_250_000 },
        { memberId: "c", memberName: "C", score: 1_000_000 },
      ],
      target: 7_200_000,
      floor: 7_200_000,
    });
    expect(ranked.map((r) => r.memberId)).toEqual(["b", "a"]);
    expect(ranked[0]!.distance).toBe(50_000);
  });

  it("ranks hard push by raw score", () => {
    const ranked = rankTopScores({
      members: [
        { memberId: "a", memberName: "A", score: 3 },
        { memberId: "b", memberName: "B", score: 9 },
      ],
      limit: 3,
    });
    expect(ranked.map((r) => r.memberId)).toEqual(["b", "a"]);
  });

  it("countFloorQualifiedScores counts inclusive floor", () => {
    expect(countFloorQualifiedScores([7, 8, 6], 7)).toBe(2);
  });
});
