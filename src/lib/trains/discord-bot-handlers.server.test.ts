import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  callerCanManageTrains: vi.fn(),
  loadAllianceMembersForBot: vi.fn(),
  draftConductorForAlliance: vi.fn(),
  resolveDiscordHqUserId: vi.fn(),
  writeDiscordBotAudit: vi.fn(),
}));

vi.mock("@/lib/trains/discord-bot-auth.server", () => ({
  callerCanManageTrains: mocks.callerCanManageTrains,
}));

vi.mock("@/lib/vr/member-roster", () => ({
  loadAllianceMembersForBot: mocks.loadAllianceMembersForBot,
}));

vi.mock("@/lib/trains/discord-bot.server", () => ({
  draftConductorForAlliance: mocks.draftConductorForAlliance,
  lockTrainAndAnnounce: vi.fn(),
}));

vi.mock("@/lib/discord/channel-setter-auth.server", () => ({
  resolveDiscordChannelSetterAccess: vi.fn().mockResolvedValue({
    allowed: true,
    minRank: "officer",
  }),
}));

vi.mock("@/lib/trains/train-ownership.server", () => ({
  resolveDiscordHqUserId: mocks.resolveDiscordHqUserId,
}));

vi.mock("@/lib/discord/channel-setter-verify.server", () => ({
  verifyChannelForSetterCommand: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/lib/vr/repository", () => ({
  writeDiscordBotAudit: mocks.writeDiscordBotAudit,
  getAllianceById: vi.fn(),
  getGuildAllianceId: vi.fn(),
  setGuildTrainChannel: vi.fn(),
}));

vi.mock("@/lib/trains/repository", () => ({
  getConductorRecord: vi.fn(),
}));

vi.mock("@/lib/game-season/sync", () => ({
  getEffectiveSeasonForAlliance: vi.fn(),
}));

vi.mock("@/lib/trains/boarding.discord.server", () => ({
  boardingDiscordPrompt: vi.fn().mockResolvedValue(undefined),
}));

import {
  handleDiscordSetTrainChannel,
  handleDiscordTrainConductorPick,
  handleDiscordTrainIsReady,
} from "@/lib/trains/discord-bot-handlers.server";
import { verifyChannelForSetterCommand } from "@/lib/discord/channel-setter-verify.server";
import { lockTrainAndAnnounce } from "@/lib/trains/discord-bot.server";
import { ManualPickEligibilityError } from "@/lib/trains/depleting-manual-pick.shared";
import {
  getAllianceById,
  getGuildAllianceId,
  setGuildTrainChannel,
} from "@/lib/vr/repository";

describe("handleDiscordTrainConductorPick", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.callerCanManageTrains.mockResolvedValue(true);
    mocks.resolveDiscordHqUserId.mockResolvedValue("hq-officer");
    mocks.writeDiscordBotAudit.mockResolvedValue(undefined);
    mocks.loadAllianceMembersForBot.mockResolvedValue([
      { id: "m-alice", current_name: "Alice" },
    ]);
  });

  it("asks for a second Yes when the first identity confirm would override eligibility", async () => {
    mocks.draftConductorForAlliance.mockRejectedValue(
      new ManualPickEligibilityError(
        "already_awarded",
        "This member was already selected from the current pool generation.",
      ),
    );

    const result = await handleDiscordTrainConductorPick({
      allianceId: "ally-1",
      discordUserId: "discord-1",
      locale: "en-US",
      memberId: "m-alice",
      date: "2026-07-27",
    });

    expect(mocks.draftConductorForAlliance).toHaveBeenCalledWith(
      expect.objectContaining({
        allowEligibilityOverride: false,
        memberId: "m-alice",
      }),
    );
    expect(result.pendingEligibilityOverride).toEqual({
      memberId: "m-alice",
      memberName: "Alice",
      date: "2026-07-27",
      reason: "already_awarded",
    });
    expect(result.reply).toMatch(/already conducted/i);
  });

  it("assigns after the officer confirms the eligibility override", async () => {
    mocks.draftConductorForAlliance.mockResolvedValue({ id: "rec-1" });

    const result = await handleDiscordTrainConductorPick({
      allianceId: "ally-1",
      discordUserId: "discord-1",
      locale: "en-US",
      memberId: "m-alice",
      date: "2026-07-27",
      allowEligibilityOverride: true,
    });

    expect(mocks.draftConductorForAlliance).toHaveBeenCalledWith(
      expect.objectContaining({
        allowEligibilityOverride: true,
        memberId: "m-alice",
      }),
    );
    expect(result.pendingEligibilityOverride).toBeUndefined();
    expect(result.reply).toMatch(/Alice/);
  });
});

describe("handleDiscordSetTrainChannel verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getGuildAllianceId).mockResolvedValue("ally-1");
    vi.mocked(getAllianceById).mockResolvedValue({ tag: "LFgo" } as never);
  });

  it("does not persist when channel verification fails", async () => {
    vi.mocked(verifyChannelForSetterCommand).mockResolvedValueOnce({
      ok: false,
      reply: "bot token missing",
    });

    const result = await handleDiscordSetTrainChannel({
      guildId: "g1",
      channelId: "c1",
      discordUserId: "discord-1",
      locale: "en-US",
    });

    expect(setGuildTrainChannel).not.toHaveBeenCalled();
    expect(result.reply).toBe("bot token missing");
  });
});

describe("handleDiscordTrainIsReady replies", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.callerCanManageTrains.mockResolvedValue(true);
    mocks.resolveDiscordHqUserId.mockResolvedValue("hq-1");
  });

  it("explains missing bot token when announce cannot post", async () => {
    vi.mocked(lockTrainAndAnnounce).mockResolvedValueOnce({
      record: { conductorMemberName: "Alice" },
      announce: { posted: 0, skipped: 0, reason: "missing_bot_token" },
    } as never);

    const result = await handleDiscordTrainIsReady({
      allianceId: "ally-1",
      guildId: "g1",
      discordUserId: "discord-1",
      locale: "en-US",
      date: "2026-07-27",
    });

    expect(result.reply).toMatch(/announcements are disabled/i);
  });
});
