import { getTranslations } from "next-intl/server";
import { allianceScopedMetadata } from "@/lib/metadata/generate-page-metadata.server";

import { ProfileAvatar } from "@/components/profile/ProfileAvatar";
import { HqCard } from "@/components/layout/HqCard";
import { HqPage } from "@/components/layout/HqPage";
import { HqPageHeader } from "@/components/layout/HqPageHeader";
import { Link } from "@/i18n/navigation";
import { getRbacContext } from "@/lib/rbac/context";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("profile");
  return await allianceScopedMetadata(t("title"));
}
export default async function ProfilePage() {
  const session = await requirePageSession("/profile");
  const rbac = await getRbacContext(session.id);
  const t = await getTranslations("profile");

  const displayName =
    rbac?.displayName ?? session.userLabel ?? t("unknownUser");
  const email = rbac?.email ?? t("unknownEmail");
  const avatarUrl = rbac?.avatarUrl ?? null;
  const allianceTag = session.allianceTag;
  const roleName = rbac?.roleName;
  const isMaintainer = rbac?.isPlatformMaintainer ?? false;

  return (
    <HqPage width="narrow">
      <HqPageHeader title={t("title")} description={t("subtitle")} />

      <HqCard as="section">
        <div className="mb-5 flex items-center gap-4">
          <ProfileAvatar
            displayName={displayName}
            email={email}
            avatarUrl={avatarUrl}
            size="md"
          />
          <div className="min-w-0">
            <p className="truncate text-lg font-medium text-hq-fg">
              {displayName}
            </p>
            <p className="truncate text-sm text-hq-fg-muted">{email}</p>
          </div>
        </div>

        <dl className="space-y-4 border-t border-hq-border pt-4">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wider text-hq-fg-subtle">
              {t("displayName")}
            </dt>
            <dd className="mt-1 text-sm text-hq-fg">{displayName}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wider text-hq-fg-subtle">
              {t("email")}
            </dt>
            <dd className="mt-1 text-sm text-hq-fg">{email}</dd>
          </div>
          {allianceTag && roleName ? (
            <div>
              <dt className="text-xs font-medium uppercase tracking-wider text-hq-fg-subtle">
                {t("allianceRole")}
              </dt>
              <dd className="mt-1 text-sm text-hq-fg">
                {t("allianceRoleValue", { tag: allianceTag, role: roleName })}
              </dd>
            </div>
          ) : allianceTag ? (
            <div>
              <dt className="text-xs font-medium uppercase tracking-wider text-hq-fg-subtle">
                {t("allianceRole")}
              </dt>
              <dd className="mt-1 text-sm text-hq-fg">{allianceTag}</dd>
            </div>
          ) : null}
          {isMaintainer ? (
            <div>
              <span className="inline-flex rounded-full border border-[#388bfd]/40 bg-[#388bfd]/10 px-2.5 py-0.5 text-xs font-medium text-hq-accent">
                {t("maintainerBadge")}
              </span>
            </div>
          ) : null}
        </dl>
      </HqCard>

      <Link
        href="/account"
        className="inline-flex items-center text-sm text-hq-accent hover:underline"
      >
        {t("accountSettingsLink")} →
      </Link>
    </HqPage>
  );
}
