import "server-only";

import {
  createDiscordTranslator,
  getDiscordBotLocale,
  normalizeDiscordBotLocale,
  type DiscordBotLocale,
} from "@/lib/discord/i18n";
import {
  interactionDiscordUserId,
  type DiscordInteractionPayload,
} from "@/lib/discord/interactions";

export async function resolveDiscordInteractionTranslator(
  payload: DiscordInteractionPayload,
) {
  const discordUserId = interactionDiscordUserId(payload);
  const locale: DiscordBotLocale = discordUserId
    ? await getDiscordBotLocale(discordUserId, payload.locale)
    : normalizeDiscordBotLocale(payload.locale);
  return createDiscordTranslator(locale);
}

export function resolveDiscordInteractionLocale(
  payload: DiscordInteractionPayload,
): DiscordBotLocale {
  return normalizeDiscordBotLocale(payload.locale);
}