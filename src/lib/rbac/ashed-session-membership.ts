import "server-only";

import { eq } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import { getAshedCredentialRecord } from "@/lib/session";

export type AshedSessionMembershipDb = Pick<ReturnType<typeof getDb>, "select">;

async function loadLinkedAshedUserId(
  hqUserId: string,
  db: AshedSessionMembershipDb,
): Promise<string | null | undefined> {
  const [user] = await db
    .select({ ashedUserId: schema.hqUsers.ashedUserId })
    .from(schema.hqUsers)
    .where(eq(schema.hqUsers.id, hqUserId))
    .limit(1);
  return user?.ashedUserId;
}

/** Ashed-sourced memberships apply only while this browser session holds the matching credential. */
export async function sessionHoldsAshedIdentityForHqUser(
  sessionId: string,
  hqUserId: string,
  db: AshedSessionMembershipDb = getDb(),
): Promise<boolean> {
  const cred = await getAshedCredentialRecord(sessionId);
  if (!cred?.ashedUserId) {
    return false;
  }

  return (await loadLinkedAshedUserId(hqUserId, db)) === cred.ashedUserId;
}

/** True when this session stores another user's Ashed credential (shared-browser isolation). */
export async function sessionHasConflictingAshedCredentialForHqUser(
  sessionId: string,
  hqUserId: string,
  db: AshedSessionMembershipDb = getDb(),
): Promise<boolean> {
  const cred = await getAshedCredentialRecord(sessionId);
  if (!cred?.ashedUserId) {
    return false;
  }

  const linkedAshedUserId = await loadLinkedAshedUserId(hqUserId, db);
  if (!linkedAshedUserId) {
    return true;
  }

  return linkedAshedUserId !== cred.ashedUserId;
}

export function ashedSourcedMembershipIsActiveForSession(
  source: string,
  sessionHoldsAshedIdentity: boolean,
): boolean {
  if (source !== "ashed") {
    return true;
  }
  return sessionHoldsAshedIdentity;
}
