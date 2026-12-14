import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  existing: null as null | Record<string, unknown>,
  presetKey: null as string | null,
  updates: [] as Array<Record<string, unknown>>,
  inserts: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  return { ...actual, getDb: () => ({}) };
});

import { schema } from "@/lib/db";
import { upsertWeekSchedule } from "@/lib/trains/repository";

/** Minimal transaction: reads by table, records the writes. */
function fakeTx() {
  return {
    select: () => ({
      from: (table: unknown) => {
        const rows =
          table === schema.trainWeekSchedules
            ? state.existing
              ? [state.existing]
              : []
            : table === schema.trainRuleTemplates
              ? [{ presetKey: state.presetKey }]
              : [];
        return { where: () => ({ limit: async () => rows }) };
      },
    }),
    update: () => ({
      set: (patch: Record<string, unknown>) => {
        state.updates.push(patch);
        return { where: async () => undefined };
      },
    }),
    insert: () => ({
      values: async (value: Record<string, unknown>) => {
        state.inserts.push(value);
        // The row read back after insert.
        state.existing = { id: value.id, templateId: value.templateId };
      },
    }),
  } as never;
}

function weekRoleWrites() {
  return [...state.updates, ...state.inserts]
    .filter((write) => "weekRole" in write)
    .map((write) => write.weekRole);
}

describe("upsertWeekSchedule week role", () => {
  beforeEach(() => {
    state.existing = null;
    state.presetKey = null;
    state.updates = [];
    state.inserts = [];
  });

  it.each([
    ["competition_week", "push"],
    ["vs_push_week", "push"],
    ["vs_push_week_lead_time", "push"],
    ["save_week", "economy"],
    ["economy_week", "economy"],
    ["price_is_right", null],
    ["custom", null],
  ])("stamps a first-time %s week as %s", async (presetKey, expected) => {
    state.presetKey = presetKey;

    await upsertWeekSchedule({
      allianceId: "a1",
      weekStart: "2099-06-15",
      templateId: "tmpl",
      db: fakeTx(),
    });

    expect(weekRoleWrites()).toEqual([expected]);
  });

  it("re-stamps the role when the week's template changes", async () => {
    state.existing = {
      id: "w1",
      templateId: "old",
      weekRole: "economy",
      seasonKey: null,
    };
    state.presetKey = "competition_week";

    await upsertWeekSchedule({
      allianceId: "a1",
      weekStart: "2099-06-15",
      templateId: "new",
      db: fakeTx(),
    });

    expect(weekRoleWrites()).toEqual(["push"]);
  });

  it("clears the role when the week moves to a non-role template", async () => {
    state.existing = {
      id: "w1",
      templateId: "old",
      weekRole: "push",
      seasonKey: null,
    };
    state.presetKey = "r4_train_week";

    await upsertWeekSchedule({
      allianceId: "a1",
      weekStart: "2099-06-15",
      templateId: "new",
      db: fakeTx(),
    });

    expect(weekRoleWrites()).toEqual([null]);
  });

  it("keeps the stored role (even a manual one) while the template is unchanged", async () => {
    state.existing = {
      id: "w1",
      templateId: "same",
      weekRole: "economy",
      seasonKey: null,
    };
    state.presetKey = "competition_week";

    await upsertWeekSchedule({
      allianceId: "a1",
      weekStart: "2099-06-15",
      templateId: "same",
      isPivot: true,
      db: fakeTx(),
    });

    expect(state.updates).toHaveLength(1);
    expect(weekRoleWrites()).toEqual([]);
  });

  it("lets a caller set or clear the role explicitly", async () => {
    state.existing = {
      id: "w1",
      templateId: "same",
      weekRole: "push",
      seasonKey: null,
    };
    state.presetKey = "competition_week";

    await upsertWeekSchedule({
      allianceId: "a1",
      weekStart: "2099-06-15",
      templateId: "same",
      weekRole: "economy",
      db: fakeTx(),
    });
    await upsertWeekSchedule({
      allianceId: "a1",
      weekStart: "2099-06-15",
      templateId: "same",
      weekRole: null,
      db: fakeTx(),
    });

    expect(weekRoleWrites()).toEqual(["economy", null]);
  });
});
