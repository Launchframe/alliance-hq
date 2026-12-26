export type TrainDiscordSettingsBase = {
  announcementsEnabled: boolean;
  botTokenConfigured: boolean;
  guildChannelCount: number;
};

export function trainDiscordConfigured(settings: TrainDiscordSettingsBase): boolean {
  return (
    settings.botTokenConfigured &&
    settings.announcementsEnabled &&
    settings.guildChannelCount > 0
  );
}

export type TrainDiscordGuildLink = {
  guildId: string;
  /** Discord server name when the bot can read the guild; null falls back to ID suffix. */
  guildName: string | null;
  hasTrainChannel: boolean;
  trainChannelId: string | null;
  /** Discord channel name when configured and resolvable. */
  trainChannelName: string | null;
  discordOpenUrl: string;
};
