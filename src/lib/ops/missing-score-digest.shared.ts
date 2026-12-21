import { addCalendarDays, getServerDayOfWeek } from "@/lib/trains/game-time";

export type MissingScoreGap = {
  allianceId: string;
  allianceTag: string;
  missingVsDaily: string[];
  missingVsWeekly: string[];
  missingDonations: string[];
  syncBlocked: boolean;
};

export function closedDigestDates(today: string, lookbackDays = 7): string[] {
  return Array.from({ length: lookbackDays }, (_, index) =>
    addCalendarDays(today, -(index + 1)),
  );
}

export function expectedVsPeriod(recordedDate: string): "daily" | "weekly" | null {
  const dow = getServerDayOfWeek(recordedDate);
  if (dow === 0) return "weekly";
  if (dow >= 1 && dow <= 6) return "daily";
  return null;
}

export function allianceHasMissingScores(gap: MissingScoreGap): boolean {
  return (
    gap.syncBlocked ||
    gap.missingVsDaily.length > 0 ||
    gap.missingVsWeekly.length > 0 ||
    gap.missingDonations.length > 0
  );
}
