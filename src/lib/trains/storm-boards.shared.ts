import type { StormTopCategory } from "@/lib/trains/storm-categories.shared";
import type { RollCandidate } from "@/lib/trains/types";

export {
  isStormTopCategory,
  STORM_TOP_CATEGORIES,
  type StormTopCategory,
} from "@/lib/trains/storm-categories.shared";

/** Ledger board key for a team + category (`a:capture`). */
export function stormBoardKey(
  team: "A" | "B",
  category: StormTopCategory,
): string {
  return `${team.toLowerCase()}:${category}`;
}

/**
 * Board keys a Top-category roll may read. Total also accepts the legacy
 * team boards (`a`, `team_a`) written before category keys existed.
 */
export function stormCategoryBoardKeys(
  team: "A" | "B",
  category: StormTopCategory,
): string[] {
  const teamKey = team.toLowerCase();
  const categoryKey = stormBoardKey(team, category);
  if (category === "total") {
    return [categoryKey, teamKey, `team_${teamKey}`, `team-${teamKey}`];
  }
  return [categoryKey];
}

export type StormBoardRow = {
  memberId: string;
  memberName: string;
  score: string;
};

function compareStormScores(left: string, right: string): number {
  try {
    const a = BigInt(left);
    const b = BigInt(right);
    if (a === b) return 0;
    return a > b ? -1 : 1;
  } catch {
    return right.localeCompare(left);
  }
}

/** Highest positive category score first. Ties break by name then id. */
export function rankStormCategoryBoard(
  rows: readonly StormBoardRow[],
): RollCandidate[] {
  const board: RollCandidate[] = [];
  for (const row of rows) {
    const score = row.score.trim();
    if (!/^\d+$/.test(score) || score === "0") continue;
    board.push({
      memberId: row.memberId,
      memberName: row.memberName,
      eventScore: score,
    });
  }
  return board.sort(
    (a, b) =>
      compareStormScores(a.eventScore ?? "0", b.eventScore ?? "0") ||
      a.memberName.localeCompare(b.memberName) ||
      a.memberId.localeCompare(b.memberId),
  );
}

export function selectStormTopN(input: {
  board: readonly RollCandidate[];
  topN: number;
  excludeMemberId?: string | null;
  awayMemberIds?: ReadonlySet<string>;
}): { scoped: RollCandidate[]; available: RollCandidate[] } {
  const exclude = input.excludeMemberId ?? null;
  const scoped = input.board
    .filter((candidate) => candidate.memberId !== exclude)
    .slice(0, input.topN);
  const away = input.awayMemberIds;
  const available = away
    ? scoped.filter((candidate) => !away.has(candidate.memberId))
    : [...scoped];
  return { scoped, available };
}

/**
 * Category screenshots write `a:capture` (and the other category keys).
 * Total keeps the legacy team key so existing team boards stay the total.
 * An explicit board key always wins.
 */
export function stormLedgerBoardKey(input: {
  team?: "A" | "B" | null;
  category?: StormTopCategory | null;
  explicitBoardKey?: string | null;
}): string | null {
  const explicit = input.explicitBoardKey?.trim();
  if (explicit) return explicit;
  if (!input.team || !input.category || input.category === "total") return null;
  return stormBoardKey(input.team, input.category);
}
