import { getLocale } from "next-intl/server";
import { standalonePageMetadata } from "@/lib/metadata/generate-page-metadata.server";
import { getTranslations } from "next-intl/server";

import { AllianceMembershipManagementCard } from "@/components/account/AllianceMembershipManagementCard";
import { CredentialSharesCard } from "@/components/account/CredentialSharesCard";
import { LinkedCommandersCard } from "@/components/account/LinkedCommandersCard";
import { AccountSettingsForm } from "@/components/AccountSettingsForm";
import { Link } from "@/i18n/navigation";
import { listAlliancePickerOptions } from "@/lib/alliance/session-memberships";
import { hqUserHasOAuthProvider, loadSignInMethodSnapshot } from "@/lib/auth/account-linking.server";
import type { LinkedOAuthProvider } from "@/lib/auth/account-linking.shared";
import { getAuthSsoAvailability } from "@/lib/auth/sso-config.server";
import { listLinkedCommandersForHqUser } from "@/lib/members/linked-commanders.server";
import {
  getAshedConnectionMeta,
  getSessionStateFor,
  requirePageSession,
  resolveEffectiveHqUserIdForSession,
} from "@/lib/session";
import { getAccountTimezoneIdForSession } from "@/lib/timezone/server";
import { canEditScoreboardReviewPreferences, loadScoreboardReviewPreferences } from "@/lib/video/scoreboard-review-preferences.server";
import { getDiscordHqLinkByHqUserId } from "@/lib/vr/repository";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("account");
  return standalonePageMetadata(t("title"));
}
type Props = {
  searchParams: Promise<{
    discordLinked?: string;
    discordLinkError?: string;
    discordUnlinked?: string;
    linked?: string;
    linkError?: string;
  }>;
};

export default async function AccountPage({ searchParams }: Props) {
  const locale = await getLocale();
  const calendar = await getTranslations("calendarConnections");
  const params = await searchParams;
  const session = await requirePageSession("/account");
  const sessionState = await getSessionStateFor(session, locale);
  const ashed = await getAshedConnectionMeta(session.id, locale);
  const timezone = await getAccountTimezoneIdForSession(session.id);
  const hqUserId = await resolveEffectiveHqUserIdForSession(
    session.id,
    session.hqUserId,
  );
  const discordBotLink = hqUserId
    ? await getDiscordHqLinkByHqUserId(hqUserId)
    : null;
  const hasDiscordOAuth = hqUserId
    ? await hqUserHasOAuthProvider(hqUserId, "discord")
    : false;
  const ssoAvailability = getAuthSsoAvailability();
  const signInSnapshot = hqUserId
    ? await loadSignInMethodSnapshot(hqUserId)
    : null;

  const linkedCommanders = hqUserId
    ? await listLinkedCommandersForHqUser(hqUserId)
    : [];
  const allianceMemberships = hqUserId
    ? await listAlliancePickerOptions(hqUserId)
    : [];

  const discordLinked = Boolean(discordBotLink || hasDiscordOAuth);
  const canEditScoreboardOffers = canEditScoreboardReviewPreferences({
    roleName: sessionState.rbac?.roleName,
    isPlatformMaintainer: sessionState.rbac?.isPlatformMaintainer ?? false,
  });
  const initialScoreboardOffers = canEditScoreboardOffers
    ? await loadScoreboardReviewPreferences(hqUserId)
    : null;
  const linkNotice =
    params.discordLinked === "1"
      ? ("linked" as const)
      : params.discordUnlinked === "1"
        ? ("unlinked" as const)
        : null;

  const signInLinkNotice =
    params.linked === "google" || params.linked === "discord"
      ? (params.linked as LinkedOAuthProvider)
      : null;

  const initialSignInMethods = signInSnapshot
    ? {
        email: signInSnapshot.email,
        hasPassword: signInSnapshot.hasPassword,
        passkeyCount: signInSnapshot.passkeyCount,
        linkedProviders: signInSnapshot.linkedProviders,
        oauthAccounts: signInSnapshot.oauthAccounts,
        availableProviders: {
          google: ssoAvailability.google,
          discord: ssoAvailability.discord,
        },
      }
    : null;

  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl space-y-6">
      {hqUserId ? <Link href="/account/calendars" className="block rounded-xl border border-hq-border bg-hq-surface p-4 text-hq-accent underline">{calendar("title")}</Link> : null}
      {hqUserId ? (
        <AllianceMembershipManagementCard alliances={allianceMemberships} />
      ) : null}
      {hqUserId ? <LinkedCommandersCard commanders={linkedCommanders} /> : null}
      {hqUserId ? <CredentialSharesCard currentHqUserId={hqUserId} /> : null}
      <AccountSettingsForm
      initialAshed={ashed}
      initialTimezoneId={timezone}
      discordLinked={discordLinked}
      discordAvailable={ssoAvailability.discord}
      discordLinkNotice={linkNotice}
      discordLinkError={params.discordLinkError?.trim() || null}
      initialSignInMethods={initialSignInMethods}
      signInLinkNotice={signInLinkNotice}
      signInLinkError={params.linkError?.trim() || null}
      ssoAvailability={ssoAvailability}
      isAshedConnectAllowed={sessionState.rbac?.isAshedConnectAllowed ?? false}
      canEditScoreboardOffers={canEditScoreboardOffers}
      initialScoreboardOffers={initialScoreboardOffers ?? undefined}
    />
    </div>
  );
}
