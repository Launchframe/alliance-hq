import { beforeEach, describe, expect, it, vi } from "vitest";

import * as discordI18n from "@/lib/discord/i18n";

import {
  resolveDiscordInteractionLocale,
  resolveDiscordInteractionTranslator,
} from "./interaction-locale.server";

describe("resolveDiscordInteractionTranslator", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("uses the interaction locale when there is no Discord user id", async () => {
    const t = await resolveDiscordInteractionTranslator({
      type: 2,
      locale: "pt-BR",
      data: { name: "help" },
    });
    expect(t("errors.serverError")).toBe(
      discordI18n.createDiscordTranslator("pt-BR")("errors.serverError"),
    );
  });

  it("prefers the caller bot locale when a Discord user id is present", async () => {
    vi.spyOn(discordI18n, "getDiscordBotLocale").mockResolvedValue("pt-BR");
    const t = await resolveDiscordInteractionTranslator({
      type: 2,
      locale: "en-US",
      member: { user: { id: "123456789012345678" } },
      data: { name: "help" },
    });
    expect(discordI18n.getDiscordBotLocale).toHaveBeenCalledWith(
      "123456789012345678",
      "en-US",
    );
    expect(t("errors.serverError")).toBe(
      discordI18n.createDiscordTranslator("pt-BR")("errors.serverError"),
    );
  });
});

describe("resolveDiscordInteractionLocale", () => {
  it("normalizes the interaction locale", () => {
    expect(
      resolveDiscordInteractionLocale({ type: 1, locale: "pt-BR" }),
    ).toBe("pt-BR");
  });
});