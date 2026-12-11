import { describe, expect, it } from "vitest";

import {
  formatTrackDepartTime,
  hourFromClockFace,
  minuteFromClockFace,
  parseTrackDepartTimeInput,
  parseTrainTrack,
} from "@/lib/trains/track.shared";

describe("parseTrainTrack", () => {
  it("reads track 2 and defaults everything else to track 1", () => {
    expect(parseTrainTrack(2)).toBe(2);
    expect(parseTrainTrack("2")).toBe(2);
    expect(parseTrainTrack(1)).toBe(1);
    expect(parseTrainTrack(undefined)).toBe(1);
    expect(parseTrainTrack("3")).toBe(1);
  });

  it("formats server-time departures as 24-hour times", () => {
    expect(formatTrackDepartTime(0)).toBe("00:00");
    expect(formatTrackDepartTime(12 * 60)).toBe("12:00");
    expect(parseTrackDepartTimeInput("00:05")).toBe(5);
    expect(parseTrackDepartTimeInput("24:00")).toBeNull();
  });

  it("maps the clock face to server-time hours and minutes", () => {
    expect(hourFromClockFace(0, false)).toBe(0);
    expect(hourFromClockFace(0, true)).toBe(12);
    expect(hourFromClockFace(6, false)).toBe(6);
    expect(hourFromClockFace(6, true)).toBe(18);
    expect(minuteFromClockFace(0)).toBe(0);
    expect(minuteFromClockFace(6)).toBe(30);
  });
});
