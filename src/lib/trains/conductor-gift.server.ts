import "server-only";

import { and, eq, ne } from "drizzle-orm";

import { writeTrainsOfficerAudit } from "@/lib/bff/officer-action-audit.server";
import { getDb, schema } from "@/lib/db";
import { lockAllianceAvailability } from "@/lib/time-off/availability.server";

export type ConductorGiftVia = "discord" | "web";

export type ConductorGiftErrorCode =
  | "not_found"
  | "no_conductor"
  | "already_locked"
  | "already_gifted"
  | "same_member"
  | "recipient_not_active";

export class ConductorGiftError extends Error {
  readonly code: ConductorGiftErrorCode;

  constructor(code: ConductorGiftErrorCode, message: string) {
    super(message);
    this.name = "ConductorGiftError";
    this.code = code;
  }
}

export function isConductorGiftError(error: unknown): error is ConductorGiftError {
  return error instanceof ConductorGiftError;
}

/**
 * Record a one-time gift of an unlocked conductor turn to another active
 * alliance member. Keeps the original winner in `conductorMemberId` so
 * depleting-pool consumption stays on the original winner and never touches
 * the recipient's pool slot.
 */
export async function giftConductorTurn(input: {
  allianceId: string;
  recordId: string;
  recipientMemberId: string;
  actorHqUserId?: string | null;
  sessionId?: string | null;
  via: ConductorGiftVia;
}): Promise<typeof schema.trainConductorRecords.$inferSelect> {
  const updated = await getDb().transaction(async (tx) => {
    await lockAllianceAvailability(tx, input.allianceId);

    const [row] = await tx
      .select()
      .from(schema.trainConductorRecords)
      .where(
        and(
          eq(schema.trainConductorRecords.id, input.recordId),
          eq(schema.trainConductorRecords.allianceId, input.allianceId),
        ),
      )
      .for("update");

    if (!row) {
      throw new ConductorGiftError("not_found", "Conductor record not found.");
    }
    if (!row.conductorMemberId || !row.conductorMemberName) {
      throw new ConductorGiftError(
        "no_conductor",
        "No conductor is assigned for this train.",
      );
    }
    if (row.lockedAt) {
      throw new ConductorGiftError(
        "already_locked",
        "Unlock this train before gifting it.",
      );
    }
    if (row.giftedToMemberId) {
      throw new ConductorGiftError(
        "already_gifted",
        "This train has already been gifted and cannot be gifted again.",
      );
    }
    if (input.recipientMemberId === row.conductorMemberId) {
      throw new ConductorGiftError(
        "same_member",
        "Choose another alliance member to gift this train to.",
      );
    }

    const [recipient] = await tx
      .select({
        ashedMemberId: schema.allianceMembers.ashedMemberId,
        currentName: schema.allianceMembers.currentName,
      })
      .from(schema.allianceMembers)
      .where(
        and(
          eq(schema.allianceMembers.allianceId, input.allianceId),
          eq(schema.allianceMembers.ashedMemberId, input.recipientMemberId),
          ne(schema.allianceMembers.status, "former"),
        ),
      )
      .limit(1);

    if (!recipient) {
      throw new ConductorGiftError(
        "recipient_not_active",
        "Recipient must be an active member of the alliance roster.",
      );
    }

    const now = new Date();
    const confirmPatch =
      row.conductorNominationStatus === "pending_confirmation"
        ? {
            conductorNominationStatus: "confirmed",
            conductorConfirmedAt: now,
            conductorConfirmedByHqUserId: input.actorHqUserId ?? null,
            confirmationDeadlineAt: null,
          }
        : {};

    const [saved] = await tx
      .update(schema.trainConductorRecords)
      .set({
        giftedToMemberId: recipient.ashedMemberId,
        giftedToMemberName: recipient.currentName,
        giftedAt: now,
        giftedByHqUserId: input.actorHqUserId ?? null,
        giftedVia: input.via,
        ...confirmPatch,
        updatedAt: now,
      })
      .where(eq(schema.trainConductorRecords.id, row.id))
      .returning();

    return saved!;
  });

  await writeTrainsOfficerAudit({
    sessionId: input.sessionId ?? null,
    allianceId: input.allianceId,
    hqUserId: input.actorHqUserId ?? null,
    action: "trains.conductor_gift",
    severity: "update",
    resourceType: "train_conductor_record",
    resourceId: updated.id,
    resourceName: updated.giftedToMemberName,
    metadata: {
      date: updated.date,
      track: updated.track,
      giverMemberId: updated.conductorMemberId,
      giverMemberName: updated.conductorMemberName,
      recipientMemberId: updated.giftedToMemberId,
      recipientMemberName: updated.giftedToMemberName,
      via: input.via,
    },
  });

  return updated;
}
