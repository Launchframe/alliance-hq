import { NextResponse } from "next/server";

import { writeTrainsOfficerAudit } from "@/lib/bff/officer-action-audit.server";
import { resolveTrainRequestContext } from "@/lib/trains/api-context";
import {
  getConductorStats,
  getConductorRecord,
} from "@/lib/trains/repository";
import {
  getServerCalendarDate,
  resolveTrainSeasonKey,
  rollForConductor,
  rollForVip,
  trainActionErrorResponse,
  assertRollAllowed,
} from "@/lib/trains/service";
import { resolveRollDayConfig } from "@/lib/trains/day-config-resolve.server";
import { rollEventForTrain } from "@/lib/trains/event-draw.server";
import { rollNumberedForTrain } from "@/lib/trains/numbered-spin.server";
import { resolveTrainActorHqUserId } from "@/lib/trains/train-ownership.server";
import { trainRollErrorResponse } from "@/lib/trains/roll-errors.server";
import { requireApiSession } from "@/lib/session";
import { requireTrainOfficer } from "@/lib/rbac/require-permission";
import { parseTrainTrack } from "@/lib/trains/track.shared";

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
    date?: string;
    role?: "conductor" | "vip";
    requestId?: string;
    expectedEligibilityFingerprint?: string;
    acknowledgePollFallback?: boolean;
    confirmSkipLastAndReseed?: boolean;
    track?: unknown;
    numberedFallback?: boolean;
  };

  const date = body.date?.trim() || getServerCalendarDate();
  const role = body.role ?? "conductor";
  const track = parseTrainTrack(body.track);
  const numberedFallback = body.numberedFallback === true;

  try {
    if (numberedFallback) assertRollAllowed(date);
    const seasonKey = await resolveTrainSeasonKey(ctx.allianceId);
    const dayConfig = await resolveRollDayConfig(
      ctx.allianceId,
      date,
      seasonKey,
      { track },
    );
    const dayRule =
      role === "vip" ? dayConfig.vipRule : dayConfig.conductorRule;

    const previous = await getConductorRecord(
      ctx.allianceId,
      date,
      seasonKey,
      undefined,
      track,
    );
    const result = numberedFallback
      ? await rollNumberedForTrain({
          allianceId: ctx.allianceId,
          date,
          role,
          seasonKey,
          track,
        })
      : dayRule?.kind === "event_scores"
        ? (
            await rollEventForTrain(
              {
                allianceId: ctx.allianceId,
                hqUserId: await resolveTrainActorHqUserId(session.id),
                sessionId: session.id,
              },
              {
                date,
                role,
                requestId: body.requestId ?? "",
                expectedEligibilityFingerprint:
                  body.expectedEligibilityFingerprint ?? "",
                acknowledgePollFallback: body.acknowledgePollFallback,
                seasonKey,
                track,
              },
            )
          ).result
        : role === "vip"
          ? await rollForVip({
              allianceId: ctx.allianceId,
              date,
              track,
            })
          : await rollForConductor({
              allianceId: ctx.allianceId,
              date,
              track,
              confirmSkipLastAndReseed: Boolean(body.confirmSkipLastAndReseed),
            });

    const previousMemberId =
      role === "vip" ? previous?.vipMemberId : previous?.conductorMemberId;
    const previousMemberName =
      role === "vip"
        ? previous?.vipMemberName
        : previous?.conductorMemberName;
    const overwritten = Boolean(
      previousMemberId && previousMemberId !== result.memberId,
    );
    await writeTrainsOfficerAudit({
      sessionId: session.id,
      allianceId: ctx.allianceId,
      hqUserId: session.hqUserId,
      action: numberedFallback
        ? role === "vip"
          ? "trains.vip_numbered_roll"
          : "trains.conductor_numbered_roll"
        : role === "vip"
          ? "trains.vip_roll"
          : "trains.conductor_roll",
      severity: overwritten ? "update" : "routine",
      resourceType: "train_conductor_record",
      resourceId: `${ctx.allianceId}:${date}`,
      resourceName: result.memberName,
      metadata: {
        date,
        role,
        track,
        landedMemberId: result.memberId,
        landedMemberName: result.memberName,
        numberedRank: result.numberedRank ?? null,
        numberedPoolSize: result.numberedPoolSize ?? null,
        previousMemberId: previousMemberId ?? null,
        previousMemberName: previousMemberName ?? null,
        overwritten,
        spinAgain: Boolean(previousMemberId && !previous?.lockedAt),
        source: numberedFallback ? "numbered_wheel" : "wheel",
      },
    });

    const record = await getConductorRecord(
      ctx.allianceId,
      date,
      seasonKey,
      undefined,
      track,
    );
    const stats =
      !numberedFallback && result.memberId && role === "conductor"
        ? await getConductorStats(ctx.allianceId, result.memberId, {
            beforeDate: date,
          })
        : null;

    return NextResponse.json({ result, record, stats });
  } catch (error) {
    const actionError = trainActionErrorResponse(error);
    if (actionError.status === 409) {
      return NextResponse.json(actionError.body, { status: actionError.status });
    }
    const { status, body } = trainRollErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}
