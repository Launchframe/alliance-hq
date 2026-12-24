import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { Link } from "@/i18n/navigation";
import { ActivityFeed } from "@/components/activity/ActivityFeed";
import { HqPage } from "@/components/layout/HqPage";
import { HqPageHeader } from "@/components/layout/HqPageHeader";
import {
  getActivityPrincipalForSession,
  resolveActivityPageGate,
} from "@/lib/activity/access.server";
import {
  ACTIVITY_SCOPES,
  type ActivityFeedOptionsResponse,
  type ActivityFeedPage,
  type ActivityFeedScope,
} from "@/lib/activity/feed.shared";
import {
  queryActivityFilterOptions,
  queryActivityPage,
} from "@/lib/activity/query.server";
import { allianceScopedMetadata } from "@/lib/metadata/generate-page-metadata.server";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("activity");
  return await allianceScopedMetadata(t("title"));
}

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string | string[] }>;
}) {
  const session = await requirePageSession("/activity");
  const principal = await getActivityPrincipalForSession(session);
  if (!principal) {
    notFound();
  }

  const { scope: rawScope } = await searchParams;
  if (Array.isArray(rawScope)) {
    notFound();
  }
  const scope = (rawScope ?? "personal") as ActivityFeedScope;
  if (!ACTIVITY_SCOPES.includes(scope)) {
    notFound();
  }

  const t = await getTranslations("activity");
  const gate = resolveActivityPageGate(principal, scope);
  if (gate.type === "not-found") {
    notFound();
  }
  if (gate.type === "select-alliance") {
    return (
      <HqPage width="wide">
        <HqPageHeader title={t("title")} />
        <p className="text-sm text-hq-fg-muted">{t("selectAlliance")}</p>
        <Link
          href="/activity"
          className="text-sm text-hq-accent hover:underline"
        >
          {t("tabs.personal")}
        </Link>
      </HqPage>
    );
  }

  const allowedScopes = gate.allowedScopes;

  let initial: ActivityFeedPage | null = null;
  let initialOptions: ActivityFeedOptionsResponse | null = null;
  let initialError: "loadFailed" | null = null;
  try {
    [initial, initialOptions] = await Promise.all([
      queryActivityPage(principal, scope, { view: "page", limit: 50 }),
      queryActivityFilterOptions(principal, scope, {
        view: "filters",
        limit: 50,
      }),
    ]);
  } catch {
    initialError = "loadFailed";
  }

  return (
    <HqPage width="wide">
      <ActivityFeed
        key={`${principal.scopeFence}:${scope}`}
        scope={scope}
        scopeFence={principal.scopeFence}
        allowedScopes={allowedScopes}
        initial={initial}
        initialOptions={initialOptions}
        initialError={initialError}
      />
    </HqPage>
  );
}
