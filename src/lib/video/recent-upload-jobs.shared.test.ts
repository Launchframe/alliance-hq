import { describe, expect, it } from "vitest";

import {
  deriveApprovedAtFromLiveUpdate,
  deriveRejectedAt,
  partitionRecentUploadJobs,
  recentUploadSummaryFromAggregates,
  shouldShowRecentUploadJob,
} from "./recent-upload-jobs.shared";

describe("shouldShowRecentUploadJob", () => {
  it("shows non-discarded jobs", () => {
    expect(
      shouldShowRecentUploadJob({ status: "pending_approval", approvedAt: null }),
    ).toBe(true);
    expect(
      shouldShowRecentUploadJob({
        status: "complete",
        approvedAt: "2026-07-13T10:00:00.000Z",
      }),
    ).toBe(true);
  });

  it("shows processor rejects (discarded without approval)", () => {
    expect(
      shouldShowRecentUploadJob({ status: "discarded", approvedAt: null }),
    ).toBe(true);
  });

  it("hides self-discards after OCR (discarded with approval)", () => {
    expect(
      shouldShowRecentUploadJob({
        status: "discarded",
        approvedAt: "2026-07-13T09:00:00.000Z",
      }),
    ).toBe(false);
  });
});

describe("partitionRecentUploadJobs", () => {
  it("keeps awaiting-approval jobs in their own group and preserves order", () => {
    expect(
      partitionRecentUploadJobs([
        { id: "a", status: "pending_approval" },
        { id: "b", status: "review" },
        { id: "c", status: "pending_approval" },
        { id: "d", status: "complete" },
      ]),
    ).toEqual({
      awaitingApproval: [
        { id: "a", status: "pending_approval" },
        { id: "c", status: "pending_approval" },
      ],
      other: [
        { id: "b", status: "review" },
        { id: "d", status: "complete" },
      ],
    });
  });
});

describe("recentUploadSummaryFromAggregates", () => {
  it("keeps review, completed, and unapproved rejects, and lists the rest by status", () => {
    expect(
      recentUploadSummaryFromAggregates([
        { status: "review", count: 8, lastUpdatedAt: "2026-12-02T00:00:00.000Z", unapprovedCount: 8 },
        { status: "complete", count: 40, lastUpdatedAt: "2026-12-10T00:00:00.000Z", unapprovedCount: 0 },
        { status: "discarded", count: 6, lastUpdatedAt: "2026-12-09T00:00:00.000Z", unapprovedCount: 4 },
        { status: "pending_approval", count: 2, lastUpdatedAt: null, unapprovedCount: 2 },
        { status: "failed", count: 1, lastUpdatedAt: null, unapprovedCount: 1 },
        { status: "queued", count: 3, lastUpdatedAt: null, unapprovedCount: 3 },
      ]),
    ).toEqual({
      reviewCount: 8,
      completedCount: 40,
      lastCompletedAt: "2026-12-10T00:00:00.000Z",
      rejectedCount: 4,
      other: [
        { status: "queued", count: 3 },
        { status: "failed", count: 1 },
      ],
    });
  });
});

describe("deriveRejectedAt", () => {
  it("returns updatedAt for processor rejects", () => {
    expect(
      deriveRejectedAt({
        status: "discarded",
        approvedAt: null,
        updatedAt: "2026-07-13T11:00:00.000Z",
      }),
    ).toBe("2026-07-13T11:00:00.000Z");
  });

  it("returns null for non-discarded and post-approval discards", () => {
    expect(
      deriveRejectedAt({
        status: "pending_approval",
        approvedAt: null,
        updatedAt: "2026-07-13T11:00:00.000Z",
      }),
    ).toBeNull();
    expect(
      deriveRejectedAt({
        status: "discarded",
        approvedAt: "2026-07-13T09:00:00.000Z",
        updatedAt: "2026-07-13T11:00:00.000Z",
      }),
    ).toBeNull();
  });
});

describe("deriveApprovedAtFromLiveUpdate", () => {
  it("preserves an existing approvedAt", () => {
    expect(
      deriveApprovedAtFromLiveUpdate({
        previousStatus: "pending_approval",
        nextStatus: "queued",
        existingApprovedAt: "2026-07-13T08:00:00.000Z",
        liveUpdatedAt: "2026-07-13T09:00:00.000Z",
      }),
    ).toBe("2026-07-13T08:00:00.000Z");
  });

  it("infers approvedAt when pending_approval moves into processing", () => {
    expect(
      deriveApprovedAtFromLiveUpdate({
        previousStatus: "pending_approval",
        nextStatus: "queued",
        existingApprovedAt: null,
        liveUpdatedAt: "2026-07-13T09:00:00.000Z",
      }),
    ).toBe("2026-07-13T09:00:00.000Z");
    expect(
      deriveApprovedAtFromLiveUpdate({
        previousStatus: "pending_approval",
        nextStatus: "parsing",
        existingApprovedAt: null,
        liveUpdatedAt: "2026-07-13T09:05:00.000Z",
      }),
    ).toBe("2026-07-13T09:05:00.000Z");
  });

  it("does not infer approvedAt for unrelated transitions", () => {
    expect(
      deriveApprovedAtFromLiveUpdate({
        previousStatus: "queued",
        nextStatus: "parsing",
        existingApprovedAt: null,
        liveUpdatedAt: "2026-07-13T09:00:00.000Z",
      }),
    ).toBeUndefined();
    expect(
      deriveApprovedAtFromLiveUpdate({
        previousStatus: "pending_approval",
        nextStatus: "discarded",
        existingApprovedAt: null,
        liveUpdatedAt: "2026-07-13T09:00:00.000Z",
      }),
    ).toBeUndefined();
  });
});
