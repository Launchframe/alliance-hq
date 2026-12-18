import { getLocale, getTranslations } from "next-intl/server";
import { allianceScopedMetadata } from "@/lib/metadata/generate-page-metadata.server";

import { Link, redirect } from "@/i18n/navigation";
import { getRbacContext } from "@/lib/rbac/context";
import { getAshedConnection, requirePageSession } from "@/lib/session";
import {
  isAllianceHqOcrOnlyLockedOnDeploy,
  loadEffectiveAllianceHqOcrOnly,
} from "@/lib/video/alliance-ocr-settings.server";
import { videoOcrRequiresAshedConnection } from "@/lib/video/ocr-provider.shared";
import {
  sessionCanProcessVideo,
  sessionCanReadAllianceVideoQueue,
} from "@/lib/video/processor-slots.server";
import { shouldShowVideoProcessorRoleHint } from "@/lib/video/processor-slots.shared";
import { listVideoQueueJobsForSession } from "@/lib/video/video-queue.server";
import { VideoQueueClient } from "@/components/video/VideoQueueClient";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("videoQueue");
  return await allianceScopedMetadata(t("title"));
}
export default async function VideoQueuePage() {
  const locale = await getLocale();
  const session = await requirePageSession("/tools/video-upload/queue");

  if (!(await sessionCanReadAllianceVideoQueue(session.id))) {
    redirect({ href: "/tools/video-upload", locale });
  }

  const t = await getTranslations("videoQueue");
  const tUpload = await getTranslations("video");

  const allianceId = session.currentAllianceId;

  const [jobs, canProcess, connection, hqOcrOnly, hqOcrOnlyLocked, rbac] =
    await Promise.all([
      listVideoQueueJobsForSession(session.id),
      sessionCanProcessVideo(session.id),
      getAshedConnection(session.id),
      allianceId
        ? loadEffectiveAllianceHqOcrOnly(allianceId)
        : Promise.resolve(false),
      Promise.resolve(isAllianceHqOcrOnlyLockedOnDeploy()),
      getRbacContext(session.id),
    ]);

  const ashedConnected = Boolean(connection);
  const showProcessorRoleHint = shouldShowVideoProcessorRoleHint({
    ashedConnected,
    canProcess,
    roleName: rbac?.roleName,
  });

  const connectUrl = `/connect?next=${encodeURIComponent("/tools/video-upload/queue")}`;
  const envRequiresAshed = videoOcrRequiresAshedConnection();

  return (
    <div className="mx-auto w-full min-w-0 max-w-[112rem] space-y-4 p-4 md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-lg font-semibold text-hq-fg">{t("title")}</h1>
          <p className="text-sm text-hq-fg-muted">
            {hqOcrOnly ? t("descriptionHqOcr") : t("description")}
          </p>
        </div>
        <Link
          href="/tools/video-upload"
          className="shrink-0 rounded-lg bg-hq-success px-4 py-2 text-sm font-medium text-white hover:opacity-90"
        >
          {tUpload("uploadButton")}
        </Link>
      </header>
      <VideoQueueClient
        initialJobs={jobs}
        canProcess={canProcess}
        ashedConnected={ashedConnected}
        showProcessorRoleHint={showProcessorRoleHint}
        envRequiresAshed={envRequiresAshed}
        initialHqOcrOnly={hqOcrOnly}
        initialHqOcrOnlyLocked={hqOcrOnlyLocked}
        connectUrl={connectUrl}
      />
    </div>
  );
}
