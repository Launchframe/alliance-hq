import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { getActivityPrincipalForSession } from "@/lib/activity/access.server";
import { getHqMemberLinkForUser } from "@/lib/member-link/repository.server";
import { requireApiSession } from "@/lib/session";
import { requireSessionPermission } from "@/lib/rbac/require-permission";
import {
  WAR_RANK_VR_BONUS_MAX,
  WAR_RANK_VR_FIRST_SEASON,
} from "@/lib/vr/effective-vr.shared";
import { seasonNumberFromKey } from "@/lib/vr/institute-levels.shared";
import {
  getCommanderByAshedMemberId,
  resolveVrSeasonContext,
  setWarRankVrBonus,
  WarRankVrBonusTargetChangedError,
} from "@/lib/vr/repository";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  warRankVrBonus: z.number().int().min(0).max(WAR_RANK_VR_BONUS_MAX),
});

export async function POST(request: Request) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;

  const session = sessionOrError;
  const denied = await requireSessionPermission(session.id, "members:read");
  if (denied) return denied;

  const allianceId = session.currentAllianceId ?? session.allianceId;
  if (!allianceId || !session.hqUserId) {
    return NextResponse.json({ error: "No alliance selected." }, { status: 400 });
  }

  const principal = await getActivityPrincipalForSession(session);
  if (!principal || principal.currentAllianceId !== allianceId) {
    const t = await getTranslations("activity");
    return NextResponse.json({ error: t("accessChanged") }, { status: 403 });
  }

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const season = await resolveVrSeasonContext(allianceId);
  if (
    seasonNumberFromKey(season.seasonKey) < WAR_RANK_VR_FIRST_SEASON &&
    body.warRankVrBonus !== 0
  ) {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const link = await getHqMemberLinkForUser(allianceId, session.hqUserId);
  if (!link) {
    return NextResponse.json(
      { code: "member_link_required", error: "Link your commander first." },
      { status: 403 },
    );
  }

  const commander = await getCommanderByAshedMemberId(
    link.ashedMemberId,
    allianceId,
  );
  if (!commander) {
    return NextResponse.json(
      { error: "Commander not found in this alliance." },
      { status: 404 },
    );
  }

  try {
    await setWarRankVrBonus({
      commanderId: commander.commanderId,
      allianceId,
      ashedMemberId: link.ashedMemberId,
      warRankVrBonus: body.warRankVrBonus,
    });
  } catch (error) {
    if (error instanceof WarRankVrBonusTargetChangedError) {
      const t = await getTranslations("discordBot.weeklyPass");
      return NextResponse.json(
        { error: t("commanderNotFound") },
        { status: 404 },
      );
    }
    throw error;
  }

  return NextResponse.json({ ok: true });
}
