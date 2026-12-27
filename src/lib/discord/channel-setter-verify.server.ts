import "server-only";

import { verifyDiscordGuildChannelAccessStrict } from "@/lib/discord/channel-verify.server";
import {
  createDiscordTranslator,
  type DiscordBotLocale,
} from "@/lib/discord/i18n";
import type { VerifyDiscordGuildChannelFailureReason } from "@/lib/discord/channel-verify.server";

/** Discord permission bits (https://discord.com/developers/docs/topics/permissions). */
const ADMINISTRATOR = BigInt(1) << BigInt(3);
const VIEW_CHANNEL = BigInt(1) << BigInt(10);
const SEND_MESSAGES = BigInt(1) << BigInt(11);

export type ChannelSetterVerifyFailureReason =
  | VerifyDiscordGuildChannelFailureReason
  | "missing_send_permission"
  | "missing_app_permissions";

export type ChannelSetterBotPermissionsResult =
  | { ok: true }
  | {
      ok: false;
      reason: "missing_send_permission" | "missing_app_permissions";
    };

/**
 * Checks the bot's computed permissions in the channel the /set-*-channel
 * command was run in. Discord sends these as `app_permissions` on the
 * interaction, so no extra Discord API call is needed.
 *
 * When `app_permissions` is absent or malformed the check fails closed: the
 * binding is refused rather than saved on an unverified assumption that the
 * bot can post. Discord includes `app_permissions` on guild interactions, so
 * this should only happen for malformed or non-standard payloads.
 */
export function checkChannelSetterBotPermissions(
  appPermissions: string | null | undefined,
): ChannelSetterBotPermissionsResult {
  const raw = typeof appPermissions === "string" ? appPermissions.trim() : "";
  if (!/^\d+$/.test(raw)) {
    return { ok: false, reason: "missing_app_permissions" };
  }
  const bits = BigInt(raw);
  if ((bits & ADMINISTRATOR) === ADMINISTRATOR) {
    return { ok: true };
  }
  const required = VIEW_CHANNEL | SEND_MESSAGES;
  if ((bits & required) !== required) {
    return { ok: false, reason: "missing_send_permission" };
  }
  return { ok: true };
}

/** User-facing reply when a /set-*-channel command cannot verify bot access. */
export function channelSetterVerifyFailureReply(
  locale: DiscordBotLocale,
  channelId: string,
  reason: ChannelSetterVerifyFailureReason,
): string {
  const t = createDiscordTranslator(locale);
  if (reason === "missing_bot_token") {
    return t("channelSetter.missingBotToken");
  }
  if (reason === "missing_send_permission") {
    return t("channelSetter.missingSendPermission", {
      channel: `<#${channelId}>`,
    });
  }
  if (reason === "missing_app_permissions") {
    return t("channelSetter.permissionsUnavailable", {
      channel: `<#${channelId}>`,
    });
  }
  return t("channelSetter.channelVerifyFailed", {
    channel: `<#${channelId}>`,
  });
}

export async function verifyChannelForSetterCommand(input: {
  guildId: string;
  channelId: string;
  locale: DiscordBotLocale;
  /** `app_permissions` from the interaction payload (bot permissions in channelId). */
  appPermissions?: string | null;
}): Promise<
  | { ok: true }
  | { ok: false; reply: string; reason?: ChannelSetterVerifyFailureReason }
> {
  const verified = await verifyDiscordGuildChannelAccessStrict(
    input.guildId,
    input.channelId,
  );
  if (!verified.ok) {
    return {
      ok: false,
      reason: verified.reason,
      reply: channelSetterVerifyFailureReply(
        input.locale,
        input.channelId,
        verified.reason,
      ),
    };
  }

  // GET /channels only proves the bot can view the channel. Require that it
  // can also post plain messages there before saving the binding.
  const permissions = checkChannelSetterBotPermissions(input.appPermissions);
  if (!permissions.ok) {
    return {
      ok: false,
      reason: permissions.reason,
      reply: channelSetterVerifyFailureReply(
        input.locale,
        input.channelId,
        permissions.reason,
      ),
    };
  }
  return { ok: true };
}
