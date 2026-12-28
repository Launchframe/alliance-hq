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
  setGuildVsAnnouncementsChannel,
  writeDiscordBotAudit,
} from "@/lib/vr/repository";

type BotReply = { reply: string };

export async function handleDiscordSetVsAnnouncementsChannel(input: {
  guildId: string;
  channelId: string;
  /** Discord interaction app_permissions: bot permissions in channelId. */
  appPermissions?: string | null;
  discordUserId: string;
  locale: DiscordBotLocale;
}): Promise<BotReply> {
  const t = createDiscordTranslator(input.locale);
  const allianceId = await getGuildAllianceId(input.guildId);
  if (!allianceId) return { reply: t("errors.guildNotRegistered") };

  const access = await resolveDiscordChannelSetterAccess({
    allianceId,
    discordUserId: input.discordUserId,
  });
  if (!access.allowed) {
    const reply = t(access.denialKey);
    await writeDiscordBotAudit({
      allianceId,
      discordUserId: input.discordUserId,
      command: "set_vs_announcements_channel",
      payload: channelSetterAuditPayload(input),
      result: { reply },
    });
    return { reply };
  }

  const channelCheck = await verifyChannelForSetterCommand(input);
  if (!channelCheck.ok) {
    const reply = channelCheck.reply;
    await writeDiscordBotAudit({
      allianceId,
      discordUserId: input.discordUserId,
      command: "set_vs_announcements_channel",
      payload: channelSetterAuditPayload(input),
      result: { reply, verified: false },
    });
    return { reply };
  }

  await setGuildVsAnnouncementsChannel(input.guildId, input.channelId);
  const alliance = await getAllianceById(allianceId);
  const reply = t("channelSetter.vsAnnouncementsSuccess", {
    tag: alliance?.tag ?? "?",
    channel: `<#${input.channelId}>`,
  });
  await writeDiscordBotAudit({
    allianceId,
    discordUserId: input.discordUserId,
    command: "set_vs_announcements_channel",
    payload: channelSetterAuditPayload(input),
    result: { reply },
  });
  return { reply };
}
