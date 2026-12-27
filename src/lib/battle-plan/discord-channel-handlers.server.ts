import "server-only";

import { resolveDiscordChannelSetterAccess } from "@/lib/discord/channel-setter-auth.server";
import { verifyChannelForSetterCommand } from "@/lib/discord/channel-setter-verify.server";
import { channelSetterAuditPayload } from "@/lib/discord/channel-setter-audit.shared";
import {
  createDiscordTranslator,
  type DiscordBotLocale,
} from "@/lib/discord/i18n";
import {
  getAllianceById,
  getGuildAllianceId,
  setGuildBankingChannel,
  setGuildR4Channel,
  setGuildRegularEventsChannel,
  setGuildSeasonalEventsChannel,
  writeDiscordBotAudit,
} from "@/lib/vr/repository";

type BotReply = { reply: string };

type ChannelSetterInput = {
  guildId: string;
  channelId: string;
  /** Discord interaction app_permissions: bot permissions in channelId. */
  appPermissions?: string | null;
  discordUserId: string;
  locale: DiscordBotLocale;
};

async function guardChannelSetter(
  input: ChannelSetterInput,
): Promise<{ allianceId: string } | { reply: string }> {
  const t = createDiscordTranslator(input.locale);
  const allianceId = await getGuildAllianceId(input.guildId);
  if (!allianceId) return { reply: t("errors.guildNotRegistered") };

  const access = await resolveDiscordChannelSetterAccess({
    allianceId,
    discordUserId: input.discordUserId,
  });
  if (!access.allowed) return { reply: t(access.denialKey) };

  const channelCheck = await verifyChannelForSetterCommand(input);
  if (!channelCheck.ok) {
    return { reply: channelCheck.reply };
  }

  return { allianceId };
}

async function auditChannelSetter(
  command: string,
  input: ChannelSetterInput,
  allianceId: string,
  result: { reply: string },
) {
  await writeDiscordBotAudit({
    allianceId,
    discordUserId: input.discordUserId,
    command,
    payload: channelSetterAuditPayload(input),
    result,
  });
}

export async function handleDiscordSetSeasonalEventsChannel(input: {
  guildId: string;
  channelId: string;
  /** Discord interaction app_permissions: bot permissions in channelId. */
  appPermissions?: string | null;
  discordUserId: string;
  locale: DiscordBotLocale;
}): Promise<BotReply> {
  const t = createDiscordTranslator(input.locale);
  const gated = await guardChannelSetter(input);
  if ("reply" in gated) {
    const allianceId = await getGuildAllianceId(input.guildId);
    if (allianceId) {
      await auditChannelSetter("set_seasonal_events_channel", input, allianceId, {
        reply: gated.reply,
      });
    }
    return gated;
  }

  await setGuildSeasonalEventsChannel(input.guildId, input.channelId);
  const alliance = await getAllianceById(gated.allianceId);
  const reply = t("channelSetter.seasonalEventsSuccess", {
    tag: alliance?.tag ?? "?",
    channel: `<#${input.channelId}>`,
  });
  await auditChannelSetter("set_seasonal_events_channel", input, gated.allianceId, {
    reply,
  });
  return { reply };
}

export async function handleDiscordSetRegularEventsChannel(input: {
  guildId: string;
  channelId: string;
  /** Discord interaction app_permissions: bot permissions in channelId. */
  appPermissions?: string | null;
  discordUserId: string;
  locale: DiscordBotLocale;
}): Promise<BotReply> {
  const t = createDiscordTranslator(input.locale);
  const gated = await guardChannelSetter(input);
  if ("reply" in gated) {
    const allianceId = await getGuildAllianceId(input.guildId);
    if (allianceId) {
      await auditChannelSetter("set_regular_events_channel", input, allianceId, {
        reply: gated.reply,
      });
    }
    return gated;
  }

  await setGuildRegularEventsChannel(input.guildId, input.channelId);
  const alliance = await getAllianceById(gated.allianceId);
  const reply = t("channelSetter.regularEventsSuccess", {
    tag: alliance?.tag ?? "?",
    channel: `<#${input.channelId}>`,
  });
  await auditChannelSetter("set_regular_events_channel", input, gated.allianceId, {
    reply,
  });
  return { reply };
}

export async function handleDiscordSetR4Channel(input: {
  guildId: string;
  channelId: string;
  /** Discord interaction app_permissions: bot permissions in channelId. */
  appPermissions?: string | null;
  discordUserId: string;
  locale: DiscordBotLocale;
}): Promise<BotReply> {
  const t = createDiscordTranslator(input.locale);
  const gated = await guardChannelSetter(input);
  if ("reply" in gated) {
    const allianceId = await getGuildAllianceId(input.guildId);
    if (allianceId) {
      await auditChannelSetter("set_r4_channel", input, allianceId, {
        reply: gated.reply,
      });
    }
    return gated;
  }

  await setGuildR4Channel(input.guildId, input.channelId);
  const alliance = await getAllianceById(gated.allianceId);
  const reply = t("channelSetter.r4Success", {
    tag: alliance?.tag ?? "?",
    channel: `<#${input.channelId}>`,
  });
  await auditChannelSetter("set_r4_channel", input, gated.allianceId, {
    reply,
  });
  return { reply };
}

export async function handleDiscordSetBankingChannel(input: {
  guildId: string;
  channelId: string;
  /** Discord interaction app_permissions: bot permissions in channelId. */
  appPermissions?: string | null;
  discordUserId: string;
  locale: DiscordBotLocale;
}): Promise<BotReply> {
  const t = createDiscordTranslator(input.locale);
  const gated = await guardChannelSetter(input);
  if ("reply" in gated) {
    const allianceId = await getGuildAllianceId(input.guildId);
    if (allianceId) {
      await auditChannelSetter("set_banking_channel", input, allianceId, {
        reply: gated.reply,
      });
    }
    return gated;
  }

  await setGuildBankingChannel(input.guildId, input.channelId);
  const alliance = await getAllianceById(gated.allianceId);
  const reply = t("channelSetter.bankingSuccess", {
    tag: alliance?.tag ?? "?",
    channel: `<#${input.channelId}>`,
  });
  await auditChannelSetter("set_banking_channel", input, gated.allianceId, {
    reply,
  });
  return { reply };
}
