import nacl from "tweetnacl";

function hexToUint8Array(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = Number.parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

/** Discord signs `timestamp` bytes + raw UTF-8 body bytes (not a JS string concat). */
export function verifyDiscordInteractionRequest(
  rawBody: string | Uint8Array,
  signature: string | null,
  timestamp: string | null,
  publicKeyHex: string,
): boolean {
  if (!signature || !timestamp || !publicKeyHex) return false;
  try {
    const bodyBytes =
      typeof rawBody === "string"
        ? Buffer.from(rawBody, "utf8")
        : Buffer.from(rawBody);
    const message = Buffer.concat([Buffer.from(timestamp, "utf8"), bodyBytes]);
    return nacl.sign.detached.verify(
      message,
      hexToUint8Array(signature),
      hexToUint8Array(publicKeyHex),
    );
  } catch {
    return false;
  }
}

/** Accept DISCORD_PUBLIC_KEY (documented) or legacy DISCORD_BOT_PUBLIC_KEY. */
export function resolveDiscordPublicKey(): string | null {
  const raw =
    process.env.DISCORD_PUBLIC_KEY?.trim() ||
    process.env.DISCORD_BOT_PUBLIC_KEY?.trim();
  if (!raw) return null;
  return raw.replace(/^["']|["']$/g, "");
}

export type DiscordSlashOption = {
  name: string;
  type: number;
  value?: unknown;
  options?: DiscordSlashOption[];
};

export type DiscordInteractionPayload = {
  type: number;
  id?: string;
  token?: string;
  application_id?: string;
  guild_id?: string;
  channel_id?: string;
  locale?: string;
  data?: {
    name?: string;
    /** Application command type: 1 slash, 2 user context menu, 3 message context menu. */
    type?: number;
    /** Target message id for message context-menu commands. */
    target_id?: string;
    options?: DiscordSlashOption[];
    custom_id?: string;
    values?: string[];
    components?: Array<{
      type: number;
      components?: Array<{
        type: number;
        custom_id?: string;
        value?: string;
      }>;
    }>;
    resolved?: {
      attachments?: Record<
        string,
        {
          url?: string;
          proxy_url?: string;
          filename?: string;
          content_type?: string;
        }
      >;
      messages?: Record<
        string,
        {
          id?: string;
          content?: string;
          author?: { id?: string; bot?: boolean };
        }
      >;
    };
  };
  member?: {
    user?: { id?: string; username?: string };
  };
  user?: { id?: string; username?: string };
};

export function interactionGuildId(
  payload: DiscordInteractionPayload,
): string | null {
  return payload.guild_id?.trim() || null;
}

export function interactionChannelId(
  payload: DiscordInteractionPayload,
): string | null {
  return payload.channel_id?.trim() || null;
}

export function interactionDiscordUserId(
  payload: DiscordInteractionPayload,
): string | null {
  return payload.member?.user?.id ?? payload.user?.id ?? null;
}

export function interactionDiscordUsername(
  payload: DiscordInteractionPayload,
): string | undefined {
  return payload.member?.user?.username ?? payload.user?.username;
}

export type ResolvedTargetMessage = {
  id: string;
  content: string;
  authorIsBot: boolean;
};

/** Target message of a message context-menu command (delivered in `resolved.messages`). */
export function parseResolvedTargetMessage(
  payload: DiscordInteractionPayload,
): ResolvedTargetMessage | null {
  const targetId = payload.data?.target_id;
  if (!targetId) return null;
  const message = payload.data?.resolved?.messages?.[targetId];
  if (!message) return null;
  return {
    id: message.id ?? targetId,
    content: typeof message.content === "string" ? message.content : "",
    authorIsBot: message.author?.bot === true,
  };
}

export function parseSlashOptionString(
  payload: DiscordInteractionPayload,
  name: string,
): string | undefined {
  const option = payload.data?.options?.find((o) => o.name === name);
  return typeof option?.value === "string" ? option.value : undefined;
}

/** Discord USER option (type 6) — value is a snowflake user id string. */
export function parseSlashOptionUser(
  payload: DiscordInteractionPayload,
  name: string,
): string | undefined {
  const option = payload.data?.options?.find((o) => o.name === name);
  if (typeof option?.value === "string" && option.value.trim()) {
    return option.value.trim();
  }
  return undefined;
}

/** Optional `with` / `with-2` … args on `/what-is-my-vr-chart`. */
export const VR_CHART_WITH_OPTION_NAMES = [
  "with",
  "with-2",
  "with-3",
  "with-4",
] as const;

export function parseVrChartSlashCommanderNames(
  payload: DiscordInteractionPayload,
): string[] {
  const names: string[] = [];
  for (const name of VR_CHART_WITH_OPTION_NAMES) {
    const value = parseSlashOptionString(payload, name);
    if (value) names.push(value);
  }
  return names;
}

export function parseSlashOptionInteger(
  payload: DiscordInteractionPayload,
  name: string,
): number | undefined {
  const option = payload.data?.options?.find((o) => o.name === name);
  return typeof option?.value === "number" ? option.value : undefined;
}

export function parseSlashOptionBoolean(
  payload: DiscordInteractionPayload,
  name: string,
): boolean | undefined {
  const option = payload.data?.options?.find((o) => o.name === name);
  return typeof option?.value === "boolean" ? option.value : undefined;
}

export function parseVrSlashLevel(
  payload: DiscordInteractionPayload,
): number | null | undefined {
  const option = payload.data?.options?.find((o) => o.name === "level");
  if (!option) return undefined;
  if (typeof option.value === "number") return option.value;
  return null;
}

export function parseLinkSlashOptions(payload: DiscordInteractionPayload): {
  replace?: boolean;
} {
  const replaceOption = payload.data?.options?.find((o) => o.name === "replace");
  if (replaceOption == null) return {};
  return { replace: replaceOption.value === true };
}

export type ParsedButton =
  | { kind: "vr_confirm"; answer: "yes" | "no" }
  | { kind: "thp_confirm"; answer: "yes" | "no" }
  | { kind: "kills_confirm"; answer: "yes" | "no" }
  | { kind: "link_confirm"; answer: "yes" | "no" }
  | { kind: "link_pick"; memberId: string }
  | { kind: "link_walkthrough_done" }
  | { kind: "vr_character"; linkId: string }
  | { kind: "thp_character"; linkId: string }
  | { kind: "kills_character"; linkId: string }
  | { kind: "weekly_pass_character"; linkId: string }
  | { kind: "link_unlink"; linkId: string }
  | { kind: "link_start_over" }
  | { kind: "link_ask_officer" }
  | { kind: "train_pick"; memberId: string; date: string }
  | { kind: "train_confirm"; memberId: string; date: string; answer: "yes" | "no" }
  | { kind: "train_gift_pick"; recordId: string; memberId: string }
  | { kind: "train_gift_confirm"; recordId: string; memberId: string; answer: "yes" | "no" }
  | {
      kind: "train_override";
      memberId: string;
      date: string;
      answer: "yes" | "no";
    }
  | { kind: "profession_select"; profession: "Engineer" | "War Leader" }
  | { kind: "profession_switch_confirm"; answer: "yes" | "no" }
  | { kind: "whois_pick"; memberId: string }
  | { kind: "whois_claim"; memberId: string }
  | { kind: "note_attach"; answer: "yes" | "no" }
  | { kind: "note_another"; answer: "yes" | "no" }
  | { kind: "note_pick"; index: number }
  | { kind: "note_skip" };

export function parseButtonCustomId(
  customId: string | undefined,
): ParsedButton | null {
  if (!customId) return null;
  const vrConfirm = /^vr:confirm:(\d+):(yes|no)$/.exec(customId);
  if (vrConfirm) {
    return { kind: "vr_confirm", answer: vrConfirm[2] as "yes" | "no" };
  }
  const thpConfirm = /^thp:confirm:(yes|no)$/.exec(customId);
  if (thpConfirm) {
    return { kind: "thp_confirm", answer: thpConfirm[1] as "yes" | "no" };
  }
  const killsConfirm = /^kills:confirm:(yes|no)$/.exec(customId);
  if (killsConfirm) {
    return { kind: "kills_confirm", answer: killsConfirm[1] as "yes" | "no" };
  }
  const linkConfirm = /^link:confirm:(yes|no)$/.exec(customId);
  if (linkConfirm) {
    return { kind: "link_confirm", answer: linkConfirm[1] as "yes" | "no" };
  }
  const linkPick = /^link:pick:(.+)$/.exec(customId);
  if (linkPick) return { kind: "link_pick", memberId: linkPick[1]! };
  if (customId === "link:walkthrough:done") {
    return { kind: "link_walkthrough_done" };
  }
  if (customId === "link:start_over") return { kind: "link_start_over" };
  if (customId === "link:ask_officer") return { kind: "link_ask_officer" };
  const charPick = /^vr:character:(.+)$/.exec(customId);
  if (charPick) return { kind: "vr_character", linkId: charPick[1]! };
  const thpCharPick = /^thp:character:(.+)$/.exec(customId);
  if (thpCharPick) return { kind: "thp_character", linkId: thpCharPick[1]! };
  const killsCharPick = /^kills:character:(.+)$/.exec(customId);
  if (killsCharPick) return { kind: "kills_character", linkId: killsCharPick[1]! };
  const weeklyPassPick = /^weekly-pass:character:(.+)$/.exec(customId);
  if (weeklyPassPick) {
    return { kind: "weekly_pass_character", linkId: weeklyPassPick[1]! };
  }
  const unlinkPick = /^link:unlink:(.+)$/.exec(customId);
  if (unlinkPick) return { kind: "link_unlink", linkId: unlinkPick[1]! };
  const trainPick = /^train:pick:([^:]+):(\d{4}-\d{2}-\d{2})$/.exec(customId);
  if (trainPick) {
    return {
      kind: "train_pick",
      memberId: trainPick[1]!,
      date: trainPick[2]!,
    };
  }
  const trainConfirm = /^train:confirm:([^:]+):(\d{4}-\d{2}-\d{2}):(yes|no)$/.exec(
    customId,
  );
  if (trainConfirm) {
    return {
      kind: "train_confirm",
      memberId: trainConfirm[1]!,
      date: trainConfirm[2]!,
      answer: trainConfirm[3] as "yes" | "no",
    };
  }
  const trainGiftPick = /^train:gift_pick:([^:]+):([^:]+)$/.exec(customId);
  if (trainGiftPick) return { kind: "train_gift_pick", recordId: trainGiftPick[1]!, memberId: trainGiftPick[2]! };
  const trainGiftConfirm = /^train:gift_confirm:([^:]+):([^:]+):(yes|no)$/.exec(customId);
  if (trainGiftConfirm) return { kind: "train_gift_confirm", recordId: trainGiftConfirm[1]!, memberId: trainGiftConfirm[2]!, answer: trainGiftConfirm[3] as "yes" | "no" };
  const trainOverride =
    /^train:override:([^:]+):(\d{4}-\d{2}-\d{2}):(yes|no)$/.exec(customId);
  if (trainOverride) {
    return {
      kind: "train_override",
      memberId: trainOverride[1]!,
      date: trainOverride[2]!,
      answer: trainOverride[3] as "yes" | "no",
    };
  }
  const profSelect = /^profession:select:(Engineer|War Leader)$/.exec(customId);
  if (profSelect) {
    return {
      kind: "profession_select",
      profession: profSelect[1] as "Engineer" | "War Leader",
    };
  }
  const profSwitchConfirm = /^profession:switch_confirm:(yes|no)$/.exec(customId);
  if (profSwitchConfirm) {
    return {
      kind: "profession_switch_confirm",
      answer: profSwitchConfirm[1] as "yes" | "no",
    };
  }
  const whoisPick = /^whois:pick:(.+)$/.exec(customId);
  if (whoisPick) return { kind: "whois_pick", memberId: whoisPick[1]! };
  const whoisClaim = /^whois:claim:(.+)$/.exec(customId);
  if (whoisClaim) return { kind: "whois_claim", memberId: whoisClaim[1]! };
  const noteAttach = /^note:attach:(yes|no)$/.exec(customId);
  if (noteAttach) {
    return { kind: "note_attach", answer: noteAttach[1] as "yes" | "no" };
  }
  const noteAnother = /^note:another:(yes|no)$/.exec(customId);
  if (noteAnother) {
    return { kind: "note_another", answer: noteAnother[1] as "yes" | "no" };
  }
  const notePick = /^note:pick:(\d+)$/.exec(customId);
  if (notePick) {
    return { kind: "note_pick", index: Number(notePick[1]) };
  }
  if (customId === "note:skip") {
    return { kind: "note_skip" };
  }
  return null;
}

export function buildProfessionSelectButtons() {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 1,
          label: "Engineer",
          custom_id: "profession:select:Engineer",
        },
        {
          type: 2,
          style: 1,
          label: "War Leader",
          custom_id: "profession:select:War Leader",
        },
      ],
    },
  ];
}

export function buildProfessionSwitchConfirmButtons(toProfession: string) {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: `Yes, switch to ${toProfession}`,
          custom_id: "profession:switch_confirm:yes",
        },
        {
          type: 2,
          style: 4,
          label: "Cancel",
          custom_id: "profession:switch_confirm:no",
        },
      ],
    },
  ];
}

export function buildLinkIdentityConfirmButtons(labels: {
  yes: string;
  no: string;
}) {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: labels.yes.slice(0, 80),
          custom_id: "link:confirm:yes",
        },
        {
          type: 2,
          style: 4,
          label: labels.no.slice(0, 80),
          custom_id: "link:confirm:no",
        },
      ],
    },
  ];
}

export function buildThpConfirmButtons(labels: { yes: string; no: string }) {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: labels.yes.slice(0, 80),
          custom_id: "thp:confirm:yes",
        },
        {
          type: 2,
          style: 4,
          label: labels.no.slice(0, 80),
          custom_id: "thp:confirm:no",
        },
      ],
    },
  ];
}

export function buildKillsConfirmButtons(labels: { yes: string; no: string }) {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: labels.yes.slice(0, 80),
          custom_id: "kills:confirm:yes",
        },
        {
          type: 2,
          style: 4,
          label: labels.no.slice(0, 80),
          custom_id: "kills:confirm:no",
        },
      ],
    },
  ];
}

export function buildVrConfirmButtons(
  proposedVr: number,
  labels: { yes: string; no: string },
) {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: labels.yes.slice(0, 80),
          custom_id: `vr:confirm:${proposedVr}:yes`,
        },
        {
          type: 2,
          style: 4,
          label: labels.no.slice(0, 80),
          custom_id: `vr:confirm:${proposedVr}:no`,
        },
      ],
    },
  ];
}

export function buildLinkFuzzyButtons(
  candidates: Array<{ memberId: string; name: string }>,
) {
  return [
    {
      type: 1,
      components: candidates.slice(0, 5).map((c) => ({
        type: 2,
        style: 1,
        label: c.name.slice(0, 80),
        custom_id: `link:pick:${c.memberId}`,
      })),
    },
  ];
}

export function buildCharacterPickerButtons(
  links: Array<{ linkId: string; label: string }>,
  prefix: "vr" | "unlink" | "weekly-pass" | "thp" | "kills" = "vr",
) {
  const customIdPrefix =
    prefix === "unlink"
      ? "link:unlink"
      : prefix === "weekly-pass"
        ? "weekly-pass:character"
        : prefix === "thp"
          ? "thp:character"
          : prefix === "kills"
            ? "kills:character"
            : "vr:character";
  return [
    {
      type: 1,
      components: links.slice(0, 5).map((l) => ({
        type: 2,
        style: prefix === "unlink" ? 4 : 1,
        label: l.label.slice(0, 80),
        custom_id: `${customIdPrefix}:${l.linkId}`,
      })),
    },
  ];
}

export function buildWalkthroughDoneButton(label = "Done") {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 1,
          label: label.slice(0, 80),
          custom_id: "link:walkthrough:done",
        },
      ],
    },
  ];
}

export function buildTrainPickButtons(
  candidates: Array<{ memberId: string; name: string; date: string }>,
) {
  return [
    {
      type: 1,
      components: candidates.slice(0, 5).map((c) => ({
        type: 2,
        style: 1,
        label: c.name.slice(0, 80),
        custom_id: `train:pick:${c.memberId}:${c.date}`,
      })),
    },
  ];
}

export function buildWhoIsPickButtons(
  candidates: Array<{ memberId: string; name: string }>,
) {
  return [
    {
      type: 1,
      components: candidates.slice(0, 5).map((candidate) => ({
        type: 2,
        style: 1,
        label: candidate.name.slice(0, 80),
        custom_id: `whois:pick:${candidate.memberId}`,
      })),
    },
  ];
}

export function buildWhoIsClaimButton(label: string, ashedMemberId: string) {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 1,
          label: label.slice(0, 80),
          custom_id: `whois:claim:${ashedMemberId}`,
        },
      ],
    },
  ];
}

export function buildTrainGiftPickButtons(recordId: string, candidates: Array<{ memberId: string; name: string }>) {
  return [{ type: 1, components: candidates.slice(0, 5).map((c) => ({ type: 2, style: 1, label: c.name.slice(0, 80), custom_id: `train:gift_pick:${recordId}:${c.memberId}` })) }];
}

export function buildTrainGiftConfirmButtons(recordId: string, memberId: string, labels: { yes: string; no: string }) {
  return [{ type: 1, components: [
    { type: 2, style: 3, label: labels.yes.slice(0, 80), custom_id: `train:gift_confirm:${recordId}:${memberId}:yes` },
    { type: 2, style: 4, label: labels.no.slice(0, 80), custom_id: `train:gift_confirm:${recordId}:${memberId}:no` },
  ] }];
}

export function buildTrainConfirmButtons(
  memberId: string,
  date: string,
  labels: { yes: string; no: string },
  options?: { eligibilityOverride?: boolean },
) {
  const prefix = options?.eligibilityOverride
    ? "train:override"
    : "train:confirm";
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: labels.yes.slice(0, 80),
          custom_id: `${prefix}:${memberId}:${date}:yes`,
        },
        {
          type: 2,
          style: 4,
          label: labels.no.slice(0, 80),
          custom_id: `${prefix}:${memberId}:${date}:no`,
        },
      ],
    },
  ];
}

export function buildLinkFailureButtons(labels: {
  startOver: string;
  askOfficer: string;
}) {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 2,
          label: labels.startOver.slice(0, 80),
          custom_id: "link:start_over",
        },
        {
          type: 2,
          style: 4,
          label: labels.askOfficer.slice(0, 80),
          custom_id: "link:ask_officer",
        },
      ],
    },
  ];
}

type DiscordComponentRow = ReturnType<typeof buildVrConfirmButtons>;

export function discordMessageResponse(
  content: string,
  components?: DiscordComponentRow,
  options?: { ephemeral?: boolean },
) {
  const ephemeral = options?.ephemeral ?? false;
  return {
    type: 4,
    data: {
      content,
      ...(ephemeral ? { flags: 64 } : {}),
      ...(components ? { components } : {}),
    },
  };
}

/**
 * ACK within Discord's ~3s window, then edit `@original` after slow work (OCR).
 * `flags: 64` keeps the eventual reply ephemeral (THP is private).
 */
export function discordDeferredEphemeralResponse() {
  return {
    type: 5,
    data: {
      flags: 64,
    },
  };
}

/**
 * Deferred ACK for channel-visible follow-ups (e.g. progress chart PNGs).
 * Omit flags so the eventual `@original` edit is public in the channel.
 */
export function discordDeferredChannelResponse() {
  return {
    type: 5,
  };
}

/** ACK a modal/component without creating a new ephemeral; then PATCH `@original`. */
export function discordDeferredUpdateResponse() {
  return { type: 6 };
}

export function interactionApplicationId(
  payload: DiscordInteractionPayload,
): string | null {
  const fromPayload = payload.application_id?.trim();
  if (fromPayload) return fromPayload;
  return (
    process.env.DISCORD_APPLICATION_ID?.trim() ||
    process.env.AUTH_DISCORD_ID?.trim() ||
    null
  );
}

export function interactionToken(
  payload: DiscordInteractionPayload,
): string | null {
  return payload.token?.trim() || null;
}

/** Update the message that contained the clicked button (required for walkthrough Done). */
export function discordComponentMessageResponse(
  content: string,
  components?: DiscordComponentRow,
  options?: { ephemeral?: boolean },
) {
  const ephemeral = options?.ephemeral ?? true;
  return {
    type: 7,
    data: {
      content,
      ...(ephemeral ? { flags: 64 } : {}),
      // Omitting components leaves stale buttons clickable; always clear unless replaced.
      components: components ?? [],
    },
  };
}

export const DISCORD_PING_RESPONSE = { type: 1 };

export type DiscordModalResponse = {
  type: 9;
  data: {
    custom_id: string;
    title: string;
    components: Array<{
      type: 1;
      components: Array<{
        type: 4;
        custom_id: string;
        label: string;
        style: 1 | 2;
        required: boolean;
        max_length?: number;
        value?: string;
      }>;
    }>;
  };
};

export function discordModalResponse(input: {
  customId: string;
  title: string;
  fieldCustomId: string;
  fieldLabel: string;
  paragraph?: boolean;
  maxLength?: number;
  value?: string;
  required?: boolean;
}): DiscordModalResponse {
  return {
    type: 9,
    data: {
      custom_id: input.customId,
      title: input.title.slice(0, 45),
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: input.fieldCustomId,
              label: input.fieldLabel.slice(0, 45),
              style: input.paragraph ? 2 : 1,
              required: input.required ?? true,
              ...(input.value !== undefined ? { value: input.value } : {}),
              ...(input.maxLength ? { max_length: input.maxLength } : {}),
            },
          ],
        },
      ],
    },
  };
}

export function parseModalCustomId(
  customId: string | undefined,
): "note:member-modal" | "note:reason-modal" | null {
  if (customId === "note:member-modal" || customId === "note:reason-modal") {
    return customId;
  }
  return null;
}

export function parseModalTextInput(
  payload: DiscordInteractionPayload,
  fieldCustomId: string,
): string | undefined {
  const rows = payload.data?.components ?? [];
  for (const row of rows) {
    for (const child of row.components ?? []) {
      if (child.custom_id === fieldCustomId && typeof child.value === "string") {
        return child.value;
      }
    }
  }
  return undefined;
}
