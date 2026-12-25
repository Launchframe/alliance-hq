import "server-only";

import type { ParsedConnection } from "@/lib/connectionString";
import { isSyntheticNativeAshedAllianceId } from "@/lib/lastrank/ashed-credential.server";
import {
  createAshedMember,
  markAshedMemberFormer,
} from "@/lib/members/ashed-member-write.server";
import { syncMemberNameToAshed } from "@/lib/members/member-name-sync.server";
import { syncMemberRankToAshed } from "@/lib/trains/rank-sync";
import { resolveAllianceAshedBotConnection } from "@/lib/vr/member-roster";

export type RosterCommitAshedContext = {
  linkedAshedAllianceId: string;
  connection: ParsedConnection;
};

export async function resolveRosterCommitAshedContext(input: {
  allianceId: string;
  linkedAshedAllianceId: string | null;
  sessionConnection?: ParsedConnection | null;
}): Promise<RosterCommitAshedContext | null> {
  const linked = input.linkedAshedAllianceId?.trim();
  if (!linked || isSyntheticNativeAshedAllianceId(linked)) {
    return null;
  }
  const connection =
    input.sessionConnection ??
    (await resolveAllianceAshedBotConnection(input.allianceId));
  if (!connection) return null;
  return { linkedAshedAllianceId: linked, connection };
}

export async function createRemoteMemberForRosterCommit(input: {
  context: RosterCommitAshedContext;
  currentName: string;
  allianceRank: number;
  allianceRankTitle?: string | null;
}): Promise<string> {
  const ashedMemberId = await createAshedMember({
    connection: input.context.connection,
    ashedAllianceId: input.context.linkedAshedAllianceId,
    currentName: input.currentName,
  });
  await syncMemberRankToAshed(
    input.context.connection,
    ashedMemberId,
    input.allianceRank,
    input.allianceRankTitle,
  );
  return ashedMemberId;
}

export async function syncRosterMemberUpdateToAshed(input: {
  context: RosterCommitAshedContext;
  ashedMemberId: string;
  currentName: string;
  previousNames: string[];
  nameChanged: boolean;
  rankChanged: boolean;
  allianceRank: number;
  allianceRankTitle?: string | null;
}): Promise<void> {
  if (input.nameChanged) {
    await syncMemberNameToAshed(
      input.context.connection,
      input.ashedMemberId,
      input.currentName,
      input.previousNames,
    );
  }
  if (input.rankChanged) {
    await syncMemberRankToAshed(
      input.context.connection,
      input.ashedMemberId,
      input.allianceRank,
      input.allianceRankTitle,
    );
  }
}

export async function retireRemoteMembersForRosterCommit(input: {
  context: RosterCommitAshedContext;
  ashedMemberIds: string[];
}): Promise<void> {
  for (const ashedMemberId of input.ashedMemberIds) {
    await markAshedMemberFormer({
      connection: input.context.connection,
      ashedMemberId,
    });
  }
}