import { getTranslations } from "next-intl/server";

import { AllianceDashboard } from "@/components/dashboard/AllianceDashboard";
import { HybridAshedPageShell } from "@/components/hybrid-ashed/HybridAshedPageShell";
import { HqPage } from "@/components/layout/HqPage";
import { loadDashboardInitialData } from "@/lib/analytics/dashboard-summary.server";
import { collectDatabaseErrorText } from "@/lib/db/error-message";
import { resolveCanUseAshedEmbedsForSession } from "@/lib/dashboard/page-context.server";
import { requirePagePermission } from "@/lib/rbac/page-permission";
import { allianceScopedMetadata } from "@/lib/metadata/generate-page-metadata.server";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("dashboard");
  return await allianceScopedMetadata(t("title"));
}

export default async function DashboardPage() {
  const session = await requirePageSession("/dashboard");
  await requirePagePermission(session.id, "members:read", "/members");

  const [canUseAshedEmbeds, initialData] = await Promise.all([
    resolveCanUseAshedEmbedsForSession(session.id),
    loadDashboardInitialData(session.id).catch((error) => {
      console.error("[dashboard/page]", collectDatabaseErrorText(error));
      return null;
    }),
  ]);
  const needsAlliance = initialData?.needsAlliance === true;
  const loaded = initialData && !initialData.needsAlliance ? initialData : null;

  return (
    <HybridAshedPageShell pageId="dashboard" canUseAshedPane={canUseAshedEmbeds}>
      <HqPage width="wide">
        <AllianceDashboard
          needsAlliance={needsAlliance}
          initialSummary={loaded?.summary ?? null}
          initialVr={loaded?.vr ?? null}
        />
      </HqPage>
    </HybridAshedPageShell>
  );
}
