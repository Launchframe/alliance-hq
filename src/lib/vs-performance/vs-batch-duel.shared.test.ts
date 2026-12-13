import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { backgroundLuminance } from "@/lib/video/vs-daily-rank-day.server";
import {
  dailyDuelLabelsFromLines,
  distinctOpponentTags,
  interpretDailyDuel,
  matchPreviousOpponent,
} from "@/lib/vs-performance/vs-batch-duel.shared";
import type { VsCaptureCandidate } from "@/lib/vs-performance/vs-capture.shared";

const candidate = (patch: Partial<VsCaptureCandidate>): VsCaptureCandidate => ({
  kind: "daily_totals",
  left: { server: null, tag: "LFgo", name: null },
  right: { server: null, tag: "UniD", name: null },
  day: 5,
  leftScore: "1662754866",
  rightScore: "2037888585",
  leftPoints: null,
  rightPoints: null,
  dayResults: [],
  ongoing: false,
  partial: false,
  ...patch,
});

describe("daily duel batch interpretation", () => {
  const lines = [
    { text: "Day 5", bbox: { x0: 420, x1: 580 } },
    { text: "[LFgo] Defeat", bbox: { x0: 40, x1: 280 } },
    { text: "Victory [UniD]", bbox: { x0: 620, x1: 900 } },
  ];

  it("reads day 5 tags, scores, and the defeat label", () => {
    expect(dailyDuelLabelsFromLines(lines, 1000)).toEqual({ left: "defeat", right: "victory" });
    const interpreted = interpretDailyDuel({
      candidate: candidate({}),
      leftLabel: "defeat",
      rightLabel: "victory",
      ourTag: "LFgo",
    });
    expect(interpreted.day).toBe(5);
    expect(interpreted.ourSide).toBe("left");
    expect(interpreted.opponentTag).toBe("UniD");
    expect(interpreted.outcome).toBe("lost");
    expect(interpreted.labelDisagrees).toBe(false);
    expect(matchPreviousOpponent("unid", [
      { tag: "UniD", name: "United", server: 40 },
    ])).toEqual({ tag: "UniD", name: "United", server: 40 });
  });

  it("does not treat the left side as ours, and holds a label that names the other winner", () => {
    const swapped = interpretDailyDuel({
      candidate: candidate({}),
      leftLabel: "defeat",
      rightLabel: "victory",
      ourTag: "UniD",
    });
    expect(swapped.ourSide).toBe("right");
    expect(swapped.outcome).toBe("won");
    expect(swapped.opponentTag).toBe("LFgo");

    const disagree = interpretDailyDuel({
      candidate: candidate({}),
      leftLabel: "victory",
      rightLabel: "defeat",
      ourTag: "[LFgo]",
    });
    expect(disagree.labelDisagrees).toBe(true);
    expect(disagree.outcome).toBe("unconfirmed");
    expect(distinctOpponentTags(["UniD", "unid", "TriV"])).toEqual(["UniD", "TriV"]);
  });
});

describe("selected tab luminance", () => {
  it("scores a white pill brighter than the beige tabs", async () => {
    const width = 120;
    const height = 20;
    const pixels = Buffer.alloc(width * height * 3, 210);
    for (let x = 40; x < 60; x += 1) {
      for (let y = 0; y < height; y += 1) {
        const offset = (y * width + x) * 3;
        pixels[offset] = 250;
        pixels[offset + 1] = 250;
        pixels[offset + 2] = 250;
      }
    }
    const image = await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
    const beige = await backgroundLuminance(image, { x0: 0, x1: 30, y0: 0, y1: 20 });
    const white = await backgroundLuminance(image, { x0: 40, x1: 60, y0: 0, y1: 20 });
    expect(white).not.toBeNull();
    expect(beige).not.toBeNull();
    expect(white!).toBeGreaterThan(beige!);
  });
});
