import "server-only";

import { and, eq, inArray, ne } from "drizzle-orm";
import { nanoid } from "nanoid";

import { writeAuditLog } from "@/lib/bff/audit";
import { getAshedAllianceIdIfLinked } from "@/lib/alliance/ashed-write-guard";
import type { ParsedConnection } from "@/lib/connectionString";
import { getDb, schema } from "@/lib/db";
import { formatAshedMemberRankValue } from "@/lib/members/alliance-rank";
import {
  createRemoteMemberForRosterCommit,
  resolveRosterCommitAshedContext,
  retireRemoteMembersForRosterCommit,
  syncRosterMemberUpdateToAshed,
} from "@/lib/members/roster-commit-ashed.server";
import {
  appendMemberGameLevelEventIfChanged,
  appendCommanderPowerLevelEventIfChanged,
} from "@/lib/members/member-stat-history.server";
import { normalizeMemberHqLevel } from "@/lib/members/member-level.shared";
import {
  syncCommanderFromAllianceMember,
  validateRosterImportCommanderIdentities,
} from "@/lib/members/commander-identity.server";
import { CommanderIdentityConflictError } from "@/lib/members/commander-identity-conflicts.shared";
import { getCommanderIdForMember } from "@/lib/thp/repository";
import { getServerCalendarDate } from "@/lib/trains/game-time";

import { nativeRosterAshedAllianceId } from "./provision";
import type { CommanderAshedStats } from "@/lib/commanders/commander-ashed-stats.shared";

export type RosterImportCommitRow = {
  extractedName: string;
  matchMemberId: string | null;
  allianceRank: number;
  allianceRankTitle?: string | null;
  heroPowerM?: number | null;
  memberLevel?: number | null;
  powerLevel?: string | null;
  profession?: string | null;
  status?: string | null;
};

export type RosterImportCommitInput = {
  allianceId: string;
  sessionId: string;
  hqUserId: string;
  rows: RosterImportCommitRow[];
  markAbsentInactive?: boolean;
  /** Rank/stat event source — defaults to roster_import. */
  source?: "roster_import" | "video_parse";
  /**
   * Calendar date (YYYY-MM-DD) for power/level events. Defaults to server
   * today. Buster Day Friday/Sunday snapshots must pass the snapshot date so
   * catch-up submits do not collapse both endpoints onto one recordedDate.
   */
  recordedDate?: string | null;
  /** When set on a linked Ashed alliance, name changes dual-write to Ashed Member. */
  ashedConnection?: ParsedConnection | null;
};

export type RosterImportCommitResult = {
  created: number;
  updated: number;
  inactivated: number;
  rankEvents: number;
};

function normalizeName(name: string): string {
  return name.trim();
}

/** Only pass stat fields present on the commit row so partial roster syncs do not clobber HQ data. */
function rosterImportAshedStats(
  row: Pick<RosterImportCommitRow, "powerLevel" | "memberLevel" | "profession">,
): CommanderAshedStats {
  const stats: CommanderAshedStats = {};
  if (row.powerLevel) stats.powerLevel = row.powerLevel;
  if (row.memberLevel != null) stats.memberLevel = row.memberLevel;
  if (row.profession) stats.profession = row.profession;
  return stats;
}

async function appendRankEventIfChanged(input: {
  allianceId: string;
  ashedMemberId: string;
  memberName: string;
  previousRank: number | null;
  previousTitle: string | null;
  allianceRank: number;
  allianceRankTitle?: string | null;
  recordedByHqUserId: string;
  source: "roster_import" | "video_parse";
}): Promise<boolean> {
  const nextTitle = input.allianceRankTitle?.trim() || null;
  if (
    input.previousRank === input.allianceRank &&
    (input.previousTitle ?? null) === nextTitle
  ) {
    return false;
  }

  const db = getDb();
  const rankEventId = nanoid();
  await db.insert(schema.memberAllianceRankEvents).values({
    id: rankEventId,
    allianceId: input.allianceId,
    ashedMemberId: input.ashedMemberId,
    memberName: input.memberName,
    allianceRank: input.allianceRank,
    allianceRankTitle: nextTitle,
    effectiveDate: getServerCalendarDate(),
    source: input.source,
    recordedByHqUserId: input.recordedByHqUserId,
  });

  try {
    const { evaluateMemberRoleNudgesOnRankChange } = await import(
      "@/lib/member-role-nudges/evaluate-rank-change.server"
    );
    await evaluateMemberRoleNudgesOnRankChange({
      allianceId: input.allianceId,
      ashedMemberId: input.ashedMemberId,
      previousRank: input.previousRank,
      nextRank: input.allianceRank,
      rankEventId,
    });
  } catch (error) {
    console.error("[member-role-nudges] evaluate failed", error);
  }

  return true;
}

async function appendStatEventsForRow(input: {
  allianceId: string;
  ashedMemberId: string;
  memberName: string;
  powerLevel?: string | null;
  memberLevel?: number | null;
  hqUserId: string;
  source: "roster_import" | "video_parse";
  recordedDate?: string | null;
}): Promise<void> {
  if (input.powerLevel) {
    const commanderId = await getCommanderIdForMember(
      input.allianceId,
      input.ashedMemberId,
    );
    if (commanderId) {
      await appendCommanderPowerLevelEventIfChanged({
        commanderId,
        allianceId: input.allianceId,
        value: input.powerLevel,
        recordedDate: input.recordedDate ?? undefined,
        source: input.source,
        recordedByHqUserId: input.hqUserId,
      });
    }
  }
  if (input.memberLevel != null) {
    const level = normalizeMemberHqLevel(input.memberLevel);
    if (level != null) {
      await appendMemberGameLevelEventIfChanged({
        allianceId: input.allianceId,
        ashedMemberId: input.ashedMemberId,
        memberName: input.memberName,
        value: level,
        recordedDate: input.recordedDate ?? undefined,
        source: input.source,
        recordedByHqUserId: input.hqUserId,
      });
    }
  }
}

export async function commitRosterImport(
  input: RosterImportCommitInput,
): Promise<RosterImportCommitResult> {
  if (input.rows.length === 0) {
    throw new Error("No rows to import.");
  }

  const identityConflicts = await validateRosterImportCommanderIdentities({
    allianceId: input.allianceId,
    rows: input.rows.map((row, rowIndex) => ({
      extractedName: row.extractedName,
      matchMemberId: row.matchMemberId,
      rowIndex,
    })),
  });
  if (identityConflicts.length > 0) {
    throw new CommanderIdentityConflictError(identityConflicts);
  }

  const db = getDb();
  const now = new Date();
  const linkedAshedId = await getAshedAllianceIdIfLinked(input.allianceId);
  const ashedContext = await resolveRosterCommitAshedContext({
    allianceId: input.allianceId,
    linkedAshedAllianceId: linkedAshedId,
    sessionConnection: input.ashedConnection,
  });
  const ashedAllianceId =
    linkedAshedId ?? nativeRosterAshedAllianceId(input.allianceId);
  const eventSource = input.source ?? "roster_import";
  const auditAction =
    eventSource === "video_parse"
      ? "members.roster_video_commit"
      : "members.roster_import";
  let created = 0;
  let updated = 0;
  let rankEvents = 0;
  const touchedMemberIds = new Set<string>();

  for (const row of input.rows) {
    const name = normalizeName(row.extractedName);
    if (!name) continue;

    if (row.allianceRank < 1 || row.allianceRank > 5) {
      throw new Error(`Invalid rank for ${name}.`);
    }

    if (row.matchMemberId) {
      const [existing] = await db
        .select()
        .from(schema.allianceMembers)
        .where(
          and(
            eq(schema.allianceMembers.allianceId, input.allianceId),
            eq(schema.allianceMembers.ashedMemberId, row.matchMemberId),
          ),
        )
        .limit(1);

      if (!existing) {
        throw new Error(`Matched member not found: ${row.matchMemberId}`);
      }

      touchedMemberIds.add(existing.ashedMemberId);

      const previousNames = existing.previousNamesJson ?? [];
      const nameChanged = existing.currentName !== name;
      const nextPreviousNames =
        nameChanged && !previousNames.includes(existing.currentName)
          ? [...previousNames, existing.currentName]
          : previousNames;

      await db
        .update(schema.allianceMembers)
        .set({
          currentName: name,
          previousNamesJson: nextPreviousNames,
          status: row.status?.trim() || "active",
          allianceRank: row.allianceRank,
          allianceRankTitle: row.allianceRankTitle?.trim() || null,
          ashedRankRaw: formatAshedMemberRankValue(
            row.allianceRank,
            row.allianceRankTitle,
          ),
          syncedAt: now,
          updatedAt: now,
        })
        .where(eq(schema.allianceMembers.id, existing.id));

      const rankChanged =
        existing.allianceRank !== row.allianceRank ||
        (existing.allianceRankTitle ?? null) !== (row.allianceRankTitle?.trim() || null);

      if (
        await appendRankEventIfChanged({
          allianceId: input.allianceId,
          ashedMemberId: existing.ashedMemberId,
          memberName: name,
          previousRank: existing.allianceRank,
          previousTitle: existing.allianceRankTitle,
          allianceRank: row.allianceRank,
          allianceRankTitle: row.allianceRankTitle,
          recordedByHqUserId: input.hqUserId,
          source: eventSource,
        })
      ) {
        rankEvents += 1;
      }

      await appendStatEventsForRow({
        allianceId: input.allianceId,
        ashedMemberId: existing.ashedMemberId,
        memberName: name,
        powerLevel: row.powerLevel,
        memberLevel: row.memberLevel,
        hqUserId: input.hqUserId,
        source: eventSource,
        recordedDate: input.recordedDate,
      });

      if (
        ashedContext &&
        existing.ashedAllianceId === ashedContext.linkedAshedAllianceId
      ) {
        await syncRosterMemberUpdateToAshed({
          context: ashedContext,
          ashedMemberId: existing.ashedMemberId,
          currentName: name,
          previousNames: nextPreviousNames,
          nameChanged,
          rankChanged,
          allianceRank: row.allianceRank,
          allianceRankTitle: row.allianceRankTitle,
        });
      }

      await syncCommanderFromAllianceMember({
        allianceId: input.allianceId,
        ashedMemberId: existing.ashedMemberId,
        memberDisplayName: name,
        ashedStats: rosterImportAshedStats(row),
        thpSource: eventSource,
        hqUserId: input.hqUserId,
      });

      updated += 1;
      continue;
    }

    let ashedMemberId = nanoid(16);
    if (ashedContext) {
      ashedMemberId = await createRemoteMemberForRosterCommit({
        context: ashedContext,
        currentName: name,
        allianceRank: row.allianceRank,
        allianceRankTitle: row.allianceRankTitle,
      });
    }
    touchedMemberIds.add(ashedMemberId);

    await db.insert(schema.allianceMembers).values({
      id: nanoid(),
      allianceId: input.allianceId,
      ashedMemberId,
      ashedAllianceId,
      currentName: name,
      previousNamesJson: [],
      status: row.status?.trim() || "active",
      allianceRank: row.allianceRank,
      allianceRankTitle: row.allianceRankTitle?.trim() || null,
      ashedRankRaw: formatAshedMemberRankValue(
        row.allianceRank,
        row.allianceRankTitle,
      ),
      syncedAt: now,
      updatedAt: now,
    });

    const rankEventId = nanoid();
    await db.insert(schema.memberAllianceRankEvents).values({
      id: rankEventId,
      allianceId: input.allianceId,
      ashedMemberId,
      memberName: name,
      allianceRank: row.allianceRank,
      allianceRankTitle: row.allianceRankTitle?.trim() || null,
      effectiveDate: getServerCalendarDate(),
      source: eventSource,
      recordedByHqUserId: input.hqUserId,
    });
    rankEvents += 1;

    try {
      const { evaluateMemberRoleNudgesOnRankChange } = await import(
        "@/lib/member-role-nudges/evaluate-rank-change.server"
      );
      await evaluateMemberRoleNudgesOnRankChange({
        allianceId: input.allianceId,
        ashedMemberId,
        previousRank: null,
        nextRank: row.allianceRank,
        rankEventId,
      });
    } catch (error) {
      console.error("[member-role-nudges] evaluate failed", error);
    }

    await appendStatEventsForRow({
      allianceId: input.allianceId,
      ashedMemberId,
      memberName: name,
      powerLevel: row.powerLevel,
      memberLevel: row.memberLevel,
      hqUserId: input.hqUserId,
      source: eventSource,
      recordedDate: input.recordedDate,
    });

    await syncCommanderFromAllianceMember({
      allianceId: input.allianceId,
      ashedMemberId,
      memberDisplayName: name,
      ashedStats: rosterImportAshedStats(row),
      thpSource: eventSource,
      hqUserId: input.hqUserId,
    });
    created += 1;
  }

  let inactivated = 0;
  if (input.markAbsentInactive && touchedMemberIds.size > 0) {
    const activeRows = await db
      .select({ ashedMemberId: schema.allianceMembers.ashedMemberId })
      .from(schema.allianceMembers)
      .where(
        and(
          eq(schema.allianceMembers.allianceId, input.allianceId),
          ne(schema.allianceMembers.status, "former"),
        ),
      );

    const toInactivate = activeRows
      .map((row) => row.ashedMemberId)
      .filter((id) => !touchedMemberIds.has(id));

    if (toInactivate.length > 0) {
      if (ashedContext) {
        const remoteIds = (
          await db
            .select({
              ashedMemberId: schema.allianceMembers.ashedMemberId,
              ashedAllianceId: schema.allianceMembers.ashedAllianceId,
            })
            .from(schema.allianceMembers)
            .where(
              and(
                eq(schema.allianceMembers.allianceId, input.allianceId),
                inArray(schema.allianceMembers.ashedMemberId, toInactivate),
              ),
            )
        )
          .filter((row) => row.ashedAllianceId === ashedContext.linkedAshedAllianceId)
          .map((row) => row.ashedMemberId);
        if (remoteIds.length > 0) {
          await retireRemoteMembersForRosterCommit({
            context: ashedContext,
            ashedMemberIds: remoteIds,
          });
        }
      }
      await db
        .update(schema.allianceMembers)
        .set({ status: "former", updatedAt: now })
        .where(
          and(
            eq(schema.allianceMembers.allianceId, input.allianceId),
            inArray(schema.allianceMembers.ashedMemberId, toInactivate),
          ),
        );
      for (const ashedMemberId of toInactivate) {
        await syncCommanderFromAllianceMember({
          allianceId: input.allianceId,
          ashedMemberId,
          leftAt: now,
        });
      }
      inactivated = toInactivate.length;
      const { pruneFormerMembersFromOpenPools } = await import(
        "@/lib/trains/pool"
      );
      await pruneFormerMembersFromOpenPools(input.allianceId);
    }
  }

  const { syncRankEligibilityForCurrentGenerations } = await import(
    "@/lib/trains/pool-rank-eligibility.server"
  );
  await syncRankEligibilityForCurrentGenerations(input.allianceId);

  await writeAuditLog({
    sessionId: input.sessionId,
    allianceId: input.allianceId,
    hqUserId: input.hqUserId,
    action: auditAction,
    resourceType: "alliance_members",
    metadata: {
      created,
      updated,
      inactivated,
      rankEvents,
      rowCount: input.rows.length,
    },
  });

  try {
    const { rematerializeFormerSeatLinksForAlliance } = await import(
      "@/lib/members/uid-seat-handoff.server"
    );
    await rematerializeFormerSeatLinksForAlliance(input.allianceId);
  } catch {
    console.error("[roster-commit] former-seat rematerialize failed", {
      allianceId: input.allianceId,
    });
  }

  return { created, updated, inactivated, rankEvents };
}
