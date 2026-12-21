export const INBOUND_SCORE_SYNC_FRESH_MS = 90 * 60 * 1000;

export type InboundScoreSyncStatus =
  | "synced"
  | "skipped"
  | "credentials_required"
  | "failed";

export function inboundScoreSyncIsFresh(
  state:
    | { status: InboundScoreSyncStatus; syncedAt: Date }
    | null
    | undefined,
  nowMs = Date.now(),
): boolean {
  if (!state) return false;
  if (state.status !== "synced" && state.status !== "skipped") return false;
  const syncedAt = state.syncedAt.getTime();
  if (!Number.isFinite(syncedAt)) return false;
  const age = nowMs - syncedAt;
  return age >= 0 && age <= INBOUND_SCORE_SYNC_FRESH_MS;
}

export function inboundScoreSyncBlocked(
  status: InboundScoreSyncStatus | null | undefined,
): boolean {
  return status === "credentials_required" || status === "failed";
}
