import { eq } from "drizzle-orm";
import { allianceScopedMetadata } from "@/lib/metadata/generate-page-metadata.server";
import { getTranslations } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

import { Link } from "@/i18n/navigation";
import { AllianceTrainDiscordSettings } from "@/components/settings/AllianceTrainDiscordSettings";
import { AllianceTrainEconomyThresholdSettings } from "@/components/settings/AllianceTrainEconomyThresholdSettings";
import { AllianceTrainMinimumsSettings } from "@/components/settings/AllianceTrainMinimumsSettings";
import { AllianceTrainScheduleSettings } from "@/components/settings/AllianceTrainScheduleSettings";
import { AllianceTrainTrackTimeSettings } from "@/components/settings/AllianceTrainTrackTimeSettings";
import { AllianceTrainTopScoreEligibilitySettings } from "@/components/settings/AllianceTrainTopScoreEligibilitySettings";
import { AllianceTrainWeekSettings } from "@/components/settings/AllianceTrainWeekSettings";
import { AllianceContextRequired } from "@/components/settings/AllianceContextRequired";
import { isDiscordBotInstallConfigured } from "@/lib/discord/bot-install-url.server";
import { getDb, schema } from "@/lib/db";
import { requireAllianceSettingsSession } from "@/lib/settings/alliance-settings-access.server";
import { loadAllianceTrainLeadTimeDays } from "@/lib/trains/alliance-train-lead-time.server";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("settings.trains");
  return await allianceScopedMetadata(t("title"));
}
export default async function SettingsTrainsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await requirePageSession("/settings/trains");
  const access = await requireAllianceSettingsSession(session, locale);

  if ("pickAlliance" in access) {
    return <AllianceContextRequired alliances={access.pickAlliance} />;
  }

  const t = await getTranslations("settings.trains");
  const tSettings = await getTranslations("settings");

  if (access.allianceId === null) {
    redirect({ href: "/settings", locale });
    throw new Error("Alliance context required.");
  }

  const db = getDb();
  const [alliance] = await db
    .select({
      tag: schema.alliances.tag,
    })
    .from(schema.alliances)
    .where(eq(schema.alliances.id, access.allianceId))
    .limit(1);

  const leadDays = await loadAllianceTrainLeadTimeDays(access.allianceId);
  const allianceTag = alliance?.tag ?? access.session.allianceTag;
  if (!allianceTag) {
    redirect({ href: "/settings", locale });
    throw new Error("Alliance tag required.");
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-2xl space-y-6">
      <div>
        <Link href="/settings" className="text-sm text-hq-accent hover:underline">
          ← {tSettings("backToAllianceSettings")}
        </Link>
        <h1 className="mt-4 text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-hq-fg-muted">
          {t("subtitle", { tag: allianceTag })}
        </p>
      </div>

      <AllianceTrainTrackTimeSettings allianceTag={allianceTag} />
      <AllianceTrainWeekSettings allianceTag={allianceTag} />
      <AllianceTrainScheduleSettings
        allianceTag={allianceTag}
        initialLeadDays={leadDays}
      />
      <AllianceTrainTopScoreEligibilitySettings allianceTag={allianceTag} />
      <AllianceTrainMinimumsSettings allianceTag={allianceTag} />
      <AllianceTrainEconomyThresholdSettings allianceTag={allianceTag} />
      <AllianceTrainDiscordSettings
        allianceTag={allianceTag}
        installConfigured={isDiscordBotInstallConfigured()}
      />
    </div>
  );
}
