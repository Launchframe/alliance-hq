import "server-only";

import { and, desc, eq, isNull, or } from "drizzle-orm";

import { getDb, schema } from "@/lib/db";
import { getAllianceOperatingMode } from "@/lib/native-alliance/operating-mode";
import {
  assertCommanderReadAccess,
  loadAllianceCommander,
  resolveCommanderSessionContext,
} from "@/lib/members/commander-access.server";
import { listTenureHistoryByGameUid } from "@/lib/members/member-tenure.server";
import {
  listCommanderTenureHistoryByGameUid,
} from "@/lib/members/commander-identity.server";
import {
  formatMemberRankDisplay,
  parseAshedMemberAllianceRank,
} from "@/lib/members/alliance-rank";
import { sessionHasMembershipForAlliance } from "@/lib/alliance/session-memberships";
import { allianceMemberRowToAshedMember } from "@/lib/members/roster.shared";
import { viewerCanIssueLeadershipHybridInvite } from "@/lib/native-alliance/team-invites.server";
import { getRbacContext, sessionHasPermission } from "@/lib/rbac/context";
import type { CommanderProfilePayload } from "@/lib/members/commander-profile.shared";
import { parseEventScoreMetadata } from "@/lib/members/commander-profile.shared";
import { commanderKillsTotal } from "@/lib/kills/format.shared";
import {
  syncMemberCommendationsFromAshed,
  syncMemberViolationsFromAshed,
} from "@/lib/members/member-discipline.server";
import { getAshedConnection } from "@/lib/session";
import { viewerCanEditMainSquad } from "@/lib/commanders/main-squad.server";
import { sessionCanGiftStoreBricks } from "@/lib/members/commander-donation.server";
import { listPerformanceNotesForAshedMember } from "@/lib/performance-notes/repository.server";
import { getKnowledgeActorForSession } from "@/lib/notes/access.server";

export type { CommanderProfilePayload } from "@/lib/members/commander-profile.shared";

/** HQ user who linked this commander via name+UID — not alliance R5/officer RBAC. */
async function viewerOwnsCommander(input: {
  commanderId: string | null | undefined;
  hqUserId: string | null;
  allianceId: string;
  ashedMemberId: string;
}): Promise<boolean> {
  if (!input.hqUserId) return false;

  const db = getDb();
  if (input.commanderId) {
    const [owned] = await db
      .select({ id: schema.hqUserCommanders.id })
      .from(schema.hqUserCommanders)
      .where(
        and(
          eq(schema.hqUserCommanders.commanderId, input.commanderId),
          eq(schema.hqUserCommanders.hqUserId, input.hqUserId),
        ),
      )
      .limit(1);
    if (owned) return true;
  }

  const [linkedMember] = await db
    .select({ id: schema.hqMemberLinks.id })
    .from(schema.hqMemberLinks)
    .where(
      and(
        eq(schema.hqMemberLinks.allianceId, input.allianceId),
        eq(schema.hqMemberLinks.ashedMemberId, input.ashedMemberId),
        eq(schema.hqMemberLinks.hqUserId, input.hqUserId),
      ),
    )
    .limit(1);
  return linkedMember != null;
}

export async function loadCommanderProfile(
  sessionId: string,
  ashedMemberId: string,
): Promise<CommanderProfilePayload | null> {
  const { allianceId, hqUserId } = await resolveCommanderSessionContext(sessionId);
  await assertCommanderReadAccess(sessionId, allianceId);

  const memberRow = await loadAllianceCommander(allianceId, ashedMemberId);
  if (!memberRow) return null;

  const db = getDb();
  const [alliance] = await db
    .select({
      id: schema.alliances.id,
      tag: schema.alliances.tag,
      name: schema.alliances.name,
      slug: schema.alliances.slug,
    })
    .from(schema.alliances)
    .where(eq(schema.alliances.id, allianceId))
    .limit(1);

  if (!alliance) return null;

  const operatingMode = await getAllianceOperatingMode(allianceId);
  const canSeeEmail = await sessionHasPermission(sessionId, "members:write");
  const rbac = await getRbacContext(sessionId);
  const viewerHasAllianceMembership = rbac
    ? await sessionHasMembershipForAlliance(rbac.hqUserId, allianceId)
    : false;
  const viewerCanBreakGlassUnlink =
    viewerHasAllianceMembership &&
    rbac != null &&
    (rbac.isPlatformMaintainer || rbac.roleName === "owner");

  const [hqLink] = await db
    .select({
      hqUserId: schema.hqMemberLinks.hqUserId,
      linkedAt: schema.hqMemberLinks.linkedAt,
      gameUid: schema.hqMemberLinks.gameUid,
    })
    .from(schema.hqMemberLinks)
    .where(
      and(
        eq(schema.hqMemberLinks.allianceId, allianceId),
        eq(schema.hqMemberLinks.ashedMemberId, ashedMemberId),
      ),
    )
    .limit(1);

  const [commanderIdentity] = await db
    .select({
      commanderId: schema.commanders.id,
      gameUid: schema.commanders.gameUid,
      primaryName: schema.commanders.primaryName,
      powerLevel: schema.commanders.powerLevel,
      currentTotalHeroPower: schema.commanders.currentTotalHeroPower,
      currentKills: schema.commanders.currentKills,
      memberLevel: schema.commanders.memberLevel,
      profession: schema.commanders.profession,
      professionLevel: schema.commanders.professionalLevel,
      mainSquad: schema.commanders.mainSquad,
      mainSquadSource: schema.commanders.mainSquadSource,
      country: schema.commanders.lastrankCountry,
      gameAvatarUrl: schema.commanders.gameAvatarUrl,
      gameAvatarRefreshedAt: schema.commanders.gameAvatarRefreshedAt,
      membershipStatus: schema.commanderAllianceMemberships.status,
      allianceRank: schema.commanderAllianceMemberships.allianceRank,
      allianceRankTitle: schema.commanderAllianceMemberships.allianceRankTitle,
    })
    .from(schema.commanderAllianceMemberships)
    .innerJoin(
      schema.commanders,
      eq(schema.commanderAllianceMemberships.commanderId, schema.commanders.id),
    )
    .where(
      and(
        eq(schema.commanderAllianceMemberships.allianceId, allianceId),
        eq(schema.commanderAllianceMemberships.ashedMemberId, ashedMemberId),
      ),
    )
    .limit(1);

  let hqUser: CommanderProfilePayload["hqUser"] = null;
  if (commanderIdentity) {
    const [user] = await db
      .select({
        id: schema.hqUsers.id,
        displayName: schema.hqUsers.displayName,
        email: schema.hqUsers.email,
      })
      .from(schema.hqUserCommanders)
      .innerJoin(
        schema.hqUsers,
        eq(schema.hqUserCommanders.hqUserId, schema.hqUsers.id),
      )
      .where(eq(schema.hqUserCommanders.commanderId, commanderIdentity.commanderId))
      .orderBy(
        desc(schema.hqUserCommanders.isPrimary),
        desc(schema.hqUserCommanders.linkedAt),
      )
      .limit(1);
    if (user) {
      hqUser = {
        id: user.id,
        displayName: user.displayName,
        email: canSeeEmail ? user.email : null,
      };
    }
  }
  if (!hqUser && hqLink) {
    const [user] = await db
      .select({
        id: schema.hqUsers.id,
        displayName: schema.hqUsers.displayName,
        email: schema.hqUsers.email,
      })
      .from(schema.hqUsers)
      .where(eq(schema.hqUsers.id, hqLink.hqUserId))
      .limit(1);
    if (user) {
      hqUser = {
        id: user.id,
        displayName: user.displayName,
        email: canSeeEmail ? user.email : null,
      };
    }
  }

  const discordLinks = await db
    .select({
      discordUserId: schema.discordMemberLinks.discordUserId,
      discordUsername: schema.discordMemberLinks.discordUsername,
      linkedAt: schema.discordMemberLinks.linkedAt,
      gameUid: schema.discordMemberLinks.gameUid,
    })
    .from(schema.discordMemberLinks)
    .where(
      and(
        eq(schema.discordMemberLinks.allianceId, allianceId),
        eq(schema.discordMemberLinks.ashedMemberId, ashedMemberId),
      ),
    );

  const gameUid =
    memberRow.gameUid?.trim() ??
    commanderIdentity?.gameUid?.trim() ??
    hqLink?.gameUid?.trim() ??
    discordLinks[0]?.gameUid?.trim() ??
    null;

  let tenureRows: Awaited<ReturnType<typeof listTenureHistoryByGameUid>> = [];
  if (gameUid) {
    const commanderTenure = await listCommanderTenureHistoryByGameUid(gameUid);
    tenureRows =
      commanderTenure.length > 0
        ? commanderTenure
        : await listTenureHistoryByGameUid(gameUid);
  }

  const rankEvents = await db
    .select()
    .from(schema.memberAllianceRankEvents)
    .where(
      and(
        eq(schema.memberAllianceRankEvents.allianceId, allianceId),
        eq(schema.memberAllianceRankEvents.ashedMemberId, ashedMemberId),
      ),
    )
    .orderBy(desc(schema.memberAllianceRankEvents.effectiveDate));

  const vrRows = commanderIdentity
    ? await db
        .select()
        .from(schema.commanderSeasonVr)
        .where(
          eq(schema.commanderSeasonVr.commanderId, commanderIdentity.commanderId),
        )
        .orderBy(desc(schema.commanderSeasonVr.seasonKey))
    : [];

  const eventScoreRows = await db
    .select({
      eventId: schema.hqEvents.id,
      eventName: schema.hqEvents.name,
      scoreTarget: schema.hqEvents.scoreTarget,
      metadata: schema.hqEventMembers.metadata,
      updatedAt: schema.hqEventMembers.updatedAt,
    })
    .from(schema.hqEventMembers)
    .innerJoin(
      schema.hqEvents,
      eq(schema.hqEventMembers.hqEventId, schema.hqEvents.id),
    )
    .where(
      and(
        eq(schema.hqEvents.allianceId, allianceId),
        eq(schema.hqEventMembers.memberId, ashedMemberId),
      ),
    )
    .orderBy(desc(schema.hqEventMembers.updatedAt))
    .limit(20);

  const ledgerScoreRows = await db
    .select({
      eventId: schema.hqEventMemberResults.hqEventId,
      eventName: schema.hqEvents.name,
      boardKey: schema.hqEventBoards.boardKey,
      realScore: schema.hqEventMemberResults.realScore,
      stage: schema.hqEventMemberResults.stage,
      observedRank: schema.hqEventMemberResults.observedRank,
      updatedAt: schema.hqEventMemberResults.updatedAt,
    })
    .from(schema.hqEventMemberResults)
    .innerJoin(
      schema.hqEventBoards,
      eq(schema.hqEventMemberResults.boardId, schema.hqEventBoards.id),
    )
    .innerJoin(
      schema.hqEvents,
      eq(schema.hqEventMemberResults.hqEventId, schema.hqEvents.id),
    )
    .where(
      and(
        eq(schema.hqEventMemberResults.allianceId, allianceId),
        eq(schema.hqEventMemberResults.memberId, ashedMemberId),
      ),
    )
    .orderBy(desc(schema.hqEventMemberResults.updatedAt))
    .limit(50);

  const trainRows = await db
    .select()
    .from(schema.trainConductorRecords)
    .where(
      and(
        eq(schema.trainConductorRecords.allianceId, allianceId),
        or(
          eq(schema.trainConductorRecords.conductorMemberId, ashedMemberId),
          eq(schema.trainConductorRecords.vipMemberId, ashedMemberId),
          eq(schema.trainConductorRecords.substituteForMemberId, ashedMemberId),
        ),
      ),
    )
    .orderBy(desc(schema.trainConductorRecords.date))
    .limit(12);

  const connection =
    operatingMode === "ashed" ? await getAshedConnection(sessionId) : null;
  if (connection) {
    await Promise.all([
      syncMemberCommendationsFromAshed(
        connection,
        allianceId,
        ashedMemberId,
        memberRow.currentName,
      ),
      syncMemberViolationsFromAshed(
        connection,
        allianceId,
        ashedMemberId,
        memberRow.currentName,
      ),
    ]);
  }

  const [commendationRows, violationRows] = await Promise.all([
    db
      .select({
        id: schema.memberCommendations.id,
        commendationType: schema.memberCommendations.commendationType,
        notes: schema.memberCommendations.notes,
        recordedDate: schema.memberCommendations.recordedDate,
      })
      .from(schema.memberCommendations)
      .where(
        and(
          eq(schema.memberCommendations.allianceId, allianceId),
          eq(schema.memberCommendations.ashedMemberId, ashedMemberId),
        ),
      )
      .orderBy(desc(schema.memberCommendations.recordedDate)),
    db
      .select({
        id: schema.memberViolations.id,
        violationType: schema.memberViolations.violationType,
        notes: schema.memberViolations.notes,
        recordedDate: schema.memberViolations.recordedDate,
        expungedAt: schema.memberViolations.expungedAt,
      })
      .from(schema.memberViolations)
      .where(
        and(
          eq(schema.memberViolations.allianceId, allianceId),
          eq(schema.memberViolations.ashedMemberId, ashedMemberId),
          isNull(schema.memberViolations.complianceEventId),
        ),
      )
      .orderBy(desc(schema.memberViolations.recordedDate)),
  ]);

  const canProjectNotes = await sessionHasPermission(sessionId, "members:write");
  const noteActor = canProjectNotes ? await getKnowledgeActorForSession(sessionId) : null;
  const hqNotes = noteActor?.allianceId === allianceId
    ? await listPerformanceNotesForAshedMember({ actor: noteActor, ashedMemberId })
    : [];

  const ashedMember = allianceMemberRowToAshedMember(memberRow);
  const rankForDisplay =
    commanderIdentity?.allianceRank != null
      ? {
          rank: commanderIdentity.allianceRank,
          title: commanderIdentity.allianceRankTitle,
        }
      : parseAshedMemberAllianceRank(ashedMember);
  const { rankLabel, titleLabel } = formatMemberRankDisplay(
    rankForDisplay,
    "—",
  );
  const viewerIsOwner = await viewerOwnsCommander({
    commanderId: commanderIdentity?.commanderId,
    hqUserId,
    allianceId,
    ashedMemberId,
  });
  const canOfficerOverrideMainSquad = await sessionHasPermission(
    sessionId,
    "members:write",
  );
  const viewerCanIssueOfficerInvite =
    rbac != null &&
    viewerCanIssueLeadershipHybridInvite(rbac, rankForDisplay.rank);
  const canEditMainSquad = await viewerCanEditMainSquad({
    sessionId,
    allianceId,
    ashedMemberId,
  });
  const canGift = await sessionCanGiftStoreBricks(sessionId, allianceId);
  const canGiftStoreBricks = canGift && !viewerIsOwner && Boolean(gameUid);
  const canManageTipJar = canGift && viewerIsOwner && Boolean(gameUid);

  let gameAvatarUrl = commanderIdentity?.gameAvatarUrl ?? null;
  const commanderGameUid = commanderIdentity?.gameUid?.trim() ?? null;
  if (commanderIdentity && commanderGameUid) {
    const { refreshCommanderGameAvatarIfStale } = await import(
      "@/lib/commanders/game-avatar.server"
    );
    gameAvatarUrl = await refreshCommanderGameAvatarIfStale({
      commanderId: commanderIdentity.commanderId,
      gameUid: commanderGameUid,
      gameAvatarUrl: commanderIdentity.gameAvatarUrl,
      gameAvatarRefreshedAt: commanderIdentity.gameAvatarRefreshedAt,
    });
  }

  return {
    member: {
      ashedMemberId,
      currentName: commanderIdentity?.primaryName ?? memberRow.currentName,
      previousNames: memberRow.previousNamesJson ?? [],
      status: commanderIdentity?.membershipStatus ?? memberRow.status,
      allianceRank: rankForDisplay.rank,
      rankLabel,
      titleLabel,
      powerLevel: commanderIdentity?.powerLevel ?? null,
      totalHeroPower: commanderIdentity?.currentTotalHeroPower ?? null,
      kills: commanderKillsTotal({
        currentKills: commanderIdentity?.currentKills ?? null,
      }),
      memberLevel: commanderIdentity?.memberLevel ?? null,
      profession: commanderIdentity?.profession ?? null,
      professionLevel: commanderIdentity?.professionLevel ?? null,
      mainSquad: memberRow.mainSquad ?? commanderIdentity?.mainSquad ?? null,
      mainSquadSource: commanderIdentity?.mainSquadSource ?? null,
      canEditMainSquad,
      viewerIsOwner,
      canOfficerOverrideMainSquad,
      viewerCanIssueClaimInvite: canOfficerOverrideMainSquad,
      viewerCanIssueOfficerInvite,
      viewerCanBreakGlassUnlink,
      viewerCanMergeDuplicate:
        canOfficerOverrideMainSquad && memberRow.status !== "former",
      canGiftStoreBricks,
      canManageTipJar,
      gameUid: viewerIsOwner ? gameUid : null,
      country: commanderIdentity?.country ?? null,
      gameAvatarUrl,
    },
    alliance,
    hqUser,
    discordLinks: discordLinks.map((link) => ({
      discordUserId: link.discordUserId,
      discordUsername: link.discordUsername,
      linkedAt: link.linkedAt.toISOString(),
    })),
    tenureHistory: tenureRows.map((row) => ({
      allianceId: row.allianceId,
      allianceTag: row.allianceTag,
      allianceName: row.allianceName,
      ashedMemberId: row.ashedMemberId,
      joinedAt: row.joinedAt.toISOString(),
      leftAt: row.leftAt?.toISOString() ?? null,
      isCurrent: row.leftAt == null,
    })),
    rankTimeline: rankEvents.map((event) => ({
      id: event.id,
      allianceRank: event.allianceRank,
      allianceRankTitle: event.allianceRankTitle,
      effectiveDate: event.effectiveDate,
      source: event.source,
    })),
    vrHistory: vrRows.map((row) => ({
      seasonKey: row.seasonKey,
      highestBaseVr: row.highestBaseVr,
      updatedAt: row.updatedAt.toISOString(),
    })),
    eventScores: (() => {
      // Ledger results are canonical once a board has them; legacy
      // hq_event_members metadata rows for the same event are skipped.
      const ledgerEventIds = new Set(ledgerScoreRows.map((row) => row.eventId));
      const fromLedger = ledgerScoreRows.map((row) => {
        const score =
          row.realScore != null && BigInt(row.realScore) <= BigInt(Number.MAX_SAFE_INTEGER)
            ? Number(row.realScore)
            : null;
        return {
          eventId: row.eventId,
          eventName: row.eventName,
          boardKey: row.boardKey,
          score,
          rank: row.observedRank ?? null,
          frontlineStage: row.stage ?? null,
          updatedAt: row.updatedAt.toISOString(),
        };
      });
      const fromLegacy = eventScoreRows
        .filter((row) => !ledgerEventIds.has(row.eventId))
        .map((row) => {
          const parsed = parseEventScoreMetadata(row.metadata, row.scoreTarget);
          return {
            eventId: row.eventId,
            eventName: row.eventName,
            boardKey: null,
            score: parsed.score,
            rank: parsed.rank,
            frontlineStage: parsed.frontlineStage,
            updatedAt: row.updatedAt.toISOString(),
          };
        });
      return [...fromLedger, ...fromLegacy]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 20);
    })(),
    commendations: commendationRows.map((row) => ({
      id: row.id,
      commendationType: row.commendationType,
      notes: row.notes,
      recordedDate: row.recordedDate,
    })),
    violations: violationRows.map((row) => ({
      id: row.id,
      violationType: row.violationType,
      notes: row.notes,
      recordedDate: row.recordedDate,
      expungedAt: row.expungedAt?.toISOString() ?? null,
    })),
    trainHighlights: trainRows.flatMap((row) => {
      const highlights: CommanderProfilePayload["trainHighlights"] = [];
      if (row.conductorMemberId === ashedMemberId) {
        highlights.push({
          date: row.date,
          role: "conductor",
          lockedAt: row.lockedAt?.toISOString() ?? null,
        });
      }
      if (row.vipMemberId === ashedMemberId) {
        highlights.push({
          date: row.date,
          role: "vip",
          lockedAt: row.lockedAt?.toISOString() ?? null,
        });
      }
      if (row.substituteForMemberId === ashedMemberId) {
        highlights.push({
          date: row.date,
          role: "substitute",
          lockedAt: row.lockedAt?.toISOString() ?? null,
        });
      }
      return highlights;
    }),
    hqNotes: hqNotes.map((note) => ({
      id: note.id,
      kind: note.kind,
      body: note.body,
      createdAt: note.createdAt,
    })),
    operatingMode,
  };
}
