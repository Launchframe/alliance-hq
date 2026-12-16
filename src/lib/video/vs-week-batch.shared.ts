import { addCalendarDays, getServerCalendarDate, getWeekStartMonday } from "@/lib/trains/game-time";
import type { VsWeekDayNumber } from "@/lib/trains/vs-week-days.shared";

export const VS_WEEK_BATCH_MAX_FILES = 6;

export type VsDayProbeStatus = "detected" | "undetected" | "not_daily";

export type VsDayProbe = {
  status: VsDayProbeStatus;
  dayNumber: VsWeekDayNumber | null;
  frameIndex: number | null;
  timestampSeconds: number | null;
};

/** 0-based index of the middle frame. `floor(totalFrames / 2)`. */
export function medianFrameIndex(totalFrames: number): number {
  if (!Number.isFinite(totalFrames) || totalFrames < 1) return 0;
  return Math.floor(totalFrames / 2);
}

/**
 * Constant-fps stand-in for a container frame count. Phone recordings do not
 * need a full decode just to find the middle frame.
 */
export function estimatedTotalFrames(
  durationSeconds: number | null,
  fps: number | null,
): number | null {
  if (
    durationSeconds == null ||
    fps == null ||
    !(durationSeconds > 0) ||
    !(fps > 0) ||
    !Number.isFinite(durationSeconds) ||
    !Number.isFinite(fps)
  ) {
    return null;
  }
  return Math.max(1, Math.round(durationSeconds * fps));
}

export function medianFrameTimestampSeconds(
  durationSeconds: number | null,
  fps: number | null,
): { frameIndex: number; timestampSeconds: number; totalFrames: number } | null {
  const totalFrames = estimatedTotalFrames(durationSeconds, fps);
  if (totalFrames == null || fps == null || !(fps > 0)) return null;
  const frameIndex = medianFrameIndex(totalFrames);
  return { frameIndex, timestampSeconds: frameIndex / fps, totalFrames };
}

/** Recent VS week Mondays, newest first. Sunday uses the week that just ended. */
export function listRecentVsWeekStarts(now = new Date(), weeksBack = 8): string[] {
  const start = getWeekStartMonday(getServerCalendarDate(now));
  return Array.from({ length: weeksBack }, (_, index) => addCalendarDays(start, -7 * index));
}

export function recordedDateForWeekDay(weekStart: string, dayNumber: VsWeekDayNumber): string {
  return addCalendarDays(weekStart, dayNumber - 1);
}

/** Monday is 1 and Saturday is 6. Sunday and unreadable dates stay unset. */
export function dayNumberFromRecordedDate(recordedDate: string | null | undefined): VsWeekDayNumber | null {
  if (!recordedDate || !/^\d{4}-\d{2}-\d{2}$/.test(recordedDate)) return null;
  const utcDay = new Date(`${recordedDate}T00:00:00Z`).getUTCDay();
  if (utcDay < 1 || utcDay > 6) return null;
  return utcDay as VsWeekDayNumber;
}

/** Stable order: assigned days first, unset rows keep their relative order at the end. */
export function sortRowsByDayNumber<T extends { dayNumber: number | null }>(rows: readonly T[]): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      if (a.row.dayNumber == null && b.row.dayNumber == null) return a.index - b.index;
      if (a.row.dayNumber == null) return 1;
      if (b.row.dayNumber == null) return -1;
      return a.row.dayNumber - b.row.dayNumber || a.index - b.index;
    })
    .map(({ row }) => row);
}

/** Days already chosen on other rows leave the menu. The current row keeps its own day. */
export function availableVsWeekDays(
  taken: Iterable<number | null>,
  current: number | null,
): VsWeekDayNumber[] {
  const used = new Set<number>();
  for (const day of taken) {
    if (day != null && day !== current) used.add(day);
  }
  return ([1, 2, 3, 4, 5, 6] as const).filter((day) => !used.has(day));
}

/** Monday is day 1. `2026-01-05` is a Monday in UTC. */
export function vsWeekdayLongName(day: VsWeekDayNumber, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2026, 0, 4 + day)),
  );
}

export function validateUniqueDayNumbers(
  dayNumbers: readonly (number | null)[],
): "ok" | "missing" | "duplicate" {
  const seen = new Set<number>();
  let duplicate = false;
  for (const day of dayNumbers) {
    if (day == null) return "missing";
    if (seen.has(day)) duplicate = true;
    seen.add(day);
  }
  return duplicate ? "duplicate" : "ok";
}
