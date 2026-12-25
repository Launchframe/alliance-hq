/**
 * Flip to true after #190 merges (/chastise, channel-visible confirmations, lockdown policy).
 */
export const DISCORD_HELP_SHOW_FREDBOT_190 = false;

export const DISCORD_BOT_HELP_RETURN_PATH = "/guides/discord-bot/commands";

export const DISCORD_BOT_HELP_AUTH_CALLBACK = `/auth?callbackUrl=${encodeURIComponent(
  DISCORD_BOT_HELP_RETURN_PATH,
)}`;

export const DISCORD_BOT_HELP_LINK_COMPLETE_PATH = `/discord/hq-link/complete?return=${encodeURIComponent(
  DISCORD_BOT_HELP_RETURN_PATH,
)}`;

export type DiscordBotHelpPageState =
  | "logged-out"
  | "unlinked"
  | "finish-link"
  | "linked";

export type DiscordBotHelpReferenceCategoryId =
  | "linking"
  | "stats"
  | "trainsEvents"
  | "professions"
  | "language"
  | "officers"
  | "ownerSetup";

/** Slash command base names documented on the help page (excludes context menus). */
export const DISCORD_BOT_HELP_DOCUMENTED_COMMANDS: Record<
  DiscordBotHelpReferenceCategoryId,
  readonly string[]
> = {
  linking: [
    "link",
    "link-commander",
    "link-last-war-profile",
    "unlink",
    "who-is",
  ],
  stats: [
    "vr",
    "immunity",
    "institute",
    "thp",
    "hero-power",
    "kills",
    "weekly-pass",
    "what-is-my-vr",
    "what-is-my-thp",
    "what-is-my-vr-chart",
    "what-is-my-vr-progress",
    "what-is-my-thp-chart",
    "what-is-my-thp-progress",
    "what-is-my-kill-count",
  ],
  trainsEvents: [
    "who-is-conductor",
    "my-time-off",
    "is-ally-offline",
    "plunder-plan",
  ],
  professions: ["switch-profession", "my-engineers"],
  language: ["language", "linguagem", "translation-language"],
  officers: [
    "commend",
    "violation",
    ...(DISCORD_HELP_SHOW_FREDBOT_190 ? (["chastise"] as const) : []),
    "note",
    "vr-report",
    "takedown-teams",
    "set-conductor",
    "train-is-ready",
    "set-time-off",
    "cancel-time-off",
    "who-is-away",
    "unexpected-absences",
    "set-vr-report-channel",
    "set-train-channel",
    "set-seasonal-events-channel",
    "set-regular-events-channel",
    "set-r4-channel",
    "set-banking-channel",
    "set-profession-channel",
  ],
  ownerSetup: ["link-alliance", "link-ashed", "set-translation"],
};

export function allDocumentedDiscordBotHelpCommands(): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of Object.values(DISCORD_BOT_HELP_DOCUMENTED_COMMANDS)) {
    for (const name of list) {
      if (!seen.has(name)) {
        seen.add(name);
        out.push(name);
      }
    }
  }
  return out;
}

export const DISCORD_BOT_HELP_STARTER_COMMANDS = [
  "help",
  "who-is-conductor",
  "what-is-my-vr",
  "vr",
] as const;