import { describe, expect, it } from "vitest";

import {
  previousWeekRangeForTrainDate,
  serverDateRangeInstants,
} from "@/lib/trains/previous-week.shared";

describe("previousWeekRangeForTrainDate", () => {
  it("returns the Monday–Sunday week before the train week for a weekday", () => {
    // 2026-07-29 is a Wednesday; its week starts Monday 2026-07-27.
    expect(previousWeekRangeForTrainDate("2026-07-29")).toEqual({
      startDate: "2026-07-20",
      endDate: "2026-07-26",
    });
  });

  it("treats Monday as the first day of the train week", () => {
    expect(previousWeekRangeForTrainDate("2026-07-27")).toEqual({
      startDate: "2026-07-20",
      endDate: "2026-07-26",
    });
  });

  it("keeps Sunday in the week that started the Monday before it", () => {
    expect(previousWeekRangeForTrainDate("2026-08-02")).toEqual({
      startDate: "2026-07-20",
      endDate: "2026-07-26",
    });
  });
});

describe("serverDateRangeInstants", () => {
  it("anchors the range at UTC−2 server midnight with an exclusive end", () => {
    const { start, endExclusive } = serverDateRangeInstants({
      startDate: "2026-07-20",
      endDate: "2026-07-26",
    });
    expect(start.toISOString()).toBe("2026-07-20T02:00:00.000Z");
    expect(endExclusive.toISOString()).toBe("2026-07-27T02:00:00.000Z");
  });
});
