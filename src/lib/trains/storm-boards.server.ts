import "server-only";

import { and, desc, eq, inArray, or } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import type { StormAwardEvent, StormAwardTeam } from "@/lib/trains/rules/catalog.shared";
import type { StormTopCategory } from "@/lib/trains/storm-categories.shared";
import {
  rankStormCategoryBoard,
  stormCategoryBoardKeys,
} from "@/lib/trains/storm-boards.shared";
import type { RollCandidate } from "@/lib/trains/types";

export function stormEventTarget(event: StormAwardEvent): string {
  return event === "desert_storm" ? "desert-storm" : "canyon-storm";
}

/**
 * Latest reviewed category board for a storm team. Total also reads the
 * legacy team board. Empty when no positive scores are stored.
 */
export async function loadStormCategoryBoard(input: {
  allianceId: string;
  event: StormAwardEvent;
  team: StormAwardTeam;
  category: StormTopCategory;
}): Promise<RollCandidate[]> {
  const target = stormEventTarget(input.event);
  const keys = stormCategoryBoardKeys(input.team, input.category);
  const db = getDb();

  const events = await db
    .select({ id: schema.hqEvents.id })
    .from(schema.hqEvents)
    .where(
      and(
        eq(schema.hqEvents.allianceId, input.allianceId),
        or(
          eq(schema.hqEvents.eventFamily, target),
          eq(schema.hqEvents.scoreTarget, target),
        ),
      ),
    )
    .orderBy(desc(schema.hqEvents.endDate), desc(schema.hqEvents.updatedAt));
  if (events.length === 0) return [];

  const eventIds = events.map((event) => event.id);
  const boards = await db
    .select({
      id: schema.hqEventBoards.id,
      hqEventId: schema.hqEventBoards.hqEventId,
      boardKey: schema.hqEventBoards.boardKey,
    })
    .from(schema.hqEventBoards)
    .where(
      and(
        eq(schema.hqEventBoards.allianceId, input.allianceId),
        inArray(schema.hqEventBoards.hqEventId, eventIds),
        inArray(schema.hqEventBoards.boardKey, keys),
      ),
    );
  if (boards.length === 0) return [];

  const eventOrder = new Map(eventIds.map((id, index) => [id, index]));
  const keyOrder = new Map(keys.map((key, index) => [key, index]));
  const ordered = [...boards].sort(
    (a, b) =>
      (eventOrder.get(a.hqEventId) ?? 0) - (eventOrder.get(b.hqEventId) ?? 0) ||
      (keyOrder.get(a.boardKey) ?? 0) - (keyOrder.get(b.boardKey) ?? 0),
  );

  const results = await db
    .select({
      boardId: schema.hqEventMemberResults.boardId,
      memberId: schema.hqEventMemberResults.memberId,
      memberName: schema.hqEventMemberResults.memberName,
      realScore: schema.hqEventMemberResults.realScore,
      evidenceClass: schema.hqEventMemberResults.evidenceClass,
    })
    .from(schema.hqEventMemberResults)
    .where(
      and(
        eq(schema.hqEventMemberResults.allianceId, input.allianceId),
        inArray(
          schema.hqEventMemberResults.boardId,
          ordered.map((board) => board.id),
        ),
        inArray(schema.hqEventMemberResults.evidenceClass, [
          "real",
          "legacy_leaderboard",
        ]),
      ),
    );

  const byBoard = new Map<string, typeof results>();
  for (const row of results) {
    const list = byBoard.get(row.boardId) ?? [];
    list.push(row);
    byBoard.set(row.boardId, list);
  }

  for (const board of ordered) {
    const rows = byBoard.get(board.id);
    if (!rows || rows.length === 0) continue;
    const ranked = rankStormCategoryBoard(
      rows
        .filter((row) => row.realScore != null)
        .map((row) => ({
          memberId: row.memberId,
          memberName: row.memberName ?? row.memberId,
          score: row.realScore ?? "0",
        })),
    );
    if (ranked.length > 0) return ranked;
  }
  return [];
}
