import nacl from "tweetnacl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  setTrain: vi.fn(),
  setVr: vi.fn(),
  setSeasonal: vi.fn(),
  setRegular: vi.fn(),
  setR4: vi.fn(),
  setBanking: vi.fn(),
  setProfession: vi.fn(),
  edit: vi.fn(),
}));

vi.mock("@/lib/vr/service", async (original) => ({
  ...(await original<typeof import("@/lib/vr/service")>()),
  resolveAllianceForGuild: async () => "alliance-1",
  handleDiscordSetVrReportChannel: mocks.setVr,
}));
vi.mock("@/lib/discord/i18n", async (original) => ({
  ...(await original<typeof import("@/lib/discord/i18n")>()),
  getDiscordBotLocale: async () => "en-US",
}));
vi.mock("@/lib/trains/discord-bot-handlers.server", async (original) => ({
  ...(await original<typeof import("@/lib/trains/discord-bot-handlers.server")>()),
  handleDiscordSetTrainChannel: mocks.setTrain,
}));
vi.mock("@/lib/battle-plan/discord-channel-handlers.server", () => ({
  handleDiscordSetSeasonalEventsChannel: mocks.setSeasonal,
  handleDiscordSetRegularEventsChannel: mocks.setRegular,
  handleDiscordSetR4Channel: mocks.setR4,
  handleDiscordSetBankingChannel: mocks.setBanking,
}));
vi.mock("@/lib/professions/discord-bot-handlers.server", async (original) => ({
  ...(await original<typeof import("@/lib/professions/discord-bot-handlers.server")>()),
  handleDiscordSetProfessionChannel: mocks.setProfession,
}));
vi.mock("@/lib/discord/interaction-followup.server", () => ({
  sendDiscordFollowup: vi.fn(),
  editDiscordOriginalInteraction: mocks.edit,
  editDiscordOriginalInteractionWithFiles: vi.fn(),
}));

import { POST } from "./route";

const keys = nacl.sign.keyPair();

function request(payload: object) {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = nacl.sign.detached(
    Buffer.from(timestamp + body),
    keys.secretKey,
  );
  return new Request("http://localhost/api/webhooks/discord/interactions", {
    method: "POST",
    body,
    headers: {
      "x-signature-ed25519": Buffer.from(signature).toString("hex"),
      "x-signature-timestamp": timestamp,
    },
  });
}

function command(name: string, extra: Record<string, unknown> = {}) {
  return {
    type: 2,
    id: "interaction-1",
    application_id: "application-1",
    token: "interaction-token",
    guild_id: "1425908984933519495",
    channel_id: "2425908984933519495",
    app_permissions: "3072",
    member: { user: { id: "officer-1" } },
    data: { name },
    ...extra,
  };
}

const setters = [
  ["set-vr-report-channel", mocks.setVr],
  ["set-train-channel", mocks.setTrain],
  ["set-seasonal-events-channel", mocks.setSeasonal],
  ["set-regular-events-channel", mocks.setRegular],
  ["set-r4-channel", mocks.setR4],
  ["set-banking-channel", mocks.setBanking],
  ["set-profession-channel", mocks.setProfession],
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("DISCORD_PUBLIC_KEY", Buffer.from(keys.publicKey).toString("hex"));
  vi.stubEnv("VERCEL", "");
  mocks.edit.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe("/set-*-channel deferred replies", () => {
  it.each(setters)(
    "%s returns the deferred channel reply before the handler finishes, then edits it in",
    async (name, handler) => {
      let finish: (value: { reply: string }) => void = () => {};
      handler.mockReturnValue(
        new Promise<{ reply: string }>((resolve) => {
          finish = resolve;
        }),
      );

      const response = await POST(request(command(name)));
      const body = await response.json();

      // type 5 = deferred channel message with no flags, so the eventual
      // reply stays visible in the channel.
      expect(body).toEqual({ type: 5 });
      expect(handler).toHaveBeenCalledTimes(1);
      expect(handler).toHaveBeenCalledWith({
        guildId: "1425908984933519495",
        channelId: "2425908984933519495",
        discordUserId: "officer-1",
        locale: "en-US",
        appPermissions: "3072",
      });
      expect(mocks.edit).not.toHaveBeenCalled();

      finish({ reply: "Channel saved" });
      await vi.waitFor(() =>
        expect(mocks.edit).toHaveBeenCalledWith({
          applicationId: "application-1",
          interactionToken: "interaction-token",
          content: "Channel saved",
          ephemeral: false,
        }),
      );
    },
  );

  it("edits in the server error message when the handler throws", async () => {
    mocks.setTrain.mockRejectedValue(new Error("db down"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(request(command("set-train-channel")));
    expect(await response.json()).toEqual({ type: 5 });

    await vi.waitFor(() => expect(mocks.edit).toHaveBeenCalledTimes(1));
    const edit = mocks.edit.mock.calls[0][0];
    expect(edit.ephemeral).toBe(false);
    expect(edit.content).toMatch(/something went wrong|server error|try again/i);
    errorSpy.mockRestore();
  });

  it("keeps the missing guild check synchronous", async () => {
    const response = await POST(
      request(command("set-train-channel", { guild_id: undefined })),
    );
    const body = await response.json();
    expect(body.type).toBe(4);
    expect(mocks.setTrain).not.toHaveBeenCalled();
  });

  it("keeps the missing channel check synchronous", async () => {
    const response = await POST(
      request(command("set-banking-channel", { channel_id: undefined })),
    );
    const body = await response.json();
    expect(body.type).toBe(4);
    expect(mocks.setBanking).not.toHaveBeenCalled();
  });
});
