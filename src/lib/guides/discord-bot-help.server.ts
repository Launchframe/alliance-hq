import "server-only";

import { auth } from "@/lib/auth";
import { hqUserHasOAuthProvider } from "@/lib/auth/account-linking.server";
import { getAuthSsoAvailability } from "@/lib/auth/sso-config.server";
import type { DiscordBotHelpPageState } from "@/lib/guides/discord-bot-help.shared";
import { listLinkedCommandersForHqUser } from "@/lib/members/linked-commanders.server";
import { getRbacContext } from "@/lib/rbac/context";
import { isOfficerOrAbove } from "@/lib/rbac/system-roles";
import {
  loadSession,
  readSessionId,
  resolveEffectiveHqUserIdForSession,
} from "@/lib/session";
import { hasSignedInAppSession } from "@/lib/session/has-signed-in-app-session.server";
import {
  getDiscordHqLinkByHqUserId,
  listDiscordLinksForUserAnyAlliance,
} from "@/lib/vr/repository";

export type DiscordBotHelpGuideState = {
  state: DiscordBotHelpPageState;
  showOfficer: boolean;
  discordAvailable: boolean;
  linkedDisplayName: string | null;
  discordUsername: string | null;
  linkedAt: Date | null;
  hasLinkedCommander: boolean;
  needsSignInForLink: boolean;
  linkNotice: "linked" | null;
  linkError: "no_oauth" | "failed" | null;
};

function formatLinkedCommanderNames(
  commanders: Awaited<ReturnType<typeof listLinkedCommandersForHqUser>>,
): string | null {
  const names = commanders
    .map((row) => row.memberDisplayName?.trim())
    .filter((name): name is string => Boolean(name));
  if (names.length === 0) {
    return null;
  }
  if (names.length === 1) {
    return names[0]!;
  }
  if (names.length === 2) {
    return `${names[0]!} and ${names[1]!}`;
  }
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]!}`;
}

function pickDiscordUsername(
  links: Awaited<ReturnType<typeof listDiscordLinksForUserAnyAlliance>>,
): string | null {
  for (const link of links) {
    const handle = link.discordUsername?.trim();
    if (handle) {
      return handle;
    }
  }
  return null;
}

export async function loadDiscordBotHelpState(searchParams: {
  discordLinked?: string;
  discordLinkError?: string;
}): Promise<DiscordBotHelpGuideState> {
  const discordAvailable = getAuthSsoAvailability().discord;
  const linkNotice =
    searchParams.discordLinked === "1" ? ("linked" as const) : null;
  const linkError =
    searchParams.discordLinkError === "no_oauth"
      ? ("no_oauth" as const)
      : searchParams.discordLinkError
        ? ("failed" as const)
        : null;

  const signedIn = await hasSignedInAppSession();
  if (!signedIn) {
    return {
      state: "logged-out",
      showOfficer: false,
      discordAvailable,
      linkedDisplayName: null,
      discordUsername: null,
      linkedAt: null,
      hasLinkedCommander: false,
      needsSignInForLink: false,
      linkNotice,
      linkError,
    };
  }

  let hqUserId: string | null = null;
  let needsSignInForLink = false;

  try {
    const nextAuthSession = await auth();
    const nextAuthUserId = nextAuthSession?.user?.id?.trim();
    if (nextAuthUserId) {
      hqUserId = nextAuthUserId;
    } else {
      needsSignInForLink = true;
      const sessionId = await readSessionId();
      if (sessionId) {
        const session = await loadSession(sessionId);
        if (session?.hqUserId?.trim()) {
          hqUserId =
            (await resolveEffectiveHqUserIdForSession(
              sessionId,
              session.hqUserId,
            )) ?? session.hqUserId.trim();
        }
      }
    }
  } catch {
    needsSignInForLink = true;
  }

  const sessionId = await readSessionId();
  const rbac = sessionId ? await getRbacContext(sessionId) : null;
  const showOfficer = Boolean(
    rbac && (isOfficerOrAbove(rbac.roleName) || rbac.isPlatformMaintainer),
  );

  if (!hqUserId) {
    return {
      state: "unlinked",
      showOfficer,
      discordAvailable,
      linkedDisplayName: null,
      discordUsername: null,
      linkedAt: null,
      hasLinkedCommander: false,
      needsSignInForLink: true,
      linkNotice,
      linkError,
    };
  }

  const botLink = await getDiscordHqLinkByHqUserId(hqUserId);
  const hasDiscordOAuth = await hqUserHasOAuthProvider(hqUserId, "discord");
  const linkedCommanders = await listLinkedCommandersForHqUser(hqUserId);
  const hasLinkedCommander = linkedCommanders.length > 0;

  if (botLink) {
    const memberLinks = await listDiscordLinksForUserAnyAlliance(
      botLink.discordUserId,
    );
    const commanderName = formatLinkedCommanderNames(linkedCommanders);
    const linkedDisplayName =
      commanderName ?? rbac?.displayName?.trim() ?? null;

    return {
      state: "linked",
      showOfficer,
      discordAvailable,
      linkedDisplayName,
      discordUsername: pickDiscordUsername(memberLinks),
      linkedAt: botLink.linkedAt,
      hasLinkedCommander,
      needsSignInForLink,
      linkNotice,
      linkError,
    };
  }

  const pageState: DiscordBotHelpPageState =
    hasDiscordOAuth && !needsSignInForLink ? "finish-link" : "unlinked";

  return {
    state: pageState,
    showOfficer,
    discordAvailable,
    linkedDisplayName: null,
    discordUsername: null,
    linkedAt: null,
    hasLinkedCommander,
    needsSignInForLink,
    linkNotice,
    linkError,
  };
}