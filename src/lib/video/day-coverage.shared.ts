/**
 * Whether a score day already has a video in review or scores already saved.
 * Client-safe. Links go to the job or its results, never to the raw video.
 */

export const DAY_COVERAGE_PENDING_STATUSES = [
  "pending_approval",
  "queued",
  "extracting",
  "parsing",
  "review",
  "submitting",
] as const;

export const DAY_COVERAGE_SUBMITTED_STATUSES = ["complete", "submitted"] as const;

export type DayCoverageLink = {
  jobId: string | null;
  href: string;
  /** False when the source file is gone. `href` still opens the job or results. */
  videoAvailable: boolean;
  /** Present when `jobId` is set (video job row status). */
  status?: string | null;
};

export type DayCoverage = {
  pending: DayCoverageLink | null;
  submitted: DayCoverageLink | null;
};

export type DayCoverageJob = {
  id: string;
  status: string;
  updatedAt: string | Date;
};

export function dayCoverageJobHref(status: string, jobId: string): string {
  if (
    status === "review" ||
    status === "complete" ||
    status === "submitted" ||
    status === "submitting"
  ) {
    return `/tools/video-upload/${jobId}/review`;
  }
  return `/tools/video-jobs/${jobId}`;
}

export function dayCoverageHasNotice(coverage: DayCoverage | null | undefined): boolean {
  return Boolean(coverage?.pending || coverage?.submitted);
}

/** Newest matching job in each state. Discarded and failed jobs are ignored. */
export function pickDayCoverageJobs(jobs: readonly DayCoverageJob[]): {
  pending: DayCoverageJob | null;
  submitted: DayCoverageJob | null;
} {
  const sorted = [...jobs].sort(
    (left, right) =>
      new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime(),
  );
  return {
    pending:
      sorted.find((job) =>
        (DAY_COVERAGE_PENDING_STATUSES as readonly string[]).includes(job.status),
      ) ?? null,
    submitted:
      sorted.find((job) =>
        (DAY_COVERAGE_SUBMITTED_STATUSES as readonly string[]).includes(job.status),
      ) ?? null,
  };
}
