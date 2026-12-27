/**
 * Audit payload for /set-*-channel commands. Drops the interaction's
 * `appPermissions` bitfield so discord_bot_audit rows keep the same shape as
 * before (guild, channel, user, locale) and records only whether Discord sent
 * the bot's channel permissions.
 */
export function channelSetterAuditPayload<
  T extends { appPermissions?: string | null },
>(input: T): Omit<T, "appPermissions"> & { appPermissionsPresent: boolean } {
  const { appPermissions, ...rest } = input;
  return {
    ...rest,
    appPermissionsPresent:
      typeof appPermissions === "string" && appPermissions.trim() !== "",
  };
}
