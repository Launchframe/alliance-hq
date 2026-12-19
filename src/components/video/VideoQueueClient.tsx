"use client";

import { Info } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import { Link, useRouter } from "@/i18n/navigation";
import { requestOpenAshedConnection } from "@/lib/connect/open-ashed-connection.shared";
import {
  useAccountTimezoneLabel,
  useFormatRelativeAccountDateTime,
} from "@/components/timezone/TimezoneProvider";
import {
  RecordDetailCard,
  RecordDetailField,
  ResponsiveRecordViews,
} from "@/components/ui/ResponsiveRecordViews";
import type { AllianceQueueJob } from "@/lib/video/video-queue.shared";
import { videoJobLifecycleStage } from "@/lib/video/video-lifecycle.shared";
import {
  classifyVideoJobFailure,
  videoJobFailureReviewMessageKey,
} from "@/lib/video/video-job-failure-classification.shared";
import {
  videoQueueFileIdentity,
  videoQueueFrameProgress,
} from "@/lib/video/video-queue-display.shared";
import { JobScoreTargetControl } from "@/components/video/JobScoreTargetControl";
import { buildVideoQueueReviewHref } from "@/lib/trains/pending-vs-video-cta.shared";
import { parseVideoUploadReturnToParam } from "@/lib/video/score-target-nav";
import { useSearchParams } from "next/navigation";

type Props = {
  initialJobs: AllianceQueueJob[];
  canProcess: boolean;
  ashedConnected: boolean;
  /** Ashed-connected officer without a processor slot — ask owner/admin. */
  showProcessorRoleHint?: boolean;
  /** Whether env config requires Ashed when alliance override is off. */
  envRequiresAshed: boolean;
  initialHqOcrOnly: boolean;
  /** When true, in-house OCR is forced by this deploy (no Ashed). */
  initialHqOcrOnlyLocked: boolean;
  connectUrl: string;
};

export function VideoQueueClient({
  initialJobs,
  canProcess,
  ashedConnected,
  showProcessorRoleHint = false,
  envRequiresAshed,
  initialHqOcrOnly,
  initialHqOcrOnlyLocked,
  connectUrl,
}: Props) {
  const t = useTranslations("videoQueue");
  const tStatus = useTranslations("video.status");
  const tUpload = useTranslations("video");
  const tReview = useTranslations("videoReview");
  const tAdminJobs = useTranslations("admin.videoJobsPage");
  const formatRelative = useFormatRelativeAccountDateTime();
  const timezoneLabel = useAccountTimezoneLabel();
  const uploadedColumnLabel = t("table.time", { zone: timezoneLabel });
  const router = useRouter();
  const searchParams = useSearchParams();
  const inboundReturnTo = parseVideoUploadReturnToParam(
    searchParams.get("returnTo"),
  );
  const [jobs, setJobs] = useState<AllianceQueueJob[]>(initialJobs);
  const [actingJobId, setActingJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hqOcrOnly, setHqOcrOnly] = useState(initialHqOcrOnly);
  const [hqOcrOnlyLocked, setHqOcrOnlyLocked] = useState(initialHqOcrOnlyLocked);
  const [ocrSettingsBusy, setOcrSettingsBusy] = useState(false);
  const [ocrSettingsError, setOcrSettingsError] = useState<string | null>(null);

  const ashedRequired = !hqOcrOnly && envRequiresAshed;

  const refresh = useCallback(async () => {
    const res = await fetch("/api/tools/video-upload/queue");
    if (!res.ok) return;
    const data = (await res.json()) as {
      jobs: AllianceQueueJob[];
      hqOcrOnly?: boolean;
      hqOcrOnlyLocked?: boolean;
    };
    setJobs(data.jobs);
    if (typeof data.hqOcrOnly === "boolean") {
      setHqOcrOnly(data.hqOcrOnly);
    }
    if (typeof data.hqOcrOnlyLocked === "boolean") {
      setHqOcrOnlyLocked(data.hqOcrOnlyLocked);
    }
  }, []);

  useEffect(() => {
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  const goConnect = useCallback(() => {
    if (requestOpenAshedConnection()) {
      return;
    }
    router.push(connectUrl);
  }, [router, connectUrl]);

  const goReview = useCallback(
    (jobId: string) => {
      const job = jobs.find((row) => row.id === jobId);
      router.push(
        buildVideoQueueReviewHref({
          jobId,
          scoreTarget: job?.scoreTarget,
          recordedDate: job?.recordedDate,
          inboundReturnTo,
        }),
      );
    },
    [router, jobs, inboundReturnTo],
  );

  async function toggleHqOcrOnly(next: boolean) {
    if (hqOcrOnlyLocked) return;
    setOcrSettingsBusy(true);
    setOcrSettingsError(null);
    try {
      const res = await fetch("/api/tools/video-upload/queue/ocr-settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hqOcrOnly: next }),
      });
      const data = (await res.json()) as {
        hqOcrOnly?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? t("ocrSettingsSaveFailed"));
      }
      setHqOcrOnly(Boolean(data.hqOcrOnly));
      await refresh();
    } catch (err) {
      setOcrSettingsError(
        err instanceof Error ? err.message : t("ocrSettingsSaveFailed"),
      );
    } finally {
      setOcrSettingsBusy(false);
    }
  }

  async function approve(jobId: string) {
    setActingJobId(jobId);
    setError(null);
    try {
      const res = await fetch(`/api/tools/video-upload/${jobId}/approve`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string; code?: string };
        if (data.code === "ashed_not_connected") {
          goConnect();
          return;
        }
        throw new Error(data.error ?? t("approveFailed"));
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("approveFailed"));
    } finally {
      setActingJobId(null);
    }
  }

  async function reject(jobId: string) {
    setActingJobId(jobId);
    setError(null);
    try {
      const res = await fetch(`/api/tools/video-upload/${jobId}/reject`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error ?? t("rejectFailed"));
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rejectFailed"));
    } finally {
      setActingJobId(null);
    }
  }

  async function discard(jobId: string) {
    setActingJobId(jobId);
    setError(null);
    try {
      const res = await fetch(`/api/tools/video-upload/${jobId}/discard`, {
        method: "PATCH",
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error ?? t("rejectFailed"));
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rejectFailed"));
    } finally {
      setActingJobId(null);
    }
  }

  async function reprocess(jobId: string) {
    setActingJobId(jobId);
    setError(null);
    try {
      const res = await fetch(`/api/tools/video-upload/${jobId}/reprocess`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = (await res.json()) as {
          error?: string;
          code?: string;
        };
        if (data.code === "ashed_not_connected") {
          goConnect();
          return;
        }
        throw new Error(data.error ?? tAdminJobs("actionFailed"));
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : tAdminJobs("actionFailed"));
    } finally {
      setActingJobId(null);
    }
  }

  const showConnectBanner = canProcess && !ashedConnected && jobs.some((job) => job.requiresAshedConnection ?? ashedRequired);

  function statusLabel(status: string): string {
    const knownStatuses = [
      "pending_upload",
      "queued",
      "extracting",
      "parsing",
      "review",
      "submitting",
      "complete",
      "failed",
      "pending",
      "pending_approval",
      "processing",
    ] as const;
    if ((knownStatuses as readonly string[]).includes(status)) {
      return tStatus(status as (typeof knownStatuses)[number]);
    }
    return status;
  }

  function statusDetailMessage(job: AllianceQueueJob): string | null {
    if (job.status !== "failed") return null;
    const classification = classifyVideoJobFailure(job.errorMessage);
    if (classification.audience === "needs_platform_attention") {
      return t("needsAttentionPlatformHint");
    }
    return tReview(videoJobFailureReviewMessageKey(classification));
  }

  const emptyMessage = t("empty");

  return (
    <div className="min-w-0 space-y-3">
      {showProcessorRoleHint ? (
        <div
          role="status"
          className="rounded-xl border border-[#d29922] bg-[#d2992210] p-3 text-sm text-hq-fg"
        >
          {t("processorRoleHint")}
        </div>
      ) : null}

      {canProcess ? (
        <section className="rounded-xl border border-hq-border bg-hq-surface p-4">
          <h2 className="text-sm font-semibold text-hq-fg">
            {t("ocrSettingsTitle")}
          </h2>
          <p className="mt-1 text-sm text-hq-fg-muted">{t("ocrSettingsDescription")}</p>
          <div className="mt-3 space-y-2">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1"
                checked={hqOcrOnlyLocked ? true : hqOcrOnly}
                disabled={ocrSettingsBusy || hqOcrOnlyLocked}
                onChange={(e) => void toggleHqOcrOnly(e.target.checked)}
              />
              <span className="min-w-0 text-sm text-hq-fg">
                {t("hqOcrOnlyLabel")}
              </span>
            </label>
            <p className="text-xs text-hq-fg-muted">
              {hqOcrOnlyLocked ? t("hqOcrOnlyDeployLockedHint") : t("hqOcrOnlyHint")}
            </p>
          </div>
          {ocrSettingsError ? (
            <p className="mt-2 text-sm text-red-400">{ocrSettingsError}</p>
          ) : null}
        </section>
      ) : null}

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

      <ResponsiveRecordViews
        isEmpty={jobs.length === 0}
        emptyMessage={emptyMessage}
        mobileCards={jobs.map((job) => (
          <RecordDetailCard key={job.id}>
            <RecordDetailField label={uploadedColumnLabel}>
              {formatRelative(job.createdAt)}
            </RecordDetailField>
            <RecordDetailField label={tAdminJobs("statusFilter")}>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge status={job.status} label={statusLabel(job.status)} />
                {videoQueueFrameProgress(job) ? (
                  <span className="text-xs font-normal text-hq-fg-muted">
                    {videoQueueFrameProgress(job)}
                  </span>
                ) : null}
                {statusDetailMessage(job) ? (
                  <StatusDetailHint
                    detail={statusDetailMessage(job)!}
                    ariaLabel={t("statusDetailAria")}
                  />
                ) : null}
              </div>
            </RecordDetailField>
            <RecordDetailField label={t("table.uploadedBy")}>
              {job.enqueuedBy ?? "—"}
            </RecordDetailField>
            <RecordDetailField label={t("table.target")}>
              <JobScoreTargetControl
                jobId={job.id}
                scoreTarget={job.scoreTarget}
                status={job.status}
                labels="queue"
                onChanged={(next) =>
                  setJobs((rows) =>
                    rows.map((row) =>
                      row.id === job.id ? { ...row, scoreTarget: next } : row,
                    ),
                  )
                }
              />
            </RecordDetailField>
            <RecordDetailField label={t("table.file")}>
              <span className="wrap-break-word">
                {videoQueueFileIdentity(job)}
              </span>
            </RecordDetailField>
            <RecordDetailField label={t("table.actions")}>
              <JobActions
                job={job}
                acting={actingJobId === job.id}
                canProcess={canProcess}
                canApproveDirectly={!(job.requiresAshedConnection ?? ashedRequired) || ashedConnected}
                onApprove={() => void approve(job.id)}
                onReject={() => void reject(job.id)}
                onDiscard={() => void discard(job.id)}
                onReprocess={() => void reprocess(job.id)}
                onReview={() => goReview(job.id)}
                onConnect={goConnect}
                t={t}
                tUpload={tUpload}
                tReview={tReview}
                tAdminJobs={tAdminJobs}
              />
            </RecordDetailField>
          </RecordDetailCard>
        ))}
        desktopTable={
          <div className="min-w-0 max-w-full overflow-x-auto rounded-xl border border-hq-border">
            <table className="w-max min-w-full text-left text-sm">
              <thead className="bg-hq-surface text-hq-fg-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">{uploadedColumnLabel}</th>
                  <th className="px-4 py-2 font-medium">
                    {tAdminJobs("statusFilter")}
                  </th>
                  <th className="px-4 py-2 font-medium">{t("table.uploadedBy")}</th>
                  <th className="px-4 py-2 font-medium">{t("table.target")}</th>
                  <th className="px-4 py-2 font-medium">{t("table.file")}</th>
                  <th className="px-4 py-2 font-medium">{t("table.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id} className="border-t border-hq-border">
                    <td className="px-4 py-2 whitespace-nowrap text-hq-fg-muted">
                      {formatRelative(job.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge
                          status={job.status}
                          label={statusLabel(job.status)}
                        />
                        {videoQueueFrameProgress(job) ? (
                          <span className="text-xs text-hq-fg-muted">
                            {videoQueueFrameProgress(job)}
                          </span>
                        ) : null}
                        {statusDetailMessage(job) ? (
                          <StatusDetailHint
                            detail={statusDetailMessage(job)!}
                            ariaLabel={t("statusDetailAria")}
                          />
                        ) : null}
                      </div>
                    </td>
                    <td
                      className="max-w-[10rem] truncate px-4 py-2"
                      title={job.enqueuedBy ?? undefined}
                    >
                      {job.enqueuedBy ?? "—"}
                    </td>
                    <td className="min-w-[14rem] px-4 py-2">
                      <JobScoreTargetControl
                        jobId={job.id}
                        scoreTarget={job.scoreTarget}
                        status={job.status}
                        labels="queue"
                        onChanged={(next) =>
                          setJobs((rows) =>
                            rows.map((row) =>
                              row.id === job.id
                                ? { ...row, scoreTarget: next }
                                : row,
                            ),
                          )
                        }
                      />
                    </td>
                    <td className="max-w-[11rem] px-4 py-2 text-xs font-normal leading-snug wrap-break-word">
                      {videoQueueFileIdentity(job)}
                    </td>
                    <td className="px-4 py-2">
                      <JobActions
                        job={job}
                        acting={actingJobId === job.id}
                        canProcess={canProcess}
                        canApproveDirectly={!(job.requiresAshedConnection ?? ashedRequired) || ashedConnected}
                        onApprove={() => void approve(job.id)}
                        onReject={() => void reject(job.id)}
                        onDiscard={() => void discard(job.id)}
                        onReprocess={() => void reprocess(job.id)}
                        onReview={() => goReview(job.id)}
                        onConnect={goConnect}
                        t={t}
                        tUpload={tUpload}
                        tReview={tReview}
                        tAdminJobs={tAdminJobs}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        }
      />
    </div>
  );
}

function StatusDetailHint({
  detail,
  ariaLabel,
}: {
  detail: string;
  ariaLabel: string;
}) {
  const panelId = useId();
  const descriptionId = useId();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number } | null>(
    null,
  );
  const mounted = typeof document !== "undefined";

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function onReposition() {
      const rect = rootRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = 256;
      const left = Math.min(
        Math.max(8, rect.left),
        Math.max(8, window.innerWidth - width - 8),
      );
      setPanelPos({ top: rect.bottom + 6, left });
    }
    onReposition();
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-hq-fg-muted hover:bg-hq-surface-muted hover:text-hq-fg"
        aria-expanded={open}
        aria-controls={panelId}
        aria-describedby={descriptionId}
        aria-label={ariaLabel}
        onClick={() => setOpen((value) => !value)}
      >
        <Info className="h-3.5 w-3.5" aria-hidden />
      </button>
      <span id={descriptionId} className="sr-only">
        {detail}
      </span>
      {mounted && open && panelPos
        ? createPortal(
            <div
              ref={panelRef}
              id={panelId}
              role="status"
              style={{ top: panelPos.top, left: panelPos.left }}
              className="fixed z-50 w-64 max-w-[min(16rem,calc(100vw-1rem))] rounded-lg border border-hq-border bg-hq-surface p-2 text-left text-xs font-normal normal-case leading-snug text-hq-fg shadow-lg"
            >
              {detail}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function StatusBadge({ status, label }: { status: string; label: string }) {
  const stage = videoJobLifecycleStage(status);
  const tone =
    stage === "needs_attention" || stage === "needs_upload"
      ? "border-hq-danger/40 bg-hq-danger/10 text-hq-danger"
      : stage === "ready_to_review"
        ? "border-hq-success/40 bg-hq-success/10 text-hq-success"
        : stage === "processing" || stage === "submitting"
          ? "border-hq-warning/40 bg-hq-warning/10 text-hq-warning"
          : "border-hq-pill-border bg-hq-pill text-hq-pill-fg";

  return (
    <span
      className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium capitalize ${tone}`}
    >
      {label}
    </span>
  );
}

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

function JobActions({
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
  t,
  tUpload,
  tReview,
  tAdminJobs,
}: {
  job: AllianceQueueJob;
  acting: boolean;
  canProcess: boolean;
  canApproveDirectly: boolean;
  onApprove: () => void;
  onReject: () => void;
  onDiscard: () => void;
  onReprocess: () => void;
  onReview: () => void;
  onConnect: () => void;
  t: ReturnType<typeof useTranslations>;
  tUpload: ReturnType<typeof useTranslations>;
  tReview: ReturnType<typeof useTranslations>;
  tAdminJobs: ReturnType<typeof useTranslations>;
}) {
  const stage = videoJobLifecycleStage(job.status);
  const needsDay = job.scoreTarget === "vs-performance" && job.status === "pending_approval" && !job.recordedDate;
  const chooseDay = needsDay ? (
    <Link
      href={`/tools/video-upload?scoreTarget=vs-performance&batchJobs=${job.id}`}
      className={QUEUE_ACTION_LINK_CLASS}
    >
      {tUpload("batch.chooseDay")}
    </Link>
  ) : null;
  const inspect = canProcess ? (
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
      <div className="flex flex-wrap items-center gap-2 text-sm font-normal">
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
      <div className="flex flex-wrap items-center gap-2 text-sm font-normal">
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
      <div className="flex flex-wrap items-center gap-2 text-sm font-normal">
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
      <div className="flex flex-wrap items-center gap-2 text-sm font-normal">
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
