"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";
import { useTranslations } from "next-intl";

import { DISCORD_BOT_HELP_LINK_COMPLETE_PATH } from "@/lib/guides/discord-bot-help.shared";

export function DiscordBotHelpLinkButton({
  disabled,
}: {
  disabled?: boolean;
}) {
  const t = useTranslations("account");
  const [busy, setBusy] = useState(false);

  async function linkDiscord() {
    setBusy(true);
    await signIn("discord", {
      callbackUrl: DISCORD_BOT_HELP_LINK_COMPLETE_PATH,
    });
  }

  return (
    <button
      type="button"
      onClick={() => void linkDiscord()}
      disabled={busy || disabled}
      className="rounded-lg border border-hq-discord bg-hq-discord px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
    >
      {busy ? t("discordLinking") : t("discordLinkButton")}
    </button>
  );
}