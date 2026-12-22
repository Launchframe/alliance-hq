"use client";

import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { VideoJobQueueActions } from "@/components/video/VideoJobQueueActions";
import { useRouter } from "@/i18n/navigation";
import { requestOpenAshedConnection } from "@/lib/connect/open-ashed-connection.shared";
import { buildVideoQueueReviewHref } from "@/lib/trains/pending-vs-video-cta.shared";
import { parseVideoUploadReturnToParam } from "@/lib/video/score-target-nav";

export type VideoJobInspectLifecycle = {
  canProcess: boolean;
  ashedConnected: boolean;
  requiresAshedConnection: boolean;
};

export function VideoJobInspectLifecycleBar({
  job,
  lifecycle,
  onChanged,
}: {
  job: {
    id: string;
    status: string;
    scoreTarget: string | null;
    recordedDate?: string | null;
  };
  lifecycle: VideoJobInspectLifecycle;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("videoQueue");
  const tAdminJobs = useTranslations("admin.videoJobsPage");
  const router = useRouter();
  const searchParams = useSearchParams();
  const inboundReturnTo = parseVideoUploadReturnToParam(
    searchParams.get("returnTo"),
  );
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connectUrl = `/connect?next=${encodeURIComponent(
    inboundReturnTo
      ? `/tools/video-jobs/${job.id}?returnTo=${encodeURIComponent(inboundReturnTo)}`
      : `/tools/video-jobs/${job.id}`,
  )}`;

  const goConnect = useCallback(() => {
    if (requestOpenAshedConnection()) {
      return;
    }
    router.push(connectUrl);
  }, [router, connectUrl]);

  const goReview = useCallback(() => {
    router.push(
      buildVideoQueueReviewHref({
        jobId: job.id,
        scoreTarget: job.scoreTarget,
        recordedDate: job.recordedDate,
        inboundReturnTo,
      }),
    );
  }, [router, job.id, job.scoreTarget, job.recordedDate, inboundReturnTo]);

  async function runAction(
    request: () => Promise<Response>,
    failedMessage: string,
  ) {
    setActing(true);
    setError(null);
    try {
      const res = await request();
      if (!res.ok) {
        const data = (await res.json()) as { error?: string; code?: string };
        if (data.code === "ashed_not_connected") {
          goConnect();
          return;
        }
        throw new Error(data.error ?? failedMessage);
      }
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : failedMessage);
    } finally {
      setActing(false);
    }
  }

  const canApproveDirectly =
    !lifecycle.requiresAshedConnection || lifecycle.ashedConnected;
  const showConnectBanner =
    lifecycle.canProcess &&
    lifecycle.requiresAshedConnection &&
    !lifecycle.ashedConnected &&
    job.status === "pending_approval";

  return (
    <div
      className="space-y-3 rounded-xl border border-hq-border bg-hq-surface p-4"
      data-testid="video-job-inspect-lifecycle"
    >
      {showConnectBanner ? (
        <div className="flex flex-col gap-2 rounded-xl border border-[#d29922] bg-[#d2992210] p-3 text-sm text-hq-fg sm:flex-row sm:items-center sm:justify-between">
          <span>{t("connectBanner")}</span>
          <button
            type="button"
            onClick={goConnect}
            className="shrink-0 rounded-lg border border-[#d29922] px-3 py-1.5 text-sm font-medium text-[#d29922] hover:bg-[#d2992220]"
          >
            {t("connectCta")}
          </button>
        </div>
      ) : null}
      {error ? <p className="text-sm text-red-400">{error}</p> : null}
      <VideoJobQueueActions
        job={job}
        acting={acting}
        canProcess={lifecycle.canProcess}
        canApproveDirectly={canApproveDirectly}
        showInspect={false}
        onApprove={() =>
          void runAction(
            () =>
              fetch(`/api/tools/video-upload/${job.id}/approve`, {
                method: "POST",
              }),
            t("approveFailed"),
          )
        }
        onReject={() =>
          void runAction(
            () =>
              fetch(`/api/tools/video-upload/${job.id}/reject`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({}),
              }),
            t("rejectFailed"),
          )
        }
        onDiscard={() =>
          void runAction(
            () =>
              fetch(`/api/tools/video-upload/${job.id}/discard`, {
                method: "PATCH",
              }),
            t("rejectFailed"),
          )
        }
        onReprocess={() =>
          void runAction(
            () =>
              fetch(`/api/tools/video-upload/${job.id}/reprocess`, {
                method: "POST",
              }),
            tAdminJobs("actionFailed"),
          )
        }
        onReview={goReview}
        onConnect={goConnect}
      />
    </div>
  );
}
