import type {
  MainSquadSource,
  MainSquadType,
} from "@/lib/commanders/main-squad.shared";
import {
  FRONTLINE_BREAKTHROUGH_TARGET,
  frontlinePositiveInteger,
  normalizeFrontlineScore,
} from "@/lib/video/frontline-breakthrough.shared";

export type CommanderProfilePayload = {
  member: {
    ashedMemberId: string;
    currentName: string;
    previousNames: string[];
    status: string;
    /** Numeric alliance rank 1–5 when known; used for officer invite gating. */
    allianceRank: number | null;
    rankLabel: string;
    titleLabel: string;
    powerLevel: string | null;
    totalHeroPower: number | null;
    /** Reported lifetime kills; null when unreported. */
    kills: number | null;
    memberLevel: number | null;
    profession: string | null;
    professionLevel: number | null;
    mainSquad: MainSquadType | null;
    mainSquadSource: MainSquadSource | null;
    canEditMainSquad: boolean;
    /** Viewer linked this commander via name+UID (self-report path). */
    viewerIsOwner: boolean;
    /** Viewer has members:write (officer override path). */
    canOfficerOverrideMainSquad: boolean;
    /** Viewer may generate a commander claim invite for this roster member. */
    viewerCanIssueClaimInvite: boolean;
    /** Viewer may issue R4 officer / R5 owner hybrid claim invites (rank exceptions apply for HQ officers). */
    viewerCanIssueOfficerInvite: boolean;
    /** Viewer (alliance owner or platform maintainer) may break-glass unlink. */
    viewerCanBreakGlassUnlink: boolean;
    /** Viewer (members:write) may fold a duplicate roster member into this active one. */
    viewerCanMergeDuplicate: boolean;
    /** Viewer may open Last War store to gift bricks to this peer Commander (requires known game UID). */
    canGiftStoreBricks: boolean;
    /** Viewer may create/manage tip-jar badge for this Commander (own linked). */
    canManageTipJar: boolean;
    /** Present only when the viewer is the HQ user who linked this commander. */
    gameUid: string | null;
    /** ISO-ish country from LastRank, when synced. */
    country: string | null;
    /** Last War in-game portrait URL when known. */
    gameAvatarUrl: string | null;
  };
  alliance: {
    id: string;
    tag: string | null;
    name: string | null;
    slug: string;
  };
  hqUser: {
    id: string;
    displayName: string | null;
    email: string | null;
  } | null;
  discordLinks: Array<{
    discordUserId: string;
    discordUsername: string | null;
    linkedAt: string;
  }>;
  tenureHistory: Array<{
    allianceId: string;
    allianceTag: string | null;
    allianceName: string | null;
    ashedMemberId: string;
    joinedAt: string;
    leftAt: string | null;
    isCurrent: boolean;
  }>;
  rankTimeline: Array<{
    id: string;
    allianceRank: number;
    allianceRankTitle: string | null;
    effectiveDate: string;
    source: string;
  }>;
  vrHistory: Array<{
    seasonKey: string;
    highestBaseVr: number;
    updatedAt: string;
  }>;
  eventScores: Array<{
    eventId: string;
    eventName: string;
    boardKey: string | null;
    score: number | null;
    rank: number | null;
    frontlineStage?: number | null;
    updatedAt: string;
  }>;
  commendations: Array<{
    id: string;
    commendationType: string | null;
    notes: string | null;
    recordedDate: string | null;
  }>;
  violations: Array<{
    id: string;
    violationType: string | null;
    notes: string | null;
    recordedDate: string | null;
    expungedAt: string | null;
  }>;
  trainHighlights: Array<{
    date: string;
    role: "conductor" | "vip" | "substitute";
    lockedAt: string | null;
  }>;
  hqNotes: Array<{
    id: string;
    kind: "commendation" | "violation" | "note";
    body: string;
    createdAt: string;
  }>;
  operatingMode: "ashed" | "native";
};

export function parseEventScoreMetadata(
  metadata: unknown,
  scoreTarget?: string | null,
): {
  score: number | null;
  rank: number | null;
  frontlineStage: number | null;
} {
  if (!metadata || typeof metadata !== "object") {
    return { score: null, rank: null, frontlineStage: null };
  }
  const row = metadata as Record<string, unknown>;
  const scoreRaw = row.score ?? row.total_score ?? row.points;
  const rankRaw = row.rank ?? row.placement;
  const isFrontline = scoreTarget === FRONTLINE_BREAKTHROUGH_TARGET;
  let score = typeof scoreRaw === "number" ? scoreRaw : null;
  if (isFrontline) {
    const normalized = normalizeFrontlineScore(scoreRaw);
    score = normalized != null ? Number(normalized) : null;
  }
  const stageRaw = row.frontlineStage;
  return {
    score,
    rank: typeof rankRaw === "number" ? rankRaw : null,
    frontlineStage: isFrontline ? frontlinePositiveInteger(stageRaw) : null,
  };
}
