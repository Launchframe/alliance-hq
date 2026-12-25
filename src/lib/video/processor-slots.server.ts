import "server-only";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { resolveSessionAllianceId, listSessionAlliances } from "@/lib/alliance/session-memberships";
import { getDb, schema } from "@/lib/db";
import type { Session } from "@/lib/db/schema";
import { formatAllianceRankLabel } from "@/lib/members/alliance-rank";
import { getAllianceOperatingMode } from "@/lib/native-alliance/operating-mode";
import { listVideoShareDelegateCandidates } from "@/lib/ashed/credential-share.server";
import { parseCredentialShareCapabilities } from "@/lib/ashed/credential-share-capabilities.shared";
import {
  getAllianceMembershipRbac,
  getRbacContext,
  sessionHasPermissionForAlliance,
} from "@/lib/rbac/context";
import {
  VIDEO_ENQUEUE_PERMISSION,
  VIDEO_READ_PERMISSION,
} from "@/lib/rbac/constants";
import { loadSession } from "@/lib/session";
import type {
  VideoProcessorCandidate,
  VideoProcessorCandidateList,
} from "@/lib/video/processor-slots.shared";

export type {
  VideoProcessorCandidate,
  VideoProcessorCandidateList,
  VideoProcessorEligibilityMode,
} from "@/lib/video/processor-slots.shared";

/** Ashed ToS: at most two designated processors per alliance may run OCR. */
export const MAX_VIDEO_PROCESSORS = 2;

/** Roles that may always process video without occupying a processor slot. */
const BYPASS_ROLE_NAMES = new Set(["owner", "maintainer"]);

export type AllianceVideoProcessorEntry = {
  id: string;
  hqUserId: string;
  email: string;
  displayName: string | null;
  grantedByHqUserId: string | null;
  grantedAt: string;
  viaCredentialShareId: string | null;
  viaShareOwnerLabel: string | null;
};

export async function listAllianceVideoProcessors(
  allianceId: string,
): Promise<AllianceVideoProcessorEntry[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.allianceVideoProcessors.id,
      hqUserId: schema.allianceVideoProcessors.hqUserId,
      email: schema.hqUsers.email,
      displayName: schema.hqUsers.displayName,
      grantedByHqUserId: schema.allianceVideoProcessors.grantedByHqUserId,
      grantedAt: schema.allianceVideoProcessors.grantedAt,
      viaCredentialShareId: schema.allianceVideoProcessors.viaCredentialShareId,
      shareOwnerHqUserId: schema.ashedCredentialShares.ownerHqUserId,
    })
    .from(schema.allianceVideoProcessors)
    .innerJoin(
      schema.hqUsers,
      eq(schema.hqUsers.id, schema.allianceVideoProcessors.hqUserId),
    )
    .leftJoin(
      schema.ashedCredentialShares,
      eq(
        schema.ashedCredentialShares.id,
        schema.allianceVideoProcessors.viaCredentialShareId,
      ),
    )
    .where(eq(schema.allianceVideoProcessors.allianceId, allianceId))
    .orderBy(schema.allianceVideoProcessors.grantedAt);

  const ownerIds = rows
    .map((row) => row.shareOwnerHqUserId)
    .filter((id): id is string => Boolean(id));
  const ownerLabels = new Map<string, string>();
  if (ownerIds.length > 0) {
    const owners = await db
      .select({
        id: schema.hqUsers.id,
        email: schema.hqUsers.email,
        displayName: schema.hqUsers.displayName,
      })
      .from(schema.hqUsers)
      .where(inArray(schema.hqUsers.id, ownerIds));
    for (const owner of owners) {
      ownerLabels.set(
        owner.id,
        owner.displayName?.trim() || owner.email,
      );
    }
  }

  return rows.map((row) => ({
    id: row.id,
    hqUserId: row.hqUserId,
    email: row.email,
    displayName: row.displayName,
    grantedByHqUserId: row.grantedByHqUserId,
    grantedAt: row.grantedAt.toISOString(),
    viaCredentialShareId: row.viaCredentialShareId,
    viaShareOwnerLabel: row.shareOwnerHqUserId
      ? (ownerLabels.get(row.shareOwnerHqUserId) ?? null)
      : null,
  }));
}

/**
 * Officers who have linked an Ashed identity before (even if disconnected now).
 * Required today because OCR runs through Ashed; native OCR may relax this later.
 */
async function listAshedConnectedOfficerCandidates(
  allianceId: string,
): Promise<VideoProcessorCandidate[]> {
  const db = getDb();
  const rows = await db
    .select({
      hqUserId: schema.allianceMemberships.hqUserId,
      email: schema.hqUsers.email,
      displayName: schema.hqUsers.displayName,
      ashedUserId: schema.hqUsers.ashedUserId,
    })
    .from(schema.allianceMemberships)
    .innerJoin(
      schema.hqUsers,
      eq(schema.hqUsers.id, schema.allianceMemberships.hqUserId),
    )
    .innerJoin(
      schema.roles,
      eq(schema.roles.id, schema.allianceMemberships.roleId),
    )
    .where(
      and(
        eq(schema.allianceMemberships.allianceId, allianceId),
        eq(schema.allianceMemberships.status, "active"),
        eq(schema.roles.name, "officer"),
      ),
    );

  return rows
    .filter((row) => Boolean(row.ashedUserId?.trim()))
    .map((row) => ({
      hqUserId: row.hqUserId,
      email: row.email,
      displayName: row.displayName,
      subtitle: null,
    }))
    .sort((a, b) =>
      (a.displayName ?? a.email).localeCompare(b.displayName ?? b.email),
    );
}

function formatNativeRankSubtitle(input: {
  allianceRank: number | null;
  allianceRankTitle: string | null;
  memberDisplayName: string | null;
  currentName: string;
}): string | null {
  const rankLabel = formatAllianceRankLabel(input.allianceRank);
  const title = input.allianceRankTitle?.trim() || null;
  if (rankLabel && title) {
    return `${rankLabel} · ${title}`;
  }
  if (rankLabel) {
    return rankLabel;
  }
  return input.memberDisplayName?.trim() || input.currentName;
}

/**
 * Native alliances: linked HQ accounts for in-game R4/R5 roster members.
 * These alliances typically have no officer with Ashed connection history.
 */
async function listNativeR4R5Candidates(
  allianceId: string,
): Promise<VideoProcessorCandidate[]> {
  const db = getDb();
  const rows = await db
    .select({
      hqUserId: schema.hqMemberLinks.hqUserId,
      email: schema.hqUsers.email,
      displayName: schema.hqUsers.displayName,
      memberDisplayName: schema.hqMemberLinks.memberDisplayName,
      currentName: schema.allianceMembers.currentName,
      allianceRank: schema.allianceMembers.allianceRank,
      allianceRankTitle: schema.allianceMembers.allianceRankTitle,
    })
    .from(schema.hqMemberLinks)
    .innerJoin(
      schema.hqUsers,
      eq(schema.hqUsers.id, schema.hqMemberLinks.hqUserId),
    )
    .innerJoin(
      schema.allianceMembers,
      and(
        eq(schema.allianceMembers.allianceId, schema.hqMemberLinks.allianceId),
        eq(
          schema.allianceMembers.ashedMemberId,
          schema.hqMemberLinks.ashedMemberId,
        ),
      ),
    )
    .where(
      and(
        eq(schema.hqMemberLinks.allianceId, allianceId),
        eq(schema.allianceMembers.status, "active"),
        inArray(schema.allianceMembers.allianceRank, [4, 5]),
      ),
    );

  return rows
    .slice()
    .sort((a, b) => {
      const rankA = a.allianceRank ?? 0;
      const rankB = b.allianceRank ?? 0;
      if (rankB !== rankA) {
        return rankB - rankA;
      }
      const labelA = a.displayName ?? a.memberDisplayName ?? a.email;
      const labelB = b.displayName ?? b.memberDisplayName ?? b.email;
      return labelA.localeCompare(labelB);
    })
    .map((row) => ({
      hqUserId: row.hqUserId,
      email: row.email,
      displayName: row.displayName ?? row.memberDisplayName,
      subtitle: formatNativeRankSubtitle({
        allianceRank: row.allianceRank,
        allianceRankTitle: row.allianceRankTitle,
        memberDisplayName: row.memberDisplayName,
        currentName: row.currentName,
      }),
    }));
}

/**
 * Eligible processor slots depend on alliance operating mode:
 * - Ashed: officers with a prior Ashed identity link (OCR prerequisite today).
 * - Native: HQ users linked to R4/R5 roster members.
 * Owner/maintainer are excluded — they can already process without a slot.
 */
export async function listVideoProcessorCandidates(
  allianceId: string,
): Promise<VideoProcessorCandidateList> {
  const operatingMode = await getAllianceOperatingMode(allianceId);
  if (operatingMode === "native") {
    return {
      candidates: await listNativeR4R5Candidates(allianceId),
      eligibilityMode: "native_r4_r5",
    };
  }

  const [ashedOfficers, shareDelegates] = await Promise.all([
    listAshedConnectedOfficerCandidates(allianceId),
    listVideoShareDelegateCandidates(allianceId),
  ]);

  const seen = new Set(ashedOfficers.map((row) => row.hqUserId));
  const merged = [...ashedOfficers];
  for (const delegate of shareDelegates) {
    if (seen.has(delegate.hqUserId)) continue;
    merged.push({
      hqUserId: delegate.hqUserId,
      email: delegate.email,
      displayName: delegate.displayName,
      subtitle: delegate.ownerDisplayName
        ? `via ${delegate.ownerDisplayName}'s credentials`
        : `via ${delegate.ownerEmail}'s credentials`,
      viaCredentialShareId: delegate.shareId,
    });
    seen.add(delegate.hqUserId);
  }

  return {
    candidates: merged,
    eligibilityMode: "ashed_connected_officers",
  };
}

export async function countAllianceVideoProcessors(
  allianceId: string,
): Promise<number> {
  const db = getDb();
  const rows = await db
    .select({ id: schema.allianceVideoProcessors.id })
    .from(schema.allianceVideoProcessors)
    .where(
      and(
        eq(schema.allianceVideoProcessors.allianceId, allianceId),
        isNull(schema.allianceVideoProcessors.viaCredentialShareId),
      ),
    );
  return rows.length;
}

export async function isAllianceVideoProcessor(
  allianceId: string,
  hqUserId: string,
): Promise<boolean> {
  const db = getDb();
  const [row] = await db
    .select({ id: schema.allianceVideoProcessors.id })
    .from(schema.allianceVideoProcessors)
    .innerJoin(
      schema.allianceMemberships,
      and(
        eq(schema.allianceMemberships.hqUserId, hqUserId),
        eq(schema.allianceMemberships.allianceId, allianceId),
        eq(schema.allianceMemberships.status, "active"),
      ),
    )
    .where(
      and(
        eq(schema.allianceVideoProcessors.allianceId, allianceId),
        eq(schema.allianceVideoProcessors.hqUserId, hqUserId),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * Whether the session may approve/run OCR on its current alliance's jobs.
 * Owner/maintainer and platform maintainers always qualify (no slot needed);
 * other roles must hold an explicit processor slot. This is a permission check
 * only — the caller still verifies a live Ashed credential before dispatching.
 */
export async function sessionCanProcessVideo(
  sessionId: string,
): Promise<boolean> {
  const ctx = await getRbacContext(sessionId);
  if (!ctx) {
    return false;
  }
  if (ctx.isPlatformMaintainer) {
    return true;
  }
  if (!ctx.currentAllianceId) {
    return false;
  }
  return sessionCanProcessVideoForAlliance(sessionId, ctx.currentAllianceId);
}

/**
 * Whether the session may approve/run OCR for jobs in a specific alliance
 * (uses membership in that alliance, not only session.currentAllianceId).
 */
export async function sessionCanProcessVideoForAlliance(
  sessionId: string,
  allianceId: string,
): Promise<boolean> {
  const ctx = await getRbacContext(sessionId);
  if (!ctx) {
    return false;
  }
  if (ctx.isPlatformMaintainer) {
    return true;
  }
  const { roleName } = await getAllianceMembershipRbac(
    sessionId,
    ctx.hqUserId,
    allianceId,
  );
  if (roleName && BYPASS_ROLE_NAMES.has(roleName)) {
    return true;
  }
  return isAllianceVideoProcessor(allianceId, ctx.hqUserId);
}

/**
 * Cross-device access to a job in a specific alliance for review / handoff.
 *
 * Processor slots and owner/maintainer bypass gate **OCR approve/process** via
 * {@link sessionCanProcessVideoForAlliance} — not this check. Any alliance
 * officer with `hq:video:enqueue` (or queue readers / designated processors)
 * may open an already-parsed job and review its results.
 *
 * `enqueuedByHqUserId` is retained for callers/tests; enqueue permission alone
 * is enough for review access (fellow officers, not only the uploader).
 */
export async function sessionCanAccessAllianceVideoJob(
  sessionId: string,
  allianceId: string,
  options?: { enqueuedByHqUserId?: string | null },
): Promise<boolean> {
  void options;
  const ctx = await getRbacContext(sessionId);
  if (!ctx) {
    return false;
  }
  if (ctx.isPlatformMaintainer) {
    return true;
  }

  if (
    await sessionHasPermissionForAlliance(
      sessionId,
      allianceId,
      VIDEO_ENQUEUE_PERMISSION,
    )
  ) {
    return true;
  }

  if (
    await sessionHasPermissionForAlliance(
      sessionId,
      allianceId,
      VIDEO_READ_PERMISSION,
    )
  ) {
    return true;
  }

  return isAllianceVideoProcessor(allianceId, ctx.hqUserId);
}

async function sessionHasVideoEnqueueInAnyAlliance(
  sessionId: string,
  session?: Session | null,
): Promise<boolean> {
  const resolvedSession = session ?? (await loadSession(sessionId));
  if (!resolvedSession?.hqUserId) {
    return false;
  }

  const alliances = await listSessionAlliances(resolvedSession.hqUserId);
  for (const alliance of alliances) {
    if (
      await sessionHasPermissionForAlliance(
        sessionId,
        alliance.id,
        VIDEO_ENQUEUE_PERMISSION,
      )
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Whether the session may view the alliance video queue: platform maintainer,
 * `hq:video:read` or `hq:video:enqueue` in the resolved alliance, a
 * designated processor slot, or (when alliance context is unset) any alliance
 * where the user may enqueue uploads.
 */
export async function sessionCanReadAllianceVideoQueue(
  sessionId: string,
  sessionOverride?: Session | null,
): Promise<boolean> {
  const session = sessionOverride ?? (await loadSession(sessionId));
  if (!session?.hqUserId) {
    return false;
  }

  const ctx = await getRbacContext(sessionId);
  if (!ctx) {
    return false;
  }
  if (ctx.isPlatformMaintainer) {
    return true;
  }

  const allianceId = resolveSessionAllianceId(session);
  if (!allianceId) {
    return sessionHasVideoEnqueueInAnyAlliance(sessionId, session);
  }

  if (
    await sessionHasPermissionForAlliance(
      sessionId,
      allianceId,
      VIDEO_READ_PERMISSION,
    )
  ) {
    return true;
  }
  if (
    await sessionHasPermissionForAlliance(
      sessionId,
      allianceId,
      VIDEO_ENQUEUE_PERMISSION,
    )
  ) {
    return true;
  }
  return isAllianceVideoProcessor(allianceId, ctx.hqUserId);
}

export type GrantVideoProcessorResult =
  | { ok: true; alreadyGranted: boolean }
  | { ok: false; code: "slots_full" | "invalid_share_link" };

/** Grant a processor slot, enforcing the per-alliance cap. Idempotent. */
export async function grantVideoProcessor(params: {
  allianceId: string;
  hqUserId: string;
  grantedByHqUserId: string | null;
  viaCredentialShareId?: string | null;
}): Promise<GrantVideoProcessorResult> {
  const { allianceId, hqUserId, grantedByHqUserId, viaCredentialShareId } =
    params;

  const db = getDb();
  // Serialize count→insert for direct (non-share) grants so concurrent admins
  // cannot race past MAX_VIDEO_PROCESSORS. There is no CHECK/unique on slot
  // count — only (alliance_id, hq_user_id) uniqueness.
  return db.transaction(async (tx) => {
    if (!viaCredentialShareId) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`video-processors:${allianceId}`}, 0))`,
      );
    }

    const [existing] = await tx
      .select({ id: schema.allianceVideoProcessors.id })
      .from(schema.allianceVideoProcessors)
      .where(
        and(
          eq(schema.allianceVideoProcessors.allianceId, allianceId),
          eq(schema.allianceVideoProcessors.hqUserId, hqUserId),
        ),
      )
      .limit(1);
    if (existing) {
      return { ok: true as const, alreadyGranted: true };
    }

    if (!viaCredentialShareId) {
      const counted = await tx
        .select({ id: schema.allianceVideoProcessors.id })
        .from(schema.allianceVideoProcessors)
        .where(
          and(
            eq(schema.allianceVideoProcessors.allianceId, allianceId),
            isNull(schema.allianceVideoProcessors.viaCredentialShareId),
          ),
        );
      if (counted.length >= MAX_VIDEO_PROCESSORS) {
        return { ok: false as const, code: "slots_full" as const };
      }
    } else {
      const [share] = await tx
        .select({
          allianceId: schema.ashedCredentialShares.allianceId,
          delegateHqUserId: schema.ashedCredentialShares.delegateHqUserId,
          status: schema.ashedCredentialShares.status,
          capabilities: schema.ashedCredentialShares.capabilities,
        })
        .from(schema.ashedCredentialShares)
        .where(eq(schema.ashedCredentialShares.id, viaCredentialShareId))
        .limit(1);

      const capabilities = share
        ? parseCredentialShareCapabilities(share.capabilities)
        : [];
      if (
        !share ||
        share.status !== "active" ||
        share.allianceId !== allianceId ||
        share.delegateHqUserId !== hqUserId ||
        !capabilities.includes("video:process")
      ) {
        return { ok: false as const, code: "invalid_share_link" as const };
      }
    }

    await tx.insert(schema.allianceVideoProcessors).values({
      id: nanoid(16),
      allianceId,
      hqUserId,
      grantedByHqUserId,
      viaCredentialShareId: viaCredentialShareId ?? null,
    });

    return { ok: true as const, alreadyGranted: false };
  });
}

export async function revokeVideoProcessor(params: {
  allianceId: string;
  hqUserId: string;
}): Promise<void> {
  const { allianceId, hqUserId } = params;
  const db = getDb();
  await db
    .delete(schema.allianceVideoProcessors)
    .where(
      and(
        eq(schema.allianceVideoProcessors.allianceId, allianceId),
        eq(schema.allianceVideoProcessors.hqUserId, hqUserId),
      ),
    );
}
