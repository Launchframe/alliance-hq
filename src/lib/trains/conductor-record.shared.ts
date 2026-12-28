import type {
  ConductorRule,
  VipRule,
} from "@/lib/trains/rules/catalog.shared";

export type ConductorNominationStatus =
  | "awaiting_scores"
  | "pending_confirmation"
  | "confirmed"
  | "forfeited"
  | "fallback_r4";

/** Lock is allowed when confirmation is off or the nomination window is satisfied. */
export function isConductorConfirmationSatisfied(
  confirmationEnabled: boolean,
  status: string | null | undefined,
): boolean {
  if (!confirmationEnabled) return true;
  return (
    status === "confirmed" ||
    status === "fallback_r4" ||
    status == null
  );
}

export function conductorLockBlockedByPendingConfirmation(
  confirmationEnabled: boolean,
  status: string | null | undefined,
): boolean {
  return (
    confirmationEnabled && status === "pending_confirmation"
  );
}

export type WeekConductorRecordSummary = {
  id: string;
  date: string;
  /**
   * Train track for this day. Pre–two-track rows are stored as 1; treat
   * missing/null the same when rendering history.
   */
  track?: 1 | 2;
  conductorMemberId: string | null;
  conductorMemberName: string | null;
  vipMemberId: string | null;
  vipMemberName: string | null;
  /** Drawn 1..N rank when spun without scores (auto-backfilled when scores arrive). */
  conductorNumberedRank?: number | null;
  conductorNumberedPoolSize?: number | null;
  vipNumberedRank?: number | null;
  vipNumberedPoolSize?: number | null;
  /** Officers recorded that this train has no VIP. */
  noVip?: boolean;
  /** Rule this pick was made under — drives "is this still today's pick". */
  conductorRule: ConductorRule | null;
  vipRule: VipRule | null;
  /** Legacy mechanism snapshot, retained for history display. */
  conductorMechanism: string | null;
  vipMechanism: string | null;
  guardianIsVip: boolean;
  lockedAt: string | null;
  /** True when this session may unlock this locked day right now. */
  canUnlock?: boolean;
  substituteForMemberId: string | null;
  substituteForMemberName: string | null;
  giftedToMemberId?: string | null;
  giftedToMemberName?: string | null;
  giftedAt?: string | null;
  /** awaiting_scores | pending_confirmation | confirmed | forfeited | fallback_r4 */
  conductorNominationStatus?: string | null;
  nominationTrigger?: string | null;
  confirmationDeadlineAt?: string | null;
  successorAttempt?: number;
  /** Officer confirmed a manual-pick eligibility override for this conductor. */
  eligibilityOverridden?: boolean;
};

type GiftableConductorRecord = {
  conductorMemberId?: string | null;
  conductorMemberName?: string | null;
  giftedToMemberId?: string | null;
  giftedToMemberName?: string | null;
};

/** Effective conductor member ID (gift recipient when gifted, else original winner). */
export function effectiveConductorMemberId(
  record: GiftableConductorRecord | null | undefined,
): string | null {
  return record?.giftedToMemberId ?? record?.conductorMemberId ?? null;
}

/** Effective conductor display name (gift recipient when gifted, else original winner). */
export function effectiveConductorName(
  record: GiftableConductorRecord | null | undefined,
): string | null {
  return record?.giftedToMemberName ?? record?.conductorMemberName ?? null;
}

/** True when a conductor turn has been gifted to another member. */
export function isConductorGifted(
  record: GiftableConductorRecord | null | undefined,
): boolean {
  return Boolean(record?.giftedToMemberId && record?.giftedToMemberName);
}
