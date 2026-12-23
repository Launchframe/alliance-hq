import { describe, expect, it } from "vitest";

import {
  buildVsCaptureCommit,
  mergeVsCaptureResults,
  parseVsCaptureDayNumber,
  parseVsCaptureLines,
  type VsCaptureCommit,
} from "./vs-capture.shared";
import type { VsDayResult } from "./match-results.shared";
import { VsPerformanceError } from "./weekly-plan.shared";

const TODAY = "2026-09-28";
const WEEK = "2026-09-21";

function alliance(tag: string) {
  return { server: 1236, tag, name: "Alliance" };
}

function dailyReview(partial: Record<string, unknown> = {}) {
  return {
    kind: "daily_totals",
    weekStart: WEEK,
    day: 2,
    ourSide: "left",
    confirmSides: true,
    left: alliance("US"),
    right: alliance("THEM"),
    leftScore: "0",
    rightScore: "0",
    finalDay: false,
    ...partial,
  };
}

function weeklyReview(partial: Record<string, unknown> = {}) {
  return {
    kind: "weekly_overview",
    weekStart: WEEK,
    ourSide: "left",
    confirmSides: true,
    left: alliance("US"),
    right: alliance("THEM"),
    leftPoints: 7,
    rightPoints: 6,
    dayResults: [
      { day: 1, winner: "left" },
      { day: 2, winner: "left" },
      { day: 3, winner: "left" },
      { day: 4, winner: "left" },
      { day: 5, winner: "right" },
      { day: 6, winner: "right" },
    ],
    ...partial,
  };
}

describe("buildVsCaptureCommit daily", () => {
  it("writes nothing for an unfinished day", () => {
    const commit = buildVsCaptureCommit(dailyReview(), TODAY);
    expect(commit.days).toEqual([]);
    expect(commit.weeklyPoints).toBeNull();
    expect(commit.weekOutcome).toBeNull();
  });

  it("rejects a final day on a future date and accepts the current server date", () => {
    expect(() =>
      buildVsCaptureCommit(
        dailyReview({ finalDay: true, weekStart: "2026-09-28", day: 2 }),
        TODAY,
      ),
    ).toThrow(VsPerformanceError);
    const commit = buildVsCaptureCommit(
      dailyReview({
        finalDay: true,
        weekStart: "2026-09-28",
        day: 1,
        leftScore: "5",
        rightScore: "4",
      }),
      TODAY,
    );
    expect(commit.days[0]?.recordedDate).toBe("2026-09-28");
  });

  it("derives a won result when our side holds the higher score", () => {
    const commit = buildVsCaptureCommit(
      dailyReview({
        finalDay: true,
        leftScore: "12345678",
        rightScore: "11000000",
      }),
      TODAY,
    );
    expect(commit.days).toHaveLength(1);
    expect(commit.days[0]).toMatchObject({
      recordedDate: "2026-09-22",
      finality: "final",
      outcome: "won",
      totals: { ourScore: "12345678", opponentScore: "11000000" },
    });
  });

  it("flips the outcome when our alliance is on the right", () => {
    const commit = buildVsCaptureCommit(
      dailyReview({
        ourSide: "right",
        finalDay: true,
        leftScore: "12345678",
        rightScore: "11000000",
      }),
      TODAY,
    );
    expect(commit.days[0]).toMatchObject({
      outcome: "lost",
      totals: { ourScore: "11000000", opponentScore: "12345678" },
    });
  });

  it("rejects raw OCR/image extras and unbounded identity values before audit", () => {
    for (const extra of [{ rawOcr: "unbounded raw text" }, { image: "data:image/png;base64,AA==" }, { left: { ...alliance("US"), name: "x".repeat(121) } }]) {
      expect(() => buildVsCaptureCommit(dailyReview(extra), TODAY)).toThrow(expect.objectContaining({ code: "capture_invalid" }));
    }
  });
});

describe("buildVsCaptureCommit weekly", () => {
  it("produces six outcome-only final rows and a derived week outcome", () => {
    const commit = buildVsCaptureCommit(
      weeklyReview({ weekStart: "2026-09-14" }),
      "2026-09-28",
    );
    expect(commit.days).toHaveLength(6);
    expect(commit.days.every((d) => d.finality === "final")).toBe(true);
    expect(commit.days.every((d) => d.totals === null)).toBe(true);
    expect(commit.weeklyPoints).toEqual({ ours: 7, theirs: 6 });
    expect(commit.weekOutcome).toBe("win");
  });

  it("derives a loss for the flipped side", () => {
    const commit = buildVsCaptureCommit(
      weeklyReview({ weekStart: "2026-09-14", ourSide: "right" }),
      "2026-09-28",
    );
    expect(commit.weekOutcome).toBe("loss");
    expect(commit.weeklyPoints).toEqual({ ours: 6, theirs: 7 });
  });

  it("rejects header points that disagree with the day winners", () => {
    expect(() =>
      buildVsCaptureCommit(
        weeklyReview({
          weekStart: "2026-09-14",
          leftPoints: 6,
          rightPoints: 7,
        }),
        "2026-09-28",
      ),
    ).toThrow(expect.objectContaining({ code: "capture_point_mismatch" }));
  });

  it("keeps all-unknown days pending with no outcome", () => {
    const commit = buildVsCaptureCommit(
      weeklyReview({
        leftPoints: 0,
        rightPoints: 0,
        dayResults: Array.from({ length: 6 }, (_, i) => ({
          day: i + 1,
          winner: "unknown",
        })),
      }),
      TODAY,
    );
    expect(commit.days).toEqual([]);
    expect(commit.weekOutcome).toBeNull();
    expect(commit.weeklyPoints).toEqual({ ours: 0, theirs: 0 });
  });

  it("rejects future winners, missing side confirmation, and malformed totals", () => {
    expect(() =>
      buildVsCaptureCommit(
        weeklyReview({ weekStart: "2026-09-28", dayResults: [
          { day: 1, winner: "left" },
          { day: 2, winner: "unknown" },
          { day: 3, winner: "unknown" },
          { day: 4, winner: "unknown" },
          { day: 5, winner: "unknown" },
          { day: 6, winner: "unknown" },
        ] }),
        TODAY,
      ),
    ).toThrow(VsPerformanceError);
    expect(() =>
      buildVsCaptureCommit(weeklyReview({ confirmSides: false }), TODAY),
    ).toThrow();
    expect(() =>
      buildVsCaptureCommit(weeklyReview({ leftPoints: -1 }), TODAY),
    ).toThrow();
    expect(() =>
      buildVsCaptureCommit(weeklyReview({ leftPoints: 14 }), TODAY),
    ).toThrow();
  });
});

describe("mergeVsCaptureResults", () => {
  function head(recordedDate: string, ourScore: string, opponentScore: string, outcome: "won" | "lost" | "pending"): VsDayResult {
    return { recordedDate, totals: { ourScore, opponentScore }, outcome, finality: "final" };
  }
  function outcomeCommit(winners: Array<"left" | "right" | "unknown">, ours: number | null, theirs: number | null): VsCaptureCommit {
    return buildVsCaptureCommit(
      weeklyReview({
        dayResults: winners.map((winner, index) => ({ day: index + 1, winner })),
        leftPoints: ours,
        rightPoints: theirs,
      }),
      TODAY,
    );
  }

  it("keeps a pending 0/0 head valid with a 0/0 header without inventing a win", () => {
    const existing = [head("2026-09-21", "0", "0", "pending")];
    const capture = outcomeCommit(["unknown", "unknown", "unknown", "unknown", "unknown", "unknown"], 0, 0);
    const merged = mergeVsCaptureResults(capture, existing, TODAY);
    expect(merged.days).toHaveLength(0);
    expect(merged.weeklyPoints).toEqual({ ours: 0, theirs: 0 });
  });

  it("keeps authoritative totals on an outcome-only capture that agrees", () => {
    const existing = [head("2026-09-21", "100", "50", "won")];
    const capture = outcomeCommit(["left", "unknown", "unknown", "unknown", "unknown", "unknown"], null, null);
    const merged = mergeVsCaptureResults(capture, existing, TODAY);
    expect(merged.days).toHaveLength(1);
    expect(merged.days[0]).toMatchObject({
      recordedDate: "2026-09-21",
      outcome: "won",
      totals: { ourScore: "100", opponentScore: "50" },
    });
  });

  it("rejects an outcome contradicting existing paired totals without change", () => {
    const existing = [head("2026-09-21", "100", "50", "won")];
    const capture = outcomeCommit(["right", "unknown", "unknown", "unknown", "unknown", "unknown"], null, null);
    expect(() => mergeVsCaptureResults(capture, existing, TODAY)).toThrowError(
      expect.objectContaining({ code: "capture_point_mismatch" }),
    );
  });

  it("leaves existing heads untouched for unknown capture days", () => {
    const existing = [head("2026-09-22", "80", "20", "won")];
    const capture = outcomeCommit(["unknown", "unknown", "unknown", "unknown", "unknown", "unknown"], null, null);
    const merged = mergeVsCaptureResults(capture, existing, TODAY);
    expect(merged.days.find((d) => d.recordedDate === "2026-09-22")).toBeUndefined();
  });
});

describe("parseVsCaptureLines identity boundaries", () => {
  it("keeps weekly identity separate from winner-column tags",()=>{
    const candidate=parseVsCaptureLines({kind:"weekly_overview",imageWidth:1000,fields:{leftPoints:["3"],rightPoints:["0"]},lines:[
    {text:"#1203 [LFgo]",bbox:{x0:10,y0:100,x1:200,y1:120}},
    {text:"Live Free Die Hard",bbox:{x0:10,y0:125,x1:220,y1:145}},
    {text:"#1236 [TriV]",bbox:{x0:750,y0:100,x1:990,y1:120}},
    {text:"Trinity Vanguard",bbox:{x0:730,y0:125,x1:990,y1:145}},
    {text:"Day 1",bbox:{x0:10,y0:200,x1:90,y1:220}},
    {text:"[LFgo]",bbox:{x0:900,y0:200,x1:990,y1:220}},
    {text:"Day 2",bbox:{x0:10,y0:230,x1:90,y1:250}},
    {text:"[LFgo]",bbox:{x0:900,y0:230,x1:990,y1:250}},
    ]});
    expect(candidate.left).toEqual({server:1203,tag:"LFgo",name:"Live Free Die Hard"});
    expect(candidate.right).toEqual({server:1236,tag:"TriV",name:"Trinity Vanguard"});
    expect(candidate.dayResults.map(day=>day.winner)).toEqual(["left","left","unknown","unknown","unknown","unknown"]);
  });
  it("does not promote daily score text into an alliance name",()=>{
    const candidate=parseVsCaptureLines({kind:"daily_totals",imageWidth:1000,fields:{leftTag:["[LFgo]"],rightTag:["[TriV]"],leftScore:["2,241,713,380"],rightScore:["2,222,858,900"]},lines:[
    {text:"Day 2",bbox:{x0:420,y0:20,x1:580,y1:40}},
    {text:"[LFgo] Victory",bbox:{x0:10,y0:50,x1:300,y1:70}},
    {text:"Defeat [TriV]",bbox:{x0:600,y0:50,x1:990,y1:70}},
    {text:"2,241,713,380",bbox:{x0:10,y0:75,x1:300,y1:95}},
    {text:"2,222,858,900",bbox:{x0:600,y0:75,x1:990,y1:95}},
    ]});
    expect(candidate.left.name).toBeNull(); expect(candidate.right.name).toBeNull();
    expect(candidate.leftScore).toBe("2241713380"); expect(candidate.rightScore).toBe("2222858900");
    expect(candidate.dayResults[1]?.winner).toBe("left");
  });

  it("fills a missed opponent tag and score from the page text", () => {
    const candidate = parseVsCaptureLines({
      kind: "daily_totals",
      imageWidth: 1000,
      fields: { leftTag: ["[LFgo]"], rightTag: [], leftScore: ["3,288,831,707"], rightScore: [] },
      lines: [
        { text: "Day 1", bbox: { x0: 420, y0: 20, x1: 580, y1: 40 } },
        { text: "[LFgo] Victory", bbox: { x0: 40, y0: 50, x1: 280, y1: 70 } },
        { text: "Defeat [EQIL]", bbox: { x0: 620, y0: 50, x1: 900, y1: 70 } },
        { text: "3,288,831,707", bbox: { x0: 40, y0: 80, x1: 280, y1: 100 } },
        { text: "2,502,695,837", bbox: { x0: 620, y0: 80, x1: 900, y1: 100 } },
      ],
    });
    expect(candidate.left.tag).toBe("LFgo");
    expect(candidate.right.tag).toBe("EQIL");
    expect(candidate.leftScore).toBe("3288831707");
    expect(candidate.rightScore).toBe("2502695837");
    expect(candidate.dayResults[0]?.winner).toBe("left");
  });

  it("reads Day 1 when OCR confuses the outlined digit", () => {
    expect(parseVsCaptureDayNumber("Day 1")).toBe(1);
    expect(parseVsCaptureDayNumber("Dayjl")).toBe(1);
    expect(parseVsCaptureDayNumber("Dayll")).toBe(1);
    expect(parseVsCaptureDayNumber("Day}l")).toBe(1);
    expect(parseVsCaptureDayNumber("Day 2")).toBe(2);
    expect(parseVsCaptureDayNumber("Dayj2")).toBe(2);
    expect(parseVsCaptureDayNumber("LEM Y")).toBeNull();
    const candidate = parseVsCaptureLines({
      kind: "daily_totals",
      imageWidth: 1000,
      fields: {
        day: ["Dayjl"],
        leftTag: ["[LFgo]"],
        rightTag: ["[EveR]"],
        leftScore: ["1,866,233,077"],
        rightScore: ["1,675,380,035"],
      },
      lines: [
        { text: "Dayjl", bbox: { x0: 420, y0: 20, x1: 580, y1: 40 } },
        { text: "[LFgo] Victory", bbox: { x0: 40, y0: 50, x1: 280, y1: 70 } },
        { text: "Defeat [EveR]", bbox: { x0: 620, y0: 50, x1: 900, y1: 70 } },
      ],
    });
    expect(candidate.day).toBe(1);
    expect(candidate.leftScore).toBe("1866233077");
    expect(candidate.rightScore).toBe("1675380035");
    expect(candidate.dayResults[0]?.winner).toBe("left");
  });

  it("keeps the longer score when OCR drops a trailing digit", () => {
    const candidate = parseVsCaptureLines({
      kind: "daily_totals",
      imageWidth: 1000,
      fields: { rightScore: ["250269583", "2,502,695,837"] },
      lines: [{ text: "Day 1", bbox: { x0: 420, y0: 20, x1: 580, y1: 40 } }],
    });
    expect(candidate.rightScore).toBe("2502695837");
  });

  it("restores a leading score digit dropped by the tight crop", () => {
    const candidate = parseVsCaptureLines({
      kind: "daily_totals",
      imageWidth: 1000,
      fields: { leftScore: ["866,233,077", "1,866,233,077"] },
      lines: [{ text: "Day 1", bbox: { x0: 420, y0: 20, x1: 580, y1: 40 } }],
    });
    expect(candidate.leftScore).toBe("1866233077");
  });
});
