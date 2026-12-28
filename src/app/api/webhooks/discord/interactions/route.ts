import { after, NextResponse } from "next/server";
import { handleDiscordCoverage, showDiscordCoverage } from "@/lib/time-off/discord-coverage.server";
import { waitUntil } from "@vercel/functions";

import {
  createDiscordTranslator,
  getDiscordBotLocale,
  normalizeDiscordBotLocale,
  parseLanguageChoice,
  type DiscordBotLocale,
} from "@/lib/discord/i18n";
import { resolveDiscordInteractionTranslator } from "@/lib/discord/interaction-locale.server";
import { downloadDiscordAttachment } from "@/lib/discord/attachments";
import { parseThpSlashInput } from "@/lib/discord/thp-slash-input";
import { editDiscordOriginalInteraction, editDiscordOriginalInteractionWithFiles, sendDiscordFollowup } from "@/lib/discord/interaction-followup.server";
import {
  DISCORD_PING_RESPONSE,
  buildCharacterPickerButtons,
  buildLinkFailureButtons,
  buildLinkFuzzyButtons,
  buildLinkIdentityConfirmButtons,
  buildThpConfirmButtons,
  buildKillsConfirmButtons,
  buildTrainConfirmButtons,
  buildTrainGiftConfirmButtons,
  buildTrainGiftPickButtons,
  buildTrainPickButtons,
  buildWhoIsClaimButton,
  buildWhoIsPickButtons,
  buildVrConfirmButtons,
  buildWalkthroughDoneButton,
  discordComponentMessageResponse,
  discordDeferredChannelResponse,
  discordDeferredEphemeralResponse,
  discordDeferredUpdateResponse,
  discordMessageResponse,
  discordModalResponse,
  interactionApplicationId,
  interactionDiscordUserId,
  interactionDiscordUsername,
  interactionChannelId,
  interactionGuildId,
  interactionToken,
  parseButtonCustomId,
  parseModalCustomId,
  parseModalTextInput,
  parseLinkSlashOptions,
  parseResolvedTargetMessage,
  parseSlashOptionBoolean,
  parseSlashOptionInteger,
  parseSlashOptionString,
  parseSlashOptionUser,
  parseVrChartSlashCommanderNames,
  parseVrSlashLevel,
  resolveDiscordPublicKey,
  verifyDiscordInteractionRequest,
  type DiscordInteractionPayload,
} from "@/lib/discord/interactions";
import { emitAdminAlert } from "@/lib/events/admin-alerts";
import { lookupPlayerByUid } from "@/lib/lastwar/player-lookup.server";
import {
  recordMemberLinkHelpRequest,
  resolveDiscordHelpContext,
} from "@/lib/member-link/member-link-help-queue.server";
import { getDiscordBotPending } from "@/lib/vr/repository";
import {
  handleDiscordThpButtonConfirm,
  handleDiscordThpCharacterPick,
  handleDiscordThpSlash,
} from "@/lib/thp/service";
import { buildThpSlashDiscordResponse } from "@/lib/thp/discord-slash-response";
import { isDiscordThpSlashCommand } from "@/lib/thp/discord-command-names";
import {
  handleDiscordKillsButtonConfirm,
  handleDiscordKillsCharacterPick,
  handleDiscordKillsSlash,
} from "@/lib/kills/service";
import { isDiscordKillsSlashCommand } from "@/lib/kills/discord-command-names";
import {
  handleDiscordHelp,
  handleDiscordLanguage,
  handleDiscordLinkAlliance,
  handleDiscordLinkCommanderSlash,
  handleDiscordLinkFuzzyPick,
  handleDiscordLinkIdentityConfirm,
  handleDiscordLinkStartOver,
  handleDiscordLinkToAshedSeat,
  handleDiscordLinkUser,
  handleDiscordSetVrReportChannel,
  handleDiscordUnlinkPick,
  handleDiscordUnlinkWithContext,
  handleDiscordVrButtonConfirm,
  handleDiscordVrCharacterPick,
  handleDiscordVrReport,
  handleDiscordVrSlash,
  handleDiscordWeeklyPass,
  handleDiscordWeeklyPassCharacterPick,
  handleDiscordWalkthroughDone,
  handleDiscordWhatIsMyKills,
  handleDiscordWhatIsMyThp,
  handleDiscordWhatIsMyVr,
  resolveAllianceForGuild,
} from "@/lib/vr/service";
import { resolveSetupMessage } from "@/lib/vr/bot-user-context";
import {
  isDiscordCommanderLinkCommand,
  isDiscordLanguageSlashCommand,
  isDiscordVrSlashCommand,
} from "@/lib/vr/discord-command-names";
import {
  handleDiscordSetBankingChannel,
  handleDiscordSetR4Channel,
  handleDiscordSetRegularEventsChannel,
  handleDiscordSetSeasonalEventsChannel,
} from "@/lib/battle-plan/discord-channel-handlers.server";
import {
  handleDiscordWhatIsMyThpChart,
  handleDiscordWhatIsMyVrChart,
  isDiscordThpChartCommand,
  isDiscordVrChartCommand,
} from "@/lib/vr/bot-chart-query";
import {
  handleDiscordSetTrainChannel,
  handleDiscordTrainConductorPick,
  handleDiscordTrainIsReady,
  handleDiscordWhoIsConductor,
  handleDiscordSetConductor,
} from "@/lib/trains/discord-bot-handlers.server";
import {
  handleDiscordGiftConfirm,
  handleDiscordGiftMyTrain,
  handleDiscordGiftPick,
} from "@/lib/trains/discord-gift-handler.server";
import { loadAllianceMembersForBot } from "@/lib/vr/member-roster";
import {
  handleDiscordMyEngineers,
  handleDiscordProfessionSelect,
  handleDiscordProfessionSwitchConfirm,
  handleDiscordSetProfessionChannel,
  handleDiscordSwitchProfession,
} from "@/lib/professions/discord-bot-handlers.server";
import {
  buildProfessionSelectButtons,
  buildProfessionSwitchConfirmButtons,
} from "@/lib/discord/interactions";
import { handleBoardingDiscord } from "@/lib/trains/boarding.discord.server";
import { handlePlunderPlanDiscord, openPlunderPlanModal, plunderComponentNeedsModal } from "@/lib/plunder-plan/discord.server";
import { handleDiscordTimeOff, openDiscordTimeOffModal } from "@/lib/time-off/discord-bot-handlers.server";
import { isDiscordTimeOffSlashCommand } from "@/lib/time-off/discord-command-names";
import { timeOffComponentNeedsModal } from "@/lib/time-off/discord-workflow.shared";
import { parsePerformanceNotesPendingForAlliance } from "@/lib/performance-notes/pending-state";
import {
  handlePerformanceBatchSlash,
  handlePerformanceNoteAttachChoice,
  handlePerformanceNoteMemberModal,
  handlePerformanceNotePick,
  handlePerformanceNoteSkip,
  handlePerformanceNoteSlash,
  handlePerformanceReasonModal,
  type PerfInteractionResult,
} from "@/lib/performance-notes/discord-handlers.server";
import {
  handleDiscordWhoIs,
  handleDiscordWhoIsClaimInvite,
} from "@/lib/discord/who-is-bot-handlers.server";
import {
  DISCORD_SET_TRANSLATION_COMMAND,
  DISCORD_TRANSLATION_LANGUAGE_COMMAND,
  isDiscordTranslateMessageCommand,
} from "@/lib/translate/discord-command-names";
import {
  handleDiscordSetTranslation,
  handleDiscordTranslateMessage,
  handleDiscordTranslationLanguage,
} from "@/lib/translate/discord-handlers.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Screenshot OCR can exceed Discord's 3s ACK; deferred work continues via waitUntil. */
export const maxDuration = 60;

/** Link flows may include UIDs; keep those replies ephemeral-only. */
const EPHEMERAL = { ephemeral: true } as const;
/** Channel-visible replies for auditable setup actions (e.g. `/set-*` commands). */
const CHANNEL_VISIBLE = { ephemeral: false } as const;

type BackgroundTask = () => Promise<void>;

function scheduleBackgroundTask(
  scheduleBackground: ((task: BackgroundTask) => void) | undefined,
  task: BackgroundTask,
) {
  if (scheduleBackground) {
    scheduleBackground(task);
    return;
  }
  if (process.env.VERCEL) {
    waitUntil(task());
    return;
  }
  void task();
}

function discordButtonResponse(
  content: string,
  components?: ReturnType<typeof buildWalkthroughDoneButton>,
  options?: { ephemeral?: boolean },
) {
  return discordComponentMessageResponse(content, components, options ?? EPHEMERAL);
}

function channelVisibleCommandResponse(
  content: string,
  components?: ReturnType<typeof buildWalkthroughDoneButton>,
) {
  return discordMessageResponse(content, components, CHANNEL_VISIBLE);
}

function serializePerfInteraction(result: PerfInteractionResult) {
  if (result.type === "modal") {
    return discordModalResponse({
      customId: result.customId,
      title: result.title,
      fieldCustomId: result.fieldCustomId,
      fieldLabel: result.fieldLabel,
      paragraph: result.paragraph,
      maxLength: result.maxLength, value: result.value, required: result.required,
    });
  }
  const components = result.components as
    | ReturnType<typeof buildWalkthroughDoneButton>
    | undefined;
  if (result.update) {
    return discordComponentMessageResponse(
      result.content,
      components,
      EPHEMERAL,
    );
  }
  return discordMessageResponse(result.content, components, EPHEMERAL);
}

async function resolveInteractionContext(payload: DiscordInteractionPayload) {
  const discordUserId = interactionDiscordUserId(payload);
  const guildId = interactionGuildId(payload);
  const locale = discordUserId
    ? await getDiscordBotLocale(discordUserId, payload.locale)
    : ("en-US" as DiscordBotLocale);
  const allianceId = await resolveAllianceForGuild(guildId);
  return { discordUserId, guildId, locale, allianceId };
}

async function setupMessage(
  locale: DiscordBotLocale,
  guildId: string | null,
  discordUserId: string,
): Promise<string> {
  if (process.env.DISCORD_ALLIANCE_ID?.trim()) {
    const t = createDiscordTranslator(locale);
    return t("errors.legacyMisconfigured");
  }
  return resolveSetupMessage(locale, guildId, discordUserId);
}

async function handleLinkCommanderSlash(
  payload: DiscordInteractionPayload,
  input: {
    discordUserId: string;
    guildId: string;
    locale: DiscordBotLocale;
    allianceId: string | null;
    discordUsername: string | undefined;
  },
) {
  const { replace } = parseLinkSlashOptions(payload);

  const result = await handleDiscordLinkCommanderSlash({
    allianceId: input.allianceId,
    guildId: input.guildId,
    discordUserId: input.discordUserId,
    discordUsername: input.discordUsername,
    replaceAll: replace,
    locale: input.locale,
  });

  return discordMessageResponse(result.reply, undefined, EPHEMERAL);
}

async function handleSlashCommand(
  payload: DiscordInteractionPayload,
  scheduleBackground?: (task: BackgroundTask) => void,
) {
  const commandName = payload.data?.name;
  const { discordUserId, guildId, locale, allianceId } =
    await resolveInteractionContext(payload);
  const discordUsername = interactionDiscordUsername(payload);
  const t = createDiscordTranslator(locale);

  if (!discordUserId) {
    return discordMessageResponse(t("errors.unknownUser"));
  }

  if (commandName === "help") {
    const result = await handleDiscordHelp({
      guildId,
      discordUserId,
      locale,
    });
    const timeOffHelp = `${t("timeOff.helpMember")}\n${t("timeOff.helpOfficer")}\n${t("plunderPlan.help")}`;
    return discordMessageResponse(`${result.reply.slice(0, 1950 - timeOffHelp.length)}\n\n${timeOffHelp}`, undefined, EPHEMERAL);
  }

  if (isDiscordLanguageSlashCommand(commandName)) {
    const choice = parseSlashOptionString(payload, "locale");
    const parsed = parseLanguageChoice(choice);
    if (!parsed) {
      return discordMessageResponse(t("errors.invalidLanguage"));
    }
    const result = await handleDiscordLanguage({
      discordUserId,
      locale: parsed,
    });
    return discordMessageResponse(result.reply);
  }

  if (commandName === DISCORD_TRANSLATION_LANGUAGE_COMMAND) {
    const languageCode = parseSlashOptionString(payload, "language");
    const result = await handleDiscordTranslationLanguage({
      discordUserId,
      locale,
      languageCode,
    });
    return discordMessageResponse(result.reply, undefined, EPHEMERAL);
  }

  if (commandName === DISCORD_SET_TRANSLATION_COMMAND) {
    if (!guildId) {
      return discordMessageResponse(t("errors.guildNotRegistered"));
    }
    const enabled = parseSlashOptionBoolean(payload, "enabled") ?? true;
    const result = await handleDiscordSetTranslation({
      guildId,
      discordUserId,
      locale,
      enabled,
    });
    return discordMessageResponse(result.reply);
  }

  if (commandName === "link-alliance") {
    if (!guildId) {
      return discordMessageResponse(t("errors.guildNotRegistered"));
    }
    const tag = parseSlashOptionString(payload, "tag");
    const name = parseSlashOptionString(payload, "name");
    const result = await handleDiscordLinkAlliance({
      guildId,
      discordUserId,
      tag: tag ?? "",
      allianceName: name,
      locale,
    });
    return discordMessageResponse(result.reply);
  }

  if (commandName === "set-vr-report-channel") {
    if (!guildId) {
      return channelVisibleCommandResponse(t("errors.guildNotRegistered"));
    }
    const channelId = interactionChannelId(payload);
    if (!channelId) {
      return channelVisibleCommandResponse(t("errors.serverError"));
    }
    const result = await handleDiscordSetVrReportChannel({
      guildId,
      channelId,
      discordUserId,
      locale,
    });
    return channelVisibleCommandResponse(result.reply);
  }

  if (commandName === "set-train-channel") {
    if (!guildId) {
      return channelVisibleCommandResponse(t("errors.guildNotRegistered"));
    }
    const channelId = interactionChannelId(payload);
    if (!channelId) {
      return channelVisibleCommandResponse(t("errors.serverError"));
    }
    const result = await handleDiscordSetTrainChannel({
      guildId,
      channelId,
      discordUserId,
      locale,
    });
    return channelVisibleCommandResponse(result.reply);
  }

  if (commandName === "set-seasonal-events-channel") {
    if (!guildId) {
      return channelVisibleCommandResponse(t("errors.guildNotRegistered"));
    }
    const channelId = interactionChannelId(payload);
    if (!channelId) {
      return channelVisibleCommandResponse(t("errors.serverError"));
    }
    const result = await handleDiscordSetSeasonalEventsChannel({
      guildId,
      channelId,
      discordUserId,
      locale,
    });
    return channelVisibleCommandResponse(result.reply);
  }

  if (commandName === "set-regular-events-channel") {
    if (!guildId) {
      return channelVisibleCommandResponse(t("errors.guildNotRegistered"));
    }
    const channelId = interactionChannelId(payload);
    if (!channelId) {
      return channelVisibleCommandResponse(t("errors.serverError"));
    }
    const result = await handleDiscordSetRegularEventsChannel({
      guildId,
      channelId,
      discordUserId,
      locale,
    });
    return channelVisibleCommandResponse(result.reply);
  }

  if (commandName === "set-r4-channel") {
    if (!guildId) {
      return channelVisibleCommandResponse(t("errors.guildNotRegistered"));
    }
    const channelId = interactionChannelId(payload);
    if (!channelId) {
      return channelVisibleCommandResponse(t("errors.serverError"));
    }
    const result = await handleDiscordSetR4Channel({
      guildId,
      channelId,
      discordUserId,
      locale,
    });
    return channelVisibleCommandResponse(result.reply);
  }

  if (commandName === "set-banking-channel") {
    if (!guildId) {
      return channelVisibleCommandResponse(t("errors.guildNotRegistered"));
    }
    const channelId = interactionChannelId(payload);
    if (!channelId) {
      return channelVisibleCommandResponse(t("errors.serverError"));
    }
    const result = await handleDiscordSetBankingChannel({
      guildId,
      channelId,
      discordUserId,
      locale,
    });
    return channelVisibleCommandResponse(result.reply);
  }

  if (commandName === "link-ashed") {
    if (!guildId) {
      return discordMessageResponse(t("errors.guildNotRegistered"));
    }
    const tag = parseSlashOptionString(payload, "tag");
    const result = await handleDiscordLinkToAshedSeat({
      guildId,
      discordUserId,
      tag: tag ?? "",
      locale,
    });
    return discordMessageResponse(result.reply, undefined, EPHEMERAL);
  }

  if (commandName === "link") {
    const result = await handleDiscordLinkUser({
      guildId,
      discordUserId,
      locale,
    });
    return discordMessageResponse(result.reply, undefined, EPHEMERAL);
  }

  if (isDiscordCommanderLinkCommand(commandName)) {
    if (!guildId) {
      return discordMessageResponse(t("errors.guildNotRegistered"));
    }
    return handleLinkCommanderSlash(payload, {
      discordUserId,
      guildId,
      locale,
      allianceId,
      discordUsername,
    });
  }

  if (commandName === "unlink") {
    if (!guildId) {
      return discordMessageResponse(t("errors.guildNotRegistered"));
    }
    const name = parseSlashOptionString(payload, "name");
    const result = await handleDiscordUnlinkWithContext({
      guildId,
      discordUserId,
      locale,
      memberName: name,
    });
    if (result.picker?.length) {
      return discordMessageResponse(
        result.reply,
        buildCharacterPickerButtons(result.picker, "unlink"),
      );
    }
    return discordMessageResponse(result.reply);
  }

  if (!allianceId) {
    return discordMessageResponse(
      await setupMessage(locale, guildId, discordUserId),
    );
  }

  if (isDiscordTranslateMessageCommand(commandName)) {
    if (!guildId) {
      return discordMessageResponse(t("errors.guildNotRegistered"), undefined, EPHEMERAL);
    }
    const targetMessage = parseResolvedTargetMessage(payload);
    if (!targetMessage) {
      return discordMessageResponse(t("errors.serverError"), undefined, EPHEMERAL);
    }
    const applicationId = interactionApplicationId(payload);
    const token = interactionToken(payload);
    if (!applicationId || !token) {
      console.error("[discord-bot] translate missing application_id/token");
      return discordMessageResponse(t("errors.serverError"), undefined, EPHEMERAL);
    }

    // Provider latency can brush Discord's ~3s ACK window — defer, then edit.
    scheduleBackgroundTask(scheduleBackground, async () => {
      try {
        const result = await handleDiscordTranslateMessage({
          allianceId,
          guildId,
          discordUserId,
          locale,
          payloadLocale: payload.locale,
          message: { id: targetMessage.id, content: targetMessage.content },
        });
        await editDiscordOriginalInteraction({
          applicationId,
          interactionToken: token,
          content: result.reply,
          ephemeral: true,
        });
      } catch (error) {
        console.error("[discord-bot] deferred translate failed", error);
        await editDiscordOriginalInteraction({
          applicationId,
          interactionToken: token,
          content: t("translate.failed"),
          ephemeral: true,
        });
      }
    });

    return discordDeferredEphemeralResponse();
  }

  if (isDiscordVrSlashCommand(commandName)) {
    const explicitInstituteLevel = parseVrSlashLevel(payload);
    const result = await handleDiscordVrSlash({
      allianceId,
      discordUserId,
      explicitInstituteLevel,
      locale,
    });

    if (result.characterPicker?.length) {
      return discordMessageResponse(
        result.reply,
        buildCharacterPickerButtons(result.characterPicker),
      );
    }
    if (result.needsConfirmation && result.proposedVr != null) {
      return discordMessageResponse(
        result.reply,
        buildVrConfirmButtons(result.proposedVr, {
          yes: t("buttons.yes"),
          no: t("buttons.no"),
        }),
      );
    }
    return discordMessageResponse(result.reply);
  }

  if (isDiscordThpSlashCommand(commandName)) {
    const { explicitTotal, attachment } = parseThpSlashInput(payload);
    const thpLabels = {
      yes: t("buttons.yes"),
      no: t("buttons.no"),
    };

    // Screenshot OCR regularly exceeds Discord's ~3s ACK window — defer, then edit.
    if (attachment) {
      const applicationId = interactionApplicationId(payload);
      const token = interactionToken(payload);
      if (!applicationId || !token) {
        console.error("[discord-bot] thp screenshot missing application_id/token");
        return discordMessageResponse(t("errors.serverError"), undefined, EPHEMERAL);
      }

      scheduleBackgroundTask(scheduleBackground, async () => {
        try {
          let screenshotBuffer: Buffer;
          try {
            screenshotBuffer = await downloadDiscordAttachment(attachment);
          } catch (error) {
            console.error("[discord-bot] thp screenshot download failed", error);
            await editDiscordOriginalInteraction({
              applicationId,
              interactionToken: token,
              content: t("thp.ocrFailed"),
              ephemeral: true,
            });
            return;
          }

          const result = await handleDiscordThpSlash({
            allianceId,
            discordUserId,
            explicitTotal,
            screenshotBuffer,
            locale,
          });
          const response = buildThpSlashDiscordResponse(result, thpLabels);
          await editDiscordOriginalInteraction({
            applicationId,
            interactionToken: token,
            content: response.data.content,
            components: response.data.components,
            ephemeral: true,
          });
        } catch (error) {
          console.error("[discord-bot] deferred thp screenshot failed", error);
          await editDiscordOriginalInteraction({
            applicationId,
            interactionToken: token,
            content: t("errors.serverError"),
            ephemeral: true,
          });
        }
      });

      return discordDeferredEphemeralResponse();
    }

    const result = await handleDiscordThpSlash({
      allianceId,
      discordUserId,
      explicitTotal,
      screenshotBuffer: null,
      locale,
    });
    return buildThpSlashDiscordResponse(result, thpLabels);
  }

  if (isDiscordKillsSlashCommand(commandName)) {
    const explicitTotal = parseSlashOptionInteger(payload, "total");
    const result = await handleDiscordKillsSlash({
      allianceId,
      discordUserId,
      explicitTotal,
      locale,
    });

    if (result.characterPicker?.length) {
      return discordMessageResponse(
        result.reply,
        buildCharacterPickerButtons(result.characterPicker, "kills"),
        EPHEMERAL,
      );
    }
    if (result.needsConfirmation && result.proposedTotal != null) {
      return discordMessageResponse(
        result.reply,
        buildKillsConfirmButtons({
          yes: t("buttons.yes"),
          no: t("buttons.no"),
        }),
        EPHEMERAL,
      );
    }
    return discordMessageResponse(result.reply, undefined, EPHEMERAL);
  }

  if (commandName === "weekly-pass") {
    if (!guildId) {
      return discordMessageResponse(t("errors.guildNotRegistered"));
    }
    if (!allianceId) {
      return discordMessageResponse(
        await setupMessage(locale, guildId, discordUserId),
        undefined,
        EPHEMERAL,
      );
    }
    const active = parseSlashOptionBoolean(payload, "active") ?? true;
    const result = await handleDiscordWeeklyPass({
      discordUserId,
      allianceId,
      guildId,
      locale,
      active,
    });
    if (result.characterPicker?.length) {
      return discordMessageResponse(
        result.reply,
        buildCharacterPickerButtons(result.characterPicker, "weekly-pass"),
        EPHEMERAL,
      );
    }
    return discordMessageResponse(result.reply, undefined, EPHEMERAL);
  }

  if (commandName === "vr-report" || commandName === "takedown-teams") {
    const teamCount = parseSlashOptionInteger(payload, "teams");
    const result = await handleDiscordVrReport({
      allianceId,
      discordUserId,
      commandName:
        commandName === "takedown-teams" ? "takedown-teams" : "vr-report",
      teamCount,
      locale,
    });
    // Channel-visible so the whole alliance can read standings / teams.
    return discordMessageResponse(result.reply, undefined, { ephemeral: false });
  }

  if (commandName === "what-is-my-vr") {
    const result = await handleDiscordWhatIsMyVr({
      allianceId,
      discordUserId,
      locale,
    });
    return discordMessageResponse(result.reply, undefined, { ephemeral: false });
  }

  if (commandName === "what-is-my-thp") {
    const result = await handleDiscordWhatIsMyThp({
      allianceId,
      discordUserId,
      locale,
    });
    return discordMessageResponse(result.reply, undefined, { ephemeral: false });
  }

  if (isDiscordVrChartCommand(commandName) || isDiscordThpChartCommand(commandName)) {
    const applicationId = interactionApplicationId(payload);
    const token = interactionToken(payload);
    if (!applicationId || !token) {
      console.error("[discord-bot] chart command missing application_id/token");
      return discordMessageResponse(t("errors.serverError"), undefined, EPHEMERAL);
    }

    const chartKind = isDiscordVrChartCommand(commandName) ? "vr" : "thp";
    scheduleBackgroundTask(scheduleBackground, async () => {
      try {
        const result =
          chartKind === "vr"
            ? await handleDiscordWhatIsMyVrChart({
                allianceId,
                discordUserId,
                locale,
                additionalCommanderNames: parseVrChartSlashCommanderNames(payload),
              })
            : await handleDiscordWhatIsMyThpChart({
                allianceId,
                discordUserId,
                locale,
              });

        if (!result.ok) {
          await editDiscordOriginalInteraction({
            applicationId,
            interactionToken: token,
            content: result.content,
          });
          return;
        }

        const uploaded = await editDiscordOriginalInteractionWithFiles({
          applicationId,
          interactionToken: token,
          content: result.content,
          files: result.files,
        });
        if (!uploaded) {
          console.error(
            "[discord-bot] chart multipart edit failed; falling back to text caption",
          );
          await editDiscordOriginalInteraction({
            applicationId,
            interactionToken: token,
            content: result.content,
          });
        }
      } catch (error) {
        console.error("[discord-bot] deferred chart render failed", error);
        await editDiscordOriginalInteraction({
          applicationId,
          interactionToken: token,
          content: t("errors.serverError"),
        });
      }
    });

    return discordDeferredChannelResponse();
  }

  if (commandName === "what-is-my-kill-count") {
    const result = await handleDiscordWhatIsMyKills({
      allianceId,
      discordUserId,
      locale,
    });
    return discordMessageResponse(result.reply, undefined, { ephemeral: false });
  }

  if (commandName === "who-is-conductor") {
    const date = parseSlashOptionString(payload, "date");
    const result = await handleDiscordWhoIsConductor({
      allianceId,
      discordUserId,
      locale,
      date,
    });
    return discordMessageResponse(result.reply, undefined, EPHEMERAL);
  }

  if (commandName === "set-conductor") {
    if (!guildId) {
      return channelVisibleCommandResponse(t("errors.guildNotRegistered"));
    }
    const name = parseSlashOptionString(payload, "name");
    const date = parseSlashOptionString(payload, "date");
    if (!name?.trim()) {
      return channelVisibleCommandResponse(t("train.usageSetConductor"));
    }
    const result = await handleDiscordSetConductor({
      allianceId,
      guildId,
      discordUserId,
      locale,
      name,
      date,
    });
    if (result.pickCandidates?.length) {
      return channelVisibleCommandResponse(
        result.reply,
        buildTrainPickButtons(result.pickCandidates),
      );
    }
    if (result.pendingPick) {
      return channelVisibleCommandResponse(
        result.reply,
        buildTrainConfirmButtons(
          result.pendingPick.memberId,
          result.pendingPick.date,
          { yes: t("buttons.yes"), no: t("buttons.no") },
        ),
      );
    }
    if (result.pendingEligibilityOverride) {
      return channelVisibleCommandResponse(
        result.reply,
        buildTrainConfirmButtons(
          result.pendingEligibilityOverride.memberId,
          result.pendingEligibilityOverride.date,
          { yes: t("buttons.yes"), no: t("buttons.no") },
          { eligibilityOverride: true },
        ),
      );
    }
    return channelVisibleCommandResponse(result.reply);
  }

  if (commandName === "gift-my-train") {
    if (!guildId) return channelVisibleCommandResponse(t("errors.guildNotRegistered"));
    const recipient = parseSlashOptionString(payload, "recipient");
    if (!recipient?.trim()) return discordMessageResponse(t("train.usageGiftMyTrain"), undefined, EPHEMERAL);
    const result = await handleDiscordGiftMyTrain({ allianceId, guildId, discordUserId, locale, recipient, member: parseSlashOptionString(payload, "member") });
    if (result.pickCandidates) return discordMessageResponse(result.reply, buildTrainGiftPickButtons(result.pickCandidates.recordId, result.pickCandidates.candidates), EPHEMERAL);
    if (result.pendingConfirm) return discordMessageResponse(result.reply, buildTrainGiftConfirmButtons(result.pendingConfirm.recordId, result.pendingConfirm.recipientMemberId, { yes: t("buttons.yes"), no: t("buttons.no") }), EPHEMERAL);
    return discordMessageResponse(result.reply, undefined, EPHEMERAL);
  }

  if (commandName === "train-is-ready") {
    if (!guildId) {
      return channelVisibleCommandResponse(t("errors.guildNotRegistered"));
    }
    const date = parseSlashOptionString(payload, "date");
    const result = await handleDiscordTrainIsReady({
      allianceId,
      guildId,
      discordUserId,
      locale,
      date,
    });
    if (result.coverage) {
      const warning = await showDiscordCoverage({ allianceId, guildId, discordUserId, locale }, result.coverage);
      return discordMessageResponse(warning.content, warning.components, EPHEMERAL);
    }
    if (result.boardingPrompt) {
      const applicationId = interactionApplicationId(payload), token = interactionToken(payload), prompt = result.boardingPrompt;
      if (applicationId && token) after(async () => { await sendDiscordFollowup({ applicationId, interactionToken: token, ...prompt, ephemeral: true }); });
    }
    return channelVisibleCommandResponse(result.reply);
  }

  if (commandName === "switch-profession") {
    const result = await handleDiscordSwitchProfession({
      guildId,
      discordUserId,
      locale,
    });
    if (result.showProfessionSelect) {
      return discordMessageResponse(
        result.reply,
        buildProfessionSelectButtons(),
        EPHEMERAL,
      );
    }
    if (result.showSwitchConfirm) {
      return discordMessageResponse(
        result.reply,
        buildProfessionSwitchConfirmButtons(result.showSwitchConfirm),
        EPHEMERAL,
      );
    }
    return discordMessageResponse(result.reply, undefined, EPHEMERAL);
  }

  if (commandName === "my-engineers") {
    const result = await handleDiscordMyEngineers({
      guildId,
      discordUserId,
      locale,
    });
    return discordMessageResponse(result.reply, undefined, EPHEMERAL);
  }

  if (commandName === "set-profession-channel") {
    if (!guildId) {
      return channelVisibleCommandResponse(t("errors.guildNotRegistered"));
    }
    const channelId = interactionChannelId(payload);
    if (!channelId) {
      return channelVisibleCommandResponse(t("errors.serverError"));
    }
    const result = await handleDiscordSetProfessionChannel({
      guildId,
      channelId,
      discordUserId,
      locale,
    });
    return channelVisibleCommandResponse(result.reply);
  }

  if (commandName === "who-is") {
    const result = await handleDiscordWhoIs({
      allianceId,
      discordUserId,
      locale,
      targetDiscordUserId: parseSlashOptionUser(payload, "discord"),
      commanderName: parseSlashOptionString(payload, "commander"),
    });
    if (result.pickCandidates?.length) {
      return discordMessageResponse(
        result.reply,
        buildWhoIsPickButtons(result.pickCandidates),
        EPHEMERAL,
      );
    }
    if (result.claimInvite) {
      return discordMessageResponse(
        result.reply,
        buildWhoIsClaimButton(
          t("whoIs.createClaimInvite"),
          result.claimInvite.ashedMemberId,
        ),
        EPHEMERAL,
      );
    }
    return discordMessageResponse(result.reply, undefined, EPHEMERAL);
  }

  if (
    commandName === "note" ||
    commandName === "commend" ||
    commandName === "violation"
  ) {
    if (!guildId) {
      return discordMessageResponse(t("errors.guildNotRegistered"), undefined, EPHEMERAL);
    }
    if (!allianceId) {
      return discordMessageResponse(
        await setupMessage(locale, guildId, discordUserId),
        undefined,
        EPHEMERAL,
      );
    }
    if (commandName === "note") {
      const text = parseSlashOptionString(payload, "text");
      return serializePerfInteraction(
        await handlePerformanceNoteSlash({
          interactionId: payload.id,
          allianceId,
          discordUserId,
          locale,
          text,
        }),
      );
    }
    const names = parseSlashOptionString(payload, "names");
    return serializePerfInteraction(
      await handlePerformanceBatchSlash({
        allianceId,
        discordUserId,
        locale,
        command: commandName === "commend" ? "commend" : "violation",
        names,
      }),
    );
  }

  return discordMessageResponse(t("errors.unknownCommand"));
}

async function handleButton(payload: DiscordInteractionPayload) {
  const parsed = parseButtonCustomId(payload.data?.custom_id);
  if (!parsed) {
    const t = createDiscordTranslator("en-US");
    return discordButtonResponse(t("errors.unknownCommand"));
  }

  const { discordUserId, locale, allianceId } =
    await resolveInteractionContext(payload);
  const discordUsername = interactionDiscordUsername(payload);
  const t = createDiscordTranslator(locale);

  if (!discordUserId) {
    return discordButtonResponse(t("errors.unknownUser"));
  }
  if (!allianceId) {
    return discordButtonResponse(
      await setupMessage(locale, interactionGuildId(payload), discordUserId),
    );
  }

  if (
    parsed.kind === "note_attach" ||
    parsed.kind === "note_another" ||
    parsed.kind === "note_pick" ||
    parsed.kind === "note_skip"
  ) {
    const pendingRow = await getDiscordBotPending(discordUserId);
    const pending = parsePerformanceNotesPendingForAlliance({
      pending: pendingRow?.pending ?? null,
      pendingAllianceId: pendingRow?.allianceId ?? "",
      guildAllianceId: allianceId,
    });
    if (parsed.kind === "note_attach" || parsed.kind === "note_another") {
      return serializePerfInteraction(
        await handlePerformanceNoteAttachChoice({
          allianceId,
          discordUserId,
          locale,
          pending,
          attach: parsed.answer === "yes",
          update: parsed.answer === "no",
        }),
      );
    }
    if (parsed.kind === "note_pick") {
      return serializePerfInteraction(
        await handlePerformanceNotePick({
          allianceId,
          discordUserId,
          locale,
          pending,
          index: parsed.index,
        }),
      );
    }
    return serializePerfInteraction(
      await handlePerformanceNoteSkip({
        allianceId,
        discordUserId,
        locale,
        pending,
      }),
    );
  }

  if (parsed.kind === "link_confirm") {
    const result = await handleDiscordLinkIdentityConfirm({
      allianceId,
      guildId: interactionGuildId(payload),
      discordUserId,
      discordUsername,
      answer: parsed.answer,
      locale,
    });
    if (result.needsOfficerAttention) {
      return discordButtonResponse(
        result.reply,
        buildLinkFailureButtons({
          startOver: t("buttons.startOver"),
          askOfficer: t("buttons.askOfficer"),
        }),
      );
    }
    return discordButtonResponse(result.reply);
  }

  if (parsed.kind === "vr_confirm") {
    const result = await handleDiscordVrButtonConfirm({
      allianceId,
      discordUserId,
      answer: parsed.answer,
      locale,
    });
    return discordButtonResponse(result.reply, undefined, { ephemeral: false });
  }

  if (parsed.kind === "thp_confirm") {
    const result = await handleDiscordThpButtonConfirm({
      allianceId,
      discordUserId,
      answer: parsed.answer,
      locale,
    });
    return discordButtonResponse(result.reply, undefined, EPHEMERAL);
  }

  if (parsed.kind === "kills_confirm") {
    const result = await handleDiscordKillsButtonConfirm({
      allianceId,
      discordUserId,
      answer: parsed.answer,
      locale,
    });
    return discordButtonResponse(result.reply, undefined, EPHEMERAL);
  }

  if (parsed.kind === "link_pick") {
    const result = await handleDiscordLinkFuzzyPick({
      allianceId,
      discordUserId,
      discordUsername,
      memberId: parsed.memberId,
      locale,
    });
    return discordButtonResponse(result.reply);
  }

  if (parsed.kind === "link_walkthrough_done") {
    const result = await handleDiscordWalkthroughDone({
      allianceId,
      discordUserId,
      locale,
    });
    if (result.pending?.kind === "link_walkthrough") {
      return discordButtonResponse(
        result.reply,
        buildWalkthroughDoneButton(t("buttons.done")),
      );
    }
    return discordButtonResponse(result.reply, []);
  }

  if (parsed.kind === "vr_character") {
    const result = await handleDiscordVrCharacterPick({
      allianceId,
      discordUserId,
      linkId: parsed.linkId,
      locale,
    });
    if (result.needsConfirmation && result.proposedVr != null) {
      return discordButtonResponse(
        result.reply,
        buildVrConfirmButtons(result.proposedVr, {
          yes: t("buttons.yes"),
          no: t("buttons.no"),
        }),
        { ephemeral: false },
      );
    }
    return discordButtonResponse(result.reply, undefined, { ephemeral: false });
  }

  if (parsed.kind === "thp_character") {
    const result = await handleDiscordThpCharacterPick({
      allianceId,
      discordUserId,
      linkId: parsed.linkId,
      locale,
    });
    if (result.needsConfirmation && result.proposedTotal != null) {
      return discordButtonResponse(
        result.reply,
        buildThpConfirmButtons({
          yes: t("buttons.yes"),
          no: t("buttons.no"),
        }),
        EPHEMERAL,
      );
    }
    return discordButtonResponse(result.reply, undefined, EPHEMERAL);
  }

  if (parsed.kind === "kills_character") {
    const result = await handleDiscordKillsCharacterPick({
      allianceId,
      discordUserId,
      linkId: parsed.linkId,
      locale,
    });
    if (result.needsConfirmation && result.proposedTotal != null) {
      return discordButtonResponse(
        result.reply,
        buildKillsConfirmButtons({
          yes: t("buttons.yes"),
          no: t("buttons.no"),
        }),
        EPHEMERAL,
      );
    }
    return discordButtonResponse(result.reply, undefined, EPHEMERAL);
  }

  if (parsed.kind === "weekly_pass_character") {
    const result = await handleDiscordWeeklyPassCharacterPick({
      allianceId,
      discordUserId,
      linkId: parsed.linkId,
      locale,
    });
    return discordButtonResponse(result.reply, undefined, EPHEMERAL);
  }

  if (parsed.kind === "link_unlink") {
    const result = await handleDiscordUnlinkPick({
      allianceId,
      discordUserId,
      linkId: parsed.linkId,
      locale,
    });
    return discordButtonResponse(result.reply, undefined, { ephemeral: false });
  }

  if (parsed.kind === "link_start_over") {
    const result = await handleDiscordLinkStartOver({
      allianceId,
      discordUserId,
      locale,
    });
    return discordButtonResponse(result.reply);
  }

  if (parsed.kind === "link_ask_officer") {
    const pendingRow = await getDiscordBotPending(discordUserId);
    const pending = pendingRow?.pending ?? null;
    const pendingGameUid =
      pending?.kind === "link_fuzzy_pick"
        ? pending.gameUid
        : pending?.kind === "link_confirm_identity"
          ? pending.gameUid
          : pending?.kind === "link_roster_miss" && pending.gameUid
            ? pending.gameUid
            : null;
    const pendingReportedName =
      pending?.kind === "link_fuzzy_pick"
        ? pending.reportedName
        : pending?.kind === "link_confirm_identity"
          ? pending.gameUserName
          : pending?.kind === "link_roster_miss" && pending.reportedName
            ? pending.reportedName
            : null;
    const gameUid =
      pendingGameUid && /^\d{12,16}$/.test(pendingGameUid) ? pendingGameUid : null;
    const reportedName = pendingReportedName?.trim() || null;

    if (!gameUid || !reportedName) {
      return discordButtonResponse(t("errors.askOfficerNeedsNameAndUid"), []);
    }

    let gameUserName: string | null = null;
    try {
      const lookup = await lookupPlayerByUid(gameUid);
      if (lookup.ok) {
        gameUserName = lookup.gameUserName;
      }
    } catch {
      // Best-effort display name for officers.
    }
    await recordMemberLinkHelpRequest({
      allianceId,
      origin: "discord",
      context: resolveDiscordHelpContext(pending),
      requesterHandle: discordUsername ?? discordUserId,
      reportedName,
      gameUid,
      gameUserName,
      discordUserId,
      discordUsername,
    });
    await emitAdminAlert({
      type: "vr_link_attention",
      count: 1,
      handles: [discordUsername ?? discordUserId],
    });
    return discordButtonResponse(t("officerNotified"), []);
  }

  if (parsed.kind === "whois_pick") {
    const result = await handleDiscordWhoIs({
      allianceId,
      discordUserId,
      locale,
      resolvedMemberId: parsed.memberId,
    });
    if (result.claimInvite) {
      return discordButtonResponse(
        result.reply,
        buildWhoIsClaimButton(
          t("whoIs.createClaimInvite"),
          result.claimInvite.ashedMemberId,
        ),
      );
    }
    return discordButtonResponse(result.reply);
  }

  if (parsed.kind === "whois_claim") {
    const result = await handleDiscordWhoIsClaimInvite({
      allianceId,
      discordUserId,
      locale,
      ashedMemberId: parsed.memberId,
    });
    return discordButtonResponse(result.reply);
  }

  if (parsed.kind === "train_pick") {
    const members = await loadAllianceMembersForBot(allianceId);
    const member = members.find((m) => m.id === parsed.memberId);
    if (!member) {
      return discordButtonResponse(t("train.pickExpired"), [], CHANNEL_VISIBLE);
    }
    return discordButtonResponse(
      t("train.confirmPick", { name: member.current_name, date: parsed.date }),
      buildTrainConfirmButtons(parsed.memberId, parsed.date, {
        yes: t("buttons.yes"),
        no: t("buttons.no"),
      }),
      CHANNEL_VISIBLE,
    );
  }

  if (parsed.kind === "train_confirm") {
    if (parsed.answer === "no") {
      return discordButtonResponse(t("train.pickCancelled"), [], CHANNEL_VISIBLE);
    }
    const result = await handleDiscordTrainConductorPick({
      allianceId,
      discordUserId,
      locale,
      memberId: parsed.memberId,
      date: parsed.date,
    });
    if (result.coverage) {
      const guildId = interactionGuildId(payload);
      if (!guildId) return discordMessageResponse(t("errors.guildNotRegistered"), undefined, EPHEMERAL);
      const warning = await showDiscordCoverage({ allianceId, guildId, discordUserId, locale }, result.coverage);
      return discordMessageResponse(warning.content, warning.components, EPHEMERAL);
    }
    if (result.pendingEligibilityOverride) {
      return discordButtonResponse(
        result.reply,
        buildTrainConfirmButtons(
          result.pendingEligibilityOverride.memberId,
          result.pendingEligibilityOverride.date,
          { yes: t("buttons.yes"), no: t("buttons.no") },
          { eligibilityOverride: true },
        ),
        CHANNEL_VISIBLE,
      );
    }
    return discordButtonResponse(result.reply, [], CHANNEL_VISIBLE);
  }

  if (parsed.kind === "train_gift_pick") {
    const result = await handleDiscordGiftPick({ allianceId, discordUserId, locale, recordId: parsed.recordId, recipientMemberId: parsed.memberId });
    const btns = result.pendingConfirm ? buildTrainGiftConfirmButtons(result.pendingConfirm.recordId, result.pendingConfirm.recipientMemberId, { yes: t("buttons.yes"), no: t("buttons.no") }) : [];
    return discordButtonResponse(result.reply, btns, EPHEMERAL);
  }

  if (parsed.kind === "train_gift_confirm") {
    if (parsed.answer === "no") return discordButtonResponse(t("train.giftCancelled"), [], EPHEMERAL);
    const result = await handleDiscordGiftConfirm({ allianceId, guildId: interactionGuildId(payload), discordUserId, locale, recordId: parsed.recordId, recipientMemberId: parsed.memberId });
    return discordButtonResponse(result.reply, [], EPHEMERAL);
  }

  if (parsed.kind === "train_override") {
    if (parsed.answer === "no") {
      return discordButtonResponse(t("train.pickCancelled"), [], CHANNEL_VISIBLE);
    }
    const overrideResult = await handleDiscordTrainConductorPick({
      allianceId,
      discordUserId,
      locale,
      memberId: parsed.memberId,
      date: parsed.date,
      allowEligibilityOverride: true,
    });
    if (overrideResult.coverage) {
      const guildId = interactionGuildId(payload);
      if (!guildId) return discordMessageResponse(t("errors.guildNotRegistered"), undefined, EPHEMERAL);
      const warning = await showDiscordCoverage({ allianceId, guildId, discordUserId, locale }, overrideResult.coverage);
      return discordMessageResponse(warning.content, warning.components, EPHEMERAL);
    }
    return discordButtonResponse(overrideResult.reply, [], CHANNEL_VISIBLE);
  }

  if (parsed.kind === "profession_select") {
    const result = await handleDiscordProfessionSelect({
      guildId: interactionGuildId(payload),
      discordUserId,
      profession: parsed.profession,
      locale,
    });
    return discordButtonResponse(result.reply, []);
  }

  if (parsed.kind === "profession_switch_confirm") {
    const result = await handleDiscordProfessionSwitchConfirm({
      guildId: interactionGuildId(payload),
      discordUserId,
      answer: parsed.answer,
      locale,
    });
    if (result.showProfessionSelect) {
      return discordButtonResponse(
        result.reply,
        buildProfessionSelectButtons(),
      );
    }
    return discordButtonResponse(result.reply, []);
  }

  return discordButtonResponse(t("errors.unknownCommand"));
}

async function handleModalSubmit(payload: DiscordInteractionPayload) {
  const modalId = parseModalCustomId(payload.data?.custom_id);
  const { discordUserId, guildId, locale, allianceId } =
    await resolveInteractionContext(payload);
  const t = createDiscordTranslator(locale);

  if (!discordUserId) {
    return discordMessageResponse(t("errors.unknownUser"), undefined, EPHEMERAL);
  }
  if (!modalId) {
    return discordMessageResponse(t("errors.unknownCommand"), undefined, EPHEMERAL);
  }
  if (!allianceId) {
    return discordMessageResponse(
      await setupMessage(locale, guildId, discordUserId),
      undefined,
      EPHEMERAL,
    );
  }

  const pendingRow = await getDiscordBotPending(discordUserId);
  const pending = parsePerformanceNotesPendingForAlliance({
    pending: pendingRow?.pending ?? null,
    pendingAllianceId: pendingRow?.allianceId ?? "",
    guildAllianceId: allianceId,
  });

  if (modalId === "note:member-modal") {
    const memberName = parseModalTextInput(payload, "member") ?? "";
    return serializePerfInteraction(
      await handlePerformanceNoteMemberModal({
        allianceId,
        discordUserId,
        locale,
        pending,
        memberName,
      }),
    );
  }

  const reason = parseModalTextInput(payload, "reason") ?? "";
  return serializePerfInteraction(
    await handlePerformanceReasonModal({
      allianceId,
      discordUserId,
      locale,
      pending,
      reason,
    }),
  );
}

export async function POST(request: Request) {
  const publicKey = resolveDiscordPublicKey();
  if (!publicKey) {
    return NextResponse.json(
      { error: "DISCORD_PUBLIC_KEY is not configured." },
      { status: 503 },
    );
  }

  const signature = request.headers.get("x-signature-ed25519");
  const timestamp = request.headers.get("x-signature-timestamp");
  const rawBodyBytes = Buffer.from(await request.arrayBuffer());

  if (
    !verifyDiscordInteractionRequest(
      rawBodyBytes,
      signature,
      timestamp,
      publicKey,
    )
  ) {
    console.warn("[discord] interaction signature rejected", {
      hasSignature: Boolean(signature),
      hasTimestamp: Boolean(timestamp),
      bodyBytes: rawBodyBytes.length,
    });
    return NextResponse.json({ error: "Invalid request signature." }, { status: 401 });
  }

  const rawBody = rawBodyBytes.toString("utf8");
  const payload = JSON.parse(rawBody) as DiscordInteractionPayload;

  if (payload.type === 1) {
    return NextResponse.json(DISCORD_PING_RESPONSE);
  }
  if (payload.type === 2 && payload.data?.name === "note" || (payload.type === 3 || payload.type === 5) && payload.data?.custom_id?.startsWith("note:draft:")) {
    const { handleDiscordDraft, discordDraftNeedsModal } = await import("@/lib/notes/discord-drafts.server");
    const run = async () => {
      const context = await resolveInteractionContext(payload);
      if (!context.discordUserId) return { type: "message" as const, content: createDiscordTranslator(context.locale)("errors.unknownUser") };
      return handleDiscordDraft({ payload, allianceId: context.allianceId, discordUserId: context.discordUserId, locale: context.locale });
    };
    if (payload.type === 3 && discordDraftNeedsModal(payload.data?.custom_id)) return NextResponse.json(serializePerfInteraction(await run()));
    const applicationId = interactionApplicationId(payload), token = interactionToken(payload);
    if (!applicationId || !token) {
      const t = await resolveDiscordInteractionTranslator(payload);
      return NextResponse.json(discordMessageResponse(t("performanceNotes.review.unavailable"), undefined, EPHEMERAL));
    }
    scheduleBackgroundTask(undefined, async () => {
      try {
        const result = await run();
        if (result.type === "message") await editDiscordOriginalInteraction({ applicationId, interactionToken: token, content: result.content, components: result.components, ephemeral: true, suppressMentions: true });
      } catch { console.error("[notes] Private Discord response delivery failed"); }
    });
    return NextResponse.json(payload.type === 2 ? discordDeferredEphemeralResponse() : discordDeferredUpdateResponse());
  }
  if ((payload.type === 3 || payload.type === 5) && payload.data?.custom_id?.startsWith("boarding:")) {
    if (payload.type === 3 && payload.data.custom_id.endsWith(":open")) return NextResponse.json(await handleBoardingDiscord(payload));
    const applicationId = interactionApplicationId(payload), token = interactionToken(payload);
    if (!applicationId || !token) {
      const t = await resolveDiscordInteractionTranslator(payload);
      return NextResponse.json(discordMessageResponse(t("errors.serverError"), undefined, EPHEMERAL));
    }
    scheduleBackgroundTask(undefined, async () => {
      const reply = await handleBoardingDiscord(payload);
      if (typeof reply.data.content === "string") await editDiscordOriginalInteraction({ applicationId, interactionToken: token, content: reply.data.content, ephemeral: true, suppressMentions: true });
    });
    return NextResponse.json(discordDeferredEphemeralResponse());
  }
  if ((payload.type === 2 && payload.data?.name === "plunder-plan") || ((payload.type === 3 || payload.type === 5) && payload.data?.custom_id?.startsWith("plunder:"))) {
    if (payload.type === 3 && plunderComponentNeedsModal(payload.data?.custom_id)) return NextResponse.json(await openPlunderPlanModal(payload));
    const applicationId = interactionApplicationId(payload), token = interactionToken(payload);
    const interactionLocale = normalizeDiscordBotLocale(payload.locale);
    if (!applicationId || !token) {
      return NextResponse.json(discordMessageResponse(createDiscordTranslator(interactionLocale)("plunderPlan.errors.expired"), undefined, EPHEMERAL));
    }
    scheduleBackgroundTask(undefined, async () => {
      try {
        const reply = await handlePlunderPlanDiscord(payload);
        await editDiscordOriginalInteraction({ applicationId, interactionToken: token, content: reply.content, components: reply.components, ephemeral: true, suppressMentions: true });
      } catch {
        console.error("[plunder-plan] Discord response delivery failed");
        try {
          const discordUserId = interactionDiscordUserId(payload);
          const locale = discordUserId
            ? await getDiscordBotLocale(discordUserId, payload.locale)
            : interactionLocale;
          await editDiscordOriginalInteraction({ applicationId, interactionToken: token, content: createDiscordTranslator(locale)("plunderPlan.errors.save"), ephemeral: true, suppressMentions: true });
        } catch {
          console.error("[plunder-plan] Discord error follow-up failed");
        }
      }
    });
    return NextResponse.json(discordDeferredEphemeralResponse());
  }
  if ((payload.type === 3 || payload.type === 5) && payload.data?.custom_id?.startsWith("coverage:")) {
    if (payload.type === 3) return handleDiscordCoverage(payload);
    const applicationId = interactionApplicationId(payload);
    const token = interactionToken(payload);
    if (!applicationId || !token) return handleDiscordCoverage({ ...payload, type: 0 });
    scheduleBackgroundTask(undefined, async () => {
      const response = await handleDiscordCoverage(payload);
      const result = await response.json();
      await editDiscordOriginalInteraction({ applicationId, interactionToken: token, content: result.data.content, components: result.data.components, ephemeral: true, suppressMentions: true });
    });
    return NextResponse.json(discordDeferredEphemeralResponse());
  }
  if (
    payload.type === 2 && isDiscordTimeOffSlashCommand(payload.data?.name ?? "") ||
    (payload.type === 3 || payload.type === 5) && payload.data?.custom_id?.startsWith("timeoff:")
  ) {
    if (payload.type === 3 && timeOffComponentNeedsModal(payload.data?.custom_id)) {
      return NextResponse.json(await openDiscordTimeOffModal(payload));
    }
    const applicationId = interactionApplicationId(payload);
    const token = interactionToken(payload);
    if (!applicationId || !token) {
      const t = await resolveDiscordInteractionTranslator(payload);
      return NextResponse.json(discordMessageResponse(t("timeOff.workflow.errors.expired"), undefined, EPHEMERAL));
    }
    scheduleBackgroundTask(undefined, async () => {
      try {
        const reply = await handleDiscordTimeOff(payload);
        await editDiscordOriginalInteraction({ applicationId, interactionToken: token, content: reply.content, components: reply.components, ephemeral: true, suppressMentions: true });
        if (reply.syncAllianceId) {
          const { syncAllianceExcuses } = await import("@/lib/time-off/excused-worker.server");
          await syncAllianceExcuses(reply.syncAllianceId, { budgetMs: 25_000, maxJobs: 1 });
        }
      } catch {
        console.error("[time-off] Discord response delivery failed");
      }
    });
    return NextResponse.json(discordDeferredEphemeralResponse());
  }
  if (payload.type === 2) {
    try {
      const backgroundTasks: BackgroundTask[] = [];
      const body = await handleSlashCommand(payload, (task) => {
        backgroundTasks.push(task);
      });
      for (const task of backgroundTasks) {
        if (process.env.VERCEL) {
          waitUntil(task());
        } else {
          void task();
        }
      }
      return NextResponse.json(body);
    } catch (error) {
      console.error("[discord] slash command failed", error);
      const t = await resolveDiscordInteractionTranslator(payload);
      return NextResponse.json(discordMessageResponse(t("errors.serverError")));
    }
  }
  if (payload.type === 3) {
    try {
      return NextResponse.json(await handleButton(payload));
    } catch (error) {
      console.error("[discord] button interaction failed", error);
      const t = await resolveDiscordInteractionTranslator(payload);
      return NextResponse.json(discordMessageResponse(t("errors.serverError")));
    }
  }
  if (payload.type === 5) {
    try {
      return NextResponse.json(await handleModalSubmit(payload));
    } catch (error) {
      console.error("[discord] modal submit failed", error);
      const t = await resolveDiscordInteractionTranslator(payload);
      return NextResponse.json(discordMessageResponse(t("errors.serverError")));
    }
  }

  return NextResponse.json({ error: "Unsupported interaction type." }, { status: 400 });
}
