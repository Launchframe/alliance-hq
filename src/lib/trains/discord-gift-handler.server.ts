import "server-only";

import { and, asc, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { createDiscordTranslator, type DiscordBotLocale } from "@/lib/discord/i18n";
import { giftConductorTurn, isConductorGiftError } from "@/lib/trains/conductor-gift.server";
import { callerCanManageTrains } from "@/lib/trains/discord-bot-auth.server";
import { announceTrainGiftedToAlliance } from "@/lib/trains/discord-bot.server";
import { addCalendarDays, getServerCalendarDate } from "@/lib/trains/game-time";
import { resolveDiscordHqUserId } from "@/lib/trains/train-ownership.server";
import { findFuzzyMemberCandidates } from "@/lib/video/member-matcher";
import { listDiscordLinksForStatusQuery } from "@/lib/vr/bot-member-links.server";
import { findExactMemberByName } from "@/lib/vr/link-helpers";
import { loadAllianceMembersForBot } from "@/lib/vr/member-roster";
import { getAllianceById, writeDiscordBotAudit } from "@/lib/vr/repository";

export const GIFT_LOOKAHEAD_DAYS = 6;

export type GiftBotReply = {
  reply: string;
  pickCandidates?: { recordId: string; candidates: Array<{ memberId: string; name: string }> };
  pendingConfirm?: { recordId: string; recipientMemberId: string; recipientName: string; giverName: string; date: string };
};

async function loadAuthorizedRecord(allianceId: string, discordUserId: string, recordId: string) {
  const [record] = await getDb()
    .select()
    .from(schema.trainConductorRecords)
    .where(and(eq(schema.trainConductorRecords.id, recordId), eq(schema.trainConductorRecords.allianceId, allianceId)))
    .limit(1);
  if (!record?.conductorMemberId || !record.conductorMemberName) return { status: "expired" as const };
  const [links, isOfficer] = await Promise.all([
    listDiscordLinksForStatusQuery(allianceId, discordUserId),
    callerCanManageTrains({ allianceId, discordUserId }),
  ]);
  if (!isOfficer && !links.some((l) => l.ashedMemberId === record.conductorMemberId)) {
    return { status: "forbidden" as const };
  }
  return { status: "ok" as const, record };
}

export async function handleDiscordGiftMyTrain(input: {
  allianceId: string;
  guildId: string;
  discordUserId: string;
  locale: DiscordBotLocale;
  recipient: string;
  member?: string;
}): Promise<GiftBotReply> {
  const t = createDiscordTranslator(input.locale);
  const [alliance, members] = await Promise.all([
    getAllianceById(input.allianceId),
    loadAllianceMembersForBot(input.allianceId),
  ]);
  if (members.length === 0) return { reply: t("train.rosterUnavailable") };

  let giverMemberIds: string[];
  if (input.member?.trim()) {
    if (!(await callerCanManageTrains({ allianceId: input.allianceId, discordUserId: input.discordUserId }))) {
      return { reply: t("errors.notOfficer") };
    }
    const exact = findExactMemberByName(members, input.member);
    if (exact) {
      giverMemberIds = [exact.id];
    } else {
      const fuzzy = findFuzzyMemberCandidates(input.member, members, { allianceTag: alliance?.tag, limit: 2 });
      if (fuzzy.length !== 1) return { reply: t("train.giftGiverNotFound", { query: input.member.trim() }) };
      giverMemberIds = [fuzzy[0]!.memberId];
    }
  } else {
    const links = await listDiscordLinksForStatusQuery(input.allianceId, input.discordUserId);
    if (links.length === 0) return { reply: t("train.giftNotLinked") };
    giverMemberIds = links.map((l) => l.ashedMemberId);
  }

  const today = getServerCalendarDate();
  const maxDate = addCalendarDays(today, GIFT_LOOKAHEAD_DAYS);
  const [record] = await getDb()
    .select()
    .from(schema.trainConductorRecords)
    .where(and(
      eq(schema.trainConductorRecords.allianceId, input.allianceId),
      inArray(schema.trainConductorRecords.conductorMemberId, giverMemberIds),
      gte(schema.trainConductorRecords.date, today),
      lte(schema.trainConductorRecords.date, maxDate),
      isNull(schema.trainConductorRecords.lockedAt),
    ))
    .orderBy(asc(schema.trainConductorRecords.date), asc(schema.trainConductorRecords.track))
    .limit(1);

  if (!record?.conductorMemberId || !record.conductorMemberName) {
    return { reply: t("train.giftNoUpcomingTrain") };
  }
  if (record.giftedToMemberId) {
    return { reply: t("train.giftAlreadyGifted", { date: record.date, recipient: record.giftedToMemberName ?? "?" }) };
  }

  const confirm = (recipientMemberId: string, recipientName: string): GiftBotReply => ({
    reply: t("train.giftConfirmPrompt", { giver: record.conductorMemberName!, recipient: recipientName, date: record.date }),
    pendingConfirm: { recordId: record.id, recipientMemberId, recipientName, giverName: record.conductorMemberName!, date: record.date },
  });

  const exactRecipient = findExactMemberByName(members, input.recipient);
  if (exactRecipient) {
    if (exactRecipient.id === record.conductorMemberId) return { reply: t("train.giftSameMember") };
    return confirm(exactRecipient.id, exactRecipient.current_name);
  }

  const candidates = findFuzzyMemberCandidates(input.recipient, members, { allianceTag: alliance?.tag, limit: 5 })
    .filter((c) => c.memberId !== record.conductorMemberId);
  if (candidates.length === 0) return { reply: t("train.rosterMiss", { tag: alliance?.tag ?? "?" }) };
  if (candidates.length === 1) return confirm(candidates[0]!.memberId, candidates[0]!.name);

  return {
    reply: t("train.fuzzyPrompt", { query: input.recipient.trim() }),
    pickCandidates: { recordId: record.id, candidates: candidates.map((c) => ({ memberId: c.memberId, name: c.name })) },
  };
}

export async function handleDiscordGiftPick(input: {
  allianceId: string;
  discordUserId: string;
  locale: DiscordBotLocale;
  recordId: string;
  recipientMemberId: string;
}): Promise<GiftBotReply> {
  const t = createDiscordTranslator(input.locale);
  const auth = await loadAuthorizedRecord(input.allianceId, input.discordUserId, input.recordId);
  if (auth.status === "expired") return { reply: t("train.giftExpired") };
  if (auth.status === "forbidden") return { reply: t("train.giftNotAuthorized") };
  const recipient = (await loadAllianceMembersForBot(input.allianceId)).find((m) => m.id === input.recipientMemberId);
  if (!recipient) return { reply: t("train.giftExpired") };
  return {
    reply: t("train.giftConfirmPrompt", { giver: auth.record.conductorMemberName!, recipient: recipient.current_name, date: auth.record.date }),
    pendingConfirm: { recordId: auth.record.id, recipientMemberId: recipient.id, recipientName: recipient.current_name, giverName: auth.record.conductorMemberName!, date: auth.record.date },
  };
}

export async function handleDiscordGiftConfirm(input: {
  allianceId: string;
  guildId: string | null;
  discordUserId: string;
  locale: DiscordBotLocale;
  recordId: string;
  recipientMemberId: string;
}): Promise<GiftBotReply> {
  const t = createDiscordTranslator(input.locale);
  const auth = await loadAuthorizedRecord(input.allianceId, input.discordUserId, input.recordId);
  if (auth.status === "expired") return { reply: t("train.giftExpired") };
  if (auth.status === "forbidden") return { reply: t("train.giftNotAuthorized") };

  try {
    const gifted = await giftConductorTurn({
      allianceId: input.allianceId,
      recordId: input.recordId,
      recipientMemberId: input.recipientMemberId,
      actorHqUserId: await resolveDiscordHqUserId(input.discordUserId),
      via: "discord",
    });
    const announce = await announceTrainGiftedToAlliance({
      allianceId: input.allianceId,
      date: gifted.date,
      giverName: gifted.conductorMemberName!,
      recipientName: gifted.giftedToMemberName!,
      guildId: input.guildId,
    });
    const reply = t("train.giftSaved", { giver: gifted.conductorMemberName!, recipient: gifted.giftedToMemberName!, date: gifted.date });
    await writeDiscordBotAudit({
      allianceId: input.allianceId,
      discordUserId: input.discordUserId,
      command: "gift_my_train",
      payload: { recordId: gifted.id, date: gifted.date, recipientMemberId: gifted.giftedToMemberId, announce },
      result: { reply },
    });
    return { reply };
  } catch (error) {
    if (isConductorGiftError(error)) {
      if (error.code === "already_gifted") return { reply: t("train.giftAlreadyGifted", { date: auth.record.date, recipient: auth.record.giftedToMemberName ?? "?" }) };
      if (error.code === "already_locked") return { reply: t("train.giftAlreadyLocked", { date: auth.record.date }) };
      if (error.code === "same_member") return { reply: t("train.giftSameMember") };
    }
    return { reply: error instanceof Error ? error.message : t("errors.serverError") };
  }
}
