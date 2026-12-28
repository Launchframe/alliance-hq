import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const selectLimit = vi.fn();
  const selectChain = {
    from: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
    limit: selectLimit,
  };
  selectChain.from.mockReturnValue(selectChain);
  selectChain.where.mockReturnValue(selectChain);
  selectChain.orderBy.mockReturnValue(selectChain);
  return {
    selectLimit,
    db: { select: vi.fn(() => selectChain) },
    giftConductorTurn: vi.fn(),
    callerCanManageTrains: vi.fn(),
    announceTrainGiftedToAlliance: vi.fn(),
    resolveDiscordHqUserId: vi.fn(),
    listDiscordLinksForStatusQuery: vi.fn(),
    loadAllianceMembersForBot: vi.fn(),
    getAllianceById: vi.fn(),
    writeDiscordBotAudit: vi.fn(),
    getConductorRecord: vi.fn(),
    getEffectiveSeasonForAlliance: vi.fn(),
  };
});

vi.mock("@/lib/db", () => ({
  getDb: () => mocks.db,
  schema: {
    trainConductorRecords: {
      id: "id",
      allianceId: "alliance_id",
      conductorMemberId: "conductor_member_id",
      date: "date",
      track: "track",
      lockedAt: "locked_at",
    },
  },
}));
vi.mock("@/lib/trains/conductor-gift.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/trains/conductor-gift.server")>();
  return { ...actual, giftConductorTurn: mocks.giftConductorTurn };
});
vi.mock("@/lib/trains/discord-bot-auth.server", () => ({
  callerCanManageTrains: mocks.callerCanManageTrains,
}));
vi.mock("@/lib/trains/discord-bot.server", () => ({
  announceTrainGiftedToAlliance: mocks.announceTrainGiftedToAlliance,
  draftConductorForAlliance: vi.fn(),
  lockTrainAndAnnounce: vi.fn(),
}));
vi.mock("@/lib/trains/train-ownership.server", () => ({
  resolveDiscordHqUserId: mocks.resolveDiscordHqUserId,
}));
vi.mock("@/lib/vr/bot-member-links.server", () => ({
  listDiscordLinksForStatusQuery: mocks.listDiscordLinksForStatusQuery,
}));
vi.mock("@/lib/vr/member-roster", () => ({
  loadAllianceMembersForBot: mocks.loadAllianceMembersForBot,
}));
vi.mock("@/lib/vr/repository", () => ({
  getAllianceById: mocks.getAllianceById,
  getGuildAllianceId: vi.fn(),
  setGuildTrainChannel: vi.fn(),
  writeDiscordBotAudit: mocks.writeDiscordBotAudit,
}));
vi.mock("@/lib/trains/repository", () => ({
  getConductorRecord: mocks.getConductorRecord,
}));
vi.mock("@/lib/game-season/sync", () => ({
  getEffectiveSeasonForAlliance: mocks.getEffectiveSeasonForAlliance,
}));

import {
  buildTrainGiftConfirmButtons,
  buildTrainGiftPickButtons,
  parseButtonCustomId,
} from "@/lib/discord/interactions";
import { formatTrainGiftedAnnouncement } from "@/lib/trains/discord-bot.shared";
import { handleDiscordWhoIsConductor } from "@/lib/trains/discord-bot-handlers.server";
import {
  handleDiscordGiftConfirm,
  handleDiscordGiftMyTrain,
} from "@/lib/trains/discord-gift-handler.server";

const ROSTER = [
  { id: "m-stitch", current_name: "Stitch", previous_names: [] },
  { id: "m-mira", current_name: "Mira", previous_names: [] },
  { id: "m-miranda", current_name: "Miranda", previous_names: [] },
];

describe("formatTrainGiftedAnnouncement", () => {
  it("formats exact bilingual EN + PT-BR D&D DM copy with commander names only", () => {
    const msg = formatTrainGiftedAnnouncement({
      date: "2026-12-29",
      giverName: "Stitch",
      recipientName: "Mira",
    });
    expect(msg).toBe(
      "🚂 Hear ye, commanders of the realm! (2026-12-29)\n" +
        "By the boundless grace and noble heart of Stitch, Stitch has bestowed this train upon Mira.\n" +
        "Conductor: **Mira**\n\n" +
        "🚂 Ouçam, comandantes do reino! (2026-12-29)\n" +
        "Pela graça sem limites e pelo nobre coração de Stitch, Stitch concedeu este trem a Mira.\n" +
        "Condutor(a): **Mira**",
    );
  });
});

describe("train gift button custom_id roundtrip", () => {
  it("builds and parses pick and confirm buttons", () => {
    const pick = buildTrainGiftPickButtons("rec-1", [{ memberId: "m-mira", name: "Mira" }]);
    expect(parseButtonCustomId(pick[0]!.components[0]!.custom_id)).toEqual({
      kind: "train_gift_pick",
      recordId: "rec-1",
      memberId: "m-mira",
    });

    const confirm = buildTrainGiftConfirmButtons("rec-1", "m-mira", { yes: "Yes", no: "No" });
    expect(parseButtonCustomId(confirm[0]!.components[0]!.custom_id)).toEqual({
      kind: "train_gift_confirm",
      recordId: "rec-1",
      memberId: "m-mira",
      answer: "yes",
    });
    expect(parseButtonCustomId(confirm[0]!.components[1]!.custom_id)).toEqual({
      kind: "train_gift_confirm",
      recordId: "rec-1",
      memberId: "m-mira",
      answer: "no",
    });
  });
});

describe("Discord /gift-my-train handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAllianceById.mockResolvedValue({ id: "al-1", tag: "LFgo" });
    mocks.loadAllianceMembersForBot.mockResolvedValue(ROSTER);
    mocks.listDiscordLinksForStatusQuery.mockResolvedValue([
      { ashedMemberId: "m-stitch" },
    ]);
    mocks.callerCanManageTrains.mockResolvedValue(false);
    mocks.resolveDiscordHqUserId.mockResolvedValue("hq-1");
    mocks.announceTrainGiftedToAlliance.mockResolvedValue({ posted: 1, skipped: 0 });
  });

  it("refuses non-officers passing member option", async () => {
    const res = await handleDiscordGiftMyTrain({
      allianceId: "al-1",
      guildId: "g-1",
      discordUserId: "u-1",
      locale: "en-US",
      recipient: "Mira",
      member: "Stitch",
    });
    expect(res.reply).toMatch(/officer|R4/i);
  });

  it("refuses when earliest unlocked train is already gifted", async () => {
    mocks.selectLimit.mockResolvedValue([
      {
        id: "rec-1",
        date: "2026-12-29",
        conductorMemberId: "m-stitch",
        conductorMemberName: "Stitch",
        giftedToMemberId: "m-mira",
        giftedToMemberName: "Mira",
      },
    ]);
    const res = await handleDiscordGiftMyTrain({
      allianceId: "al-1",
      guildId: "g-1",
      discordUserId: "u-1",
      locale: "en-US",
      recipient: "Miranda",
    });
    expect(res.pendingConfirm).toBeUndefined();
    expect(res.reply).toContain("already gifted");
    expect(res.reply).toContain("Mira");
  });

  it("prompts confirmation on exact recipient match and announces on confirm", async () => {
    mocks.selectLimit.mockResolvedValue([
      {
        id: "rec-1",
        date: "2026-12-29",
        conductorMemberId: "m-stitch",
        conductorMemberName: "Stitch",
        giftedToMemberId: null,
        giftedToMemberName: null,
      },
    ]);
    const prompt = await handleDiscordGiftMyTrain({
      allianceId: "al-1",
      guildId: "g-1",
      discordUserId: "u-1",
      locale: "en-US",
      recipient: "Mira",
    });
    expect(prompt.pendingConfirm).toEqual({
      recordId: "rec-1",
      recipientMemberId: "m-mira",
      recipientName: "Mira",
      giverName: "Stitch",
      date: "2026-12-29",
    });

    mocks.giftConductorTurn.mockResolvedValue({
      id: "rec-1",
      date: "2026-12-29",
      conductorMemberId: "m-stitch",
      conductorMemberName: "Stitch",
      giftedToMemberId: "m-mira",
      giftedToMemberName: "Mira",
    });

    const confirmed = await handleDiscordGiftConfirm({
      allianceId: "al-1",
      guildId: "g-1",
      discordUserId: "u-1",
      locale: "en-US",
      recordId: "rec-1",
      recipientMemberId: "m-mira",
    });
    expect(mocks.giftConductorTurn).toHaveBeenCalledWith({
      allianceId: "al-1",
      recordId: "rec-1",
      recipientMemberId: "m-mira",
      actorHqUserId: "hq-1",
      via: "discord",
    });
    expect(mocks.announceTrainGiftedToAlliance).toHaveBeenCalledWith({
      allianceId: "al-1",
      date: "2026-12-29",
      giverName: "Stitch",
      recipientName: "Mira",
      guildId: "g-1",
    });
    expect(confirmed.reply).toContain("Mira");
  });

  it("blocks unauthorized users from confirming someone else's gift", async () => {
    mocks.listDiscordLinksForStatusQuery.mockResolvedValue([
      { ashedMemberId: "m-miranda" },
    ]);
    mocks.selectLimit.mockResolvedValue([
      {
        id: "rec-1",
        date: "2026-12-29",
        conductorMemberId: "m-stitch",
        conductorMemberName: "Stitch",
      },
    ]);
    const res = await handleDiscordGiftConfirm({
      allianceId: "al-1",
      guildId: "g-1",
      discordUserId: "u-other",
      locale: "en-US",
      recordId: "rec-1",
      recipientMemberId: "m-mira",
    });
    expect(mocks.giftConductorTurn).not.toHaveBeenCalled();
    expect(res.reply).toMatch(/Only the assigned conductor/i);
  });

  it("shows recipient and gifted-by line in /who-is-conductor", async () => {
    mocks.getEffectiveSeasonForAlliance.mockResolvedValue({ seasonKey: "s5" });
    mocks.getConductorRecord.mockResolvedValue({
      date: "2026-12-29",
      conductorMemberName: "Stitch",
      giftedToMemberName: "Mira",
      vipMemberName: null,
      lockedAt: null,
    });
    const res = await handleDiscordWhoIsConductor({
      allianceId: "al-1",
      discordUserId: "u-1",
      locale: "en-US",
      date: "2026-12-29",
    });
    expect(res.reply).toContain("**Mira**");
    expect(res.reply).toContain("Gifted by: **Stitch**");
  });
});
