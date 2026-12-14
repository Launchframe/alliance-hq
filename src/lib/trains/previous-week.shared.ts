import { addCalendarDays, getWeekStartMonday } from "@/lib/trains/game-time";

export type CalendarDateRange = {
  /** Inclusive first server calendar date (Monday). */
  startDate: string;
  /** Inclusive last server calendar date (Sunday). */
  endDate: string;
};

/**
 * The Monday–Sunday calendar week before the Monday of the week that contains
 * `trainDate` (server calendar). Train weeks are Monday-keyed; the display
 * week-start preference never moves this window.
 */
export function previousWeekRangeForTrainDate(
  trainDate: string,
): CalendarDateRange {
  const thisMonday = getWeekStartMonday(trainDate);
  return {
    startDate: addCalendarDays(thisMonday, -7),
    endDate: addCalendarDays(thisMonday, -1),
  };
}

/**
 * Instant bounds `[start, endExclusive)` of a server-calendar date range.
 * Server time is UTC−2, so server midnight is 02:00 UTC.
 */
export function serverDateRangeInstants(range: CalendarDateRange): {
  start: Date;
  endExclusive: Date;
} {
  return {
    start: new Date(`${range.startDate}T00:00:00.000-02:00`),
    endExclusive: new Date(
      `${addCalendarDays(range.endDate, 1)}T00:00:00.000-02:00`,
    ),
  };
}
