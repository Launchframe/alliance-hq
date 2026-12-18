import type { VsCaptureAlliance, VsCaptureCandidate } from "@/lib/vs-performance/vs-capture.shared";
import { normalizedVsCaptureTag } from "@/lib/vs-performance/vs-capture.shared";
import { normalizeVsResult, type VsOutcome } from "@/lib/vs-performance/match-results.shared";
import type { VsWeekDayNumber } from "@/lib/trains/vs-week-days.shared";

export type DailySideLabel = "defeat" | "victory" | null;

export type PreviousOpponent = {
  server: number | null;
  tag: string | null;
  name: string | null;
};

export type InterpretedDailyDuel = {
  day: VsWeekDayNumber | null;
  ourSide: "left" | "right" | null;
  ourTag: string | null;
  opponentTag: string | null;
  ourScore: string | null;
  opponentScore: string | null;
  outcome: VsOutcome | "unconfirmed";
  labelDisagrees: boolean;
  recognized: boolean;
};

function fold(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

export function parseDailySideLabel(text: string): DailySideLabel {
  const folded = fold(text);
  const defeat = /\b(?:defeat|derrota|kekalahan)\b/.test(folded);
  const victory = /\b(?:victory|vitoria|kemenangan)\b/.test(folded);
  if (defeat === victory) return null;
  return defeat ? "defeat" : "victory";
}

export function dailyDuelLabelsFromLines(
  lines: readonly { text: string; bbox?: { x0: number; x1: number } | null }[],
  imageWidth: number,
): { left: DailySideLabel; right: DailySideLabel } {
  let left: DailySideLabel = null;
  let right: DailySideLabel = null;
  for (const line of lines) {
    const label = parseDailySideLabel(line.text);
    if (!label || !line.bbox) continue;
    if (left == null && line.bbox.x1 < imageWidth * 0.48) left = label;
    if (right == null && line.bbox.x0 > imageWidth * 0.52) right = label;
  }
  return { left, right };
}

function labelsDisagreeWithScores(
  ourLabel: DailySideLabel,
  foeLabel: DailySideLabel,
  ourHigher: boolean,
): boolean {
  if (ourLabel === "victory" && !ourHigher) return true;
  if (ourLabel === "defeat" && ourHigher) return true;
  if (foeLabel === "victory" && ourHigher) return true;
  if (foeLabel === "defeat" && !ourHigher) return true;
  return false;
}

export function interpretDailyDuel(input: {
  candidate: Pick<
    VsCaptureCandidate,
    "kind" | "day" | "left" | "right" | "leftScore" | "rightScore" | "partial"
  >;
  leftLabel: DailySideLabel;
  rightLabel: DailySideLabel;
  ourTag: string | null;
}): InterpretedDailyDuel {
  const blank: InterpretedDailyDuel = {
    day: null,
    ourSide: null,
    ourTag: null,
    opponentTag: null,
    ourScore: null,
    opponentScore: null,
    outcome: "unconfirmed",
    labelDisagrees: false,
    recognized: false,
  };
  if (input.candidate.kind !== "daily_totals") return blank;
  const day = input.candidate.day;
  const recognized =
    day != null &&
    day >= 1 &&
    day <= 6 &&
    input.candidate.left.tag != null &&
    input.candidate.right.tag != null;
  if (!recognized || day == null) return { ...blank, recognized: false };
  const our = input.ourTag ? normalizedVsCaptureTag(input.ourTag) : "";
  const leftTag = input.candidate.left.tag;
  const rightTag = input.candidate.right.tag;
  const leftIsOurs = our.length > 0 && leftTag != null && normalizedVsCaptureTag(leftTag) === our;
  const rightIsOurs = our.length > 0 && rightTag != null && normalizedVsCaptureTag(rightTag) === our;
  const ourSide = leftIsOurs && !rightIsOurs ? "left" : rightIsOurs && !leftIsOurs ? "right" : null;
  const ourAlliance: VsCaptureAlliance | null =
    ourSide === "left" ? input.candidate.left : ourSide === "right" ? input.candidate.right : null;
  const foe: VsCaptureAlliance | null =
    ourSide === "left" ? input.candidate.right : ourSide === "right" ? input.candidate.left : null;
  const ourScore = ourSide === "left" ? input.candidate.leftScore : ourSide === "right" ? input.candidate.rightScore : null;
  const opponentScore = ourSide === "left" ? input.candidate.rightScore : ourSide === "right" ? input.candidate.leftScore : null;
  const ourLabel = ourSide === "left" ? input.leftLabel : ourSide === "right" ? input.rightLabel : null;
  const foeLabel = ourSide === "left" ? input.rightLabel : ourSide === "right" ? input.leftLabel : null;
  let outcome: InterpretedDailyDuel["outcome"] = "unconfirmed";
  let labelDisagrees = false;
  if (ourSide != null && ourScore != null && opponentScore != null) {
    const delta = BigInt(ourScore) - BigInt(opponentScore);
    if (delta === BigInt(0)) {
      outcome = "pending";
    } else {
      const ourHigher = delta > BigInt(0);
      labelDisagrees = labelsDisagreeWithScores(ourLabel, foeLabel, ourHigher);
      if (!labelDisagrees) outcome = ourHigher ? "won" : "lost";
    }
  }
  return {
    day: day as VsWeekDayNumber,
    ourSide,
    ourTag: ourAlliance?.tag ?? null,
    opponentTag: foe?.tag ?? null,
    ourScore,
    opponentScore,
    outcome,
    labelDisagrees,
    recognized: true,
  };
}

export function matchPreviousOpponent(
  tag: string,
  opponents: readonly PreviousOpponent[],
): PreviousOpponent | null {
  const needle = normalizedVsCaptureTag(tag);
  if (!needle) return null;
  return (
    opponents.find(
      (opponent) => opponent.tag != null && normalizedVsCaptureTag(opponent.tag) === needle,
    ) ?? null
  );
}

export function distinctOpponentTags(tags: readonly (string | null)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    if (!tag) continue;
    const key = normalizedVsCaptureTag(tag);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

export function dayResultPayload(input: {
  ourScore: string | null;
  opponentScore: string | null;
  reportedOutcome: VsOutcome | null;
}): { totals: { ourScore: string; opponentScore: string } | null; reportedOutcome: VsOutcome | null } {
  const totals =
    input.ourScore != null && input.opponentScore != null
      ? { ourScore: input.ourScore, opponentScore: input.opponentScore }
      : null;
  const normalized = normalizeVsResult({
    totals,
    reportedOutcome: input.reportedOutcome,
    finality: "final",
  });
  return { totals: normalized.totals, reportedOutcome: normalized.outcome === "pending" ? input.reportedOutcome : normalized.outcome };
}
