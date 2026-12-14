/**
 * Day-scoped spin exclusions for conductor draws that can land on more than
 * one person for the same calendar date (Top VS/VR with scope > 1, R3 /
 * heavy-hitter lottery, Price Is Freight, and R4+ rotation re-spins).
 * Drawn members stay out of further spins for that date only — independent
 * of long-running depleting generation slots (release-on-replace still
 * returns them to the generation for other days).
 */

import type { ConductorRule } from "@/lib/trains/rules/catalog.shared";
import { conductorRuleIsAutomatic } from "@/lib/trains/rules/derive.shared";

export function filterDaySpinCandidates<T extends { memberId: string }>(
  candidates: readonly T[],
  excludedMemberIds: ReadonlySet<string>,
): T[] {
  if (excludedMemberIds.size === 0) return [...candidates];
  return candidates.filter((c) => !excludedMemberIds.has(c.memberId));
}

/** Merge stored exclusions with the current draft conductor (being replaced). */
export function buildDaySpinExclusionSet(input: {
  storedMemberIds: readonly string[];
  currentDraftMemberId?: string | null;
}): Set<string> {
  const excluded = new Set(input.storedMemberIds);
  const draft = input.currentDraftMemberId?.trim();
  if (draft) excluded.add(draft);
  return excluded;
}

/**
 * True when Spin Again must mean "somebody else" for this calendar date.
 * Automatic single-winner boards (Top VS 1, donations top, …) stay off.
 * R4+ first spin stays sequence-ordered; Spin Again draws at random among
 * remaining members while exclusions keep already-drawn names out so
 * release-on-replace cannot flip-flop between two earlier slots.
 */
export function usesDaySpinExclusions(input: {
  rule: ConductorRule | null;
}): boolean {
  const rule = input.rule;
  if (!rule) return false;
  if (conductorRuleIsAutomatic(rule)) return false;
  return true;
}
