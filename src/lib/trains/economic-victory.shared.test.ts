import { describe, expect, it } from "vitest";

import {
  economicVictoryFloor,
  selectEconomicVictoryPool,
} from "@/lib/trains/economic-victory.shared";

function row(memberId: string, score: number) {
  return { memberId, memberName: memberId, score };
}

describe("economicVictoryFloor", () => {
  it("uses the configured alliance minimum", () => {
    expect(economicVictoryFloor(15_000_000)).toBe(15_000_000);
  });

  it("treats an unset or non-positive minimum as unset", () => {
    expect(economicVictoryFloor(null)).toBeNull();
    expect(economicVictoryFloor(undefined)).toBeNull();
    expect(economicVictoryFloor(0)).toBeNull();
    expect(economicVictoryFloor(-1)).toBeNull();
  });
});

describe("selectEconomicVictoryPool", () => {
  const floor = 15_000_000;

  it("drops scores under the configured minimum before the median", () => {
    const result = selectEconomicVictoryPool(
      [
        row("sat-out", 1_000_000),
        row("floor", 15_000_000),
        row("pack", 16_000_000),
        row("above", 18_000_000),
      ],
      floor,
    );
    expect(result.status).toBe("ok");
    expect(result.qualified.map((entry) => entry.memberId)).toEqual([
      "floor",
      "pack",
      "above",
    ]);
    expect(result.median).toBe(16_000_000);
    expect(result.pool.map((entry) => entry.memberId)).toEqual(["above"]);
  });

  it("keeps the upper half of an even qualified set, including a whale at equal odds", () => {
    const result = selectEconomicVictoryPool(
      [
        row("a", 15_000_000),
        row("b", 16_000_000),
        row("c", 20_000_000),
        row("whale", 80_000_000),
      ],
      floor,
    );
    // Middle pair is 16M and 20M; median is 18M. Both people above it draw.
    expect(result.median).toBe(18_000_000);
    expect(result.pool.map((entry) => entry.memberId).sort()).toEqual([
      "c",
      "whale",
    ]);
  });

  it("excludes the exact middle score on an odd qualified set", () => {
    const result = selectEconomicVictoryPool(
      [row("low", 15_000_000), row("mid", 16_000_000), row("high", 20_000_000)],
      floor,
    );
    expect(result.median).toBe(16_000_000);
    expect(result.pool.map((entry) => entry.memberId)).toEqual(["high"]);
  });

  it("fails closed when the minimum is unset", () => {
    const result = selectEconomicVictoryPool(
      [row("a", 20_000_000), row("b", 30_000_000)],
      null,
    );
    expect(result.status).toBe("minimum_unset");
    expect(result.pool).toEqual([]);
  });

  it("fails closed when fewer than two members clear the minimum", () => {
    const result = selectEconomicVictoryPool(
      [row("only", 20_000_000), row("short", 14_000_000)],
      floor,
    );
    expect(result.status).toBe("too_few_qualified");
    expect(result.pool).toEqual([]);
  });

  it("fails closed when nobody is strictly above the median", () => {
    const result = selectEconomicVictoryPool(
      [row("a", 16_000_000), row("b", 16_000_000), row("c", 16_000_000)],
      floor,
    );
    expect(result.status).toBe("none_above_median");
    expect(result.median).toBe(16_000_000);
    expect(result.pool).toEqual([]);
  });
});
