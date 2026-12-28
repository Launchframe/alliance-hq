import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { nanoid } from "nanoid";

import { getDb, schema } from "@/lib/db";
import { ActivityWriteError, toActivityWriteError } from "@/lib/activity/errors.server";
import type { DiscordBotLocale } from "@/lib/discord/i18n";
import {
  captureActivityContext,
  type ActivityIdentity,
} from "@/lib/activity/identity.server";
import {
  claimDiscordActivityOwnership,
  lockActivityIdentity,
} from "@/lib/activity/ownership.server";
import {
  appendActivityEvent,
  withActivityTransaction,
  type ActivityTransaction,
} from "@/lib/activity/writer.server";
import { getEffectiveSeasonForAlliance } from "@/lib/game-season/sync";
import {
  denormalizeGameUidOnMember,
  openMemberAllianceTenure,
} from "@/lib/members/member-tenure.server";
import {
  resolveCommanderByUid,
  syncCommanderIdentityFromMemberLink,
} from "@/lib/members/commander-identity.server";
import { hydrateDiscordMemberLink, hydrateDiscordMemberLinks } from "@/lib/vr/discord-link-live-identity.server";
import {
  isGameUidClaimedByOtherPrincipal,
  withGameUidClaimLock,
} from "@/lib/member-link/game-uid-global-claim.server";
import { hasConflictingDiscordGameUidClaim } from "@/lib/member-link/link-claim-guards.shared";
import { isMemberLinkGameUidUniqueViolation } from "@/lib/member-link/member-link-game-uid-unique.shared";
import { parseAshedMemberAllianceRank } from "@/lib/members/alliance-rank";
import { isCommanderReservedByPendingClaim } from "@/lib/native-alliance/claim-seat-reservation.server";
import { isNativeAlliance } from "@/lib/native-alliance/operating-mode";
import { buildFlagReason, peerMaxExcludingMember, peerMaxInstituteLevelExcludingMember, shouldAnomalyConfirm } from "@/lib/vr/anomaly";
import { MAX_DISCORD_LINKS_PER_USER, type VrEventSource } from "@/lib/vr/constants";
import { coerceInstituteLevelFromBaseVr, validateBaseVrForSeason } from "@/lib/vr/institute-levels.shared";
import { normalizeWarRankVrBonus } from "@/lib/vr/effective-vr.shared";
import { shouldApplySeasonVrWrite } from "@/lib/vr/season-high-write.shared";
import { maxAllowedDowngradeForSeason } from "@/lib/vr/validation";
import {
  canRebindGuildToDifferentAlliance,
  evaluateGuildRegistrationAuth,
  type GuildRegistrationAuth,
  nativeOwnerClaimMemberId,
  officerProvenByMemberRanks,
  ownerProvenByMemberLink,
} from "@/lib/vr/discord-guild-registration";
import { loadAllianceMembersForBot } from "@/lib/vr/member-roster";
import { parseTrainChannelSetterMinRank } from "@/lib/trains/train-channel-setter.shared";
import { getAllianceVrSandboxState } from "@/lib/vr/vr-sandbox.server";
import type { VrSeasonContext } from "@/lib/vr/vr-season-lock.shared";
import { resolveVrSeasonContextFromParts } from "@/lib/vr/vr-season-lock.shared";
import type { KillsPendingState } from "@/lib/kills/types";
import { parseStoredKillsPending } from "@/lib/kills/pending-state";
import type { ThpPendingState } from "@/lib/thp/types";
import { parseStoredThpPending } from "@/lib/thp/pending-state";
import type { PerformanceNotesPendingState } from "@/lib/performance-notes/pending-state";
import { parsePerformanceNotesPending } from "@/lib/performance-notes/pending-state";
import type { LinkPendingState, VrPendingState } from "@/lib/vr/types";
import { parseStoredVrPending } from "@/lib/vr/pending-state";

const PENDING_TTL_MS = 30 * 60 * 1000;

export type VrSubmissionActivity = {
  identity: Exclude<ActivityIdentity, { kind: "automation" }>;
  expectedPreviousBaseVr: number | null;
  pending?: { expected: VrPendingState; required: boolean };
};

export class VrPendingChangedError extends Error {
  constructor() {
    super("vr_pending_changed");
    this.name = "VrPendingChangedError";
  }
}

export class VrSubmissionChangedError extends Error {
  constructor() {
    super("vr_submission_changed");
    this.name = "VrSubmissionChangedError";
  }
}

export type DiscordBotPendingState =
  | VrPendingState
  | LinkPendingState
  | ThpPendingState
  | KillsPendingState
  | PerformanceNotesPendingState;

function parseVrPending(value: unknown): VrPendingState | null {
  return parseStoredVrPending(value);
}

function parseLinkPending(value: unknown): LinkPendingState | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  if (r.kind === "link_walkthrough" && typeof r.step === "number") {
    return { kind: "link_walkthrough", step: r.step };
  }
  if (r.kind === "link_fuzzy_pick" && Array.isArray(r.candidates)) {
    return {
      kind: "link_fuzzy_pick",
      candidates: r.candidates as Array<{ memberId: string; name: string }>,
      gameUid: String(r.gameUid),
      gameUserName: String(r.gameUserName),
      reportedName: String(r.reportedName),
    };
  }
  if (r.kind === "link_roster_miss") {
    return {
      kind: "link_roster_miss",
      ...(typeof r.gameUid === "string" ? { gameUid: r.gameUid } : {}),
      ...(typeof r.gameUserName === "string"
        ? { gameUserName: r.gameUserName }
        : {}),
      ...(typeof r.reportedName === "string"
        ? { reportedName: r.reportedName }
        : {}),
    };
  }
  if (
    r.kind === "link_confirm_identity" &&
    typeof r.gameUid === "string" &&
    typeof r.gameUserName === "string"
  ) {
    return {
      kind: "link_confirm_identity",
      gameUid: r.gameUid,
      gameUserName: r.gameUserName,
      ...(typeof r.gameUserLevel === "number"
        ? { gameUserLevel: r.gameUserLevel }
        : {}),
      ...(typeof r.gameServerNumber === "number" ||
      r.gameServerNumber === null
        ? { gameServerNumber: r.gameServerNumber as number | null }
        : {}),
      ...(r.replaceAll === true ? { replaceAll: true } : {}),
    };
  }
  if (
    r.kind === "link_confirm_home_server" &&
    typeof r.gameUid === "string" &&
    typeof r.gameUserName === "string" &&
    typeof r.lookupServer === "number" &&
    typeof r.allianceServer === "number"
  ) {
    return {
      kind: "link_confirm_home_server",
      gameUid: r.gameUid,
      gameUserName: r.gameUserName,
      lookupServer: r.lookupServer,
      allianceServer: r.allianceServer,
      ...(typeof r.knownServer === "number" ? { knownServer: r.knownServer } : {}),
      ...(typeof r.gameUserLevel === "number"
        ? { gameUserLevel: r.gameUserLevel }
        : {}),
      ...(r.replaceAll === true ? { replaceAll: true } : {}),
    };
  }
  if (r.kind === "pick_alliance_by_name" && Array.isArray(r.candidates)) {
    return {
      kind: "pick_alliance_by_name",
      tag: String(r.tag),
      candidates: r.candidates as Array<{
        allianceId: string;
        name: string;
        tag: string;
      }>,
    };
  }
  return null;
}

/** Match DISCORD_ALLIANCE_ID to HQ alliances.id (direct id or ashed_alliance_id). */
export function matchAllianceIdEnvValue(
  raw: string,
  candidates: ReadonlyArray<{ id: string; ashedAllianceId: string | null }>,
): string | null {
  const trimmed = raw.trim();
  const byId = candidates.find((row) => row.id === trimmed);
  if (byId) return byId.id;
  const byAshed = candidates.find((row) => row.ashedAllianceId === trimmed);
  return byAshed?.id ?? null;
}

export async function resolveDiscordAllianceId(): Promise<string | null> {
  const raw = process.env.DISCORD_ALLIANCE_ID?.trim();
  if (!raw) return null;

  const db = getDb();
  const [row] = await db
    .select({ id: schema.alliances.id })
    .from(schema.alliances)
    .where(
      or(
        eq(schema.alliances.id, raw),
        eq(schema.alliances.ashedAllianceId, raw),
      ),
    )
    .limit(1);

  return row?.id ?? null;
}

/**
 * Resolves which HQ alliance a Discord guild maps to.
 * Registered guilds use discord_guild_alliances only.
 * Legacy env fallback applies only when guildId matches DISCORD_GUILD_ID.
 */
export function resolveGuildAllianceIdWithLegacyFallback(input: {
  guildId: string | null | undefined;
  registeredAllianceId: string | null;
  legacyAllianceId: string | null;
  legacyGuildId: string | null | undefined;
}): string | null {
  const guildId = input.guildId?.trim() || null;
  const legacyGuildId = input.legacyGuildId?.trim() || null;
  const legacyAllianceId = input.legacyAllianceId?.trim() || null;

  if (guildId) {
    if (input.registeredAllianceId) {
      return input.registeredAllianceId;
    }
    if (legacyAllianceId && legacyGuildId && guildId === legacyGuildId) {
      return legacyAllianceId;
    }
    return null;
  }

  return legacyAllianceId;
}

export async function resolveVrSeasonContext(
  allianceId: string,
): Promise<VrSeasonContext> {
  const [sandbox, effective] = await Promise.all([
    getAllianceVrSandboxState(allianceId),
    getEffectiveSeasonForAlliance(allianceId),
  ]);

  return resolveVrSeasonContextFromParts({
    envSeasonKey: process.env.DISCORD_ALLIANCE_SEASON_KEY,
    effective: {
      seasonKey: effective.seasonKey,
      isPostSeason: effective.isPostSeason,
    },
    sandbox,
  });
}

/** Live season for leaderboards, officer review, and commanders — never sandbox. */
export async function resolveLiveVrSeasonContext(
  allianceId: string,
): Promise<VrSeasonContext> {
  return resolveVrSeasonContextFromParts({
    envSeasonKey: process.env.DISCORD_ALLIANCE_SEASON_KEY,
    effective: await getEffectiveSeasonForAlliance(allianceId),
    sandbox: { enabled: false, seasonKey: null },
  });
}

/** @deprecated Prefer resolveVrSeasonContext */
export async function resolveEffectiveSeasonForVr(
  allianceId: string,
): Promise<VrSeasonContext> {
  return resolveVrSeasonContext(allianceId);
}

export async function resolveSeasonKey(allianceId: string): Promise<string> {
  const { seasonKey } = await resolveLiveVrSeasonContext(allianceId);
  return seasonKey;
}

export async function writeDiscordBotAudit(input: {
  allianceId: string;
  discordUserId?: string | null;
  command: string;
  payload?: unknown;
  result?: unknown;
}): Promise<void> {
  const db = getDb();
  await db.insert(schema.discordBotAudit).values({
    id: nanoid(),
    allianceId: input.allianceId,
    discordUserId: input.discordUserId ?? null,
    command: input.command,
    payloadJson: input.payload ?? null,
    resultJson: input.result ?? null,
  });
}

function parseThpPending(value: unknown): ThpPendingState | null {
  return parseStoredThpPending(value);
}

function parseKillsPending(value: unknown): KillsPendingState | null {
  return parseStoredKillsPending(value);
}

function parseDiscordBotPending(value: unknown): DiscordBotPendingState | null {
  return (
    parsePerformanceNotesPending(value) ??
    parseThpPending(value) ??
    parseKillsPending(value) ??
    parseVrPending(value) ??
    parseLinkPending(value)
  );
}

export async function getDiscordBotPending(
  discordUserId: string,
): Promise<{ allianceId: string; pending: DiscordBotPendingState | null } | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.discordBotPending)
    .where(eq(schema.discordBotPending.discordUserId, discordUserId))
    .limit(1);
  if (!row) return null;
  if (row.expiresAt.getTime() <= Date.now()) {
    await db
      .delete(schema.discordBotPending)
      .where(
        and(
          eq(schema.discordBotPending.discordUserId, discordUserId),
          lte(schema.discordBotPending.expiresAt, new Date()),
        ),
      );
    return null;
  }
  const pending = parseDiscordBotPending(row.pendingJson);
  return { allianceId: row.allianceId, pending };
}

export async function saveDiscordBotPending(
  allianceId: string,
  discordUserId: string,
  pending: DiscordBotPendingState | null,
): Promise<void> {
  const db = getDb();
  if (!pending) {
    await db
      .delete(schema.discordBotPending)
      .where(eq(schema.discordBotPending.discordUserId, discordUserId));
    return;
  }
  const expiresAt = new Date(Date.now() + PENDING_TTL_MS);
  await db
    .insert(schema.discordBotPending)
    .values({
      discordUserId,
      allianceId,
      pendingJson: pending,
      expiresAt,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: schema.discordBotPending.discordUserId,
      set: { allianceId, pendingJson: pending, expiresAt, updatedAt: new Date() },
    });
}

/**
 * Overlay live roster names by default. Last War rematerialize is **opt-in**
 * (`rematerializeFormer: true`). Web callers must pass that flag if they need
 * UID follow; `getDiscordLinkById` rematerializes unless opted out.
 */
export async function listDiscordLinksForUser(
  allianceId: string,
  discordUserId: string,
  options?: { followLiveRoster?: boolean; rematerializeFormer?: boolean },
) {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.discordMemberLinks)
    .where(
      and(
        eq(schema.discordMemberLinks.allianceId, allianceId),
        eq(schema.discordMemberLinks.discordUserId, discordUserId),
      ),
    );
  if (options?.followLiveRoster === false) {
    return rows;
  }
  return hydrateDiscordMemberLinks(rows, {
    rematerializeFormer: options?.rematerializeFormer === true,
  });
}

export async function listDiscordLinksByAlliance(allianceId: string) {
  const db = getDb();
  return db
    .select()
    .from(schema.discordMemberLinks)
    .where(eq(schema.discordMemberLinks.allianceId, allianceId));
}

/** Rematerializes former seats by default (`rematerializeFormer !== false`). */
export async function getDiscordLinkById(
  linkId: string,
  options?: { followLiveRoster?: boolean; rematerializeFormer?: boolean },
) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.discordMemberLinks)
    .where(eq(schema.discordMemberLinks.id, linkId))
    .limit(1);
  if (!row) return null;
  if (options?.followLiveRoster === false) {
    return row;
  }
  return hydrateDiscordMemberLink(row, {
    rematerializeFormer: options?.rematerializeFormer !== false,
  });
}

export async function getLinkedMemberIds(allianceId: string): Promise<Set<string>> {
  const db = getDb();
  const [discordLinks, hqLinks] = await Promise.all([
    listDiscordLinksByAlliance(allianceId),
    db
      .select({ ashedMemberId: schema.hqMemberLinks.ashedMemberId })
      .from(schema.hqMemberLinks)
      .where(eq(schema.hqMemberLinks.allianceId, allianceId)),
  ]);
  const ids = new Set<string>();
  for (const link of discordLinks) {
    ids.add(link.ashedMemberId);
  }
  for (const link of hqLinks) {
    ids.add(link.ashedMemberId);
  }
  return ids;
}

export async function getDiscordLinkByAllianceAndMember(
  allianceId: string,
  ashedMemberId: string,
  tx?: ActivityTransaction,
) {
  const db = tx ?? getDb();
  const [row] = await db
    .select()
    .from(schema.discordMemberLinks)
    .where(
      and(
        eq(schema.discordMemberLinks.allianceId, allianceId),
        eq(schema.discordMemberLinks.ashedMemberId, ashedMemberId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export type LinkDiscordMemberResult =
  | { ok: true; link: typeof schema.discordMemberLinks.$inferSelect; mode: "created" | "updated" | "replaced" }
  | { ok: false; reason: "cap_reached" | "member_linked_to_other_discord" };

async function isGameUidClaimedByOtherDiscordUser(input: {
  allianceId: string;
  discordUserId: string;
  ashedMemberId: string;
  gameUid: string;
}): Promise<boolean> {
  const gameUid = input.gameUid.trim();
  if (!gameUid) return false;

  const db = getDb();
  const [hqLink, hqClaims, discordClaims] = await Promise.all([
    getDiscordHqLink(input.discordUserId),
    db
      .select({
        hqUserId: schema.hqMemberLinks.hqUserId,
        ashedMemberId: schema.hqMemberLinks.ashedMemberId,
      })
      .from(schema.hqMemberLinks)
      .where(
        and(
          eq(schema.hqMemberLinks.allianceId, input.allianceId),
          eq(schema.hqMemberLinks.gameUid, gameUid),
        ),
      ),
    db
      .select({
        discordUserId: schema.discordMemberLinks.discordUserId,
        ashedMemberId: schema.discordMemberLinks.ashedMemberId,
        hqUserId: schema.discordHqLinks.hqUserId,
      })
      .from(schema.discordMemberLinks)
      .leftJoin(
        schema.discordHqLinks,
        eq(
          schema.discordHqLinks.discordUserId,
          schema.discordMemberLinks.discordUserId,
        ),
      )
      .where(
        and(
          eq(schema.discordMemberLinks.allianceId, input.allianceId),
          eq(schema.discordMemberLinks.gameUid, gameUid),
        ),
      ),
  ]);

  return hasConflictingDiscordGameUidClaim({
    discordUserId: input.discordUserId,
    hqUserId: hqLink?.hqUserId ?? null,
    ashedMemberId: input.ashedMemberId,
    hqClaims,
    discordClaims,
  });
}

export async function linkDiscordMember(input: {
  allianceId: string;
  discordUserId: string;
  discordUsername?: string | null;
  ashedMemberId: string;
  memberDisplayName?: string | null;
  gameUid: string;
  replaceAll?: boolean;
  /** Last War portrait from the lookup that authorized this link. */
  gameAvatarUrl?: string | null;
}): Promise<LinkDiscordMemberResult> {
  const db = getDb();
  const now = new Date();

  if (await isGameUidClaimedByOtherDiscordUser(input)) {
    return { ok: false, reason: "member_linked_to_other_discord" };
  }

  return withGameUidClaimLock(input.gameUid, async () => {
    // Alliance-scoped unique indexes do not cover cross-alliance hijacks.
    if (
      await isGameUidClaimedByOtherPrincipal({
        gameUid: input.gameUid,
        discordUserId: input.discordUserId,
      })
    ) {
      return { ok: false, reason: "member_linked_to_other_discord" };
    }

    const discordHqLink = await getDiscordHqLink(input.discordUserId);
    if (
      await isCommanderReservedByPendingClaim({
        allianceId: input.allianceId,
        ashedMemberId: input.ashedMemberId,
        allowedHqUserId: discordHqLink?.hqUserId ?? null,
      })
    ) {
      return { ok: false, reason: "member_linked_to_other_discord" };
    }

    // Occupancy must be checked before any replaceAll wipe. Deleting the caller's
    // seats first then failing on an occupied target permanently orphans Discord
    // commanders (and frees them for sniping).
    const existingMemberLink = await getDiscordLinkByAllianceAndMember(
      input.allianceId,
      input.ashedMemberId,
    );
    if (
      existingMemberLink &&
      existingMemberLink.discordUserId !== input.discordUserId
    ) {
      return { ok: false, reason: "member_linked_to_other_discord" };
    }

    const userLinks = await listDiscordLinksForUser(
      input.allianceId,
      input.discordUserId,
      { followLiveRoster: false },
    );
    const existingPair = userLinks.find(
      (row) => row.ashedMemberId === input.ashedMemberId,
    );
    const homeServerBeforeLink =
      (await resolveCommanderByUid(input.gameUid))?.gameServerNumber ?? null;

    try {
      if (existingPair) {
      const row = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(schema.discordMemberLinks)
          .set({
            memberDisplayName: input.memberDisplayName ?? null,
            gameUid: input.gameUid,
            discordUsername: input.discordUsername ?? null,
            updatedAt: now,
          })
          .where(eq(schema.discordMemberLinks.id, existingPair.id))
          .returning();
        if (input.replaceAll) {
          await tx
            .delete(schema.discordMemberLinks)
            .where(
              and(
                eq(schema.discordMemberLinks.allianceId, input.allianceId),
                eq(schema.discordMemberLinks.discordUserId, input.discordUserId),
                ne(schema.discordMemberLinks.ashedMemberId, input.ashedMemberId),
              ),
            );
        }
        return updated;
      });
      await denormalizeGameUidOnMember({
        allianceId: input.allianceId,
        ashedMemberId: input.ashedMemberId,
        gameUid: input.gameUid,
      });
      await openMemberAllianceTenure({
        allianceId: input.allianceId,
        ashedMemberId: input.ashedMemberId,
        gameUid: input.gameUid,
      });
      await syncCommanderIdentityFromMemberLink({
        allianceId: input.allianceId,
        ashedMemberId: input.ashedMemberId,
        gameUid: input.gameUid,
        memberDisplayName: input.memberDisplayName,
        homeServerBeforeLink,
        gameAvatarUrl: input.gameAvatarUrl,
      });
      return { ok: true, link: row!, mode: input.replaceAll ? "replaced" : "updated" };
    }

    // replaceAll briefly exceeds the soft cap (insert target, then prune others).
    if (!input.replaceAll && userLinks.length >= MAX_DISCORD_LINKS_PER_USER) {
      return { ok: false, reason: "cap_reached" };
    }

    const row = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(schema.discordMemberLinks)
        .values({
          id: nanoid(),
          allianceId: input.allianceId,
          discordUserId: input.discordUserId,
          discordUsername: input.discordUsername ?? null,
          ashedMemberId: input.ashedMemberId,
          memberDisplayName: input.memberDisplayName ?? null,
          gameUid: input.gameUid,
          linkedAt: now,
          updatedAt: now,
        })
        .returning();
      // Prune only after the new seat commits. A unique conflict on insert rolls
      // the transaction back so prior Discord links are preserved.
      if (input.replaceAll) {
        await tx
          .delete(schema.discordMemberLinks)
          .where(
            and(
              eq(schema.discordMemberLinks.allianceId, input.allianceId),
              eq(schema.discordMemberLinks.discordUserId, input.discordUserId),
              ne(schema.discordMemberLinks.ashedMemberId, input.ashedMemberId),
            ),
          );
      }
      return inserted;
    });

    await denormalizeGameUidOnMember({
      allianceId: input.allianceId,
      ashedMemberId: input.ashedMemberId,
      gameUid: input.gameUid,
    });
    await openMemberAllianceTenure({
      allianceId: input.allianceId,
      ashedMemberId: input.ashedMemberId,
      gameUid: input.gameUid,
      joinedAt: now,
    });
    await syncCommanderIdentityFromMemberLink({
      allianceId: input.allianceId,
      ashedMemberId: input.ashedMemberId,
      gameUid: input.gameUid,
      memberDisplayName: input.memberDisplayName,
      joinedAt: now,
      homeServerBeforeLink,
      gameAvatarUrl: input.gameAvatarUrl,
    });

    return {
      ok: true,
      link: row!,
      mode: input.replaceAll ? "replaced" : "created",
    };
    } catch (error) {
      // Concurrent Discord/web links can both pass the claim check; the unique
      // index on (alliance_id, game_uid) is the authoritative gate.
      if (isMemberLinkGameUidUniqueViolation(error)) {
        return { ok: false, reason: "member_linked_to_other_discord" };
      }
      throw error;
    }
  });
}

/** @deprecated Use linkDiscordMember — kept for admin paths that expect upsert semantics. */
export async function upsertDiscordMemberLink(input: {
  allianceId: string;
  discordUserId: string;
  discordUsername?: string | null;
  ashedMemberId: string;
  memberDisplayName?: string | null;
  gameUid: string;
}) {
  const result = await linkDiscordMember(input);
  if (!result.ok) {
    throw new Error(result.reason);
  }
  return result.link;
}

export async function deleteDiscordMemberLinksForUser(
  allianceId: string,
  discordUserId: string,
  ashedMemberId?: string,
): Promise<number> {
  const db = getDb();
  const conditions = [
    eq(schema.discordMemberLinks.allianceId, allianceId),
    eq(schema.discordMemberLinks.discordUserId, discordUserId),
  ];
  if (ashedMemberId) {
    conditions.push(eq(schema.discordMemberLinks.ashedMemberId, ashedMemberId));
  }
  const deleted = await db
    .delete(schema.discordMemberLinks)
    .where(and(...conditions))
    .returning({ id: schema.discordMemberLinks.id });
  return deleted.length;
}

export type AllianceSeasonVrLeaderboardRow = {
  id: string;
  commanderId: string;
  allianceId: string;
  ashedMemberId: string;
  seasonKey: string;
  highestBaseVr: number;
  instituteLevel: number | null;
  flaggedAt: Date | null;
  flagReason: string | null;
  updatedByDiscordUserId: string | null;
  updatedByHqUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export async function resolveCommanderIdForMember(
  allianceId: string,
  ashedMemberId: string,
): Promise<string | null> {
  const commander = await getCommanderByAshedMemberId(ashedMemberId, allianceId);
  return commander?.commanderId ?? null;
}

export async function getCommanderSeasonHigh(
  commanderId: string,
  seasonKey: string,
  tx?: ActivityTransaction,
): Promise<number | null> {
  const db = tx ?? getDb();
  const [row] = await db
    .select({ highestBaseVr: schema.commanderSeasonVr.highestBaseVr })
    .from(schema.commanderSeasonVr)
    .where(
      and(
        eq(schema.commanderSeasonVr.commanderId, commanderId),
        eq(schema.commanderSeasonVr.seasonKey, seasonKey),
      ),
    )
    .limit(1);
  return row?.highestBaseVr ?? null;
}

export async function getCommanderSeasonVrRow(
  commanderId: string,
  seasonKey: string,
) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.commanderSeasonVr)
    .where(
      and(
        eq(schema.commanderSeasonVr.commanderId, commanderId),
        eq(schema.commanderSeasonVr.seasonKey, seasonKey),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function getMemberSeasonHigh(
  allianceId: string,
  ashedMemberId: string,
  seasonKey: string,
): Promise<number | null> {
  const commanderId = await resolveCommanderIdForMember(
    allianceId,
    ashedMemberId,
  );
  if (!commanderId) return null;
  return getCommanderSeasonHigh(commanderId, seasonKey);
}

export async function listAllianceSeasonVrForLeaderboard(
  allianceId: string,
  seasonKey: string,
  tx?: ActivityTransaction,
): Promise<AllianceSeasonVrLeaderboardRow[]> {
  const db = tx ?? getDb();
  const rows = await db
    .select({
      id: schema.commanderSeasonVr.id,
      commanderId: schema.commanderSeasonVr.commanderId,
      ashedMemberId: schema.commanderAllianceMemberships.ashedMemberId,
      seasonKey: schema.commanderSeasonVr.seasonKey,
      highestBaseVr: schema.commanderSeasonVr.highestBaseVr,
      instituteLevel: schema.commanderSeasonVr.instituteLevel,
      flaggedAt: schema.commanderSeasonVr.flaggedAt,
      flagReason: schema.commanderSeasonVr.flagReason,
      updatedByDiscordUserId: schema.commanderSeasonVr.updatedByDiscordUserId,
      updatedByHqUserId: schema.commanderSeasonVr.updatedByHqUserId,
      createdAt: schema.commanderSeasonVr.createdAt,
      updatedAt: schema.commanderSeasonVr.updatedAt,
    })
    .from(schema.commanderSeasonVr)
    .innerJoin(
      schema.commanderAllianceMemberships,
      and(
        eq(
          schema.commanderAllianceMemberships.commanderId,
          schema.commanderSeasonVr.commanderId,
        ),
        eq(schema.commanderAllianceMemberships.allianceId, allianceId),
        isNull(schema.commanderAllianceMemberships.leftAt),
      ),
    )
    .where(eq(schema.commanderSeasonVr.seasonKey, seasonKey))
    .orderBy(desc(schema.commanderSeasonVr.highestBaseVr));

  return rows.map((row) => ({
    ...row,
    allianceId,
  }));
}

export async function countSeasonReporters(
  allianceId: string,
  seasonKey: string,
): Promise<number> {
  const allianceRows = await listAllianceSeasonVrForLeaderboard(
    allianceId,
    seasonKey,
  );
  return allianceRows.length;
}

/**
 * Active roster members (`alliance_members.status != former`, non-empty name)
 * with open membership and season VR `highest_base_vr > 0`.
 *
 * Must match `fetchNativeVrTopScorers` eligibility — Top VR scope unlock uses
 * this count against the same population the wheel draws from.
 */
export async function countAllianceSeasonVrReporters(
  allianceId: string,
  seasonKey: string,
  db: ReturnType<typeof getDb> | import("@/lib/time-off/availability.server").AvailabilityTransaction = getDb(),
): Promise<number> {
  const [row] = await db
    .select({
      count: sql<number>`cast(count(*) as integer)`,
    })
    .from(schema.commanderSeasonVr)
    .innerJoin(
      schema.commanderAllianceMemberships,
      and(
        eq(
          schema.commanderAllianceMemberships.commanderId,
          schema.commanderSeasonVr.commanderId,
        ),
        eq(schema.commanderAllianceMemberships.allianceId, allianceId),
        isNull(schema.commanderAllianceMemberships.leftAt),
      ),
    )
    .innerJoin(
      schema.allianceMembers,
      and(
        eq(schema.allianceMembers.allianceId, allianceId),
        eq(
          schema.allianceMembers.ashedMemberId,
          schema.commanderAllianceMemberships.ashedMemberId,
        ),
        ne(schema.allianceMembers.status, "former"),
        sql`length(trim(${schema.allianceMembers.currentName})) > 0`,
      ),
    )
    .where(
      and(
        eq(schema.commanderSeasonVr.seasonKey, seasonKey),
        gt(schema.commanderSeasonVr.highestBaseVr, 0),
      ),
    );

  return row?.count ?? 0;
}

export async function listSeasonVrRows(
  allianceId: string,
  seasonKey: string,
  tx?: ActivityTransaction,
) {
  const allianceRows = await listAllianceSeasonVrForLeaderboard(
    allianceId,
    seasonKey,
    tx,
  );
  return allianceRows.map((row) => ({
    id: row.id,
    allianceId: row.allianceId,
    ashedMemberId: row.ashedMemberId,
    seasonKey: row.seasonKey,
    highestBaseVr: row.highestBaseVr,
    instituteLevel: row.instituteLevel,
    flaggedAt: row.flaggedAt,
    flagReason: row.flagReason,
    updatedByDiscordUserId: row.updatedByDiscordUserId,
    updatedByHqUserId: row.updatedByHqUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

/**
 * Locks one commander's season VR state: `commanders` row first, then the
 * `commander_season_vr` summary row (when present). Every writer of season VR
 * summaries/events must lock through here so self-submit and officer history
 * edits cannot diverge in lock order. Returns null when the commander is gone.
 */
async function lockCommanderSeasonVrRows(
  tx: ActivityTransaction,
  commanderId: string,
  seasonKey: string,
): Promise<{ highestBaseVr: number | null } | null> {
  const [commander] = await tx
    .select({ id: schema.commanders.id })
    .from(schema.commanders)
    .where(eq(schema.commanders.id, commanderId))
    .limit(1)
    .for("update");
  if (!commander) return null;

  const [current] = await tx
    .select({ highestBaseVr: schema.commanderSeasonVr.highestBaseVr })
    .from(schema.commanderSeasonVr)
    .where(
      and(
        eq(schema.commanderSeasonVr.commanderId, commanderId),
        eq(schema.commanderSeasonVr.seasonKey, seasonKey),
      ),
    )
    .limit(1)
    .for("update");
  return { highestBaseVr: current?.highestBaseVr ?? null };
}

export async function upsertCommanderSeasonVr(input: {
  commanderId: string;
  allianceId: string;
  ashedMemberId: string;
  seasonKey: string;
  baseVr: number;
  instituteLevel?: number | null;
  discordUserId?: string | null;
  hqUserId?: string | null;
  flagReason?: string | null;
  eventSource?: VrEventSource;
  activity?: VrSubmissionActivity;
}): Promise<boolean> {
  return withActivityTransaction(async (db) => {
    const activityInput = input.activity;
    const activity = activityInput
      ? await captureActivityContext(db, {
          eventKey: "vr.submitted",
          identity: activityInput.identity,
          alliance: { kind: "hq", id: input.allianceId },
          actingMemberId: input.ashedMemberId,
          method: "manual",
        })
      : null;
    if (
      activity &&
      activityInput &&
      (!input.allianceId ||
        !input.ashedMemberId ||
        activity.actor.commanderId !== input.commanderId ||
        input.eventSource !== activityInput.identity.kind ||
        !(
          activityInput.expectedPreviousBaseVr === null ||
          (Number.isInteger(activityInput.expectedPreviousBaseVr) &&
            activityInput.expectedPreviousBaseVr >= 0)
        ) ||
        (activityInput.identity.kind === "web" &&
          (input.hqUserId !== activity.actor.hqUserId ||
            activityInput.identity.principal.currentAllianceId !==
              input.allianceId)) ||
        (activityInput.identity.kind === "discord" &&
          input.discordUserId !== activity.actor.discordUserId))
    ) {
      throw new ActivityWriteError({
        eventKey: "vr.submitted",
        failureCategory: "validation",
      });
    }

    const expectedPrevious = activityInput
      ? activityInput.expectedPreviousBaseVr
      : await getCommanderSeasonHigh(input.commanderId, input.seasonKey, db);

    if (activityInput?.pending) {
      const expectedPending = activityInput.pending.expected;
      if (
        activityInput.pending.required &&
        expectedPending.kind === "anomaly_confirm" &&
        expectedPending.seasonKey !== input.seasonKey
      ) {
        throw new VrPendingChangedError();
      }
      const expectedJson = JSON.stringify(expectedPending);
      const consumed =
        activityInput.identity.kind === "web"
          ? await db
              .delete(schema.hqVrPending)
              .where(
                and(
                  eq(schema.hqVrPending.allianceId, input.allianceId),
                  eq(schema.hqVrPending.hqUserId, input.hqUserId!),
                  gt(schema.hqVrPending.expiresAt, new Date()),
                  sql`${schema.hqVrPending.pendingJson} = ${expectedJson}::jsonb`,
                ),
              )
              .returning()
          : await db
              .delete(schema.discordBotPending)
              .where(
                and(
                  eq(
                    schema.discordBotPending.discordUserId,
                    input.discordUserId!,
                  ),
                  eq(schema.discordBotPending.allianceId, input.allianceId),
                  gt(schema.discordBotPending.expiresAt, new Date()),
                  sql`${schema.discordBotPending.pendingJson} = ${expectedJson}::jsonb`,
                ),
              )
              .returning();
      if (consumed.length === 0 && activityInput.pending.required) {
        throw new VrPendingChangedError();
      }
    }

    const now = new Date();
    const locked = await lockCommanderSeasonVrRows(
      db,
      input.commanderId,
      input.seasonKey,
    );
    if (!locked) {
      throw new Error("commander_required_for_vr");
    }
    const previousBaseVr = locked.highestBaseVr;

    if (
      activityInput &&
      (!validateBaseVrForSeason(input.seasonKey, input.baseVr).ok ||
        (previousBaseVr !== null &&
          (input.baseVr <
            maxAllowedDowngradeForSeason(input.seasonKey, previousBaseVr) ||
            !shouldApplySeasonVrWrite({
              incomingBaseVr: input.baseVr,
              storedHighestBaseVr: previousBaseVr,
              expectedPreviousBaseVr: expectedPrevious,
            }))))
    ) {
      throw new VrSubmissionChangedError();
    }
    if (activityInput && previousBaseVr === input.baseVr) {
      return false;
    }

    const instituteLevel =
      input.instituteLevel ??
      coerceInstituteLevelFromBaseVr(input.seasonKey, input.baseVr);
    const rows = await listSeasonVrRows(input.allianceId, input.seasonKey, db);
    const peerMax = peerMaxExcludingMember(rows, input.ashedMemberId);
    const peerMaxLevel = peerMaxInstituteLevelExcludingMember(
      rows,
      input.ashedMemberId,
      input.seasonKey,
    );
    const flagReason =
      input.flagReason ??
      (shouldAnomalyConfirm({
        seasonKey: input.seasonKey,
        proposedVr: input.baseVr,
        proposedLevel: instituteLevel,
        reporterCount: rows.length,
        peerMax,
        peerMaxLevel,
      })
        ? buildFlagReason(
            input.seasonKey,
            input.baseVr,
            peerMax,
            instituteLevel,
            peerMaxLevel,
          )
        : null);

    // Atomic conflict resolution: never let a stale lower write clobber a
    // concurrent higher season high. Intentional downgrades apply only when the
    // stored high still matches the caller's pre-read (see shouldApplySeasonVrWrite).
    const applyIncoming = sql`
    (${input.baseVr} >= ${schema.commanderSeasonVr.highestBaseVr})
    OR (
      ${expectedPrevious}::int IS NOT NULL
      AND ${schema.commanderSeasonVr.highestBaseVr} = ${expectedPrevious}
    )
  `;

    const [written] = await db
      .insert(schema.commanderSeasonVr)
      .values({
        id: nanoid(),
        commanderId: input.commanderId,
        seasonKey: input.seasonKey,
        highestBaseVr: input.baseVr,
        instituteLevel,
        updatedByDiscordUserId: input.discordUserId ?? null,
        updatedByHqUserId: input.hqUserId ?? null,
        flaggedAt: flagReason ? now : null,
        flagReason,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          schema.commanderSeasonVr.commanderId,
          schema.commanderSeasonVr.seasonKey,
        ],
        set: {
          highestBaseVr: sql`
            CASE
              WHEN ${applyIncoming} THEN ${input.baseVr}
              ELSE ${schema.commanderSeasonVr.highestBaseVr}
            END
          `,
          instituteLevel: sql`
            CASE
              WHEN ${applyIncoming} THEN ${instituteLevel}
              ELSE ${schema.commanderSeasonVr.instituteLevel}
            END
          `,
          updatedByDiscordUserId: sql`
            CASE
              WHEN ${applyIncoming} THEN ${input.discordUserId ?? null}
              ELSE ${schema.commanderSeasonVr.updatedByDiscordUserId}
            END
          `,
          updatedByHqUserId: sql`
            CASE
              WHEN ${applyIncoming} THEN ${input.hqUserId ?? null}
              ELSE ${schema.commanderSeasonVr.updatedByHqUserId}
            END
          `,
          updatedAt: sql`
            CASE
              WHEN ${applyIncoming} THEN ${now.toISOString()}::timestamptz
              ELSE ${schema.commanderSeasonVr.updatedAt}
            END
          `,
          flaggedAt: sql`
            CASE
              WHEN ${applyIncoming} THEN ${flagReason ? now.toISOString() : null}::timestamptz
              ELSE ${schema.commanderSeasonVr.flaggedAt}
            END
          `,
          flagReason: sql`
            CASE
              WHEN ${applyIncoming} THEN ${flagReason}
              ELSE ${schema.commanderSeasonVr.flagReason}
            END
          `,
        },
      })
      .returning({
        highestBaseVr: schema.commanderSeasonVr.highestBaseVr,
      });

    if (activityInput && written?.highestBaseVr !== input.baseVr) {
      throw new VrSubmissionChangedError();
    }

    const applied =
      written?.highestBaseVr === input.baseVr &&
      previousBaseVr !== input.baseVr;
    if (input.eventSource && applied) {
      const historyId = nanoid();
      await db.insert(schema.commanderSeasonVrEvents).values({
        id: historyId,
        commanderId: input.commanderId,
        seasonKey: input.seasonKey,
        baseVr: input.baseVr,
        instituteLevel,
        previousBaseVr,
        source: input.eventSource,
        allianceId: input.allianceId,
        reportedByHqUserId: input.hqUserId ?? null,
        reportedByDiscordUserId: input.discordUserId ?? null,
        createdAt: now,
      });
      if (activity) {
        await appendActivityEvent(db, {
          ...activity,
          eventKey: "vr.submitted",
          occurredAt: now,
          source: { namespace: "commander-season-vr-events", key: historyId },
          severity: "update",
          payload: {
            value: String(input.baseVr),
            previousValue:
              previousBaseVr === null ? null : String(previousBaseVr),
          },
        });
      }
    }
    return applied;
  });
}

export async function upsertMemberSeasonVr(input: {
  allianceId: string;
  ashedMemberId: string;
  seasonKey: string;
  baseVr: number;
  instituteLevel?: number | null;
  discordUserId?: string | null;
  hqUserId?: string | null;
  flagReason?: string | null;
  eventSource?: VrEventSource;
  commanderId?: string | null;
  activity?: VrSubmissionActivity;
}): Promise<boolean> {
  const commanderId =
    input.commanderId ??
    (await resolveCommanderIdForMember(input.allianceId, input.ashedMemberId));
  if (!commanderId) {
    throw new Error("commander_required_for_vr");
  }
  return upsertCommanderSeasonVr({
    ...input,
    commanderId,
  });
}

export async function listCommanderSeasonVrEvents(
  commanderId: string,
  seasonKey: string,
  tx?: ActivityTransaction,
) {
  const db = tx ?? getDb();
  return db
    .select()
    .from(schema.commanderSeasonVrEvents)
    .where(
      and(
        eq(schema.commanderSeasonVrEvents.commanderId, commanderId),
        eq(schema.commanderSeasonVrEvents.seasonKey, seasonKey),
      ),
    )
    .orderBy(asc(schema.commanderSeasonVrEvents.createdAt));
}

/**
 * Caller must hold `commanders` FOR UPDATE (and the season summary row when
 * present) on `db` so concurrent self-submit cannot insert a higher event
 * between the event read and the blind summary overwrite.
 */
async function recomputeCommanderSeasonSummaryFromEvents(
  db: ActivityTransaction,
  commanderId: string,
  seasonKey: string,
  hqUserId: string | null,
): Promise<void> {
  const events = await listCommanderSeasonVrEvents(commanderId, seasonKey, db);
  if (events.length === 0) {
    await db
      .delete(schema.commanderSeasonVr)
      .where(
        and(
          eq(schema.commanderSeasonVr.commanderId, commanderId),
          eq(schema.commanderSeasonVr.seasonKey, seasonKey),
        ),
      );
    return;
  }

  const best = events.reduce((a, b) =>
    b.baseVr > a.baseVr ||
    (b.baseVr === a.baseVr && b.createdAt.getTime() > a.createdAt.getTime())
      ? b
      : a,
  );
  const instituteLevel =
    best.instituteLevel ??
    coerceInstituteLevelFromBaseVr(seasonKey, best.baseVr);
  const now = new Date();

  await db
    .insert(schema.commanderSeasonVr)
    .values({
      id: nanoid(),
      commanderId,
      seasonKey,
      highestBaseVr: best.baseVr,
      instituteLevel,
      flaggedAt: null,
      flagReason: null,
      updatedByDiscordUserId: null,
      updatedByHqUserId: hqUserId,
      createdAt: events[0]!.createdAt,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        schema.commanderSeasonVr.commanderId,
        schema.commanderSeasonVr.seasonKey,
      ],
      set: {
        highestBaseVr: best.baseVr,
        instituteLevel,
        flaggedAt: null,
        flagReason: null,
        updatedByHqUserId: hqUserId,
        updatedAt: now,
      },
    });
}

export async function updateCommanderSeasonVrEvent(input: {
  eventId: string;
  allianceId: string;
  instituteLevel: number;
  baseVr: number;
  hqUserId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(schema.commanderSeasonVrEvents)
      .where(eq(schema.commanderSeasonVrEvents.id, input.eventId))
      .limit(1);
    if (!event) return { ok: false, error: "Event not found." };

    const membership = await tx
      .select({
        ashedMemberId: schema.commanderAllianceMemberships.ashedMemberId,
      })
      .from(schema.commanderAllianceMemberships)
      .where(
        and(
          eq(
            schema.commanderAllianceMemberships.commanderId,
            event.commanderId,
          ),
          eq(schema.commanderAllianceMemberships.allianceId, input.allianceId),
          isNull(schema.commanderAllianceMemberships.leftAt),
        ),
      )
      .limit(1);
    if (!membership[0]) return { ok: false, error: "Event not found." };

    const locked = await lockCommanderSeasonVrRows(
      tx,
      event.commanderId,
      event.seasonKey,
    );
    if (!locked) return { ok: false, error: "Event not found." };

    await tx
      .update(schema.commanderSeasonVrEvents)
      .set({
        baseVr: input.baseVr,
        instituteLevel: input.instituteLevel,
      })
      .where(eq(schema.commanderSeasonVrEvents.id, input.eventId));

    await recomputeCommanderSeasonSummaryFromEvents(
      tx,
      event.commanderId,
      event.seasonKey,
      input.hqUserId,
    );
    return { ok: true };
  });
}

export async function deleteCommanderSeasonVrEvent(input: {
  eventId: string;
  allianceId: string;
  hqUserId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(schema.commanderSeasonVrEvents)
      .where(eq(schema.commanderSeasonVrEvents.id, input.eventId))
      .limit(1);
    if (!event) return { ok: false, error: "Event not found." };

    const membership = await tx
      .select({
        ashedMemberId: schema.commanderAllianceMemberships.ashedMemberId,
      })
      .from(schema.commanderAllianceMemberships)
      .where(
        and(
          eq(
            schema.commanderAllianceMemberships.commanderId,
            event.commanderId,
          ),
          eq(schema.commanderAllianceMemberships.allianceId, input.allianceId),
          isNull(schema.commanderAllianceMemberships.leftAt),
        ),
      )
      .limit(1);
    if (!membership[0]) return { ok: false, error: "Event not found." };

    const locked = await lockCommanderSeasonVrRows(
      tx,
      event.commanderId,
      event.seasonKey,
    );
    if (!locked) return { ok: false, error: "Event not found." };

    await tx
      .delete(schema.commanderSeasonVrEvents)
      .where(eq(schema.commanderSeasonVrEvents.id, input.eventId));

    await recomputeCommanderSeasonSummaryFromEvents(
      tx,
      event.commanderId,
      event.seasonKey,
      input.hqUserId,
    );
    return { ok: true };
  });
}

export async function listCommanderSeasonVrEventsBulk(
  commanderIds: string[],
  seasonKey: string,
) {
  if (commanderIds.length === 0) return [];
  const db = getDb();
  return db
    .select()
    .from(schema.commanderSeasonVrEvents)
    .where(
      and(
        inArray(schema.commanderSeasonVrEvents.commanderId, commanderIds),
        eq(schema.commanderSeasonVrEvents.seasonKey, seasonKey),
      ),
    )
    .orderBy(asc(schema.commanderSeasonVrEvents.createdAt));
}

export async function listMemberSeasonVrEvents(
  allianceId: string,
  seasonKey: string,
  ashedMemberId: string,
) {
  const commanderId = await resolveCommanderIdForMember(
    allianceId,
    ashedMemberId,
  );
  if (!commanderId) return [];

  const commanderEvents = await listCommanderSeasonVrEvents(
    commanderId,
    seasonKey,
  );
  return commanderEvents.map((event) => ({
    id: event.id,
    allianceId: event.allianceId ?? allianceId,
    seasonKey: event.seasonKey,
    ashedMemberId,
    baseVr: event.baseVr,
    instituteLevel: event.instituteLevel,
    previousBaseVr: event.previousBaseVr,
    source: event.source,
    reportedByHqUserId: event.reportedByHqUserId,
    reportedByDiscordUserId: event.reportedByDiscordUserId,
    createdAt: event.createdAt,
  }));
}

export async function getHqVrPending(
  allianceId: string,
  hqUserId: string,
): Promise<VrPendingState | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.hqVrPending)
    .where(
      and(
        eq(schema.hqVrPending.allianceId, allianceId),
        eq(schema.hqVrPending.hqUserId, hqUserId),
      ),
    )
    .limit(1);
  if (!row) return null;
  if (row.expiresAt.getTime() <= Date.now()) {
    await db
      .delete(schema.hqVrPending)
      .where(
        and(
          eq(schema.hqVrPending.allianceId, allianceId),
          eq(schema.hqVrPending.hqUserId, hqUserId),
        ),
      );
    return null;
  }
  return parseVrPending(row.pendingJson);
}

export async function saveHqVrPending(
  allianceId: string,
  hqUserId: string,
  pending: VrPendingState | null,
): Promise<void> {
  const db = getDb();
  if (!pending) {
    await db
      .delete(schema.hqVrPending)
      .where(
        and(
          eq(schema.hqVrPending.allianceId, allianceId),
          eq(schema.hqVrPending.hqUserId, hqUserId),
        ),
      );
    return;
  }
  const expiresAt = new Date(Date.now() + PENDING_TTL_MS);
  await db
    .insert(schema.hqVrPending)
    .values({
      allianceId,
      hqUserId,
      pendingJson: pending,
      expiresAt,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [schema.hqVrPending.allianceId, schema.hqVrPending.hqUserId],
      set: { pendingJson: pending, expiresAt, updatedAt: new Date() },
    });
}

export async function purgeExpiredHqVrPending(): Promise<number> {
  const db = getDb();
  const deleted = await db
    .delete(schema.hqVrPending)
    .where(lt(schema.hqVrPending.expiresAt, new Date()))
    .returning({ hqUserId: schema.hqVrPending.hqUserId });
  return deleted.length;
}

export async function listLeaderboardRows(allianceId: string, seasonKey: string) {
  const allianceRows = await listAllianceSeasonVrForLeaderboard(
    allianceId,
    seasonKey,
  );
  return allianceRows.map((row) => ({
    id: row.id,
    allianceId: row.allianceId,
    ashedMemberId: row.ashedMemberId,
    seasonKey: row.seasonKey,
    highestBaseVr: row.highestBaseVr,
    instituteLevel: row.instituteLevel,
    flaggedAt: row.flaggedAt,
    flagReason: row.flagReason,
    updatedByDiscordUserId: row.updatedByDiscordUserId,
    updatedByHqUserId: row.updatedByHqUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export async function listWeeklyPassActiveByAlliance(
  allianceId: string,
): Promise<Map<string, boolean>> {
  const db = getDb();
  const rows = await db
    .select({
      ashedMemberId: schema.commanderAllianceMemberships.ashedMemberId,
      weeklyPassActive: schema.commanders.weeklyPassActive,
    })
    .from(schema.commanderAllianceMemberships)
    .innerJoin(
      schema.commanders,
      eq(schema.commanderAllianceMemberships.commanderId, schema.commanders.id),
    )
    .where(eq(schema.commanderAllianceMemberships.allianceId, allianceId));

  return new Map(
    rows.map((row) => [row.ashedMemberId, row.weeklyPassActive]),
  );
}

export async function listWarRankVrBonusByAlliance(
  allianceId: string,
): Promise<Map<string, number>> {
  const db = getDb();
  const rows = await db
    .select({
      ashedMemberId: schema.commanderAllianceMemberships.ashedMemberId,
      warRankVrBonus: schema.commanders.warRankVrBonus,
    })
    .from(schema.commanderAllianceMemberships)
    .innerJoin(
      schema.commanders,
      eq(schema.commanderAllianceMemberships.commanderId, schema.commanders.id),
    )
    .where(eq(schema.commanderAllianceMemberships.allianceId, allianceId));

  return new Map(rows.map((row) => [row.ashedMemberId, row.warRankVrBonus]));
}

export async function getCommanderByAshedMemberId(
  ashedMemberId: string,
  allianceId: string,
): Promise<{
  commanderId: string;
  weeklyPassActive: boolean;
  warRankVrBonus: number;
} | null> {
  const db = getDb();
  const [row] = await db
    .select({
      commanderId: schema.commanderAllianceMemberships.commanderId,
      weeklyPassActive: schema.commanders.weeklyPassActive,
      warRankVrBonus: schema.commanders.warRankVrBonus,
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
  return row ?? null;
}

export class WeeklyPassPendingChangedError extends Error {
  constructor() {
    super("weekly_pass_pending_changed");
    this.name = "WeeklyPassPendingChangedError";
  }
}

export class WeeklyPassTargetChangedError extends Error {
  constructor() {
    super("weekly_pass_target_changed");
    this.name = "WeeklyPassTargetChangedError";
  }
}

export type WeeklyPassPending = Extract<
  VrPendingState,
  { kind: "weekly_pass_pick_character" }
>;

export type WeeklyPassActivity = {
  identity: Exclude<ActivityIdentity, { kind: "automation" }>;
  pending?: { expected: WeeklyPassPending; required: boolean; linkId: string };
};

export async function setWeeklyPass(input: {
  commanderId: string;
  allianceId: string;
  ashedMemberId: string;
  active: boolean;
  source: "self" | "officer";
  activity: WeeklyPassActivity;
}): Promise<boolean> {
  return withActivityTransaction(async (tx) => {
    const { identity, pending } = input.activity;
    const eventKey = "member.weekly_pass_updated" as const;
    if (
      (identity.kind === "web" &&
        identity.principal.currentAllianceId !== input.allianceId) ||
      (input.source === "officer" &&
        (identity.kind !== "web" ||
          (!identity.principal.permissions.has("members:write") &&
            !identity.principal.isPlatformMaintainer)))
    ) {
      throw new ActivityWriteError({
        eventKey,
        failureCategory: "validation",
      });
    }
    const activity = await captureActivityContext(tx, {
      eventKey,
      identity,
      alliance: { kind: "hq", id: input.allianceId },
      actingMemberId: input.source === "self" ? input.ashedMemberId : null,
      method: "manual",
    });
    if (
      input.source === "self" &&
      activity.actor.commanderId !== input.commanderId
    ) {
      throw new ActivityWriteError({
        eventKey,
        failureCategory: "validation",
      });
    }
    if (pending) {
      if (
        identity.kind !== "discord" ||
        (pending.required &&
          (pending.expected.active !== input.active ||
            !pending.expected.linkIds.includes(pending.linkId)))
      ) {
        throw new WeeklyPassPendingChangedError();
      }
      const [link] = await tx
        .select({ id: schema.discordMemberLinks.id })
        .from(schema.discordMemberLinks)
        .where(
          and(
            eq(schema.discordMemberLinks.id, pending.linkId),
            eq(schema.discordMemberLinks.discordUserId, identity.discordUserId),
            eq(schema.discordMemberLinks.allianceId, input.allianceId),
            eq(schema.discordMemberLinks.ashedMemberId, input.ashedMemberId),
          ),
        )
        .limit(1)
        .for("share");
      if (!link) throw new WeeklyPassPendingChangedError();
      const consumed = await tx
        .delete(schema.discordBotPending)
        .where(
          and(
            eq(schema.discordBotPending.discordUserId, identity.discordUserId),
            eq(schema.discordBotPending.allianceId, input.allianceId),
            gt(schema.discordBotPending.expiresAt, new Date()),
            sql`${schema.discordBotPending.pendingJson} = ${JSON.stringify(pending.expected)}::jsonb`,
          ),
        )
        .returning({ id: schema.discordBotPending.discordUserId });
      if (pending.required && consumed.length === 0) {
        throw new WeeklyPassPendingChangedError();
      }
    }
    const [current] = await tx
      .select({
        active: schema.commanders.weeklyPassActive,
        source: schema.commanders.weeklyPassSource,
      })
      .from(schema.commanders)
      .innerJoin(
        schema.commanderAllianceMemberships,
        eq(
          schema.commanderAllianceMemberships.commanderId,
          schema.commanders.id,
        ),
      )
      .where(
        and(
          eq(schema.commanders.id, input.commanderId),
          eq(schema.commanderAllianceMemberships.allianceId, input.allianceId),
          eq(
            schema.commanderAllianceMemberships.ashedMemberId,
            input.ashedMemberId,
          ),
        ),
      )
      .limit(1)
      .for("update");
    if (!current) throw new WeeklyPassTargetChangedError();
    if (current.active === input.active && current.source === input.source) {
      return false;
    }
    const now = new Date();
    await tx
      .update(schema.commanders)
      .set({
        weeklyPassActive: input.active,
        weeklyPassSource: input.source,
        weeklyPassUpdatedAt: now,
        updatedAt: now,
      })
      .where(eq(schema.commanders.id, input.commanderId));
    await appendActivityEvent(tx, {
      ...activity,
      eventKey,
      occurredAt: now,
      source: { namespace: "commander-weekly-pass", key: nanoid() },
      severity: "update",
      payload: {},
    });
    return true;
  });
}

export class WarRankVrBonusTargetChangedError extends Error {
  constructor() {
    super("war_rank_vr_bonus_target_changed");
    this.name = "WarRankVrBonusTargetChangedError";
  }
}

export type WarRankVrBonusActivity = {
  identity: Exclude<ActivityIdentity, { kind: "automation" }>;
};

/**
 * Self-reported Faction War Rank virus resistance. Scoped to the HQ user's own
 * linked Commander. Revalidates the current HQ claim and an active, non-departed
 * roster membership inside the write transaction.
 */
export async function setWarRankVrBonus(input: {
  commanderId: string;
  allianceId: string;
  ashedMemberId: string;
  hqUserId: string;
  warRankVrBonus: number;
  activity: WarRankVrBonusActivity;
}): Promise<boolean> {
  const bonus = normalizeWarRankVrBonus(input.warRankVrBonus);
  return withActivityTransaction(async (tx) => {
    const eventKey = "member.war_rank_vr_updated" as const;
    if (
      input.activity.identity.kind !== "web" ||
      input.activity.identity.principal.currentAllianceId !== input.allianceId ||
      input.activity.identity.principal.hqUserId !== input.hqUserId
    ) {
      throw new ActivityWriteError({
        eventKey,
        failureCategory: "validation",
      });
    }
    const activity = await captureActivityContext(tx, {
      eventKey,
      identity: input.activity.identity,
      alliance: { kind: "hq", id: input.allianceId },
      actingMemberId: input.ashedMemberId,
      method: "manual",
    });
    if (activity.actor.commanderId !== input.commanderId) {
      throw new ActivityWriteError({
        eventKey,
        failureCategory: "validation",
      });
    }

    const [link] = await tx
      .select({ ashedMemberId: schema.hqMemberLinks.ashedMemberId })
      .from(schema.hqMemberLinks)
      .where(
        and(
          eq(schema.hqMemberLinks.allianceId, input.allianceId),
          eq(schema.hqMemberLinks.hqUserId, input.hqUserId),
          eq(schema.hqMemberLinks.ashedMemberId, input.ashedMemberId),
        ),
      )
      .limit(1)
      .for("share");
    if (!link) throw new WarRankVrBonusTargetChangedError();

    const [current] = await tx
      .select({ bonus: schema.commanders.warRankVrBonus })
      .from(schema.commanders)
      .innerJoin(
        schema.commanderAllianceMemberships,
        eq(
          schema.commanderAllianceMemberships.commanderId,
          schema.commanders.id,
        ),
      )
      .where(
        and(
          eq(schema.commanders.id, input.commanderId),
          eq(schema.commanderAllianceMemberships.allianceId, input.allianceId),
          eq(
            schema.commanderAllianceMemberships.ashedMemberId,
            input.ashedMemberId,
          ),
          eq(schema.commanderAllianceMemberships.status, "active"),
          isNull(schema.commanderAllianceMemberships.leftAt),
        ),
      )
      .limit(1)
      .for("update");
    if (!current) throw new WarRankVrBonusTargetChangedError();
    if (current.bonus === bonus) return false;
    const now = new Date();
    await tx
      .update(schema.commanders)
      .set({
        warRankVrBonus: bonus,
        warRankVrBonusUpdatedAt: now,
        updatedAt: now,
      })
      .where(eq(schema.commanders.id, input.commanderId));
    await appendActivityEvent(tx, {
      ...activity,
      eventKey,
      occurredAt: now,
      source: { namespace: "commander-war-rank-vr", key: nanoid() },
      severity: "update",
      payload: {},
    });
    return true;
  });
}

export async function listFlaggedSeasonVr(allianceId: string, seasonKey: string) {
  const allianceRows = await listAllianceSeasonVrForLeaderboard(
    allianceId,
    seasonKey,
  );
  return allianceRows
    .filter((row) => row.flaggedAt != null)
    .sort(
      (a, b) =>
        (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0),
    )
    .map((row) => ({
      id: row.id,
      allianceId: row.allianceId,
      ashedMemberId: row.ashedMemberId,
      seasonKey: row.seasonKey,
      highestBaseVr: row.highestBaseVr,
      instituteLevel: row.instituteLevel,
      flaggedAt: row.flaggedAt,
      flagReason: row.flagReason,
      updatedByDiscordUserId: row.updatedByDiscordUserId,
      updatedByHqUserId: row.updatedByHqUserId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
}

export async function officerOverrideSeasonVr(input: {
  allianceId: string;
  ashedMemberId: string;
  seasonKey: string;
  baseVr: number;
  instituteLevel?: number | null;
  hqUserId: string;
  reason: string;
}): Promise<void> {
  await upsertMemberSeasonVr({
    allianceId: input.allianceId,
    ashedMemberId: input.ashedMemberId,
    seasonKey: input.seasonKey,
    baseVr: input.baseVr,
    instituteLevel: input.instituteLevel,
    hqUserId: input.hqUserId,
    flagReason: `officer_override:${input.reason}`,
    eventSource: "officer_override",
  });
}

export async function purgeExpiredDiscordBotPending(): Promise<number> {
  const db = getDb();
  const deleted = await db
    .delete(schema.discordBotPending)
    .where(lt(schema.discordBotPending.expiresAt, new Date()))
    .returning({ discordUserId: schema.discordBotPending.discordUserId });
  const expiredTimeOff = await db.delete(schema.timeOffDiscordInteractions)
    .where(lt(schema.timeOffDiscordInteractions.expiresAt, new Date()))
    .returning({ id: schema.timeOffDiscordInteractions.id });
  return deleted.length + expiredTimeOff.length;
}

export async function listDiscordMemberLinks(allianceId: string) {
  return listDiscordLinksByAlliance(allianceId);
}

export async function deleteDiscordMemberLink(
  linkId: string,
  tx?: ActivityTransaction,
): Promise<void> {
  const db = tx ?? getDb();
  await db
    .delete(schema.discordMemberLinks)
    .where(eq(schema.discordMemberLinks.id, linkId));
}

export async function getAllianceById(allianceId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.alliances)
    .where(eq(schema.alliances.id, allianceId))
    .limit(1);
  return row ?? null;
}

export async function resolveAllianceForGuild(
  guildId: string | null | undefined,
): Promise<string | null> {
  const registered = guildId ? await getGuildAllianceId(guildId) : null;
  const legacyAllianceId = await resolveDiscordAllianceId();
  return resolveGuildAllianceIdWithLegacyFallback({
    guildId,
    registeredAllianceId: registered,
    legacyAllianceId,
    legacyGuildId: process.env.DISCORD_GUILD_ID,
  });
}

export async function getGuildAllianceId(guildId: string): Promise<string | null> {
  const db = getDb();
  const [row] = await db
    .select({ allianceId: schema.discordGuildAlliances.allianceId })
    .from(schema.discordGuildAlliances)
    .where(eq(schema.discordGuildAlliances.guildId, guildId))
    .limit(1);
  return row?.allianceId ?? null;
}

/** Owner setup phase: credentials saved via HQ authorize, guild not linked yet. */
export async function resolveOwnerSetupAllianceId(
  guildId: string,
  discordUserId: string,
): Promise<string | null> {
  const registered = await getGuildAllianceId(guildId);
  if (registered) return null;

  const db = getDb();
  const [cred] = await db
    .select({ allianceId: schema.allianceAshedCredentials.allianceId })
    .from(schema.allianceAshedCredentials)
    .where(
      eq(schema.allianceAshedCredentials.registeredByDiscordUserId, discordUserId),
    )
    .orderBy(desc(schema.allianceAshedCredentials.updatedAt))
    .limit(1);
  return cred?.allianceId ?? null;
}

export async function getDiscordHqLink(
  discordUserId: string,
  tx?: ActivityTransaction,
) {
  const db = tx ?? getDb();
  const [row] = await db
    .select()
    .from(schema.discordHqLinks)
    .where(eq(schema.discordHqLinks.discordUserId, discordUserId))
    .limit(1);
  return row ?? null;
}

export async function getDiscordHqLinkByHqUserId(hqUserId: string) {
  const trimmed = hqUserId.trim();
  if (!trimmed) {
    return null;
  }

  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.discordHqLinks)
    .where(eq(schema.discordHqLinks.hqUserId, trimmed))
    .limit(1);
  return row ?? null;
}

export async function deleteDiscordHqLinkForHqUser(hqUserId: string): Promise<boolean> {
  const trimmed = hqUserId.trim();
  if (!trimmed) {
    return false;
  }

  const db = getDb();
  const deleted = await db
    .delete(schema.discordHqLinks)
    .where(eq(schema.discordHqLinks.hqUserId, trimmed))
    .returning({ discordUserId: schema.discordHqLinks.discordUserId });
  return deleted.length > 0;
}

export async function upsertDiscordHqLink(input: {
  discordUserId: string;
  hqUserId: string;
  tx?: ActivityTransaction;
}): Promise<void> {
  const write = async (tx: ActivityTransaction) => {
    await lockActivityIdentity(tx, {
      discordUserId: input.discordUserId,
      hqUserIds: [input.hqUserId],
    });
    const now = new Date();
    await tx
      .insert(schema.discordHqLinks)
      .values({
        discordUserId: input.discordUserId,
        hqUserId: input.hqUserId,
        linkedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.discordHqLinks.discordUserId,
        set: { hqUserId: input.hqUserId, linkedAt: now },
      });
    try {
      await claimDiscordActivityOwnership(tx, {
        discordUserId: input.discordUserId,
        hqUserId: input.hqUserId,
      });
    } catch (error) {
      throw toActivityWriteError(error, "unknown");
    }
  };
  if (input.tx) {
    await write(input.tx);
    return;
  }
  await withActivityTransaction(write);
}

export async function getHqUserById(hqUserId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.hqUsers)
    .where(eq(schema.hqUsers.id, hqUserId))
    .limit(1);
  return row ?? null;
}

export async function callerIsPlatformMaintainerViaDiscord(
  discordUserId: string,
): Promise<boolean> {
  const link = await getDiscordHqLink(discordUserId);
  if (!link) return false;
  const user = await getHqUserById(link.hqUserId);
  return Boolean(user?.isPlatformMaintainer);
}

export async function userRegisteredAllianceCredentials(
  discordUserId: string,
): Promise<boolean> {
  const db = getDb();
  const [row] = await db
    .select({ allianceId: schema.allianceAshedCredentials.allianceId })
    .from(schema.allianceAshedCredentials)
    .where(
      eq(schema.allianceAshedCredentials.registeredByDiscordUserId, discordUserId),
    )
    .limit(1);
  return row != null;
}

export async function isCredentialRegistrantForAlliance(input: {
  allianceId: string;
  discordUserId: string;
}): Promise<boolean> {
  const cred = await getAllianceAshedCredential(input.allianceId);
  return cred?.registeredByDiscordUserId === input.discordUserId;
}

export async function allianceHasRegistrationCredentials(
  allianceId: string,
): Promise<boolean> {
  if (await isNativeAlliance(allianceId)) return true;
  return (await getAllianceAshedCredential(allianceId)) != null;
}

export async function countRegisteredGuildsForAlliance(
  allianceId: string,
): Promise<number> {
  const db = getDb();
  const [row] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(schema.discordGuildAlliances)
    .where(eq(schema.discordGuildAlliances.allianceId, allianceId));
  return Number(row?.value ?? 0);
}

/** Mirror web commanders onto Discord when HQ is linked (avoids circular import). */
async function ensureDiscordMemberLinksFromHqLazy(input: {
  allianceId: string;
  discordUserId: string;
}): Promise<void> {
  const { ensureDiscordMemberLinksFromHq } = await import(
    "@/lib/member-link/inherit-hq-to-discord.server"
  );
  await ensureDiscordMemberLinksFromHq(input);
}

/** R4+ officer proof via linked commander rank on the local roster (same gate as VR reports). */
export async function callerIsAllianceOfficerViaMemberLink(input: {
  allianceId: string;
  discordUserId: string;
}): Promise<boolean> {
  await ensureDiscordMemberLinksFromHqLazy(input);
  const links = await listDiscordLinksForUser(input.allianceId, input.discordUserId, {
    rematerializeFormer: true,
  });
  if (links.length === 0) {
    return false;
  }

  const members = await loadAllianceMembersForBot(input.allianceId);
  const ranks = links
    .map((link) => members.find((member) => member.id === link.ashedMemberId))
    .filter((member): member is NonNullable<typeof member> => member != null)
    .map((member) => parseAshedMemberAllianceRank(member).rank ?? 0);

  return officerProvenByMemberRanks(ranks);
}

export async function callerCanRegisterGuildAlliance(input: {
  allianceId: string;
  discordUserId: string;
}): Promise<GuildRegistrationAuth> {
  const [hqLink, alliance, hasCredentials] = await Promise.all([
    getDiscordHqLink(input.discordUserId),
    getAllianceById(input.allianceId),
    allianceHasRegistrationCredentials(input.allianceId),
  ]);

  const linkedHqUser = hqLink ? await getHqUserById(hqLink.hqUserId) : null;
  const isPlatformMaintainer = Boolean(linkedHqUser?.isPlatformMaintainer);
  const isCredentialRegistrant = await isCredentialRegistrantForAlliance(input);
  const isOwnerViaMemberLink = await callerOwnsAllianceViaMemberLink(input);
  const isOfficerViaMemberLink =
    !isOwnerViaMemberLink &&
    (await callerIsAllianceOfficerViaMemberLink(input));

  return evaluateGuildRegistrationAuth({
    hasHqLink: hqLink != null,
    isPlatformMaintainer,
    isCredentialRegistrant,
    isOwnerViaMemberLink,
    isOfficerViaMemberLink,
    ownerAshedUserId: alliance?.ownerAshedUserId ?? null,
    linkedHqAshedUserId: linkedHqUser?.ashedUserId ?? null,
    hasCredentials,
  });
}

export async function upsertGuildAlliance(
  guildId: string,
  allianceId: string,
): Promise<void> {
  const db = getDb();
  await db
    .insert(schema.discordGuildAlliances)
    .values({
      guildId,
      allianceId,
      registeredAt: new Date(),
    })
    .onConflictDoUpdate({
      target: schema.discordGuildAlliances.guildId,
      set: { allianceId, registeredAt: new Date() },
    });
}

/**
 * Bind a Discord guild to an alliance for `/link-alliance` / web bot install.
 * Blocks silent cross-tenant overwrite when the guild is already registered to
 * a different alliance (unless the caller is that alliance's owner or a
 * platform maintainer).
 */
export async function bindGuildAllianceForRegistration(input: {
  guildId: string;
  allianceId: string;
  discordUserId: string;
}): Promise<{ ok: true } | { ok: false; reason: "guild_bound_to_other_alliance" }> {
  const db = getDb();
  const existingAllianceId = await getGuildAllianceId(input.guildId);

  // Idempotent: already bound to the requested alliance.
  if (existingAllianceId === input.allianceId) {
    return { ok: true };
  }

  if (existingAllianceId && existingAllianceId !== input.allianceId) {
    const existingAuth = await callerCanRegisterGuildAlliance({
      allianceId: existingAllianceId,
      discordUserId: input.discordUserId,
    });
    if (!canRebindGuildToDifferentAlliance(existingAuth)) {
      return { ok: false, reason: "guild_bound_to_other_alliance" };
    }

    // CAS rebind: only move the guild if it is still bound to the alliance we
    // authorized against. Blind upsert would let a concurrent binder steal the
    // tenant after our auth check.
    const updated = await db
      .update(schema.discordGuildAlliances)
      .set({
        allianceId: input.allianceId,
        registeredAt: new Date(),
        vrReportChannelId: null,
        trainChannelId: null,
        seasonalEventsChannelId: null,
        regularEventsChannelId: null,
        r4ChannelId: null,
        vsAnnouncementsChannelId: null,
        bankingChannelId: null,
      })
      .where(
        and(
          eq(schema.discordGuildAlliances.guildId, input.guildId),
          eq(schema.discordGuildAlliances.allianceId, existingAllianceId),
        ),
      )
      .returning({ guildId: schema.discordGuildAlliances.guildId });

    if (updated.length === 0) {
      const current = await getGuildAllianceId(input.guildId);
      if (current === input.allianceId) return { ok: true };
      return { ok: false, reason: "guild_bound_to_other_alliance" };
    }

    // Profession channels live outside discord_guild_alliances; drop stale
    // guild bindings so the old alliance cannot post into a re-registered guild.
    await db
      .delete(schema.professionChannels)
      .where(eq(schema.professionChannels.guildId, input.guildId));

    return { ok: true };
  }

  // Unbound guild: insert-only. Never onConflictDoUpdate — two concurrent
  // `/link-alliance` calls for different alliances both used to read null and
  // last-writer-wins, silently cross-wiring the Discord guild tenant.
  const inserted = await db
    .insert(schema.discordGuildAlliances)
    .values({
      guildId: input.guildId,
      allianceId: input.allianceId,
      registeredAt: new Date(),
    })
    .onConflictDoNothing()
    .returning({ guildId: schema.discordGuildAlliances.guildId });

  if (inserted.length > 0) {
    return { ok: true };
  }

  const current = await getGuildAllianceId(input.guildId);
  if (current === input.allianceId) {
    return { ok: true };
  }
  return { ok: false, reason: "guild_bound_to_other_alliance" };
}

export async function setGuildVrReportChannel(
  guildId: string,
  channelId: string,
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.discordGuildAlliances)
    .set({ vrReportChannelId: channelId })
    .where(eq(schema.discordGuildAlliances.guildId, guildId));
}

export async function getGuildVrReportChannel(
  guildId: string,
): Promise<string | null> {
  const db = getDb();
  const [row] = await db
    .select({ channelId: schema.discordGuildAlliances.vrReportChannelId })
    .from(schema.discordGuildAlliances)
    .where(eq(schema.discordGuildAlliances.guildId, guildId))
    .limit(1);
  return row?.channelId?.trim() || null;
}

export async function listRegisteredGuildsWithReportChannel(): Promise<
  Array<{ guildId: string; allianceId: string; channelId: string }>
> {
  const db = getDb();
  const rows = await db
    .select({
      guildId: schema.discordGuildAlliances.guildId,
      allianceId: schema.discordGuildAlliances.allianceId,
      channelId: schema.discordGuildAlliances.vrReportChannelId,
    })
    .from(schema.discordGuildAlliances)
    .where(sql`${schema.discordGuildAlliances.vrReportChannelId} is not null`);

  return rows
    .filter((row): row is typeof row & { channelId: string } =>
      Boolean(row.channelId?.trim()),
    )
    .map((row) => ({
      guildId: row.guildId,
      allianceId: row.allianceId,
      channelId: row.channelId.trim(),
    }));
}

export async function setGuildTrainChannel(
  guildId: string,
  channelId: string,
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.discordGuildAlliances)
    .set({ trainChannelId: channelId })
    .where(eq(schema.discordGuildAlliances.guildId, guildId));
}

/** Clears train channel for a guild scoped to an alliance; returns false if not linked. */
export async function clearGuildTrainChannelForAlliance(
  allianceId: string,
  guildId: string,
): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .update(schema.discordGuildAlliances)
    .set({ trainChannelId: null })
    .where(
      and(
        eq(schema.discordGuildAlliances.guildId, guildId),
        eq(schema.discordGuildAlliances.allianceId, allianceId),
      ),
    )
    .returning({ guildId: schema.discordGuildAlliances.guildId });
  return rows.length > 0;
}

export async function getGuildTrainChannel(
  guildId: string,
): Promise<string | null> {
  const db = getDb();
  const [row] = await db
    .select({ channelId: schema.discordGuildAlliances.trainChannelId })
    .from(schema.discordGuildAlliances)
    .where(eq(schema.discordGuildAlliances.guildId, guildId))
    .limit(1);
  return row?.channelId?.trim() || null;
}

export async function listRegisteredGuildsWithTrainChannel(): Promise<
  Array<{ guildId: string; allianceId: string; channelId: string }>
> {
  const db = getDb();
  const rows = await db
    .select({
      guildId: schema.discordGuildAlliances.guildId,
      allianceId: schema.discordGuildAlliances.allianceId,
      channelId: schema.discordGuildAlliances.trainChannelId,
    })
    .from(schema.discordGuildAlliances)
    .where(sql`${schema.discordGuildAlliances.trainChannelId} is not null`);

  return rows
    .filter((row): row is typeof row & { channelId: string } =>
      Boolean(row.channelId?.trim()),
    )
    .map((row) => ({
      guildId: row.guildId,
      allianceId: row.allianceId,
      channelId: row.channelId.trim(),
    }));
}

export async function setGuildSeasonalEventsChannel(
  guildId: string,
  channelId: string,
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.discordGuildAlliances)
    .set({ seasonalEventsChannelId: channelId })
    .where(eq(schema.discordGuildAlliances.guildId, guildId));
}

export async function setGuildRegularEventsChannel(
  guildId: string,
  channelId: string,
): Promise<void> {
  const db = getDb();
  const [row] = await db
    .select({ allianceId: schema.discordGuildAlliances.allianceId })
    .from(schema.discordGuildAlliances)
    .where(eq(schema.discordGuildAlliances.guildId, guildId))
    .limit(1);
  await db
    .update(schema.discordGuildAlliances)
    .set({ regularEventsChannelId: channelId })
    .where(eq(schema.discordGuildAlliances.guildId, guildId));
  if (row?.allianceId) {
    await setAllianceVsAnnouncementsEnabled(row.allianceId, true);
  }
}

export async function getAllianceVsAnnouncementsEnabled(
  allianceId: string,
): Promise<boolean> {
  const db = getDb();
  const [row] = await db
    .select({
      enabled: schema.alliances.vsAnnouncementsEnabled,
    })
    .from(schema.alliances)
    .where(eq(schema.alliances.id, allianceId))
    .limit(1);
  return row?.enabled === 1;
}

export async function setAllianceVsAnnouncementsEnabled(
  allianceId: string,
  enabled: boolean,
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.alliances)
    .set({
      vsAnnouncementsEnabled: enabled ? 1 : 0,
      updatedAt: new Date(),
    })
    .where(eq(schema.alliances.id, allianceId));
}

export async function setGuildR4Channel(
  guildId: string,
  channelId: string,
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.discordGuildAlliances)
    .set({ r4ChannelId: channelId })
    .where(eq(schema.discordGuildAlliances.guildId, guildId));
}

export async function setGuildVsAnnouncementsChannel(
  guildId: string,
  channelId: string,
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.discordGuildAlliances)
    .set({ vsAnnouncementsChannelId: channelId })
    .where(eq(schema.discordGuildAlliances.guildId, guildId));
}

export async function setGuildBankingChannel(
  guildId: string,
  channelId: string,
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.discordGuildAlliances)
    .set({ bankingChannelId: channelId })
    .where(eq(schema.discordGuildAlliances.guildId, guildId));
}

export async function getAllianceTrainDiscordAnnouncementsEnabled(
  allianceId: string,
): Promise<boolean> {
  const db = getDb();
  const [row] = await db
    .select({
      enabled: schema.alliances.trainDiscordAnnouncementsEnabled,
    })
    .from(schema.alliances)
    .where(eq(schema.alliances.id, allianceId))
    .limit(1);
  return row?.enabled === 1;
}

export async function setAllianceTrainDiscordAnnouncementsEnabled(
  allianceId: string,
  enabled: boolean,
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.alliances)
    .set({
      trainDiscordAnnouncementsEnabled: enabled ? 1 : 0,
      updatedAt: new Date(),
    })
    .where(eq(schema.alliances.id, allianceId));
}

export async function getAllianceTrainChannelSetterMinRank(
  allianceId: string,
): Promise<"officer" | "owner"> {
  const db = getDb();
  const [row] = await db
    .select({
      minRank: schema.alliances.trainChannelSetterMinRank,
    })
    .from(schema.alliances)
    .where(eq(schema.alliances.id, allianceId))
    .limit(1);
  return parseTrainChannelSetterMinRank(row?.minRank);
}

export async function setAllianceTrainChannelSetterMinRank(
  allianceId: string,
  minRank: "officer" | "owner",
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.alliances)
    .set({
      trainChannelSetterMinRank: minRank,
      updatedAt: new Date(),
    })
    .where(eq(schema.alliances.id, allianceId));
}

export async function listAllianceDiscordGuildTrainSetup(
  allianceId: string,
): Promise<
  Array<{
    guildId: string;
    trainChannelId: string | null;
    hasTrainChannel: boolean;
    discordOpenUrl: string;
  }>
> {
  const db = getDb();
  const rows = await db
    .select({
      guildId: schema.discordGuildAlliances.guildId,
      trainChannelId: schema.discordGuildAlliances.trainChannelId,
    })
    .from(schema.discordGuildAlliances)
    .where(eq(schema.discordGuildAlliances.allianceId, allianceId));

  return rows.map((row) => {
    const trainChannelId = row.trainChannelId?.trim() || null;
    return {
      guildId: row.guildId,
      trainChannelId,
      hasTrainChannel: Boolean(trainChannelId),
      discordOpenUrl: trainChannelId
        ? `https://discord.com/channels/${row.guildId}/${trainChannelId}`
        : `https://discord.com/channels/${row.guildId}`,
    };
  });
}

export async function listGuildTrainChannelsForAlliance(
  allianceId: string,
): Promise<Array<{ guildId: string; channelId: string }>> {
  const db = getDb();
  const rows = await db
    .select({
      guildId: schema.discordGuildAlliances.guildId,
      channelId: schema.discordGuildAlliances.trainChannelId,
    })
    .from(schema.discordGuildAlliances)
    .where(eq(schema.discordGuildAlliances.allianceId, allianceId));

  return rows
    .filter((row): row is typeof row & { channelId: string } =>
      Boolean(row.channelId?.trim()),
    )
    .map((row) => ({
      guildId: row.guildId,
      channelId: row.channelId.trim(),
    }));
}

export async function getDiscordUserLocale(
  discordUserId: string,
): Promise<DiscordBotLocale | null> {
  const db = getDb();
  const [row] = await db
    .select({ locale: schema.discordUserPrefs.locale })
    .from(schema.discordUserPrefs)
    .where(eq(schema.discordUserPrefs.discordUserId, discordUserId))
    .limit(1);
  if (!row?.locale) return null;
  if (row.locale === "pt-BR") return "pt-BR";
  if (row.locale === "id") return "id";
  return "en-US";
}

export async function upsertDiscordUserLocale(
  discordUserId: string,
  locale: DiscordBotLocale,
): Promise<void> {
  const db = getDb();
  await db
    .insert(schema.discordUserPrefs)
    .values({
      discordUserId,
      locale,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: schema.discordUserPrefs.discordUserId,
      set: { locale, updatedAt: new Date() },
    });
}

export async function getAllianceAshedCredential(allianceId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.allianceAshedCredentials)
    .where(eq(schema.allianceAshedCredentials.allianceId, allianceId))
    .limit(1);
  return row ?? null;
}

export async function upsertAllianceAshedCredential(input: {
  allianceId: string;
  appId: string;
  originUrl: string;
  encryptedToken: string;
  tokenExpiresAt?: Date | null;
  registeredByDiscordUserId?: string | null;
  registeredByHqUserId?: string | null;
}): Promise<void> {
  const db = getDb();
  const now = new Date();
  // `undefined` means "leave existing registrant columns alone" on conflict.
  // Explicit `null` clears them. Web credential refresh must not wipe the
  // Discord registrant that unlocks /link-alliance.
  const registrantPatch = {
    ...(input.registeredByDiscordUserId !== undefined
      ? { registeredByDiscordUserId: input.registeredByDiscordUserId }
      : {}),
    ...(input.registeredByHqUserId !== undefined
      ? { registeredByHqUserId: input.registeredByHqUserId }
      : {}),
  };
  await db
    .insert(schema.allianceAshedCredentials)
    .values({
      id: nanoid(),
      allianceId: input.allianceId,
      appId: input.appId,
      originUrl: input.originUrl,
      encryptedToken: input.encryptedToken,
      tokenExpiresAt: input.tokenExpiresAt ?? null,
      registeredByDiscordUserId: input.registeredByDiscordUserId ?? null,
      registeredByHqUserId: input.registeredByHqUserId ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: schema.allianceAshedCredentials.allianceId,
      set: {
        appId: input.appId,
        originUrl: input.originUrl,
        encryptedToken: input.encryptedToken,
        tokenExpiresAt: input.tokenExpiresAt ?? null,
        expiryNoticeStage: null,
        expiryNoticeSentAt: null,
        ...registrantPatch,
        updatedAt: now,
      },
    });
}

export async function updateAllianceSeasonKey(
  allianceId: string,
  seasonKey: string,
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.alliances)
    .set({ currentSeasonKey: seasonKey, updatedAt: new Date() })
    .where(eq(schema.alliances.id, allianceId));
}

export async function listDiscordLinksForUserAnyAlliance(discordUserId: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.discordMemberLinks)
    .where(eq(schema.discordMemberLinks.discordUserId, discordUserId));
  return hydrateDiscordMemberLinks(rows, { rematerializeFormer: false });
}

export async function callerIsAllianceOwner(input: {
  allianceId: string;
  discordUserId: string;
}): Promise<boolean> {
  const alliance = await getAllianceById(input.allianceId);
  if (!alliance) return false;

  await ensureDiscordMemberLinksFromHqLazy(input);
  const links = await listDiscordLinksForUser(input.allianceId, input.discordUserId, {
    rematerializeFormer: true,
  });

  return ownerProvenByMemberLink({
    allianceExists: true,
    ownerMemberExternalId: alliance.ownerMemberExternalId,
    linkedMemberIds: links.map((link) => link.ashedMemberId),
  });
}

/** Ownership proof for guild registration that does NOT require Ashed credentials.
 *  A Discord member link matching ownerMemberExternalId is enough
 *  (in-game name + UID is the auth, Ashed is optional). */
export async function callerOwnsAllianceViaMemberLink(input: {
  allianceId: string;
  discordUserId: string;
}): Promise<boolean> {
  await ensureDiscordMemberLinksFromHqLazy(input);
  const [alliance, links] = await Promise.all([
    getAllianceById(input.allianceId),
    listDiscordLinksForUser(input.allianceId, input.discordUserId, {
      rematerializeFormer: true,
    }),
  ]);
  return ownerProvenByMemberLink({
    allianceExists: alliance != null,
    ownerMemberExternalId: alliance?.ownerMemberExternalId ?? null,
    linkedMemberIds: links.map((link) => link.ashedMemberId),
  });
}

/** Claim native-alliance ownership from a successful Discord member link when
 *  unambiguous, so a Discord-only owner can register the guild without first
 *  completing HQ-web onboarding. No-op unless the alliance is native, has no
 *  owner member recorded, and the linked commander is the sole active R5 in the
 *  local roster. Never touches Ashed-sourced alliances and never overwrites an
 *  existing owner. Idempotent. */
export async function maybeClaimNativeOwnerFromDiscordLink(input: {
  allianceId: string;
  ashedMemberId: string;
}): Promise<void> {
  const alliance = await getAllianceById(input.allianceId);
  if (!alliance) return;
  if (alliance.operatingMode !== "native") return;
  if (alliance.ownerMemberExternalId) return;

  const db = getDb();
  const activeR5 = await db
    .select({ ashedMemberId: schema.allianceMembers.ashedMemberId })
    .from(schema.allianceMembers)
    .where(
      and(
        eq(schema.allianceMembers.allianceId, input.allianceId),
        eq(schema.allianceMembers.status, "active"),
        eq(schema.allianceMembers.allianceRank, 5),
      ),
    );

  const claimMemberId = nativeOwnerClaimMemberId({
    isNative: true,
    ownerAlreadySet: false,
    linkedAshedMemberId: input.ashedMemberId,
    activeR5MemberIds: activeR5.map((row) => row.ashedMemberId),
  });
  if (!claimMemberId) return;

  await db
    .update(schema.alliances)
    .set({ ownerMemberExternalId: claimMemberId, updatedAt: new Date() })
    .where(
      and(
        eq(schema.alliances.id, input.allianceId),
        isNull(schema.alliances.ownerMemberExternalId),
      ),
    );
}
