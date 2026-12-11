import { NextResponse } from "next/server";

import { writeTrainsOfficerAudit } from "@/lib/bff/officer-action-audit.server";
import { resolveTrainRequestContext } from "@/lib/trains/api-context";
import { isRankPoolSkipType } from "@/lib/trains/pool-skip.shared";
import { releasePermanentPoolSkips } from "@/lib/trains/pool";
import type { PoolType } from "@/lib/trains/types";
import { requireApiSession } from "@/lib/session";
import { requireTrainOfficer } from "@/lib/rbac/require-permission";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;

  const session = sessionOrError;
  const denied = await requireTrainOfficer(session.id);
  if (denied) return denied;

  const ctx = await resolveTrainRequestContext();
  if (ctx instanceof NextResponse) return ctx;

  const body = (await request.json()) as {
    poolType?: PoolType;
    memberIds?: string[];
  };
  const poolType = body.poolType;
  const memberIds = [...new Set(body.memberIds ?? [])].filter(Boolean);
  if (!poolType || !isRankPoolSkipType(poolType) || memberIds.length === 0) {
    return NextResponse.json(
      { error: "Release applies to a rank-pool member." },
      { status: 400 },
    );
  }

  const result = await releasePermanentPoolSkips({
    allianceId: ctx.allianceId,
    poolType,
    memberIds,
  });

  await writeTrainsOfficerAudit({
    sessionId: session.id,
    allianceId: ctx.allianceId,
    hqUserId: session.hqUserId,
    action: "trains.pool_release_permanent_skip",
    severity: "update",
    resourceType: "conductor_pool",
    resourceId: `${ctx.allianceId}:${poolType}`,
    metadata: { poolType, memberIds: result.released },
  });

  return NextResponse.json(result);
}
