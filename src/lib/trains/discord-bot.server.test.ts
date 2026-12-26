import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerCalendarDate: vi.fn(),
  listRegisteredGuildsWithTrainChannel: vi.fn(),
  getAllianceTrainDiscordAnnouncementsEnabled: vi.fn(),
  getEffectiveSeasonForAlliance: vi.fn(),
  getConductorRecord: vi.fn(),
  claimConductorDepartingSoonAnnounced: vi.fn(),
  clearConductorDepartingSoonAnnounced: vi.fn(),
  postDiscord: vi.fn(),
  postDiscordResult: vi.fn(),
  botTokenConfigured: vi.fn(),
  listGuildTrainChannelsForAlliance: vi.fn(),
}));

vi.mock("@/lib/trains/service", () => ({
  getServerCalendarDate: (...args: unknown[]) => mocks.getServerCalendarDate(...args),
  refreshExhaustedPoolsForDay: vi.fn(),
}));

vi.mock("@/lib/vr/repository", () => ({
  getAllianceTrainDiscordAnnouncementsEnabled: (...args: unknown[]) =>
    mocks.getAllianceTrainDiscordAnnouncementsEnabled(...args),
  listGuildTrainChannelsForAlliance: (...args: unknown[]) =>
    mocks.listGuildTrainChannelsForAlliance(...args),
  listRegisteredGuildsWithTrainChannel: (...args: unknown[]) =>
    mocks.listRegisteredGuildsWithTrainChannel(...args),
}));

vi.mock("@/lib/game-season/sync", () => ({
  getEffectiveSeasonForAlliance: (...args: unknown[]) =>
    mocks.getEffectiveSeasonForAlliance(...args),
}));

vi.mock("@/lib/trains/repository", () => ({
  getConductorRecord: (...args: unknown[]) => mocks.getConductorRecord(...args),
  claimConductorDepartingSoonAnnounced: (...args: unknown[]) =>
    mocks.claimConductorDepartingSoonAnnounced(...args),
  clearConductorDepartingSoonAnnounced: (...args: unknown[]) =>
    mocks.clearConductorDepartingSoonAnnounced(...args),
}));

vi.mock("@/lib/discord/post-message.server", () => ({
  postDiscordChannelMessage: (...args: unknown[]) => mocks.postDiscord(...args),
  postDiscordChannelMessageResult: (...args: unknown[]) =>
    mocks.postDiscordResult(...args),
  isDiscordBotTokenConfigured: () => mocks.botTokenConfigured(),
}));

import {
  maybeAnnounceTrainReady,
  processDepartingSoonReminders,
} from "./discord-bot.server";

const ALLIANCE_ID = "alliance-1";
const RECORD_ID = "record-1";
const TODAY = "2026-06-20";

describe("processDepartingSoonReminders claim-before-post", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    // 3.5h after lock — inside departing-soon window (3h–4h) and still on_platform.
    vi.setSystemTime(new Date("2026-06-20T17:30:00.000Z"));

    mocks.getServerCalendarDate.mockReturnValue(TODAY);
    mocks.listRegisteredGuildsWithTrainChannel.mockResolvedValue([
      { guildId: "g1", allianceId: ALLIANCE_ID, channelId: "channel-1" },
    ]);
    mocks.getAllianceTrainDiscordAnnouncementsEnabled.mockResolvedValue(true);
    mocks.getEffectiveSeasonForAlliance.mockResolvedValue({ seasonKey: "1" });
    mocks.claimConductorDepartingSoonAnnounced.mockResolvedValue(true);

    const lockedAt = new Date("2026-06-20T14:00:00.000Z");
    const lockedRecord = {
      id: RECORD_ID,
      lockedAt,
      conductorMemberName: "Conductor One",
      discordDepartingSoonAt: null,
    };
    mocks.getConductorRecord.mockImplementation(
      (_allianceId, _date, _season, _db, track?: number) =>
        Promise.resolve(track === 2 ? null : lockedRecord),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("clears the claim when every Discord post fails so the next cron can retry", async () => {
    mocks.postDiscord.mockResolvedValue(false);

    const result = await processDepartingSoonReminders();

    expect(mocks.claimConductorDepartingSoonAnnounced).toHaveBeenCalledWith(
      RECORD_ID,
      ALLIANCE_ID,
    );
    expect(mocks.postDiscord).toHaveBeenCalledWith(
      "channel-1",
      expect.any(String),
      { source: "train.departing_soon" },
    );
    expect(mocks.clearConductorDepartingSoonAnnounced).toHaveBeenCalledWith(
      RECORD_ID,
      ALLIANCE_ID,
    );
    expect(result.posted).toBe(0);
  });

  it("keeps the claim when at least one Discord post succeeds", async () => {
    mocks.postDiscord.mockResolvedValue(true);

    const result = await processDepartingSoonReminders();

    expect(mocks.clearConductorDepartingSoonAnnounced).not.toHaveBeenCalled();
    expect(result.posted).toBe(1);
  });

  it("clears the claim when Discord delivery throws after claim", async () => {
    mocks.postDiscord.mockRejectedValueOnce(new Error("discord boom"));

    const result = await processDepartingSoonReminders();

    expect(mocks.clearConductorDepartingSoonAnnounced).toHaveBeenCalledWith(
      RECORD_ID,
      ALLIANCE_ID,
    );
    expect(result.posted).toBe(0);
  });

  it("continues later alliances when one post-claim delivery throws", async () => {
    mocks.listRegisteredGuildsWithTrainChannel.mockResolvedValue([
      { guildId: "g1", allianceId: ALLIANCE_ID, channelId: "channel-1" },
      { guildId: "g2", allianceId: "alliance-2", channelId: "channel-2" },
    ]);
    const lockedAt = new Date("2026-06-20T14:00:00.000Z");
    mocks.getConductorRecord.mockImplementation(
      (_allianceId, _date, _season, _db, track?: number) => {
        if (_allianceId === ALLIANCE_ID) {
          return Promise.resolve(
            track === 2
              ? null
              : {
                  id: RECORD_ID,
                  lockedAt,
                  conductorMemberName: "Conductor One",
                  discordDepartingSoonAt: null,
                },
          );
        }
        if (track === 2) {
          return Promise.resolve(null);
        }
        return Promise.resolve({
          id: "record-2",
          lockedAt,
          conductorMemberName: "Conductor Two",
          discordDepartingSoonAt: null,
        });
      },
    );
    mocks.postDiscord
      .mockRejectedValueOnce(new Error("discord boom"))
      .mockResolvedValueOnce(true);

    const result = await processDepartingSoonReminders();

    expect(mocks.clearConductorDepartingSoonAnnounced).toHaveBeenCalledWith(
      RECORD_ID,
      ALLIANCE_ID,
    );
    expect(mocks.clearConductorDepartingSoonAnnounced).not.toHaveBeenCalledWith(
      "record-2",
      "alliance-2",
    );
    expect(result.posted).toBe(1);
  });

  it("processes departing-soon reminders for track 1 and track 2", async () => {
    mocks.postDiscord.mockResolvedValue(true);
    mocks.getConductorRecord
      .mockResolvedValueOnce({
        id: RECORD_ID,
        lockedAt: new Date("2026-06-20T14:00:00.000Z"),
        conductorMemberName: "Track 1",
        discordDepartingSoonAt: null,
      })
      .mockResolvedValueOnce({
        id: "record-track-2",
        lockedAt: new Date("2026-06-20T14:00:00.000Z"),
        conductorMemberName: "Track 2",
        discordDepartingSoonAt: null,
      });

    const result = await processDepartingSoonReminders();

    expect(mocks.getConductorRecord).toHaveBeenCalledTimes(2);
    expect(mocks.postDiscord).toHaveBeenCalledTimes(2);
    expect(result.posted).toBe(2);
  });
});

describe("maybeAnnounceTrainReady structured reasons", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerCalendarDate.mockReturnValue(TODAY);
    mocks.getAllianceTrainDiscordAnnouncementsEnabled.mockResolvedValue(true);
    mocks.botTokenConfigured.mockReturnValue(true);
    mocks.listGuildTrainChannelsForAlliance.mockResolvedValue([
      { guildId: "g1", channelId: "channel-1" },
    ]);
    mocks.postDiscordResult.mockResolvedValue({ ok: true });
  });

  it("returns missing_bot_token when outbound Discord is not configured", async () => {
    mocks.botTokenConfigured.mockReturnValue(false);

    const result = await maybeAnnounceTrainReady({
      allianceId: ALLIANCE_ID,
      date: TODAY,
      conductorName: "Alice",
    });
    expect(result).toEqual({
      posted: 0,
      skipped: 0,
      reason: "missing_bot_token",
    });
  });

  it("returns http_error when Discord rejects the channel post", async () => {
    mocks.postDiscordResult.mockResolvedValue({
      ok: false,
      retryMayDuplicate: false,
      reason: "http_error",
      status: 403,
    });

    const result = await maybeAnnounceTrainReady({
      allianceId: ALLIANCE_ID,
      date: TODAY,
      conductorName: "Alice",
    });

    expect(result).toEqual({
      posted: 0,
      skipped: 1,
      reason: "http_error",
    });
  });

  it("returns date_not_today when the lock date is not server today", async () => {
    mocks.getServerCalendarDate.mockReturnValue("2026-06-21");

    const result = await maybeAnnounceTrainReady({
      allianceId: ALLIANCE_ID,
      date: TODAY,
      conductorName: "Alice",
    });

    expect(result).toEqual({
      posted: 0,
      skipped: 0,
      reason: "date_not_today",
    });
  });
});
