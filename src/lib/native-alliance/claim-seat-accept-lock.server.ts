import "server-only";

import { sql } from "drizzle-orm";

import { getDb } from "@/lib/db";

export type ClaimSeatAcceptDb = Parameters<
  Parameters<ReturnType<typeof getDb>["transaction"]>[0]
>[0];

/**
 * Serialize invite/join-code accept for one commander claim seat.
 * Two claim-bound invites for the same `targetAshedMemberId` could otherwise
 * both pass `isCommanderReservedByPendingClaim` before either row sets
 * `acceptedAt`, granting parallel member RBAC until link time.
 */
export async function withClaimSeatAcceptLock<T>(
  allianceId: string,
  ashedMemberId: string,
  run: (tx: ClaimSeatAcceptDb) => Promise<T>,
): Promise<T> {
  const target = ashedMemberId.trim();
  const alliance = allianceId.trim();
  if (!target || !alliance) {
    throw new Error("Claim seat lock requires allianceId and ashedMemberId.");
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`claim-seat:${alliance}:${target}`}, 0))`,
    );
    return run(tx);
  });
}