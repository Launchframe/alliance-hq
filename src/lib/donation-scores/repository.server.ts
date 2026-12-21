import "server-only";

import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { nanoid } from "nanoid";

import { getDb, schema } from "@/lib/db";
import { parseVsScore } from "@/lib/vs-scores/evidence.shared";

export type DonationScoreRow = {
  memberId: string;
  memberName: string;
  amount: number;
};

export async function listDonationScoreDates(
  allianceId: string,
  dates: string[],
): Promise<Set<string>> {
  if (!dates.length) return new Set();
  const rows = await getDb()
    .select({ recordedDate: schema.donationScoreHeads.recordedDate })
    .from(schema.donationScoreHeads)
    .where(
      and(
        eq(schema.donationScoreHeads.allianceId, allianceId),
        inArray(schema.donationScoreHeads.recordedDate, dates),
        isNotNull(schema.donationScoreHeads.amount),
      ),
    );
  return new Set(rows.map((row) => row.recordedDate));
}

export async function donationDateHasHqScores(
  allianceId: string,
  recordedDate: string,
): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: schema.donationScoreHeads.id })
    .from(schema.donationScoreHeads)
    .where(
      and(
        eq(schema.donationScoreHeads.allianceId, allianceId),
        eq(schema.donationScoreHeads.recordedDate, recordedDate),
        eq(schema.donationScoreHeads.origin, "hq"),
        isNotNull(schema.donationScoreHeads.amount),
      ),
    )
    .limit(1);
  return Boolean(row);
}

export async function replaceDonationScoresForDate(input: {
  allianceId: string;
  recordedDate: string;
  origin: "hq" | "ashed";
  rows: DonationScoreRow[];
  sourceJobId?: string | null;
  batchId?: string | null;
}): Promise<void> {
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx
      .delete(schema.donationScoreHeads)
      .where(
        and(
          eq(schema.donationScoreHeads.allianceId, input.allianceId),
          eq(schema.donationScoreHeads.recordedDate, input.recordedDate),
        ),
      );
    if (!input.rows.length) return;
    const now = new Date();
    await tx.insert(schema.donationScoreHeads).values(
      input.rows.map((row) => ({
        id: nanoid(),
        allianceId: input.allianceId,
        memberId: row.memberId,
        memberName: row.memberName,
        recordedDate: input.recordedDate,
        amount: row.amount,
        origin: input.origin,
        version: 1,
        batchId: input.batchId ?? null,
        sourceJobId: input.sourceJobId ?? null,
        updatedAt: now,
      })),
    );
  });
}

export async function clearDonationScoresForDate(
  allianceId: string,
  recordedDate: string,
): Promise<void> {
  await getDb()
    .delete(schema.donationScoreHeads)
    .where(
      and(
        eq(schema.donationScoreHeads.allianceId, allianceId),
        eq(schema.donationScoreHeads.recordedDate, recordedDate),
      ),
    );
}

export function parseDonationAmount(value: unknown): number {
  return parseVsScore(value);
}
