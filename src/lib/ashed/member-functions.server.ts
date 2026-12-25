import "server-only";

import type { ParsedConnection } from "@/lib/connectionString";
import { base44CallFunction } from "@/lib/base44/fetch";

export type BulkUpsertMembersRow = {
  member_id?: string;
  member_name?: string;
  [key: string]: unknown;
};

export async function callBulkUpsertMembers(
  connection: ParsedConnection,
  body: {
    alliance_id: string;
    members: BulkUpsertMembersRow[];
  },
): Promise<unknown> {
  return base44CallFunction(connection, "bulkUpsertMembers", body);
}

export async function callMergeMembers(
  connection: ParsedConnection,
  body: Record<string, unknown>,
): Promise<unknown> {
  return base44CallFunction(connection, "mergeMembers", body);
}