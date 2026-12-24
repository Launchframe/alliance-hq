"use client";

import * as React from "react";
import { Menu } from "lucide-react";
import { useTranslations } from "next-intl";

import { usePathname } from "@/i18n/navigation";
import type { SessionAllianceOption } from "@/lib/alliance/types";
import type { AshedConnectionMeta } from "@/lib/jwt/connection-meta";
import {
  readAshedShellConnectDismissed,
  shouldShowAshedConnectNudge,
  subscribeAshedShellConnectDismissed,
} from "@/lib/connect/ashed-shell-prompts.shared";
import { AllianceCredentialMissingNotice } from "@/components/ashed-shell/AllianceCredentialMissingNotice";
import { AllianceSetupGuideDashboardBanner } from "@/components/ashed-shell/AllianceSetupGuideDashboardBanner";
import { AshedConnectionStatus } from "@/components/ashed-shell/AshedConnectionStatus";
import { OpsInboxBell } from "@/components/ashed-shell/OpsInboxBell";
import { ReminderInboxBell } from "@/components/ashed-shell/ReminderInboxBell";
import { AdminSequenceOverlay } from "@/components/hotkeys/AdminSequenceOverlay";
import { HotkeyCommandPalette } from "@/components/hotkeys/HotkeyCommandPalette";
import { HotkeyKeyboardButton } from "@/components/hotkeys/HotkeyKeyboardButton";
import { HotkeyProvider } from "@/components/hotkeys/HotkeyProvider";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ConnectAshedBanner } from "@/components/onboarding/ConnectAshedBanner";
import { FeedbackProvider } from "@/components/feedback";
import { MobileBottomNav } from "@/components/ashed-shell/MobileBottomNav";
import { ShellPageTitle } from "@/components/ashed-shell/ShellPageTitle";
import { SidebarNav } from "@/components/ashed-shell/SidebarNav";
import { ShellProfileMenu } from "@/components/ashed-shell/ShellProfileMenu";
import { DevQuickSwitch } from "@/components/dev/DevQuickSwitch";
import {
  findActiveDestination,
  findActiveFamily,
  type NavContext,
} from "@/lib/nav/registry";
import type { NavigationPreferences } from "@/lib/nav/preferences.shared";
import {
  AllianceTokenExpiryBanner,
  TokenExpiryBanner,
} from "@/components/TokenExpiryNotice";
import type { AllianceCredentialBanner } from "@/lib/ashed/alliance-credential-expiry.shared";
import { ReleaseNoticeBanner } from "@/components/release-notes/ReleaseNoticeBanner";
import { ReleaseNotesProvider } from "@/components/release-notes/ReleaseNotesProvider";
import {
  VideoJobEventsProvider,
  VideoJobStatusBanners,
} from "@/components/video/VideoJobEventsProvider";

type Props = {
  sessionId: string;
  userLabel: string | null;
  displayName?: string | null;
  userEmail?: string | null;
  avatarUrl?: string | null;
  isConnected: boolean;
  hasAppAccess?: boolean;
  isNativeAlliance?: boolean;
  operatingMode?: "ashed" | "native" | null;
  canUseAshedEmbeds?: boolean;
  isAshedConnectAllowed?: boolean;
  ashed: AshedConnectionMeta | null;
  allianceCredentialBanner?: AllianceCredentialBanner | null;
  missingAllianceCredential?: { allianceTag: string } | null;
  showAdminPortal?: boolean;
  showTeamAccess?: boolean;
  showVideoQueue?: boolean;
  showVideoJobsOps?: boolean;
  showVideoProcessorsNav?: boolean;
  navigationPreferences: NavigationPreferences;
  currentAllianceId?: string | null;
  membershipAlliances?: SessionAllianceOption[];
  isPlatformMaintainer?: boolean;
  hasAllianceMemberLink?: boolean;
  sessionPermissions?: readonly string[];
  /** Dev/preview-only: render the test-matrix quick-switch panel. */
  devQuickSwitch?: boolean;
  children: React.ReactNode;
};

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

/** Remount when the server favorite set or Ashed flag changes. Sort ids so row order alone does not reset sidebar state. */
function sidebarNavKey(preferences: NavigationPreferences): string {
  const favorites = [...preferences.favorites].sort().join("\0");
  return `${preferences.showAshedPages ? "ashed-on" : "ashed-off"}:${favorites}`;
}

export function AshedShell({
  sessionId,
  userLabel,
  displayName = null,
  userEmail = null,
  avatarUrl = null,
  isConnected,
  hasAppAccess = isConnected,
  isNativeAlliance = false,
  operatingMode = null,
  canUseAshedEmbeds = true,
  isAshedConnectAllowed = true,
  ashed,
  allianceCredentialBanner = null,
  missingAllianceCredential = null,
  showAdminPortal = false,
  showTeamAccess = false,
  showVideoQueue = false,
  showVideoJobsOps = false,
  showVideoProcessorsNav = false,
  navigationPreferences,
  currentAllianceId = null,
  membershipAlliances = [],
  isPlatformMaintainer = false,
  hasAllianceMemberLink = false,
  sessionPermissions = [],
  devQuickSwitch = false,
  children,
}: Props) {
  const pathname = usePathname();
  const t = useTranslations("shell");
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [expandedGroupId, setExpandedGroupId] = React.useState<string | null>(
    null,
  );
  const ashedConnectDismissed = React.useSyncExternalStore(
    subscribeAshedShellConnectDismissed,
    readAshedShellConnectDismissed,
    () => false,
  );

  const showSignedInChrome =
    hasAppAccess && (isConnected || !canUseAshedEmbeds);
  // Officer setup checklist appears on alliance home only (Ashed dashboard /
  // native members), gated server-side by the show-on-dashboard preference.
  const showSetupGuideBanner =
    hasAppAccess && (pathname === "/dashboard" || pathname === "/members");
  const showConnectNudge = shouldShowAshedConnectNudge({
    hasAppAccess,
    isConnected,
    isAshedConnectAllowed,
    dismissed: ashedConnectDismissed,
  });

  const context: NavContext = pathname.startsWith("/admin") ? "admin" : "app";

  const mobileNavVisibility = React.useMemo(
    () => ({
      permissions: new Set(sessionPermissions),
      hasAllianceMemberLink,
      operatingMode: operatingMode ?? null,
      canUseAshedEmbeds,
      showAshedPages: navigationPreferences.showAshedPages,
      showVideoQueue,
      showVideoJobsOps,
      showVideoProcessorsNav,
      showTeamAccess,
      showAdminPortal,
      isPlatformMaintainer,
    }),
    [
      sessionPermissions,
      hasAllianceMemberLink,
      operatingMode,
      canUseAshedEmbeds,
      navigationPreferences.showAshedPages,
      showVideoQueue,
      showVideoJobsOps,
      showVideoProcessorsNav,
      showTeamAccess,
      showAdminPortal,
      isPlatformMaintainer,
    ],
  );

  const closeMobileNav = React.useCallback(() => {
    setMobileNavOpen(false);
  }, []);

  const openMobileNav = React.useCallback(() => {
    setExpandedGroupId(findActiveFamily(pathname, context)?.id ?? null);
    setMobileNavOpen(true);
  }, [pathname, context]);

  const toggleGroup = React.useCallback((groupId: string) => {
    setExpandedGroupId((current) => (current === groupId ? null : groupId));
  }, []);

  // Record recent destination for the current page.
  React.useEffect(() => {
    const destination = findActiveDestination(pathname, context);
    if (!destination || !destination.favoriteable) return;
    fetch("/api/account/navigation-preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ destinationId: destination.id }),
    }).catch(() => {
      // Silent: recent tracking is best-effort.
    });
  }, [pathname, context]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setMobileNavOpen(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  React.useEffect(() => {
    if (!mobileNavOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileNavOpen]);

  return (
    <VideoJobEventsProvider
      key={currentAllianceId ?? "none"}
      currentAllianceId={currentAllianceId}
    >
      <ReleaseNotesProvider sessionId={sessionId}>
        <FeedbackProvider>
          <HotkeyProvider
            sessionPermissions={sessionPermissions}
            hasAllianceMemberLink={hasAllianceMemberLink}
            isConnected={isConnected}
            operatingMode={operatingMode}
            showVideoQueue={showVideoQueue}
            onOpenMobileNav={openMobileNav}
          >
          <div className="flex min-h-screen min-h-[100dvh] overflow-x-clip bg-hq-canvas text-hq-fg">
          <div
            className={cn(
              "fixed inset-0 z-40 bg-black/60 transition-opacity duration-300 ease-out lg:hidden",
              mobileNavOpen
                ? "pointer-events-auto opacity-100"
                : "pointer-events-none opacity-0",
            )}
            aria-hidden={!mobileNavOpen}
            onClick={closeMobileNav}
          />

          <aside
            className={cn(
              "fixed inset-y-0 left-0 z-50 flex h-screen max-h-[100dvh] w-full max-w-[min(100vw,20rem)] flex-col border-r border-hq-border bg-hq-surface shadow-md transition-transform duration-300 ease-out lg:sticky lg:top-0 lg:z-auto lg:w-64 lg:max-w-none lg:shrink-0 lg:self-start lg:translate-x-0",
              mobileNavOpen
                ? "translate-x-0"
                : "-translate-x-full max-lg:pointer-events-none",
            )}
          >
            <SidebarNav
              key={sidebarNavKey(navigationPreferences)}
              context={context}
              navigationPreferences={navigationPreferences}
              showAdminPortal={showAdminPortal}
              showTeamAccess={showTeamAccess}
              showVideoQueue={showVideoQueue}
              showVideoJobsOps={showVideoJobsOps}
              showVideoProcessorsNav={showVideoProcessorsNav}
              operatingMode={operatingMode}
              canUseAshedEmbeds={canUseAshedEmbeds}
              currentAllianceId={currentAllianceId}
              membershipAlliances={membershipAlliances}
              isPlatformMaintainer={isPlatformMaintainer}
              hasAllianceMemberLink={hasAllianceMemberLink}
              sessionPermissions={sessionPermissions}
              expandedGroupId={expandedGroupId}
              onToggleGroup={toggleGroup}
              onNavigate={closeMobileNav}
              onClose={closeMobileNav}
            />
          </aside>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-30 flex min-h-[var(--hq-shell-header-height)] shrink-0 items-center gap-2 border-b border-hq-border bg-hq-surface/95 px-3 py-2 shadow-sm backdrop-blur-md sm:gap-3 sm:px-4 md:px-6 md:py-3">
              <button
                type="button"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-hq-border text-hq-fg transition-colors hover:bg-hq-surface-muted lg:hidden"
                onClick={openMobileNav}
                aria-label={t("openMenu")}
                aria-expanded={mobileNavOpen}
                aria-controls="hq-app-shell"
              >
                <Menu className="h-5 w-5" aria-hidden />
              </button>

              <ShellPageTitle context={context} />
              <div className="hidden min-w-0 flex-1 truncate text-sm text-hq-fg-muted sm:block">
                {showSignedInChrome ? (
                  <span>
                    {isNativeAlliance
                      ? t("nativeSignedInAs", {
                          user: userLabel ?? t("defaultUser"),
                        })
                      : t("connectedAs", {
                          user: userLabel ?? t("defaultUser"),
                        })}
                  </span>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <LanguageSwitcher />
                {hasAppAccess ? (
                  <>
                    <AshedConnectionStatus
                      isConnected={isConnected}
                      isAshedConnectAllowed={isAshedConnectAllowed}
                      userLabel={userLabel}
                    />
                    <HotkeyKeyboardButton />
                    {sessionPermissions.includes("inbox:read") ? (
                      <ReminderInboxBell />
                    ) : null}
                    {showAdminPortal ? <OpsInboxBell /> : null}
                    <ShellProfileMenu
                      userLabel={userLabel}
                      displayName={displayName}
                      userEmail={userEmail}
                      avatarUrl={avatarUrl}
                      showAdminPortal={showAdminPortal}
                      showConnectLink={showConnectNudge}
                      showMenu={Boolean(userEmail || userLabel || displayName)}
                    />
                  </>
                ) : null}
              </div>
            </header>

            <ReleaseNoticeBanner />
            <ConnectAshedBanner show={showConnectNudge} />
            {ashed ? <TokenExpiryBanner ashed={ashed} /> : null}
            {allianceCredentialBanner ? (
              <AllianceTokenExpiryBanner banner={allianceCredentialBanner} />
            ) : missingAllianceCredential ? (
              <AllianceCredentialMissingNotice
                tag={missingAllianceCredential.allianceTag}
              />
            ) : null}
            <VideoJobStatusBanners />

            <main
              id="hq-app-shell"
              className="flex min-h-0 min-w-0 flex-1 flex-col p-3 pb-[calc(var(--hq-mobile-nav-height)+env(safe-area-inset-bottom)+0.75rem)] sm:p-4 md:p-6 lg:pb-6"
            >
              {showSetupGuideBanner ? (
                <AllianceSetupGuideDashboardBanner />
              ) : null}
              {children}
            </main>
          </div>
          </div>
          <MobileBottomNav
            context={context}
            onOpenMenu={openMobileNav}
            menuActive={mobileNavOpen}
            {...mobileNavVisibility}
          />
          <HotkeyCommandPalette
            sessionPermissions={sessionPermissions}
            hasAllianceMemberLink={hasAllianceMemberLink}
            isConnected={isConnected}
            operatingMode={operatingMode}
            showVideoQueue={showVideoQueue}
          />
          <AdminSequenceOverlay />
          </HotkeyProvider>
          {devQuickSwitch ? <DevQuickSwitch /> : null}
        </FeedbackProvider>
      </ReleaseNotesProvider>
    </VideoJobEventsProvider>
  );
}
