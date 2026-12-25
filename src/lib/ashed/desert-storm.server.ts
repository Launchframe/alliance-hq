import "server-only";

import type { ParsedConnection } from "@/lib/connectionString";
import {
  base44BulkInsert,
  base44EntityDelete,
  base44EntityPost,
  base44EntityPut,
  base44Json,
} from "@/lib/base44/fetch";

import type {
  AshedDesertStormEvent,
  AshedDesertStormMapAssignment,
  AshedDesertStormPosition,
  AshedDesertStormRoster,
  AshedDesertStormScore,
  DesertStormTeamCode,
} from "./desert-storm.shared";

function entityListPath(
  entity: string,
  query?: Record<string, unknown>,
): string {
  if (!query || Object.keys(query).length === 0) {
    return `/entities/${entity}`;
  }
  return `/entities/${entity}?q=${encodeURIComponent(JSON.stringify(query))}`;
}

export async function listDesertStormEvents(
  connection: ParsedConnection,
  query: Record<string, unknown>,
): Promise<AshedDesertStormEvent[]> {
  const rows = await base44Json<AshedDesertStormEvent[]>(
    connection,
    entityListPath("DesertStormEvent", query),
    { method: "GET" },
  );
  return Array.isArray(rows) ? rows : [];
}

export async function createDesertStormEvent(
  connection: ParsedConnection,
  row: AshedDesertStormEvent,
): Promise<AshedDesertStormEvent> {
  return (await base44EntityPost(
    connection,
    "DesertStormEvent",
    row,
  )) as AshedDesertStormEvent;
}

export async function updateDesertStormEvent(
  connection: ParsedConnection,
  id: string,
  patch: Partial<AshedDesertStormEvent>,
): Promise<unknown> {
  return base44EntityPut(connection, "DesertStormEvent", id, patch);
}

export async function deleteDesertStormEvent(
  connection: ParsedConnection,
  id: string,
): Promise<void> {
  await base44EntityDelete(connection, "DesertStormEvent", id);
}

export async function listDesertStormScores(
  connection: ParsedConnection,
  query: Record<string, unknown>,
): Promise<AshedDesertStormScore[]> {
  const rows = await base44Json<AshedDesertStormScore[]>(
    connection,
    entityListPath("DesertStormScore", query),
    { method: "GET" },
  );
  return Array.isArray(rows) ? rows : [];
}

export async function createDesertStormScore(
  connection: ParsedConnection,
  row: AshedDesertStormScore,
): Promise<unknown> {
  return base44EntityPost(connection, "DesertStormScore", row);
}

export async function bulkCreateDesertStormScores(
  connection: ParsedConnection,
  rows: AshedDesertStormScore[],
): Promise<unknown> {
  return base44BulkInsert(connection, "DesertStormScore", rows);
}

export async function updateDesertStormScore(
  connection: ParsedConnection,
  id: string,
  patch: Partial<AshedDesertStormScore>,
): Promise<unknown> {
  return base44EntityPut(connection, "DesertStormScore", id, patch);
}

/** Ashed team A/B swaps use PUT `/{id}` with `{ team }` only. */
export async function swapDesertStormScoreTeam(
  connection: ParsedConnection,
  id: string,
  team: DesertStormTeamCode,
): Promise<unknown> {
  return base44EntityPut(connection, "DesertStormScore", id, { team });
}

export async function deleteDesertStormScore(
  connection: ParsedConnection,
  id: string,
): Promise<void> {
  await base44EntityDelete(connection, "DesertStormScore", id);
}

export async function listDesertStormRosters(
  connection: ParsedConnection,
  query: Record<string, unknown>,
): Promise<AshedDesertStormRoster[]> {
  const rows = await base44Json<AshedDesertStormRoster[]>(
    connection,
    entityListPath("DesertStormRoster", query),
    { method: "GET" },
  );
  return Array.isArray(rows) ? rows : [];
}

export async function createDesertStormRoster(
  connection: ParsedConnection,
  row: AshedDesertStormRoster,
): Promise<unknown> {
  return base44EntityPost(connection, "DesertStormRoster", row);
}

export async function bulkCreateDesertStormRosters(
  connection: ParsedConnection,
  rows: AshedDesertStormRoster[],
): Promise<unknown> {
  return base44BulkInsert(connection, "DesertStormRoster", rows);
}

export async function updateDesertStormRoster(
  connection: ParsedConnection,
  id: string,
  patch: Partial<AshedDesertStormRoster>,
): Promise<unknown> {
  return base44EntityPut(connection, "DesertStormRoster", id, patch);
}

export async function deleteDesertStormRoster(
  connection: ParsedConnection,
  id: string,
): Promise<void> {
  await base44EntityDelete(connection, "DesertStormRoster", id);
}

export async function listDesertStormPositions(
  connection: ParsedConnection,
  allianceId: string,
): Promise<AshedDesertStormPosition[]> {
  const rows = await base44Json<AshedDesertStormPosition[]>(
    connection,
    entityListPath("DesertStormPosition", { alliance_id: allianceId }),
    { method: "GET" },
  );
  return Array.isArray(rows) ? rows : [];
}

export async function createDesertStormPosition(
  connection: ParsedConnection,
  row: AshedDesertStormPosition,
): Promise<unknown> {
  return base44EntityPost(connection, "DesertStormPosition", row);
}

export async function deleteDesertStormPosition(
  connection: ParsedConnection,
  id: string,
): Promise<void> {
  await base44EntityDelete(connection, "DesertStormPosition", id);
}

export async function listDesertStormMapAssignments(
  connection: ParsedConnection,
  query: Record<string, unknown>,
): Promise<AshedDesertStormMapAssignment[]> {
  const rows = await base44Json<AshedDesertStormMapAssignment[]>(
    connection,
    entityListPath("DesertStormMapAssignment", query),
    { method: "GET" },
  );
  return Array.isArray(rows) ? rows : [];
}

export async function createDesertStormMapAssignment(
  connection: ParsedConnection,
  row: AshedDesertStormMapAssignment,
): Promise<unknown> {
  return base44EntityPost(connection, "DesertStormMapAssignment", row);
}

export async function bulkCreateDesertStormMapAssignments(
  connection: ParsedConnection,
  rows: AshedDesertStormMapAssignment[],
): Promise<unknown> {
  return base44BulkInsert(connection, "DesertStormMapAssignment", rows);
}

export async function deleteDesertStormMapAssignment(
  connection: ParsedConnection,
  id: string,
): Promise<void> {
  await base44EntityDelete(connection, "DesertStormMapAssignment", id);
}