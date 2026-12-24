import { describe, expect, it } from "vitest";

import { getServerCalendarDate, getWeekStartMonday } from "@/lib/trains/game-time";
import {
  classifyDailyRankHeader,
  parseRankDayLabel,
  rankDayLabelsInText,
  rankTabSlots,
} from "@/lib/video/vs-daily-rank-day.shared";
import {
  attachVsDayPreview,
  availableVsWeekDays,
  dayNumberFromRecordedDate,
  estimatedTotalFrames,
  listRecentVsWeekStarts,
  medianFrameIndex,
  medianFrameTimestampSeconds,
  recordedDateForWeekDay,
  previewDialogKeyAction,
  sortRowsByDayNumber,
  validateUniqueDayNumbers,
  vsDayPreviewJpeg,
  vsDayProbeForClient,
  vsWeekdayLongName,
} from "@/lib/video/vs-week-batch.shared";

describe("vs week batch dates", () => {
  it("uses the middle frame index", () => {
    expect(medianFrameIndex(100)).toBe(50);
    expect(medianFrameIndex(1)).toBe(0);
    expect(estimatedTotalFrames(10, 30)).toBe(300);
    expect(medianFrameTimestampSeconds(10, 30)).toEqual({
      frameIndex: 150,
      timestampSeconds: 5,
      totalFrames: 300,
    });
  });

  it("maps a weekday onto the selected Monday, including the Sunday default week", () => {
    const sunday = new Date("2026-10-04T12:00:00.000-02:00");
    expect(getServerCalendarDate(sunday)).toBe("2026-10-04");
    expect(listRecentVsWeekStarts(sunday)[0]).toBe(getWeekStartMonday("2026-10-04"));
    expect(recordedDateForWeekDay("2026-09-28", 3)).toBe("2026-09-30");
    expect(dayNumberFromRecordedDate("2026-09-30")).toBe(3);
    expect(dayNumberFromRecordedDate("2026-10-04")).toBeNull();
    expect(validateUniqueDayNumbers([1, 2, null])).toBe("missing");
    expect(validateUniqueDayNumbers([1, 1, null])).toBe("missing");
    expect(validateUniqueDayNumbers([1, 1])).toBe("duplicate");
    expect(validateUniqueDayNumbers([1, 3, 5])).toBe("ok");
  });
});

describe("stored day preview", () => {
  const probe = {
    status: "detected" as const,
    dayNumber: 3 as const,
    frameIndex: 10,
    timestampSeconds: 2,
  };

  it("keeps a cropped frame on the stored probe and off the client probe", () => {
    const stored = attachVsDayPreview(probe, "abc+/def=");
    expect(vsDayPreviewJpeg(stored)).toBe("abc+/def=");
    expect(vsDayProbeForClient(stored)).toEqual(probe);
    expect(attachVsDayPreview(probe, "not valid")).toEqual(probe);
    expect(vsDayPreviewJpeg(null)).toBeNull();
  });

  it("closes the video preview on Escape and on tabbing out of the trap", () => {
    expect(previewDialogKeyAction({
      key: "Escape",
      shiftKey: false,
      activeInside: true,
      activeIsFirst: false,
      activeIsLast: false,
    })).toBe("close");
    expect(previewDialogKeyAction({
      key: "Tab",
      shiftKey: false,
      activeInside: true,
      activeIsFirst: false,
      activeIsLast: true,
    })).toBe("close");
    expect(previewDialogKeyAction({
      key: "Tab",
      shiftKey: true,
      activeInside: true,
      activeIsFirst: true,
      activeIsLast: false,
    })).toBe("close");
    expect(previewDialogKeyAction({
      key: "Tab",
      shiftKey: false,
      activeInside: false,
      activeIsFirst: false,
      activeIsLast: false,
    })).toBe("close");
    expect(previewDialogKeyAction({
      key: "Tab",
      shiftKey: false,
      activeInside: true,
      activeIsFirst: true,
      activeIsLast: false,
    })).toBe("ignore");
  });
});

describe("daily rank header", () => {
  const menu = "Daily Rank\nRanking Commander Points";

  it("reads English and localized day abbreviations", () => {
    expect(parseRankDayLabel("Wed.")).toBe(3);
    expect(parseRankDayLabel("Thur")).toBe(4);
    expect(parseRankDayLabel("Tues.")).toBe(2);
    expect(parseRankDayLabel("Qua")).toBe(3);
    expect(parseRankDayLabel("Sab")).toBe(6);
    expect(parseRankDayLabel("Mon. Tues. Wed. Thur. Fri. Sat.")).toBeNull();
    expect(rankDayLabelsInText("Mon. Tues. Wed. Thur. Fri. Sat.").map((hit) => hit.day)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("accepts the bright slot only when its label agrees", () => {
    const hits = [1, 2, 3, 4, 5, 6].map((day) => ({
      day: day as 1,
      x0: (day - 1) * 100,
      x1: day * 100 - 10,
      y0: 40,
      y1: 60,
    }));
    const slots = rankTabSlots(hits);
    expect(slots?.map((slot) => slot.day)).toEqual([1, 2, 3, 4, 5, 6]);
    const luminance = [10, 10, 80, 10, 10, 10];
    const labels = [1, 2, 3, 4, 5, 6] as const;
    expect(classifyDailyRankHeader({
      menuText: menu,
      dailyToggleLuminance: 90,
      weeklyToggleLuminance: 20,
      slotLuminance: luminance,
      slotLabel: labels,
    })).toEqual({ status: "detected", dayNumber: 3 });
    expect(classifyDailyRankHeader({
      menuText: menu,
      dailyToggleLuminance: 20,
      weeklyToggleLuminance: 90,
      slotLuminance: luminance,
      slotLabel: labels,
    })).toEqual({ status: "not_daily" });
    expect(classifyDailyRankHeader({
      menuText: "hello",
      dailyToggleLuminance: null,
      weeklyToggleLuminance: null,
      slotLuminance: luminance,
      slotLabel: labels,
    })).toEqual({ status: "undetected" });
    expect(classifyDailyRankHeader({
      menuText: menu,
      dailyToggleLuminance: 90,
      weeklyToggleLuminance: 20,
      slotLuminance: luminance,
      slotLabel: [1, 2, 4, 4, 5, 6],
    })).toEqual({ status: "undetected" });
  });
});

describe("vs week day menu", () => {
  it("sorts chosen days and drops a day another row already took", () => {
    expect(sortRowsByDayNumber([
      { dayNumber: null, name: "c" },
      { dayNumber: 3, name: "a" },
      { dayNumber: 1, name: "b" },
    ])).toEqual([
      { dayNumber: 1, name: "b" },
      { dayNumber: 3, name: "a" },
      { dayNumber: null, name: "c" },
    ]);
    expect(availableVsWeekDays([1, null, 3], 3)).toEqual([2, 3, 4, 5, 6]);
    expect(vsWeekdayLongName(1, "en-US")).toBe("Monday");
    expect(vsWeekdayLongName(6, "en-US")).toBe("Saturday");
  });
});
