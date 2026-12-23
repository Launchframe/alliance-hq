import {
  VS_WEEK_DAY_MESSAGE_KEYS,
  dayIndexInWeek,
  vsDayNumberFromWeekdayIndex,
  type VsWeekDayNumber,
} from "@/lib/trains/vs-week-days.shared";
import { getWeekStartMonday } from "@/lib/trains/game-time";

export type VsDayDisplayParts = {
  dayNumber: VsWeekDayNumber | null;
  dayKey: (typeof VS_WEEK_DAY_MESSAGE_KEYS)[VsWeekDayNumber] | null;
};

function utcNoon(scoreDate: string): Date {
  return new Date(`${scoreDate}T12:00:00Z`);
}

/** VS match day for a score date. Sunday has no VS day. */
export function vsDayDisplayParts(scoreDate: string): VsDayDisplayParts {
  const weekStart = getWeekStartMonday(scoreDate);
  const dayNumber = vsDayNumberFromWeekdayIndex(
    dayIndexInWeek(scoreDate, weekStart),
  );
  return {
    dayNumber,
    dayKey: dayNumber ? VS_WEEK_DAY_MESSAGE_KEYS[dayNumber] : null,
  };
}

/** Same weekday form as the other VS share images: Wednesday, Dec 23. */
export function formatVsShareWeekdayDate(
  scoreDate: string,
  locale: string,
): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(utcNoon(scoreDate));
}

/** Calendar date used in the qualified VS day line: Dec 23, 2026. */
export function formatVsDayCalendarDate(
  scoreDate: string,
  locale: string,
): string {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(utcNoon(scoreDate));
}

/** Qualified VS day line for the scores on a share image. */
export function formatQualifiedVsDayLabel(
  scoreDate: string,
  locale: string,
  dayName: string,
  template: (parts: {
    dayNumber: number;
    dayName: string;
    date: string;
  }) => string,
): string | null {
  const parts = vsDayDisplayParts(scoreDate);
  if (parts.dayNumber == null || parts.dayKey == null) return null;
  return template({
    dayNumber: parts.dayNumber,
    dayName,
    date: formatVsDayCalendarDate(scoreDate, locale),
  });
}
