import "server-only";
import { lockConductorWithBoarding as lockConductorRecord } from "./boarding.server";

import { writeTrainsOfficerAudit } from "@/lib/bff/officer-action-audit.server";
import type { DiscordBotLocale } from "@/lib/discord/i18n";
import { buildDiscordBotAppUrl } from "@/lib/discord/app-url.shared";
import {
  isDiscordBotTokenConfigured,
  postDiscordChannelMessage,
  postDiscordChannelMessageResult,
  type PostDiscordChannelMessageFailureReason,
} from "@/lib/discord/post-message.server";
import { getEffectiveSeasonForAlliance } from "@/lib/game-season/sync";
import {
  getConductorRecord,
  claimConductorDepartingSoonAnnounced,
  clearConductorDepartingSoonAnnounced,
} from "@/lib/trains/repository";
import { getServerCalendarDate, refreshExhaustedPoolsForDay } from "@/lib/trains/service";
import {
  formatTrainDepartingSoonMessage,
  formatTrainReadyMessage,
  groupTrainChannelsByAlliance,
  shouldAnnounceTrainLockForDate,
  TRAIN_DEPARTING_SOON_ELAPSED_HOURS,
  TRAIN_PLATFORM_WINDOW_HOURS,
  type TrainDiscordAnnounceReason,
  type TrainDiscordAnnounceResult,
} from "@/lib/trains/discord-bot.shared";
import type { TrainTrack } from "@/lib/trains/track.shared";
import { DEFAULT_TRAIN_TRACK } from "@/lib/trains/track.shared";
import { resolveTrainNextDeparture } from "@/lib/trains/trains-server-time.shared";
import {
  getAllianceTrainDiscordAnnouncementsEnabled,
  listGuildTrainChannelsForAlliance,
  listRegisteredGuildsWithTrainChannel,
} from "@/lib/vr/repository";

function trainsUrlForLocale(locale: DiscordBotLocale = "en-US"): string | null {
  if (!process.env.NEXT_PUBLIC_APP_URL?.trim()) {
    return null;
  }
  return buildDiscordBotAppUrl(locale, "/trains");
}

export async function shouldAnnounceTrainForAlliance(
  allianceId: string,
): Promise<boolean> {
  if (!(await getAllianceTrainDiscordAnnouncementsEnabled(allianceId))) {
    return false;
  }
  const channels = await listGuildTrainChannelsForAlliance(allianceId);
  return channels.length > 0;
}

function postFailureToAnnounceReason(
  reason: PostDiscordChannelMessageFailureReason,
): TrainDiscordAnnounceReason {
  return reason;
}

export async function announceTrainReadyToAlliance(input: {
  allianceId: string;
  date: string;
  conductorName: string;
  vipName?: string | null;
  guildId?: string | null;
  locale?: DiscordBotLocale;
  track?: TrainTrack;
}): Promise<TrainDiscordAnnounceResult> {
  if (!(await getAllianceTrainDiscordAnnouncementsEnabled(input.allianceId))) {
    return { posted: 0, skipped: 0, reason: "disabled" };
  }
  if (!isDiscordBotTokenConfigured()) {
    return { posted: 0, skipped: 0, reason: "missing_bot_token" };
  }

  const track = input.track ?? DEFAULT_TRAIN_TRACK;
  const message = formatTrainReadyMessage({
    conductorName: input.conductorName,
    vipName: input.vipName,
    date: input.date,
    track,
    trainsUrl: trainsUrlForLocale(input.locale),
  });

  const targets = input.guildId
    ? (await listGuildTrainChannelsForAlliance(input.allianceId)).filter(
        (row) => row.guildId === input.guildId,
      )
    : await listGuildTrainChannelsForAlliance(input.allianceId);

  if (targets.length === 0) {
    return { posted: 0, skipped: 0, reason: "missing_channel" };
  }

  let posted = 0;
  let skipped = 0;
  let failureReason: TrainDiscordAnnounceReason | undefined;
  for (const target of targets) {
    const result = await postDiscordChannelMessageResult(target.channelId, message, {
      source: "train.ready",
    });
    if (result.ok) {
      posted += 1;
    } else {
      skipped += 1;
      failureReason ??= postFailureToAnnounceReason(result.reason);
    }
  }
  return {
    posted,
    skipped,
    reason: posted === 0 ? failureReason : undefined,
  };
}

export async function lockTrainForAlliance(input: {
  allianceId: string;
  date: string;
  lockedByHqUserId?: string | null;
}): Promise<(typeof import("@/lib/db/schema").trainConductorRecords.$inferSelect)> {
  const seasonKey = (await getEffectiveSeasonForAlliance(input.allianceId))
    .seasonKey;
  const record = await getConductorRecord(
    input.allianceId,
    input.date,
    seasonKey,
  );
  if (!record) {
    throw new Error("Roll or select a conductor first.");
  }
  if (!record.conductorMemberId || !record.conductorMemberName) {
    throw new Error("Select a conductor before locking.");
  }

  const locked = await lockConductorRecord(
    record.id,
    input.allianceId,
    input.lockedByHqUserId,
  );
  await refreshExhaustedPoolsForDay({
    allianceId: input.allianceId,
    date: input.date,
    seasonKey,
  });
  await writeTrainsOfficerAudit({
    sessionId: null,
    allianceId: input.allianceId,
    hqUserId: input.lockedByHqUserId,
    action: "trains.conductor_lock",
    severity: "routine",
    resourceType: "train_conductor_record",
    resourceId: locked.id,
    resourceName: locked.conductorMemberName,
    metadata: {
      date: input.date,
      conductorMemberId: locked.conductorMemberId,
      source: "discord",
    },
  });
  return locked;
}

export async function maybeAnnounceTrainReady(input: {
  allianceId: string;
  date: string;
  guildId?: string | null;
  conductorName?: string | null;
  vipName?: string | null;
  locale?: DiscordBotLocale;
  track?: TrainTrack;
}): Promise<TrainDiscordAnnounceResult> {
  if (
    !shouldAnnounceTrainLockForDate(input.date, getServerCalendarDate())
  ) {
    return { posted: 0, skipped: 0, reason: "date_not_today" };
  }

  let conductorName = input.conductorName?.trim();
  let vipName = input.vipName;
  const track = input.track ?? DEFAULT_TRAIN_TRACK;
  if (!conductorName) {
    const seasonKey = (await getEffectiveSeasonForAlliance(input.allianceId))
      .seasonKey;
    const record = await getConductorRecord(
      input.allianceId,
      input.date,
      seasonKey,
      undefined,
      track,
    );
    if (!record?.lockedAt || !record.conductorMemberName) {
      return { posted: 0, skipped: 0, reason: "not_locked" };
    }
    conductorName = record.conductorMemberName;
    vipName = record.vipMemberName;
  }

  return announceTrainReadyToAlliance({
    allianceId: input.allianceId,
    date: input.date,
    conductorName,
    vipName,
    guildId: input.guildId,
    locale: input.locale,
    track,
  });
}

export async function lockTrainAndAnnounce(input: {
  allianceId: string;
  date: string;
  guildId?: string | null;
  locale?: DiscordBotLocale;
  lockedByHqUserId?: string | null;
}): Promise<{
  record: (typeof import("@/lib/db/schema").trainConductorRecords.$inferSelect);
  announce: TrainDiscordAnnounceResult;
}> {
  const locked = await lockTrainForAlliance({
    allianceId: input.allianceId,
    date: input.date,
    lockedByHqUserId: input.lockedByHqUserId,
  });
  const announce = await maybeAnnounceTrainReady({
    allianceId: input.allianceId,
    date: input.date,
    guildId: input.guildId,
    conductorName: locked.conductorMemberName,
    vipName: locked.vipMemberName,
    locale: input.locale,
  });
  return { record: locked, announce };
}

export async function draftConductorForAlliance(input: {
  allianceId: string;
  date: string;
  memberId: string;
  memberName: string;
  allowEligibilityOverride?: boolean;
  hqUserId?: string | null;
}): Promise<(typeof import("@/lib/db/schema").trainConductorRecords.$inferSelect)> {
  // Same depleting-pool consume / gates as HQ web manual pick.
  // Dynamic import avoids a cycle: service ↔ discord-bot.server.
  const { applyManualConductorDraft } = await import(
    "@/lib/trains/manual-conductor-draft.server"
  );
  return applyManualConductorDraft(input);
}

export async function processDepartingSoonReminders(): Promise<{
  posted: number;
  skipped: number;
}> {
  const today = getServerCalendarDate();
  const targets = await listRegisteredGuildsWithTrainChannel();
  const channelsByAlliance = groupTrainChannelsByAlliance(targets);
  let posted = 0;
  let skipped = 0;

  const tracks: TrainTrack[] = [1, 2];

  for (const [allianceId, channels] of channelsByAlliance) {
    if (!(await getAllianceTrainDiscordAnnouncementsEnabled(allianceId))) {
      skipped += channels.length * tracks.length;
      continue;
    }

    const seasonKey = (await getEffectiveSeasonForAlliance(allianceId)).seasonKey;

    for (const track of tracks) {
      const record = await getConductorRecord(
        allianceId,
        today,
        seasonKey,
        undefined,
        track,
      );
      if (
        !record?.lockedAt ||
        !record.conductorMemberName ||
        record.discordDepartingSoonAt
      ) {
        skipped += channels.length;
        continue;
      }

      const departure = resolveTrainNextDeparture({
        selectedDate: today,
        today,
        lockedAtIso: record.lockedAt.toISOString(),
      });
      if (departure.state !== "on_platform") {
        skipped += channels.length;
        continue;
      }

      const elapsedMs = Date.now() - record.lockedAt.getTime();
      const elapsedHours = elapsedMs / (60 * 60 * 1000);
      if (elapsedHours < TRAIN_DEPARTING_SOON_ELAPSED_HOURS) {
        skipped += channels.length;
        continue;
      }
      if (elapsedHours >= TRAIN_PLATFORM_WINDOW_HOURS) {
        skipped += channels.length;
        continue;
      }

      const message = formatTrainDepartingSoonMessage({
        conductorName: record.conductorMemberName,
        date: today,
        track,
        trainsUrl: trainsUrlForLocale(),
      });

      const claimed = await claimConductorDepartingSoonAnnounced(
        record.id,
        allianceId,
      );
      if (!claimed) {
        skipped += channels.length;
        continue;
      }

      let alliancePosted = 0;
      try {
        for (const channel of channels) {
          const ok = await postDiscordChannelMessage(channel.channelId, message, {
            source: "train.departing_soon",
          });
          if (ok) {
            alliancePosted += 1;
          } else {
            skipped += 1;
          }
        }
      } catch (error) {
        console.error(
          "[train-departing-soon] Discord post failed after claim",
          { allianceId, recordId: record.id, track },
          error,
        );
        skipped += Math.max(0, channels.length - alliancePosted);
      }

      if (alliancePosted > 0) {
        posted += alliancePosted;
      } else {
        await clearConductorDepartingSoonAnnounced(record.id, allianceId);
      }
    }
  }

  return { posted, skipped };
}
