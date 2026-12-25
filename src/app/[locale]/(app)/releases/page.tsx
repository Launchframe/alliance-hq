import { getTranslations } from "next-intl/server";
import { allianceScopedMetadata } from "@/lib/metadata/generate-page-metadata.server";

import { HqCard } from "@/components/layout/HqCard";
import { HqPage } from "@/components/layout/HqPage";
import { HqPageHeader } from "@/components/layout/HqPageHeader";
import { ReleaseNoteMarkdown } from "@/components/release-notes/ReleaseNoteMarkdown";
import { loadReleaseNotesFromEdgeConfig } from "@/lib/release-notes/edge-config";
import { compareAppVersions } from "@/lib/release-notes/version";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("releaseNotes");
  return await allianceScopedMetadata(t("pageTitle"));
}

export default async function ReleasesPage() {
  await requirePageSession("/releases");
  const t = await getTranslations("releaseNotes");
  const entries = [...(await loadReleaseNotesFromEdgeConfig())].sort((a, b) =>
    compareAppVersions(b.version, a.version),
  );

  return (
    <HqPage width="reading">
      <HqPageHeader
        title={t("pageTitle")}
        description={t("pageDescription")}
      />

      {entries.length === 0 ? (
        <p className="text-sm text-hq-fg-muted">{t("emptyHistory")}</p>
      ) : (
        <HqCard as="article" className="space-y-10">
          {entries.map((entry, index) => (
            <section
              key={entry.version}
              className={
                index < entries.length - 1
                  ? "border-b border-hq-border pb-8"
                  : undefined
              }
            >
              <header className="mb-4 space-y-1">
                <h2 className="text-lg font-semibold text-hq-fg">
                  {entry.title}
                </h2>
                <p className="text-xs text-hq-fg-muted">
                  v{entry.version}
                  {entry.shippedAt ? ` · ${entry.shippedAt.slice(0, 10)}` : ""}
                </p>
              </header>
              <ReleaseNoteMarkdown markdown={entry.bodyMarkdown} />
            </section>
          ))}
        </HqCard>
      )}
    </HqPage>
  );
}
