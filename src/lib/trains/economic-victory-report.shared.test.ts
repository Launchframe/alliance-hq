import { describe, expect, it } from "vitest";

import {
  buildEconomicVictoryReport,
  economicVictoryMatchSplit,
  economicVictoryOutcome,
  economicVictorySharePercents,
} from "@/lib/trains/economic-victory-report.shared";

describe("economicVictoryMatchSplit", () => {
  it("treats 56% vs 44% as overcooked", () => {
    const split = economicVictoryMatchSplit("56", "44");
    expect(split?.outcome).toBe("overcooked");
    expect(economicVictorySharePercents(split!)).toEqual({ ours: 56, theirs: 44 });
  });

  it("treats a 51/49 split as an economic victory", () => {
    const split = economicVictoryMatchSplit("51", "49");
    expect(split?.outcome).toBe("economic_victory");
    expect(economicVictorySharePercents(split!)).toEqual({ ours: 51, theirs: 49 });
  });

  it("keeps the exact band edges", () => {
    expect(economicVictoryOutcome(0.52)).toBe("economic_victory");
    expect(economicVictoryOutcome(0.54)).toBe("overshot");
    expect(economicVictoryOutcome(0.58)).toBe("overcooked");
    expect(economicVictoryOutcome(0.59)).toBe("pyrrhic");
    expect(economicVictoryMatchSplit("52", "48")?.outcome).toBe("economic_victory");
  });

  it("returns null when the match total is zero", () => {
    expect(economicVictoryMatchSplit("0", "0")).toBeNull();
  });
});

describe("buildEconomicVictoryReport", () => {
  it("lists high-flyers at least two standard deviations above the median and everyone under the floor", () => {
    const report = buildEconomicVictoryReport({
      scoreDate: "2026-06-08",
      mode: "median",
      floor: 15,
      median: 20,
      members: [
        { memberId: "low", memberName: "Low", score: 10 },
        { memberId: "pack-a", memberName: "A", score: 18 },
        { memberId: "pack-b", memberName: "B", score: 20 },
        { memberId: "pack-c", memberName: "C", score: 22 },
        { memberId: "whale", memberName: "Whale", score: 80 },
      ],
    });
    expect(report.highFlyers.map((member) => member.memberId)).toEqual(["whale"]);
    expect(report.leftHanging.map((member) => member.memberId)).toEqual(["low"]);
  });

  it("lists high-flyers relative to the fair-share line in share mode", () => {
    const report = buildEconomicVictoryReport({
      scoreDate: "2026-06-08",
      mode: "share",
      floor: 15,
      median: null,
      shareLine: "20",
      members: [
        { memberId: "low", memberName: "Low", score: 10 },
        { memberId: "pack-a", memberName: "A", score: 18 },
        { memberId: "pack-b", memberName: "B", score: 20 },
        { memberId: "pack-c", memberName: "C", score: 22 },
        { memberId: "whale", memberName: "Whale", score: 80 },
      ],
    });
    expect(report.mode).toBe("share");
    expect(report.shareLine).toBe("20");
    expect(report.highFlyers.map((member) => member.memberId)).toEqual(["whale"]);
  });

  it("does not invent high-flyers when every qualified score is the same", () => {
    const report = buildEconomicVictoryReport({
      scoreDate: "2026-06-08",
      mode: "median",
      floor: 15,
      median: 20,
      members: [
        { memberId: "a", memberName: "A", score: 20 },
        { memberId: "b", memberName: "B", score: 20 },
      ],
    });
    expect(report.highFlyers).toEqual([]);
  });
});
