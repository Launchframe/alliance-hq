import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/discord/post-message.server", () => ({
  isDiscordBotTokenConfigured: () => Boolean(process.env.DISCORD_BOT_TOKEN?.trim()),
}));

import {
  checkChannelSetterBotPermissions,
  verifyChannelForSetterCommand,
} from "@/lib/discord/channel-setter-verify.server";

const GUILD = "1425908984933519495";
const CHANNEL = "2425908984933519495";
const VIEW = BigInt(1) << BigInt(10);
const SEND = BigInt(1) << BigInt(11);
const ADMIN = BigInt(1) << BigInt(3);

describe("checkChannelSetterBotPermissions", () => {
  it("allows View Channel + Send Messages", () => {
    expect(checkChannelSetterBotPermissions(String(VIEW | SEND))).toEqual({ ok: true });
  });

  it("allows Administrator even without explicit channel bits", () => {
    expect(checkChannelSetterBotPermissions(String(ADMIN))).toEqual({ ok: true });
  });

  it("allows permissions above Number.MAX_SAFE_INTEGER that include the bits", () => {
    const high = BigInt(1) << BigInt(45);
    expect(checkChannelSetterBotPermissions(String(high | VIEW | SEND))).toEqual({ ok: true });
  });

  it("denies view-only access", () => {
    expect(checkChannelSetterBotPermissions(String(VIEW))).toEqual({
      ok: false,
      reason: "missing_send_permission",
    });
  });

  it("denies send without view", () => {
    expect(checkChannelSetterBotPermissions(String(SEND))).toEqual({
      ok: false,
      reason: "missing_send_permission",
    });
  });

  it.each([undefined, null, "", "abc", "-1"])(
    "fails closed when app_permissions is absent or malformed (%s)",
    (value) => {
      expect(checkChannelSetterBotPermissions(value)).toEqual({
        ok: false,
        reason: "missing_app_permissions",
      });
    },
  );
});

describe("verifyChannelForSetterCommand send permission", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv("DISCORD_BOT_TOKEN", "test-token");
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: CHANNEL, guild_id: GUILD, type: 0 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("passes when the bot can view and send", async () => {
    const result = await verifyChannelForSetterCommand({
      guildId: GUILD,
      channelId: CHANNEL,
      locale: "en-US",
      appPermissions: String(VIEW | SEND),
    });
    expect(result).toEqual({ ok: true });
  });

  it("refuses to bind when the bot can view but not send", async () => {
    const result = await verifyChannelForSetterCommand({
      guildId: GUILD,
      channelId: CHANNEL,
      locale: "en-US",
      appPermissions: String(VIEW),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("missing_send_permission");
      expect(result.reply).toContain("Send Messages");
      expect(result.reply).toContain(`<#${CHANNEL}>`);
    }
  });

  it("fails closed when the interaction has no app_permissions", async () => {
    const result = await verifyChannelForSetterCommand({
      guildId: GUILD,
      channelId: CHANNEL,
      locale: "en-US",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("missing_app_permissions");
      expect(result.reply).not.toMatch(/channelSetter\./);
    }
  });

  it("reports the channel verification failure before checking permissions", async () => {
    vi.stubEnv("DISCORD_BOT_TOKEN", "");
    const result = await verifyChannelForSetterCommand({
      guildId: GUILD,
      channelId: CHANNEL,
      locale: "en-US",
      appPermissions: String(VIEW),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("missing_bot_token");
  });
});
