import { describe, expect, it } from "vitest";

import {
  formatQualifiedVsDayLabel,
  formatVsDayCalendarDate,
  formatVsShareWeekdayDate,
  vsDayDisplayParts,
} from "@/lib/trains/vs-day-display.shared";

describe("vsDayDisplayParts", () => {
  it("maps a Monday score date to VS Day 1", () => {
    expect(vsDayDisplayParts("2026-12-21")).toEqual({
      dayNumber: 1,
      dayKey: "radarTraining",
    });
  });

  it("maps Wednesday to VS Day 3", () => {
    expect(vsDayDisplayParts("2026-12-23")).toEqual({
      dayNumber: 3,
      dayKey: "ageOfScience",
    });
  });

  it("has no VS day on Sunday", () => {
    expect(vsDayDisplayParts("2026-12-27")).toEqual({
      dayNumber: null,
      dayKey: null,
    });
  });
});

describe("VS share date labels", () => {
  it("formats the weekday date like the other VS exports", () => {
    expect(formatVsShareWeekdayDate("2026-12-23", "en-US")).toBe(
      "Wednesday, Dec 23",
    );
  });

  it("formats the qualified calendar date with the year", () => {
    expect(formatVsDayCalendarDate("2026-12-23", "en-US")).toBe("Dec 23, 2026");
  });

  it("builds the qualified VS day line from the score date", () => {
    expect(
      formatQualifiedVsDayLabel(
        "2026-12-22",
        "en-US",
        "Base Expansion",
        ({ dayNumber, dayName, date }) =>
          `Day ${dayNumber} ∙ ${dayName} ∙ ${date}`,
      ),
    ).toBe("Day 2 ∙ Base Expansion ∙ Dec 22, 2026");
  });
});
