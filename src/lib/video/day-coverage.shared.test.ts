import { describe, expect, it } from "vitest";

import {
  dayCoverageJobHref,
  pickDayCoverageJobs,
} from "./day-coverage.shared";

describe("day coverage", () => {
  it("links a finished job to review and an unprocessed job to the job page", () => {
    expect(dayCoverageJobHref("complete", "job-1")).toBe(
      "/tools/video-upload/job-1/review",
    );
    expect(dayCoverageJobHref("review", "job-2")).toBe(
      "/tools/video-upload/job-2/review",
    );
    expect(dayCoverageJobHref("pending_approval", "job-3")).toBe(
      "/tools/video-jobs/job-3",
    );
  });

  it("keeps the newest pending job and the newest submitted job", () => {
    const picked = pickDayCoverageJobs([
      { id: "old-review", status: "review", updatedAt: "2026-12-01T00:00:00Z" },
      { id: "new-review", status: "pending_approval", updatedAt: "2026-12-10T00:00:00Z" },
      { id: "done", status: "complete", updatedAt: "2026-12-08T00:00:00Z" },
      { id: "failed", status: "failed", updatedAt: "2026-12-12T00:00:00Z" },
      { id: "dropped", status: "discarded", updatedAt: "2026-12-12T00:00:00Z" },
    ]);
    expect(picked.pending?.id).toBe("new-review");
    expect(picked.submitted?.id).toBe("done");
  });

  it("does not treat a failed job as pending or submitted", () => {
    expect(
      pickDayCoverageJobs([
        { id: "failed", status: "failed", updatedAt: "2026-12-12T00:00:00Z" },
      ]),
    ).toEqual({ pending: null, submitted: null });
  });
});
