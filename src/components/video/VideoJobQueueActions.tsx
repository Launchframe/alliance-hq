"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import type { AllianceQueueJob } from "@/lib/video/video-queue.shared";
import { videoJobLifecycleStage } from "@/lib/video/video-lifecycle.shared";

const QUEUE_ACTION_LINK_CLASS =
  "rounded-md border border-hq-border px-2.5 py-1 text-xs text-hq-fg-muted hover:border-hq-accent hover:text-hq-accent";

function JobInspectLink({
  jobId,
  label,
}: {
  jobId: string;
  label: string;
}) {
  return (
    <Link
      href={`/tools/video-jobs/${jobId}`}
      className={QUEUE_ACTION_LINK_CLASS}
    >
      {label}
    </Link>
  );
}

export function VideoJobQueueActions({
  job,
  acting,
  canProcess,
  canApproveDirectly,
  onApprove,
  onReject,
  onDiscard,
  onReprocess,
  onReview,
  onConnect,
  showInspect = true,
}: {
  job: Pick<AllianceQueueJob, "id" | "status" | "scoreTarget" | "recordedDate">;
  acting: boolean;
  canProcess: boolean;
  canApproveDirectly: boolean;
  onApprove: () => void;
  onReject: () => void;
  onDiscard: () => void;
  onReprocess: () => void;
  onReview: () => void;
  onConnect: () => void;
  /** Queue rows link to inspect; inspect page itself omits that link. */
  showInspect?: boolean;
}) {
  const t = useTranslations("videoQueue");
  const tUpload = useTranslations("video");
  const tReview = useTranslations("videoReview");
  const tAdminJobs = useTranslations("admin.videoJobsPage");

  const stage = videoJobLifecycleStage(job.status);
  const needsDay =
    job.scoreTarget === "vs-performance" &&
    job.status === "pending_approval" &&
    !job.recordedDate;
  const chooseDay = needsDay ? (
    <Link
      href={`/tools/video-upload?scoreTarget=vs-performance&batchJobs=${job.id}`}
      className={QUEUE_ACTION_LINK_CLASS}
    >
      {tUpload("batch.chooseDay")}
    </Link>
  ) : null;
  const inspect =
    showInspect && canProcess ? (
      <JobInspectLink jobId={job.id} label={tAdminJobs("inspect")} />
    ) : null;

  if (stage === "needs_upload") {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm font-normal">
        <Link href="/tools/video-upload" className={QUEUE_ACTION_LINK_CLASS}>
          {tUpload("viewAllUploads")}
        </Link>
        {inspect}
      </div>
    );
  }

  if (stage === "needs_approval" && canProcess) {
    return (
      <div
        className="flex flex-wrap items-center gap-2 text-sm font-normal"
        data-testid={`video-job-actions-${job.id}`}
      >
        {chooseDay}
        {needsDay ? null : canApproveDirectly ? (
          <button
            type="button"
            disabled={acting}
            onClick={onApprove}
            className="rounded-md border border-hq-green px-2.5 py-1 text-xs font-medium text-hq-green hover:bg-[#3fb95020] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("approve")}
          </button>
        ) : (
          <button
            type="button"
            onClick={onConnect}
            className="rounded-md border border-[#d29922] px-2.5 py-1 text-xs font-medium text-[#d29922] hover:bg-[#d2992220]"
          >
            {t("connectCta")}
          </button>
        )}
        <button
          type="button"
          disabled={acting}
          onClick={onReject}
          className="rounded-md border border-hq-border px-2.5 py-1 text-xs text-hq-fg-muted hover:border-hq-danger hover:text-hq-danger disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t("reject")}
        </button>
        {inspect}
      </div>
    );
  }

  if (stage === "processing" || stage === "submitting") {
    return (
      <div
        className="flex flex-wrap items-center gap-2 text-sm font-normal"
        data-testid={`video-job-actions-${job.id}`}
      >
        <button
          type="button"
          onClick={onReview}
          className={QUEUE_ACTION_LINK_CLASS}
        >
          {tUpload("reviewLink")}
        </button>
        {inspect}
      </div>
    );
  }

  if (stage === "ready_to_review") {
    return (
      <div
        className="flex flex-wrap items-center gap-2 text-sm font-normal"
        data-testid={`video-job-actions-${job.id}`}
      >
        <button
          type="button"
          onClick={onReview}
          data-testid={`video-queue-review-${job.id}`}
          className="rounded-md border border-hq-green px-2.5 py-1 text-xs font-medium text-hq-green hover:bg-[#3fb95020]"
        >
          {tUpload("reviewLink")}
        </button>
        <button
          type="button"
          disabled={acting}
          onClick={onDiscard}
          className="rounded-md border border-hq-border px-2.5 py-1 text-xs text-hq-fg-muted hover:border-hq-danger hover:text-hq-danger disabled:cursor-not-allowed disabled:opacity-50"
        >
          {tReview("discardResults")}
        </button>
        {inspect}
      </div>
    );
  }

  if (stage === "needs_attention") {
    return (
      <div
        className="flex flex-wrap items-center gap-2 text-sm font-normal"
        data-testid={`video-job-actions-${job.id}`}
      >
        {canProcess ? (
          canApproveDirectly ? (
            <button
              type="button"
              disabled={acting}
              onClick={onReprocess}
              className="rounded-md border border-[#d29922] px-2.5 py-1 text-xs font-medium text-[#d29922] hover:bg-[#d2992220] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {tReview("reprocess")}
            </button>
          ) : (
            <button
              type="button"
              onClick={onConnect}
              className="rounded-md border border-[#d29922] px-2.5 py-1 text-xs font-medium text-[#d29922] hover:bg-[#d2992220]"
            >
              {t("connectCta")}
            </button>
          )
        ) : null}
        <button
          type="button"
          disabled={acting}
          onClick={onDiscard}
          className="rounded-md border border-hq-border px-2.5 py-1 text-xs text-hq-fg-muted hover:border-hq-danger hover:text-hq-danger disabled:cursor-not-allowed disabled:opacity-50"
        >
          {tReview("discardResults")}
        </button>
        {inspect}
      </div>
    );
  }

  if (chooseDay || inspect) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm font-normal">
        {chooseDay}
        {inspect}
      </div>
    );
  }

  return null;
}
