import type { VsWeekDayNumber } from "@/lib/trains/vs-week-days.shared";

import { textShowsLeaderboardMenu } from "@/lib/video/opening-menu-probe.shared";
import type { VsDayProbeStatus } from "@/lib/video/vs-week-batch.shared";

/** How much brighter the selected pill must be than the next slot. */
export const SELECTED_TAB_LUMINANCE_MARGIN = 12;

const DAY_LABELS: Record<string, VsWeekDayNumber> = {
  mon: 1,
  monday: 1,
  seg: 1,
  sen: 1,
  tues: 2,
  tue: 2,
  tuesday: 2,
  ter: 2,
  sel: 2,
  wed: 3,
  wednesday: 3,
  qua: 3,
  rab: 3,
  thur: 4,
  thu: 4,
  thurs: 4,
  thursday: 4,
  qui: 4,
  kam: 4,
  fri: 5,
  friday: 5,
  sex: 5,
  jum: 5,
  sat: 6,
  saturday: 6,
  sab: 6,
};

export type RankDayLabelHit = {
  day: VsWeekDayNumber;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
};

export type RankTabSlot = {
  day: VsWeekDayNumber;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
};

export type DailyRankClassification =
  | { status: "detected"; dayNumber: VsWeekDayNumber }
  | { status: "undetected" }
  | { status: "not_daily" };

function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z]/g, "");
}

const DAY_TOKEN =
  /\b(monday|tuesday|tues|tue|thu(?:rsday|rs|r)?|wednesday|wed|friday|fri|saturday|sat|mon|seg|sen|ter|sel|qua|rab|qui|kam|sex|jum|sab)\b/gi;

export function parseRankDayLabel(text: string): VsWeekDayNumber | null {
  const hits = rankDayLabelsInText(text);
  return hits.length === 1 ? hits[0]!.day : null;
}

export function rankDayLabelsInText(text: string): Array<{ day: VsWeekDayNumber; start: number; end: number }> {
  const hits: Array<{ day: VsWeekDayNumber; start: number; end: number }> = [];
  const seen = new Set<VsWeekDayNumber>();
  for (const match of text.matchAll(DAY_TOKEN)) {
    const token = fold(match[1] ?? "");
    const day = DAY_LABELS[token];
    if (day == null || seen.has(day) || match.index == null) continue;
    seen.add(day);
    hits.push({ day, start: match.index, end: match.index + match[1]!.length });
  }
  return hits;
}

export function parseRankToggle(text: string): "daily" | "weekly" | null {
  const folded = fold(text);
  if (!folded) return null;
  if (folded.includes("weekly") || folded.includes("semanal") || folded.includes("mingguan")) {
    return "weekly";
  }
  if (folded.includes("daily") || folded.includes("diario") || folded.includes("harian")) {
    return "daily";
  }
  return null;
}

/**
 * Project Mon–Sat slots from two or more recognized labels. Spacing comes from
 * the labels that OCR did read, so a missed abbreviation still has a slot.
 */
export function rankTabSlots(hits: readonly RankDayLabelHit[]): RankTabSlot[] | null {
  const unique = new Map<VsWeekDayNumber, RankDayLabelHit>();
  for (const hit of hits) {
    if (unique.has(hit.day)) return null;
    unique.set(hit.day, hit);
  }
  const sorted = [...unique.values()].sort((a, b) => a.x0 - b.x0);
  if (sorted.length < 2) return null;
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index]!.day <= sorted[index - 1]!.day) return null;
  }
  const gaps: number[] = [];
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1]!;
    const current = sorted[index]!;
    const dayGap = current.day - previous.day;
    const centerGap = (current.x0 + current.x1) / 2 - (previous.x0 + previous.x1) / 2;
    if (dayGap <= 0 || centerGap <= 0) return null;
    gaps.push(centerGap / dayGap);
  }
  const slotWidth = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  if (!(slotWidth > 1)) return null;
  const anchor = sorted[0]!;
  const anchorCenter = (anchor.x0 + anchor.x1) / 2;
  const mondayCenter = anchorCenter - (anchor.day - 1) * slotWidth;
  const height = Math.max(...sorted.map((hit) => hit.y1 - hit.y0), 8);
  const y0 = Math.min(...sorted.map((hit) => hit.y0)) - height * 0.35;
  const y1 = Math.max(...sorted.map((hit) => hit.y1)) + height * 0.35;
  return Array.from({ length: 6 }, (_, index) => {
    const day = (index + 1) as VsWeekDayNumber;
    const center = mondayCenter + index * slotWidth;
    return {
      day,
      x0: center - slotWidth / 2,
      x1: center + slotWidth / 2,
      y0,
      y1,
    };
  });
}

export function classifyDailyRankHeader(input: {
  menuText: string;
  dailyToggleLuminance: number | null;
  weeklyToggleLuminance: number | null;
  slotLuminance: readonly number[];
  slotLabel: readonly (VsWeekDayNumber | null)[];
}): DailyRankClassification {
  if (!textShowsLeaderboardMenu(input.menuText)) return { status: "undetected" };
  if (
    input.weeklyToggleLuminance != null &&
    input.dailyToggleLuminance != null &&
    input.weeklyToggleLuminance >= input.dailyToggleLuminance + SELECTED_TAB_LUMINANCE_MARGIN
  ) {
    return { status: "not_daily" };
  }
  if (input.slotLuminance.length !== 6 || input.slotLabel.length !== 6) {
    return { status: "undetected" };
  }
  let winner = 0;
  for (let index = 1; index < 6; index += 1) {
    if (input.slotLuminance[index]! > input.slotLuminance[winner]!) winner = index;
  }
  const winnerLuminance = input.slotLuminance[winner]!;
  const next = input.slotLuminance.reduce(
    (best, value, index) => (index !== winner && value > best ? value : best),
    Number.NEGATIVE_INFINITY,
  );
  if (!(winnerLuminance >= next + SELECTED_TAB_LUMINANCE_MARGIN)) {
    return { status: "undetected" };
  }
  const expected = (winner + 1) as VsWeekDayNumber;
  const label = input.slotLabel[winner];
  if (label == null || label !== expected) return { status: "undetected" };
  for (let index = 0; index < 6; index += 1) {
    const read = input.slotLabel[index];
    if (read != null && read !== index + 1) return { status: "undetected" };
  }
  return { status: "detected", dayNumber: expected };
}

export function probeStatusOf(classification: DailyRankClassification): VsDayProbeStatus {
  return classification.status;
}
