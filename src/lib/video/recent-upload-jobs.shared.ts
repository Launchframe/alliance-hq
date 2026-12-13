import { isActiveVideoJobStatus } from "@/lib/events/video-jobs-types";

type RecentUploadJobFields = {
  status: string;
  approvedAt?: string | null;
};

type RejectedAtInput = RecentUploadJobFields & {
  updatedAt: string;
};

/**
 * Recent uploads hide self-discards after OCR (discarded with approval) but keep
 * processor rejects (discarded before approval) so uploaders see "Rejected at".
 */
export function shouldShowRecentUploadJob(job: RecentUploadJobFields): boolean {
  return job.status !== "discarded" || job.approvedAt == null;
}

/** How many ready-to-review jobs the upload page shows before linking to the rest. */
export const RECENT_UPLOAD_REVIEW_PREVIEW_LIMIT = 3;

const RECENT_SUMMARY_OWN_HEADINGS = new Set([
  "pending_approval",
  "pending_upload",
  "review",
  "complete",
  "discarded",
]);

const OTHER_STATUS_ORDER = [
  "queued",
  "extracting",
  "parsing",
  "submitting",
  "failed",
  "submitted",
] as const;

export type RecentUploadStatusAggregate = {
  status: string;
  count: number;
  /** Latest `updatedAt` for this status, ISO when known. */
  lastUpdatedAt: string | null;
  /** Rows in this status with no approval. Processor rejects are discarded this way. */
  unapprovedCount: number;
};

export type RecentUploadSummary = {
  reviewCount: number;
  completedCount: number;
  lastCompletedAt: string | null;
  rejectedCount: number;
  other: Array<{ status: string; count: number }>;
};

export function emptyRecentUploadSummary(): RecentUploadSummary {
  return {
    reviewCount: 0,
    completedCount: 0,
    lastCompletedAt: null,
    rejectedCount: 0,
    other: [],
  };
}

/** Turn per-status totals into the upload page's compact history. */
export function recentUploadSummaryFromAggregates(
  rows: readonly RecentUploadStatusAggregate[],
): RecentUploadSummary {
  const summary = emptyRecentUploadSummary();
  const other: Array<{ status: string; count: number }> = [];
  for (const row of rows) {
    if (row.count <= 0) continue;
    if (row.status === "review") {
      summary.reviewCount = row.count;
      continue;
    }
    if (row.status === "complete") {
      summary.completedCount = row.count;
      summary.lastCompletedAt = row.lastUpdatedAt;
      continue;
    }
    if (row.status === "discarded") {
      summary.rejectedCount = row.unapprovedCount;
      continue;
    }
    if (RECENT_SUMMARY_OWN_HEADINGS.has(row.status)) continue;
    other.push({ status: row.status, count: row.count });
  }
  const order = new Map<string, number>(
    OTHER_STATUS_ORDER.map((status, index) => [status, index]),
  );
  other.sort((left, right) => {
    const leftOrder = order.get(left.status) ?? OTHER_STATUS_ORDER.length;
    const rightOrder = order.get(right.status) ?? OTHER_STATUS_ORDER.length;
    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
    return left.status.localeCompare(right.status);
  });
  summary.other = other;
  return summary;
}

/** Split recent uploads so awaiting-approval jobs can sit in their own group. */
export function partitionRecentUploadJobs<T extends { status: string }>(
  jobs: T[],
): { awaitingApproval: T[]; other: T[] } {
  const awaitingApproval: T[] = [];
  const other: T[] = [];
  for (const job of jobs) {
    if (job.status === "pending_approval") {
      awaitingApproval.push(job);
    } else {
      other.push(job);
    }
  }
  return { awaitingApproval, other };
}

/** Processor rejects lack approvedAt; use updatedAt until a dedicated column exists. */
export function deriveRejectedAt(job: RejectedAtInput): string | null {
  return job.status === "discarded" && job.approvedAt == null
    ? job.updatedAt
    : null;
}

/**
 * SSE events omit approvedAt; infer it when a pending job transitions into
 * processing after processor approval (updatedAt is set at approve time).
 */
export function deriveApprovedAtFromLiveUpdate(input: {
  previousStatus: string;
  nextStatus: string;
  existingApprovedAt?: string | null;
  liveUpdatedAt: string;
}): string | null | undefined {
  if (input.existingApprovedAt) {
    return input.existingApprovedAt;
  }
  if (input.previousStatus !== "pending_approval") {
    return undefined;
  }
  if (
    input.nextStatus === "queued" ||
    isActiveVideoJobStatus(input.nextStatus) ||
    input.nextStatus === "review" ||
    input.nextStatus === "complete"
  ) {
    return input.liveUpdatedAt;
  }
  return undefined;
}
