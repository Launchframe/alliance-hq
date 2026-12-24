import { describe, expect, it } from "vitest";

import {
  economicVictoryFloor,
  economicVictoryShareLine,
  selectEconomicVictoryPool,
  selectEconomicVictorySharePool,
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

describe("selectEconomicVictorySharePool", () => {
  const floor = 15_000_000;

  it("sets share line to opponentTotal / N and includes scores at the line", () => {
    const result = selectEconomicVictorySharePool(
      [
        row("sat-out", 1_000_000),
        row("a", 15_000_000),
        row("b", 18_000_000),
        row("c", 22_000_000),
        row("whale", 80_000_000),
      ],
      floor,
      "80000000",
    );
    // N = 4 qualified → share = 20M. Only c and whale clear it.
    expect(result.status).toBe("ok");
    expect(result.mode).toBe("share");
    expect(result.shareLine).toBe("20000000");
    expect(result.pool.map((entry) => entry.memberId).sort()).toEqual([
      "c",
      "whale",
    ]);
  });

  it("gives a whale the same ticket eligibility as someone just at the share line", () => {
    const result = selectEconomicVictorySharePool(
      [
        row("a", 15_000_000),
        row("b", 16_000_000),
        row("near", 20_000_000),
        row("whale", 80_000_000),
      ],
      floor,
      "80000000",
    );
    expect(result.shareLine).toBe("20000000");
    expect(result.pool.map((entry) => entry.memberId).sort()).toEqual([
      "near",
      "whale",
    ]);
  });

  it("fails closed when nobody reaches the share line", () => {
    const result = selectEconomicVictorySharePool(
      [
        row("a", 15_000_000),
        row("b", 16_000_000),
        row("c", 17_000_000),
      ],
      floor,
      "100000000",
    );
    expect(result.status).toBe("none_at_share_line");
    expect(result.shareLine).toBe("33333333");
    expect(result.pool).toEqual([]);
  });

  it("rejects a non-positive opponent total", () => {
    const result = selectEconomicVictorySharePool(
      [row("a", 20_000_000), row("b", 30_000_000)],
      floor,
      "0",
    );
    expect(result.status).toBe("opponent_invalid");
  });

  it("handles opponent totals beyond Number.MAX_SAFE_INTEGER", () => {
    const opponent = "9007199254740993000";
    const share = economicVictoryShareLine(opponent, 2);
    expect(share).toBe(BigInt("4503599627370496500"));
    const result = selectEconomicVictorySharePool(
      [
        row("low", 15_000_000),
        row("high", Number.MAX_SAFE_INTEGER),
      ],
      floor,
      opponent,
    );
    // Member scores are JS numbers; none can clear a share line beyond MAX_SAFE.
    expect(result.status).toBe("none_at_share_line");
    expect(result.shareLine).toBe(share!.toString());
  });
});
