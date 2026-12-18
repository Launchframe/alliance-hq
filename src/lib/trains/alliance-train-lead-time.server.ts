import "server-only";

import { eq } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import {
  clampTrainConductorLeadTimeDays,
} from "@/lib/trains/vs-week-days.shared";

export type TrainSeasonPhaseSetting = "season" | "off_season";

export type AllianceTrainLeadTimeSettings = {
  trainConductorLeadTimeDays: number;
  trainConductorConfirmationEnabled: boolean;
  trainSeasonPhase: TrainSeasonPhaseSetting;
  trainTrack1SaveCompetitionAlternation: boolean;
  canManage: boolean;
};

export function normalizeTrainSeasonPhase(
  value: unknown,
): TrainSeasonPhaseSetting {
  return value === "off_season" ? "off_season" : "season";
}

export async function loadAllianceTrainLeadTimeDays(
  allianceId: string,
  db: ReturnType<typeof getDb> | import("@/lib/time-off/availability.server").AvailabilityTransaction = getDb(),
): Promise<number> {
  const [row] = await db
    .select({
      trainConductorLeadTimeDays: schema.alliances.trainConductorLeadTimeDays,
    })
    .from(schema.alliances)
    .where(eq(schema.alliances.id, allianceId))
    .limit(1);
  return clampTrainConductorLeadTimeDays(
    row?.trainConductorLeadTimeDays ?? 0,
  );
}

export async function loadAllianceTrainLeadTimeSettings(
  allianceId: string,
  canManage: boolean,
): Promise<AllianceTrainLeadTimeSettings> {
  const db = getDb();
  const [row] = await db
    .select({
      trainConductorLeadTimeDays: schema.alliances.trainConductorLeadTimeDays,
      trainConductorConfirmationEnabled:
        schema.alliances.trainConductorConfirmationEnabled,
      trainSeasonPhase: schema.alliances.trainSeasonPhase,
      trainTrack1SaveCompetitionAlternation:
        schema.alliances.trainTrack1SaveCompetitionAlternation,
    })
    .from(schema.alliances)
    .where(eq(schema.alliances.id, allianceId))
    .limit(1);

  return {
    trainConductorLeadTimeDays: clampTrainConductorLeadTimeDays(
      row?.trainConductorLeadTimeDays ?? 0,
    ),
    trainConductorConfirmationEnabled:
      (row?.trainConductorConfirmationEnabled ?? 0) === 1,
    trainSeasonPhase: normalizeTrainSeasonPhase(row?.trainSeasonPhase),
    trainTrack1SaveCompetitionAlternation:
      (row?.trainTrack1SaveCompetitionAlternation ?? 0) === 1,
    canManage,
  };
}

export async function saveAllianceTrainLeadTimeSettings(
  allianceId: string,
  input: {
    trainConductorLeadTimeDays: number;
    trainConductorConfirmationEnabled: boolean;
    trainSeasonPhase: TrainSeasonPhaseSetting;
    trainTrack1SaveCompetitionAlternation: boolean;
  },
): Promise<Omit<AllianceTrainLeadTimeSettings, "canManage">> {
  const days = clampTrainConductorLeadTimeDays(input.trainConductorLeadTimeDays);
  const confirmationEnabled = input.trainConductorConfirmationEnabled ? 1 : 0;
  const seasonPhase = normalizeTrainSeasonPhase(input.trainSeasonPhase);
  const alternation = input.trainTrack1SaveCompetitionAlternation ? 1 : 0;

  const db = getDb();
  await db
    .update(schema.alliances)
    .set({
      trainConductorLeadTimeDays: days,
      trainConductorConfirmationEnabled: confirmationEnabled,
      trainSeasonPhase: seasonPhase,
      trainTrack1SaveCompetitionAlternation: alternation,
      updatedAt: new Date(),
    })
    .where(eq(schema.alliances.id, allianceId));

  return {
    trainConductorLeadTimeDays: days,
    trainConductorConfirmationEnabled: confirmationEnabled === 1,
    trainSeasonPhase: seasonPhase,
    trainTrack1SaveCompetitionAlternation: alternation === 1,
  };
}
