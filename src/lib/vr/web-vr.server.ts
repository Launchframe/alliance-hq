import "server-only";

import type { ActivityPrincipal } from "@/lib/activity/access.server";
import { ActivityWriteError } from "@/lib/activity/errors.server";
import { createDiscordTranslator, normalizeDiscordBotLocale, type DiscordTranslate } from "@/lib/discord/i18n";
import { getHqMemberLinkForUser } from "@/lib/member-link/repository.server";
import { peerMaxExcludingMember } from "@/lib/vr/anomaly";
import { processVrCommand, processVrConfirmation } from "@/lib/vr/command";
import { computeVrPercentile } from "@/lib/vr/percentile";
import type { MyVrPayload, MyVrPostResponse } from "@/lib/vr/my-vr.shared";
import {
  DEFAULT_WEEKLY_PASS_ACTIVE,
  effectiveBaseVr,
  WAR_RANK_VR_BONUS_MAX,
  WEEKLY_PASS_BOOST,
} from "@/lib/vr/effective-vr.shared";
import { auditWebVrCommand } from "@/lib/vr/web-vr-audit.server";
import { vrSeasonLockedMessage } from "@/lib/vr/vr-season-lock.shared";
import { loadVrProgressChartPayload } from "@/lib/vr/load-progress-chart";
import {
  countSeasonReporters,
  getCommanderByAshedMemberId,
  getHqVrPending,
  getMemberSeasonHigh,
  listMemberSeasonVrEvents,
  listSeasonVrRows,
  resolveVrSeasonContext,
  saveHqVrPending,
  upsertMemberSeasonVr,
  VrPendingChangedError,
  VrSubmissionChangedError,
} from "@/lib/vr/repository";
import type { VrPendingState } from "@/lib/vr/types";
import {
  coerceInstituteLevelFromBaseVr,
  formatInstituteLevelValidationError,
  instituteLevelForBaseVr,
  validateInstituteLevelForSeason,
} from "@/lib/vr/validation";

async function vrSetSuccessMessage(input: {
  translate: DiscordTranslate;
  seasonKey: string;
  baseVr: number;
  allianceId: string;
  ashedMemberId: string;
}): Promise<string> {
  const commander = await getCommanderByAshedMemberId(
    input.ashedMemberId,
    input.allianceId,
  );
  const level = instituteLevelForBaseVr(input.seasonKey, input.baseVr) ?? "?";
  const effectiveVr = effectiveBaseVr(
    input.baseVr,
    commander?.weeklyPassActive ?? DEFAULT_WEEKLY_PASS_ACTIVE,
    commander?.warRankVrBonus ?? 0,
    input.seasonKey,
  );
  return input.translate("vr.success", { level, effectiveVr });
}

export async function loadMyVrForUser(input: {
  allianceId: string;
  hqUserId: string;
}): Promise<MyVrPayload | null> {
  const link = await getHqMemberLinkForUser(input.allianceId, input.hqUserId);
  if (!link) {
    return null;
  }

  const season = await resolveVrSeasonContext(input.allianceId);
  // Resolve commander first so the chart payload can skip its own lookup.
  const commander = await getCommanderByAshedMemberId(link.ashedMemberId, input.allianceId);
  const [currentVr, seasonRows, events, progressChart] =
    await Promise.all([
      getMemberSeasonHigh(
        input.allianceId,
        link.ashedMemberId,
        season.seasonKey,
      ),
      listSeasonVrRows(input.allianceId, season.seasonKey),
      listMemberSeasonVrEvents(
        input.allianceId,
        season.seasonKey,
        link.ashedMemberId,
      ),
      loadVrProgressChartPayload({
        allianceId: input.allianceId,
        viewerCommanderId: commander?.commanderId ?? null,
        viewerAshedMemberId: link.ashedMemberId,
      }),
    ]);

  const reporterVrs = seasonRows.map((row) => row.highestBaseVr);
  const percentile =
    currentVr != null
      ? computeVrPercentile(reporterVrs, currentVr)
      : null;

  const seasonRow = seasonRows.find(
    (row) => row.ashedMemberId === link.ashedMemberId,
  );

  const seasonMaxVr =
    season.vrUpdatesLocked && currentVr != null && currentVr > 0
      ? currentVr
      : null;

  const instituteLevel =
    seasonRow?.instituteLevel ??
    (currentVr != null
      ? coerceInstituteLevelFromBaseVr(season.seasonKey, currentVr)
      : null);

  const passActive = commander?.weeklyPassActive ?? DEFAULT_WEEKLY_PASS_ACTIVE;
  const warRankVrBonus = commander?.warRankVrBonus ?? 0;

  return {
    seasonKey: season.seasonKey,
    isPostSeason: season.isPostSeason,
    vrUpdatesLocked: season.vrUpdatesLocked,
    vrSandboxActive: season.vrSandboxActive,
    priorSeason: season.priorSeason,
    seasonMaxVr,
    currentVr,
    instituteLevel,
    effectiveVr:
      currentVr != null && currentVr > 0
        ? effectiveBaseVr(
            currentVr,
            passActive,
            warRankVrBonus,
            season.seasonKey,
          )
        : null,
    weeklyPassBoost: WEEKLY_PASS_BOOST,
    updatedAt: seasonRow?.updatedAt.toISOString() ?? null,
    commanderName: link.memberDisplayName,
    weeklyPassActive: passActive,
    warRankVrBonus,
    warRankVrBonusMax: WAR_RANK_VR_BONUS_MAX,
    percentile,
    reporterCount: reporterVrs.length,
    events: events.map((event) => ({
      baseVr: event.baseVr,
      instituteLevel:
        event.instituteLevel ??
        coerceInstituteLevelFromBaseVr(season.seasonKey, event.baseVr),
      previousBaseVr: event.previousBaseVr,
      createdAt: event.createdAt.toISOString(),
      source: event.source,
    })),
    progressChart,
  };
}

export async function handleWebVrCommand(input: {
  sessionId: string;
  allianceId: string;
  hqUserId: string;
  principal: ActivityPrincipal;
  locale: string;
  explicitInstituteLevel?: number | null;
  confirm?: "yes" | "no" | null;
}): Promise<MyVrPostResponse | { code: "member_link_required" }> {
  const auditPayload = {
    explicitInstituteLevel: input.explicitInstituteLevel ?? null,
    confirm: input.confirm ?? null,
  };
  const translate = createDiscordTranslator(normalizeDiscordBotLocale(input.locale));
  let outcome: WebVrCommandCoreOutcome;
  try {
    outcome = await handleWebVrCommandCore(input);
  } catch (error) {
    if (error instanceof VrPendingChangedError) {
      outcome = {
        result: {
          status: "error",
          message: translate("errors.noConfirm"),
        },
        ashedMemberId: null,
        commanderId: null,
      };
    } else if (
      error instanceof VrSubmissionChangedError ||
      error instanceof ActivityWriteError
    ) {
      outcome = {
        result: {
          status: "error",
          message: translate("activity.saveBlocked"),
        },
        ashedMemberId: null,
        commanderId: null,
      };
    } else {
      throw error;
    }
  }
  await auditWebVrCommand({
    sessionId: input.sessionId,
    allianceId: input.allianceId,
    hqUserId: input.hqUserId,
    commanderId: outcome.commanderId,
    payload: auditPayload,
    result: outcome.result,
  });
  return outcome.result;
}

type WebVrCommandCoreOutcome = {
  result: MyVrPostResponse | { code: "member_link_required" };
  ashedMemberId: string | null;
  commanderId: string | null;
};

async function handleWebVrCommandCore(input: {
  sessionId: string;
  allianceId: string;
  hqUserId: string;
  principal: ActivityPrincipal;
  locale: string;
  explicitInstituteLevel?: number | null;
  confirm?: "yes" | "no" | null;
}): Promise<WebVrCommandCoreOutcome> {
  if (
    input.principal.hqUserId !== input.hqUserId ||
    input.principal.currentAllianceId !== input.allianceId ||
    input.principal.sessionId !== input.sessionId
  ) {
    return {
      result: { code: "member_link_required" },
      ashedMemberId: null,
      commanderId: null,
    };
  }
  const link = await getHqMemberLinkForUser(input.allianceId, input.hqUserId);
  if (!link) {
    return {
      result: { code: "member_link_required" },
      ashedMemberId: null,
      commanderId: null,
    };
  }

  const translate = createDiscordTranslator(normalizeDiscordBotLocale(input.locale));
  const season = await resolveVrSeasonContext(input.allianceId);
  const commander = await getCommanderByAshedMemberId(
    link.ashedMemberId,
    input.allianceId,
  );
  const commanderId = commander?.commanderId ?? null;

  if (season.vrUpdatesLocked) {
    return {
      result: {
        status: "season_locked",
        message: vrSeasonLockedMessage(translate),
      },
      ashedMemberId: link.ashedMemberId,
      commanderId,
    };
  }

  if (input.confirm) {
    return {
      result: await handleWebVrConfirm({
        allianceId: input.allianceId,
        hqUserId: input.hqUserId,
        ashedMemberId: link.ashedMemberId,
        commanderId,
        seasonKey: season.seasonKey,
        answer: input.confirm,
        translate,
        principal: input.principal,
      }),
      ashedMemberId: link.ashedMemberId,
      commanderId,
    };
  }

  const pending = await getHqVrPending(input.allianceId, input.hqUserId);
  const [seasonHigh, reporterCount, seasonRows] = await Promise.all([
    getMemberSeasonHigh(input.allianceId, link.ashedMemberId, season.seasonKey),
    countSeasonReporters(input.allianceId, season.seasonKey),
    listSeasonVrRows(input.allianceId, season.seasonKey),
  ]);
  const peerMax = peerMaxExcludingMember(seasonRows, link.ashedMemberId);

  let explicitBaseVr: number | undefined;
  if (input.explicitInstituteLevel != null) {
    const validated = validateInstituteLevelForSeason(
      season.seasonKey,
      input.explicitInstituteLevel,
    );
    if (!validated.ok) {
      return {
        result: {
          status: "validation_error",
          message: formatInstituteLevelValidationError(validated),
        },
        ashedMemberId: link.ashedMemberId,
        commanderId,
      };
    }
    explicitBaseVr = validated.baseVr;
  }

  const result = processVrCommand({
    explicitLevel: explicitBaseVr,
    seasonHigh,
    ashedMemberId: link.ashedMemberId,
    commanderId,
    pending: pending as VrPendingState | null,
    reporterCount,
    peerMax,
    translate,
    seasonKey: season.seasonKey,
  });

  if (result.action.type === "set_vr") {
    await upsertMemberSeasonVr({
      allianceId: input.allianceId,
      ashedMemberId: result.action.ashedMemberId || link.ashedMemberId,
      commanderId: result.action.commanderId ?? commanderId,
      seasonKey: season.seasonKey,
      baseVr: result.action.vr,
      hqUserId: input.hqUserId,
      flagReason: result.action.flagReason ?? null,
      eventSource: "web",
      activity: {
        identity: { kind: "web", principal: input.principal },
        expectedPreviousBaseVr: seasonHigh,
        ...(pending
          ? { pending: { expected: pending, required: false } }
          : {}),
      },
    });
    const message = await vrSetSuccessMessage({
      translate,
      seasonKey: season.seasonKey,
      baseVr: result.action.vr,
      allianceId: input.allianceId,
      ashedMemberId: result.action.ashedMemberId,
    });
    return {
      result: {
        status: "set_vr",
        message,
        newVr: result.action.vr,
        newInstituteLevel: instituteLevelForBaseVr(
          season.seasonKey,
          result.action.vr,
        ),
      },
      ashedMemberId: link.ashedMemberId,
      commanderId: result.action.commanderId ?? commanderId,
    };
  }

  await saveHqVrPending(input.allianceId, input.hqUserId, result.pending);

  if (result.needsConfirmation && result.proposedVr != null) {
    return {
      result: {
        status: "anomaly_confirm",
        message: result.reply,
        proposedVr: result.proposedVr,
        proposedInstituteLevel: instituteLevelForBaseVr(
          season.seasonKey,
          result.proposedVr,
        ),
      },
      ashedMemberId: link.ashedMemberId,
      commanderId,
    };
  }

  return {
    result: {
      status: "error",
      message: result.reply,
    },
    ashedMemberId: link.ashedMemberId,
    commanderId,
  };
}

async function handleWebVrConfirm(input: {
  allianceId: string;
  hqUserId: string;
  ashedMemberId: string;
  commanderId: string | null;
  seasonKey: string;
  answer: "yes" | "no";
  translate: ReturnType<typeof createDiscordTranslator>;
  principal: ActivityPrincipal;
}): Promise<MyVrPostResponse> {
  const season = await resolveVrSeasonContext(input.allianceId);
  if (season.vrUpdatesLocked) {
    return {
      status: "season_locked",
      message: vrSeasonLockedMessage(input.translate),
    };
  }

  const pending = await getHqVrPending(input.allianceId, input.hqUserId);
  if (
    !pending ||
    pending.kind !== "anomaly_confirm" ||
    season.seasonKey !== input.seasonKey ||
    pending.seasonKey !== season.seasonKey ||
    (pending.commanderId != null &&
      pending.commanderId !== input.commanderId) ||
    (pending.ashedMemberId != null &&
      pending.ashedMemberId !== input.ashedMemberId)
  ) {
    return {
      status: "error",
      message: input.translate("errors.noConfirm"),
    };
  }

  const result = processVrConfirmation({
    answer: input.answer,
    pending,
    translate: input.translate,
    seasonKey: input.seasonKey,
  });

  if (result.action.type === "set_vr") {
    const seasonHigh = await getMemberSeasonHigh(
      input.allianceId,
      input.ashedMemberId,
      input.seasonKey,
    );
    await upsertMemberSeasonVr({
      allianceId: input.allianceId,
      ashedMemberId: result.action.ashedMemberId || input.ashedMemberId,
      commanderId: result.action.commanderId ?? input.commanderId,
      seasonKey: input.seasonKey,
      baseVr: result.action.vr,
      hqUserId: input.hqUserId,
      flagReason: result.action.flagReason ?? null,
      eventSource: "web",
      activity: {
        identity: { kind: "web", principal: input.principal },
        expectedPreviousBaseVr: seasonHigh,
        pending: { expected: pending, required: true },
      },
    });
    const message = await vrSetSuccessMessage({
      translate: input.translate,
      seasonKey: input.seasonKey,
      baseVr: result.action.vr,
      allianceId: input.allianceId,
      ashedMemberId: result.action.ashedMemberId || input.ashedMemberId,
    });
    return {
      status: "set_vr",
      message,
      newVr: result.action.vr,
      newInstituteLevel: instituteLevelForBaseVr(
        input.seasonKey,
        result.action.vr,
      ),
    };
  }

  await saveHqVrPending(input.allianceId, input.hqUserId, result.pending);

  return {
    status: input.answer === "no" ? "anomaly_rejected" : "error",
    message: result.reply,
  };
}
