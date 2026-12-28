import { AllianceSettingsForm } from "@/components/AllianceSettingsForm";
import { HqPage } from "@/components/layout/HqPage";
import { HqPageHeader } from "@/components/layout/HqPageHeader";
import { allianceScopedMetadata } from "@/lib/metadata/generate-page-metadata.server";
import { getTranslations } from "next-intl/server";
import { AllianceSettingsSetupGuideSection } from "@/components/settings/AllianceSettingsSetupGuideSection";
import { AllianceContextRequired } from "@/components/settings/AllianceContextRequired";
import { GameDataSyncCard } from "@/components/settings/GameDataSyncCard";
import { loadGameDataSyncStatus } from "@/lib/lastrank/game-data-sync-status.server";
import { buildAllianceSetupStatusPayload } from "@/lib/alliance-setup-guide-status-api";
import { requireAllianceSettingsSession, resolveAllianceTagForSession, shouldShowTeamAccessNavForSession } from "@/lib/settings/alliance-settings-access.server";
import { requirePageSession } from "@/lib/session";
import { requireVsComplianceAccess } from "@/lib/vs-compliance/access.server";
import { VsComplianceError } from "@/lib/vs-compliance/types.shared";
import { VS_COMPLIANCE_READ_PERMISSION } from "@/lib/rbac/constants";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("settings");
  return await allianceScopedMetadata(t("titleAlliance"));
}
export default async function SettingsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await requirePageSession("/settings");
  const access = await requireAllianceSettingsSession(session, locale);

  if ("pickAlliance" in access) {
    return <AllianceContextRequired alliances={access.pickAlliance} />;
  }

  const allianceTag = await resolveAllianceTagForSession(access.session);
  const showTeamLink = await shouldShowTeamAccessNavForSession(access.session);
  let showComplianceLink = false;
  const complianceAllianceId = access.session.currentAllianceId ?? access.session.allianceId;
  if (complianceAllianceId) {
    try { await requireVsComplianceAccess(access.session.id, complianceAllianceId, VS_COMPLIANCE_READ_PERMISSION); showComplianceLink = true; }
    catch (error) { if (!(error instanceof VsComplianceError) || error.code !== "forbidden") throw error; }
  }
  const setupGuide =
    access.session.hqUserId && access.session.currentAllianceId
      ? await buildAllianceSetupStatusPayload({
          allianceId: access.session.currentAllianceId,
          hqUserId: access.session.hqUserId,
          sessionId: access.session.id,
        })
      : null;
  const gameDataSync = access.session.currentAllianceId
    ? await loadGameDataSyncStatus(access.session.currentAllianceId)
    : null;

  const t = await getTranslations("settings");

  return (
    <HqPage width="narrow" className="gap-6">
      <HqPageHeader title={t("titleAlliance")} />
      <AllianceSettingsSetupGuideSection initial={setupGuide} />
      <AllianceSettingsForm
        allianceTag={allianceTag}
        showTeamLink={showTeamLink}
        showComplianceLink={showComplianceLink}
      />
      {gameDataSync ? <GameDataSyncCard status={gameDataSync} /> : null}
    </HqPage>
  );
}
