import "server-only";

import { isDiscordBotTokenConfigured } from "@/lib/discord/post-message.server";

const DISCORD_ID_PATTERN = /^\d{15,25}$/;

export type VerifyDiscordGuildChannelFailureReason =
  | "missing_bot_token"
  | "invalid_ids"
  | "http_error"
  | "network_error"
  | "guild_mismatch"
  | "channel_type"
  | "not_found";

export type VerifyDiscordGuildChannelResult =
  | { ok: true }
  | { ok: false; reason: VerifyDiscordGuildChannelFailureReason; status?: number };

function isDiscordId(value: unknown): value is string {
  return typeof value === "string" && DISCORD_ID_PATTERN.test(value);
}

/**
 * Confirms the bot token is set and can read the channel in the given guild
 * (types 0 text or 5 announcement).
 */
export async function verifyDiscordGuildChannelAccess(
  guildId: string,
  channelId: string,
  token = process.env.DISCORD_BOT_TOKEN,
): Promise<VerifyDiscordGuildChannelResult> {
  if (!token?.trim()) {
    return { ok: false, reason: "missing_bot_token" };
  }
  if (!isDiscordId(guildId) || !isDiscordId(channelId)) {
    return { ok: false, reason: "invalid_ids" };
  }

  try {
    const response = await fetch(
      `https://discord.com/api/v10/channels/${channelId}`,
      {
        headers: { Authorization: `Bot ${token.trim()}` },
        signal: AbortSignal.timeout(10_000),
      },
    );

    if (response.status === 404) {
      return { ok: false, reason: "not_found", status: 404 };
    }
    if (!response.ok) {
      return { ok: false, reason: "http_error", status: response.status };
    }

    const channel = (await response.json()) as {
      id?: string;
      guild_id?: string;
      type?: number;
    };

    if (channel.id !== channelId) {
      return { ok: false, reason: "not_found" };
    }
    if (channel.guild_id !== guildId) {
      return { ok: false, reason: "guild_mismatch" };
    }
    if (channel.type !== 0 && channel.type !== 5) {
      return { ok: false, reason: "channel_type" };
    }

    return { ok: true };
  } catch {
    return { ok: false, reason: "network_error" };
  }
}

export async function verifyDiscordGuildChannelAccessStrict(
  guildId: string,
  channelId: string,
): Promise<VerifyDiscordGuildChannelResult> {
  if (!isDiscordBotTokenConfigured()) {
    return { ok: false, reason: "missing_bot_token" };
  }
  return verifyDiscordGuildChannelAccess(guildId, channelId);
}