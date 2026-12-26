import "server-only";

import { verifyDiscordGuildChannelAccessStrict } from "@/lib/discord/channel-verify.server";
import {
  createDiscordTranslator,
  type DiscordBotLocale,
} from "@/lib/discord/i18n";
import type { VerifyDiscordGuildChannelFailureReason } from "@/lib/discord/channel-verify.server";

/** User-facing reply when a /set-*-channel command cannot verify bot access. */
export function channelSetterVerifyFailureReply(
  locale: DiscordBotLocale,
  channelId: string,
  reason: VerifyDiscordGuildChannelFailureReason,
): string {
  const t = createDiscordTranslator(locale);
  if (reason === "missing_bot_token") {
    return t("channelSetter.missingBotToken");
  }
  return t("channelSetter.channelVerifyFailed", {
    channel: `<#${channelId}>`,
  });
}

export async function verifyChannelForSetterCommand(input: {
  guildId: string;
  channelId: string;
  locale: DiscordBotLocale;
}): Promise<{ ok: true } | { ok: false; reply: string }> {
  const verified = await verifyDiscordGuildChannelAccessStrict(
    input.guildId,
    input.channelId,
  );
  if (verified.ok) {
    return { ok: true };
  }
  return {
    ok: false,
    reply: channelSetterVerifyFailureReply(
      input.locale,
      input.channelId,
      verified.reason,
    ),
  };
}