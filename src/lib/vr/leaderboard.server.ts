import { buildLeaderboardRows } from "@/lib/vr/leaderboard";
import { loadCommanderRosterStatsByMember } from "@/lib/commanders/roster-stats.server";
import { loadAllianceMembersForBot } from "@/lib/vr/member-roster";
import {
  getAllianceById,
  listDiscordLinksByAlliance,
  listLeaderboardRows,
  listWarRankVrBonusByAlliance,
  listWeeklyPassActiveByAlliance,
  resolveSeasonKey,
} from "@/lib/vr/repository";

export async function loadAllianceLeaderboard(allianceId: string) {
  const seasonKey = await resolveSeasonKey(allianceId);
  const [
    seasonRows,
    links,
    members,
    alliance,
    weeklyPassByMemberId,
    commanderStats,
    warRankVrBonusByMemberId,
  ] =
    await Promise.all([
      listLeaderboardRows(allianceId, seasonKey),
      listDiscordLinksByAlliance(allianceId),
      loadAllianceMembersForBot(allianceId),
      getAllianceById(allianceId),
      listWeeklyPassActiveByAlliance(allianceId),
      loadCommanderRosterStatsByMember(allianceId),
      listWarRankVrBonusByAlliance(allianceId),
    ]);
  const commanderThpByMemberId = new Map(
    [...commanderStats.entries()].map(([id, stats]) => [
      id,
      { currentTotalHeroPower: stats.totalHeroPower, currentKills: stats.kills },
    ]),
  );
  const rows = buildLeaderboardRows(
    seasonRows,
    members,
    links,
    seasonKey,
    weeklyPassByMemberId,
    commanderThpByMemberId,
    warRankVrBonusByMemberId,
  );
  return { seasonKey, allianceTag: alliance?.tag ?? null, rows };
}
