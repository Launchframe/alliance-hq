import { describe, expect, it, vi } from "vitest";

import {
  TRAIN_RECOGNITION_COMMENDATION_TYPE,
  TRAIN_RECOGNITION_NOTE_MAX_LENGTH,
  normalizeTrainRecognitionNote,
  trainRecognitionCommendationId,
} from "@/lib/trains/recognition-commendation.shared";
import {
  removeTrainRecognitionCommendation,
  upsertTrainRecognitionCommendation,
} from "@/lib/trains/repository";

describe("recognition commendation helpers", () => {
  it("derives a stable id from the conductor record", () => {
    expect(trainRecognitionCommendationId("rec-9")).toBe(
      "train-recognition:rec-9",
    );
    expect(TRAIN_RECOGNITION_COMMENDATION_TYPE).toBe("train_recognition");
  });

  it("trims notes, turns blanks into null, and caps the length", () => {
    expect(normalizeTrainRecognitionNote("  nice work ")).toBe("nice work");
    expect(normalizeTrainRecognitionNote("   ")).toBeNull();
    expect(normalizeTrainRecognitionNote(undefined)).toBeNull();
    expect(normalizeTrainRecognitionNote(null)).toBeNull();
    expect(
      normalizeTrainRecognitionNote("x".repeat(2 * TRAIN_RECOGNITION_NOTE_MAX_LENGTH)),
    ).toHaveLength(TRAIN_RECOGNITION_NOTE_MAX_LENGTH);
  });
});

function fakeDb() {
  const inserted: Array<Record<string, unknown>> = [];
  const conflicts: Array<{ set: Record<string, unknown> }> = [];
  const deleted = vi.fn();
  const db = {
    insert: () => ({
      values: (value: Record<string, unknown>) => {
        inserted.push(value);
        return {
          onConflictDoUpdate: async (config: { set: Record<string, unknown> }) => {
            conflicts.push(config);
          },
        };
      },
    }),
    delete: () => ({
      where: async (clause: unknown) => {
        deleted(clause);
      },
    }),
  };
  return { db: db as never, inserted, conflicts, deleted };
}

describe("upsertTrainRecognitionCommendation", () => {
  it("writes a train_recognition commendation keyed by the record", async () => {
    const { db, inserted } = fakeDb();

    await upsertTrainRecognitionCommendation({
      allianceId: "a1",
      recordId: "rec-1",
      ashedMemberId: "m1",
      memberName: "  Alice ",
      recordedDate: "2099-06-20",
      notes: "MVP",
      db,
    });

    expect(inserted).toEqual([
      {
        id: "train-recognition:rec-1",
        allianceId: "a1",
        ashedMemberId: "m1",
        memberName: "Alice",
        commendationType: "train_recognition",
        notes: "MVP",
        recordedDate: "2099-06-20",
      },
    ]);
  });

  it("moves the commendation to the new conductor and keeps the note when none is passed", async () => {
    const { db, conflicts } = fakeDb();

    await upsertTrainRecognitionCommendation({
      allianceId: "a1",
      recordId: "rec-1",
      ashedMemberId: "m2",
      memberName: "Bob",
      recordedDate: "2099-06-20",
      db,
    });
    await upsertTrainRecognitionCommendation({
      allianceId: "a1",
      recordId: "rec-1",
      ashedMemberId: "m2",
      memberName: "Bob",
      recordedDate: "2099-06-20",
      notes: null,
      db,
    });

    expect(conflicts[0]!.set).toMatchObject({
      ashedMemberId: "m2",
      memberName: "Bob",
    });
    expect(conflicts[0]!.set).not.toHaveProperty("notes");
    expect(conflicts[1]!.set).toHaveProperty("notes", null);
  });
});

describe("removeTrainRecognitionCommendation", () => {
  it("deletes the commendation row for the record", async () => {
    const { db, deleted } = fakeDb();
    await removeTrainRecognitionCommendation(db, "rec-1");
    expect(deleted).toHaveBeenCalledTimes(1);
  });
});
