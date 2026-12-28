import "server-only";
import { boardingDiscordPrompt } from "./boarding.discord.server";

import { CoverageConflictError } from "@/lib/time-off/coverage.server";
import type { CoverageConflict } from "@/lib/time-off/coverage.shared";
import {
  discordEligibilityOverrideMessageKey,
  isManualPickEligibilityError,
  type ManualPickEligibilityReason,
} from "@/lib/trains/depleting-manual-pick.shared";

import { resolveDiscordChannelSetterAccess } from "@/lib/discord/channel-setter-auth.server";
import { verifyChannelForSetterCommand } from "@/lib/discord/channel-setter-verify.server";
import { channelSetterAuditPayload } from "@/lib/discord/channel-setter-audit.shared";
import type { DiscordBotLocale } from "@/lib/discord/i18n";
import { createDiscordTranslator } from "@/lib/discord/i18n";
import { callerCanManageTrains } from "@/lib/trains/discord-bot-auth.server";
import {
  draftConductorForAlliance,
  lockTrainAndAnnounce,
} from "@/lib/trains/discord-bot.server";
import type { TrainDiscordAnnounceResult } from "@/lib/trains/discord-bot.shared";
import { getConductorRecord } from "@/lib/trains/repository";
import { getServerCalendarDate } from "@/lib/trains/service";
import { getEffectiveSeasonForAlliance } from "@/lib/game-season/sync";
import { resolveDiscordHqUserId } from "@/lib/trains/train-ownership.server";
import { findExactMemberByName } from "@/lib/vr/link-helpers";
import { loadAllianceMembersForBot } from "@/lib/vr/member-roster";
import {
  getAllianceById,
  getGuildAllianceId,
  setGuildTrainChannel,
  writeDiscordBotAudit,
} from "@/lib/vr/repository";
import { findFuzzyMemberCandidates } from "@/lib/video/member-matcher";

export type TrainBotReply = {
  reply: string;
  boardingPrompt?: Awaited<ReturnType<typeof boardingDiscordPrompt>>;
  coverage?: { conflicts: CoverageConflict[]; action: "pick" | "lock"; date: string; memberId?: string; memberName?: string };
  pickCandidates?: Array<{ memberId: string; name: string; date: string }>;
  pendingPick?: { memberId: string; memberName: string; date: string };
  pendingEligibilityOverride?: {
    memberId: string;
    memberName: string;
    date: string;
    reason: ManualPickEligibilityReason;
  };
};

function parseTrainDate(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (trimmed && /^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  return getServerCalendarDate();
}

function localizedTrainStatusReply(
  t: ReturnType<typeof createDiscordTranslator>,
  record: {
    conductorMemberName: string | null;
    vipMemberName: string | null;
    lockedAt: Date | null;
  },
  date: string,
): string {
  if (!record.conductorMemberName?.trim()) {
    return t("train.statusNoSelection", { date });
  }
  const vip = record.vipMemberName?.trim()
    ? t("train.statusVipLine", { name: record.vipMemberName.trim() })
    : "";
  const status = record.lockedAt ? t("train.statusLocked") : t("train.statusDraft");
  return (
    t("train.statusHeader", {
      date,
      name: record.conductorMemberName.trim(),
    }) +
    vip +
    status
  );
}

export async function handleDiscordSetTrainChannel(input: {
  guildId: string;
  channelId: string;
  /** Discord interaction app_permissions: bot permissions in channelId. */
  appPermissions?: string | null;
  discordUserId: string;
  locale: DiscordBotLocale;
}): Promise<TrainBotReply> {
  const t = createDiscordTranslator(input.locale);
  const allianceId = await getGuildAllianceId(input.guildId);
  if (!allianceId) {
    const reply = t("errors.guildNotRegistered");
    return { reply };
  }

  const access = await resolveDiscordChannelSetterAccess({
    allianceId,
    discordUserId: input.discordUserId,
  });
  if (!access.allowed) {
    const reply = t(access.denialKey);
    await writeDiscordBotAudit({
      allianceId,
      discordUserId: input.discordUserId,
      command: "set_train_channel",
      payload: channelSetterAuditPayload(input),
      result: { reply, minRank: access.minRank },
    });
    return { reply };
  }

  const channelCheck = await verifyChannelForSetterCommand(input);
  if (!channelCheck.ok) {
    const reply = channelCheck.reply;
    await writeDiscordBotAudit({
      allianceId,
      discordUserId: input.discordUserId,
      command: "set_train_channel",
      payload: channelSetterAuditPayload(input),
      result: { reply, verified: false },
    });
    return { reply };
  }

  await setGuildTrainChannel(input.guildId, input.channelId);
  const alliance = await getAllianceById(allianceId);
  const reply = t("train.setTrainChannel.success", {
    tag: alliance?.tag ?? "?",
    channel: `<#${input.channelId}>`,
  });
  await writeDiscordBotAudit({
    allianceId,
    discordUserId: input.discordUserId,
    command: "set_train_channel",
    payload: channelSetterAuditPayload(input),
    result: { reply },
  });
  return { reply };
}

function trainIsReadyReply(
  t: ReturnType<typeof createDiscordTranslator>,
  announce: TrainDiscordAnnounceResult,
  name: string,
  date: string,
): string {
  if (announce.posted > 0) {
    return t("train.readyAnnounced", { name, date });
  }
  switch (announce.reason) {
    case "missing_bot_token":
      return t("train.readyLockedMissingBotToken", { name, date });
    case "http_error":
    case "network_error":
      return t("train.readyLockedDiscordHttpError", { name, date });
    case "disabled":
      return t("train.readyLockedAnnouncementsDisabled", { name, date });
    case "missing_channel":
      return t("train.readyLockedNoChannel", { name, date });
    case "date_not_today":
      return t("train.readyLockedDateNotToday", { name, date });
    default:
      return t("train.readyLocked", { name, date });
  }
}

export async function handleDiscordWhoIsConductor(input: {
  allianceId: string;
  discordUserId: string;
  locale: DiscordBotLocale;
  date?: string;
}): Promise<TrainBotReply> {
  const t = createDiscordTranslator(input.locale);
  const date = parseTrainDate(input.date);
  const seasonKey = (await getEffectiveSeasonForAlliance(input.allianceId))
    .seasonKey;
  const record = await getConductorRecord(
    input.allianceId,
    date,
    seasonKey,
  );

  const reply = record
    ? localizedTrainStatusReply(t, record, date)
    : t("train.noConductor", { date });

  await writeDiscordBotAudit({
    allianceId: input.allianceId,
    discordUserId: input.discordUserId,
    command: "who_is_conductor",
    payload: { date },
    result: { reply },
  });
  return { reply };
}

export async function handleDiscordSetConductor(input: {
  allianceId: string;
  guildId: string;
  discordUserId: string;
  locale: DiscordBotLocale;
  name: string;
  date?: string;
}): Promise<TrainBotReply> {
  const t = createDiscordTranslator(input.locale);
  const allowed = await callerCanManageTrains({
    allianceId: input.allianceId,
    discordUserId: input.discordUserId,
  });
  if (!allowed) {
    const reply = t("errors.notOfficer");
    await writeDiscordBotAudit({
      allianceId: input.allianceId,
      discordUserId: input.discordUserId,
      command: "set_conductor",
      payload: input,
      result: { reply },
    });
    return { reply };
  }

  const date = parseTrainDate(input.date);
  const alliance = await getAllianceById(input.allianceId);
  const members = await loadAllianceMembersForBot(input.allianceId);
  if (members.length === 0) {
    const reply = t("train.rosterUnavailable");
    await writeDiscordBotAudit({
      allianceId: input.allianceId,
      discordUserId: input.discordUserId,
      command: "set_conductor",
      payload: input,
      result: { reply },
    });
    return { reply };
  }

  const exact = findExactMemberByName(members, input.name);
  if (exact) {
    return {
      reply: t("train.confirmPick", {
        name: exact.current_name,
        date,
      }),
      pendingPick: {
        memberId: exact.id,
        memberName: exact.current_name,
        date,
      },
    };
  }

  const candidates = findFuzzyMemberCandidates(input.name, members, {
    allianceTag: alliance?.tag,
    limit: 5,
  });
  if (candidates.length === 0) {
    const reply = t("train.rosterMiss", { tag: alliance?.tag ?? "?" });
    await writeDiscordBotAudit({
      allianceId: input.allianceId,
      discordUserId: input.discordUserId,
      command: "set_conductor",
      payload: input,
      result: { reply },
    });
    return { reply };
  }

  if (candidates.length === 1) {
    const only = candidates[0]!;
    return {
      reply: t("train.confirmPick", { name: only.name, date }),
      pendingPick: {
        memberId: only.memberId,
        memberName: only.name,
        date,
      },
    };
  }

  return {
    reply: t("train.fuzzyPrompt", { query: input.name.trim() }),
    pickCandidates: candidates.map((c) => ({
      memberId: c.memberId,
      name: c.name,
      date,
    })),
  };
}

export async function handleDiscordTrainConductorPick(input: {
  allianceId: string;
  discordUserId: string;
  locale: DiscordBotLocale;
  memberId: string;
  date: string;
  allowEligibilityOverride?: boolean;
}): Promise<TrainBotReply> {
  const t = createDiscordTranslator(input.locale);
  const allowed = await callerCanManageTrains({
    allianceId: input.allianceId,
    discordUserId: input.discordUserId,
  });
  if (!allowed) {
    return { reply: t("errors.notOfficer") };
  }

  const members = await loadAllianceMembersForBot(input.allianceId);
  const member = members.find((m) => m.id === input.memberId);
  if (!member) {
    return { reply: t("train.pickExpired") };
  }

  try {
    await draftConductorForAlliance({
      allianceId: input.allianceId,
      date: input.date,
      memberId: member.id,
      memberName: member.current_name,
      allowEligibilityOverride: input.allowEligibilityOverride === true,
      hqUserId: await resolveDiscordHqUserId(input.discordUserId),
    });
    const reply = t("train.draftSaved", {
      name: member.current_name,
      date: input.date,
    });
    await writeDiscordBotAudit({
      allianceId: input.allianceId,
      discordUserId: input.discordUserId,
      command: "set_conductor_confirm",
      payload: input,
      result: { reply },
    });
    return { reply };
  } catch (error) {
    if (
      isManualPickEligibilityError(error) &&
      input.allowEligibilityOverride !== true
    ) {
      return {
        reply: t(discordEligibilityOverrideMessageKey(error.reason), {
          name: member.current_name,
          date: input.date,
        }),
        pendingEligibilityOverride: {
          memberId: member.id,
          memberName: member.current_name,
          date: input.date,
          reason: error.reason,
        },
      };
    }
    if (error instanceof CoverageConflictError) return { reply: t("teamWork.keepHint"), coverage: { conflicts: error.conflicts, action: "pick", date: input.date, memberId: member.id, memberName: member.current_name } };
    const message =
      error instanceof Error ? error.message : t("errors.serverError");
    return { reply: message };
  }
}

export async function handleDiscordTrainIsReady(input: {
  allianceId: string;
  guildId: string;
  discordUserId: string;
  locale: DiscordBotLocale;
  date?: string;
}): Promise<TrainBotReply> {
  const t = createDiscordTranslator(input.locale);
  const allowed = await callerCanManageTrains({
    allianceId: input.allianceId,
    discordUserId: input.discordUserId,
  });
  if (!allowed) {
    const reply = t("errors.notOfficer");
    await writeDiscordBotAudit({
      allianceId: input.allianceId,
      discordUserId: input.discordUserId,
      command: "train_is_ready",
      payload: input,
      result: { reply },
    });
    return { reply };
  }

  const date = parseTrainDate(input.date);
  try {
    const { record, announce } = await lockTrainAndAnnounce({
      allianceId: input.allianceId,
      date,
      guildId: input.guildId,
      locale: input.locale,
      lockedByHqUserId: await resolveDiscordHqUserId(input.discordUserId),
    });
    const reply = trainIsReadyReply(
      t,
      announce,
      record.conductorMemberName ?? "?",
      date,
    );
    await writeDiscordBotAudit({
      allianceId: input.allianceId,
      discordUserId: input.discordUserId,
      command: "train_is_ready",
      payload: { date, announce },
      result: { reply },
    });
    return { reply, boardingPrompt: await boardingDiscordPrompt({ ...input, recordId: record.id }) };
  } catch (error) {
    if (error instanceof CoverageConflictError) return { reply: t("teamWork.keepHint"), coverage: { conflicts: error.conflicts, action: "lock", date } };
    const message =
      error instanceof Error ? error.message : t("errors.serverError");
    await writeDiscordBotAudit({
      allianceId: input.allianceId,
      discordUserId: input.discordUserId,
      command: "train_is_ready",
      payload: input,
      result: { reply: message },
    });
    return { reply: message };
  }
}

export async function handleDiscordTrainConfirmPick(input: {
  allianceId: string;
  discordUserId: string;
  locale: DiscordBotLocale;
  memberId: string;
  memberName: string;
  date: string;
}): Promise<TrainBotReply> {
  return handleDiscordTrainConductorPick({
    allianceId: input.allianceId,
    discordUserId: input.discordUserId,
    locale: input.locale,
    memberId: input.memberId,
    date: input.date,
  });
}
