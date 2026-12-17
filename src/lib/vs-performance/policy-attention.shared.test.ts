import { describe, expect, it } from "vitest";

import {
  attentionFromFlags,
  attachPolicyAttentionToRows,
  isNoShowScore,
} from "@/lib/vs-performance/policy-attention.shared";
import type { VsMemberRow } from "@/lib/vs-performance/member-performance.shared";

function day(
  date: string,
  score: number | null,
): VsMemberRow["days"][number] {
  return {
    date,
    score: score == null ? null : String(score),
    state: score == null ? "missing" : "recorded",
    source: "hq",
  };
}

function row(
  memberId: string,
  days: VsMemberRow["days"],
): VsMemberRow {
  return {
    memberId,
    name: memberId,
    currentRank: 3,
    rosterStatus: "active",
    status: "meeting",
    signal: { kind: "none", targetRank: null },
    excusal: "none",
    actionNeeded: false,
    provisional: false,
    days,
    counts: { met: 0, required: 6, missed: 0, excused: 0, unknown: 0 },
    reportedTotal: null,
    dailySubtotal: null,
    knownDays: days.filter((d) => d.score != null).length,
  };
}

describe("attentionFromFlags", () => {
  it("prefers below_minimum over high_flyer", () => {
    expect(
      attentionFromFlags(["below_minimum", "high_flyer"]),
    ).toBe("below_minimum");
  });

  it("returns high_flyer when that is the only attention flag", () => {
    expect(attentionFromFlags(["high_flyer"])).toBe("high_flyer");
  });

  it("ignores sweet_spot for cell shading", () => {
    expect(attentionFromFlags(["sweet_spot"])).toBeNull();
  });
});

describe("isNoShowScore", () => {
  it("treats exact zero as a no-show", () => {
    expect(isNoShowScore(0)).toBe(true);
    expect(isNoShowScore(1)).toBe(false);
    expect(isNoShowScore(Number.NaN)).toBe(false);
  });
});

describe("attachPolicyAttentionToRows", () => {
  it("shades below-floor and high-flyer cells for Economic Victory days", () => {
    const date = "2026-09-21";
    // Four qualified near 7.2M → target 7.2M; σ small so 30M is clearly high-flyer.
    const rows = attachPolicyAttentionToRows(
      [
        row("low", [day(date, 1_000_000)]),
        row("a", [day(date, 7_100_000)]),
        row("b", [day(date, 7_200_000)]),
        row("c", [day(date, 7_300_000)]),
        row("high", [day(date, 30_000_000)]),
      ],
      [
        {
          date,
          rule: { kind: "economic_victory" },
          opponentTotal: "28800000",
          economyThresholdPoints: 7_000_000,
        },
      ],
    );

    expect(rows.find((r) => r.memberId === "low")?.days[0]?.policyAttention).toBe(
      "below_minimum",
    );
    expect(rows.find((r) => r.memberId === "b")?.days[0]?.policyAttention).toBeNull();
    expect(rows.find((r) => r.memberId === "high")?.days[0]?.policyAttention).toBe(
      "high_flyer",
    );
  });

  it("only flags below_minimum for Hard Push days", () => {
    const date = "2026-09-22";
    const rows = attachPolicyAttentionToRows(
      [
        row("low", [day(date, 500_000)]),
        row("ok", [day(date, 12_000_000)]),
      ],
      [
        {
          date,
          rule: { kind: "vs_top_n", topN: 10 },
          opponentTotal: null,
          economyThresholdPoints: 7_000_000,
        },
      ],
    );
    expect(rows[0]?.days[0]?.policyAttention).toBe("below_minimum");
    expect(rows[1]?.days[0]?.policyAttention).toBeNull();
  });

  it("flags recorded zero as no_show (deeper red than under-floor)", () => {
    const date = "2026-09-23";
    const rows = attachPolicyAttentionToRows(
      [
        row("zero", [day(date, 0)]),
        row("low", [day(date, 500_000)]),
      ],
      [
        {
          date,
          rule: { kind: "vs_top_n", topN: 10 },
          opponentTotal: null,
          economyThresholdPoints: 7_000_000,
        },
      ],
    );
    expect(rows[0]?.days[0]?.policyAttention).toBe("no_show");
    expect(rows[1]?.days[0]?.policyAttention).toBe("below_minimum");
  });
});
