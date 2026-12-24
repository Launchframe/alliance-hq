import { describe, expect, it } from "vitest";

import {
  appendReturnToQuery,
  buildPendingVsVideoCta,
  buildVideoQueueFocusHref,
  buildVideoQueueReviewHref,
  parseVideoQueueFocusJobId,
  toTrainsPendingVsVideo,
} from "./pending-vs-video-cta.shared";

describe("toTrainsPendingVsVideo", () => {
  it("maps review jobs to ready_to_review", () => {
    expect(
      toTrainsPendingVsVideo({
        scoreDate: "2026-07-24",
        jobId: "job-1",
        status: "review",
      }),
    ).toEqual({
      scoreDate: "2026-07-24",
      jobId: "job-1",
      status: "review",
      stage: "ready_to_review",
      href: "/tools/video-upload/job-1/review",
    });
  });

  it("maps parsing jobs to processing href", () => {
    expect(
      toTrainsPendingVsVideo({
        scoreDate: "2026-07-24",
        jobId: "job-2",
        status: "parsing",
      }),
    ).toMatchObject({
      stage: "processing",
      href: "/tools/video-jobs/job-2",
    });
  });

  it("ignores complete jobs", () => {
    expect(
      toTrainsPendingVsVideo({
        scoreDate: "2026-07-24",
        jobId: "job-3",
        status: "complete",
      }),
    ).toBeNull();
  });
});

describe("buildPendingVsVideoCta", () => {
  const uploadHref =
    "/tools/video-upload?scoreTarget=vs-performance&returnTo=%2Ftrains";

  it("falls back to upload when no pending job", () => {
    expect(
      buildPendingVsVideoCta({
        pending: null,
        trainDate: "2026-07-25",
        returnMode: "scoresReady",
        uploadHref,
      }),
    ).toEqual({ kind: "upload", href: uploadHref });
  });

  it("uses autoSpin returnTo for finalize from Spin entry", () => {
    const pending = toTrainsPendingVsVideo({
      scoreDate: "2026-07-24",
      jobId: "job-1",
      status: "review",
    });
    const cta = buildPendingVsVideoCta({
      pending,
      trainDate: "2026-07-25",
      returnMode: "autoSpin",
      uploadHref,
    });
    expect(cta.kind).toBe("finalize");
    expect(cta.href).toContain("/tools/video-upload/job-1/review?");
    expect(cta.href).toContain(
      encodeURIComponent("/trains?date=2026-07-25&autoSpin=1"),
    );
  });

  it("uses scoresReady returnTo for banner finalize", () => {
    const pending = toTrainsPendingVsVideo({
      scoreDate: "2026-07-24",
      jobId: "job-1",
      status: "review",
    });
    const cta = buildPendingVsVideoCta({
      pending,
      trainDate: "2026-07-25",
      returnMode: "scoresReady",
      uploadHref,
    });
    expect(cta.kind).toBe("finalize");
    expect(cta.href).toContain(
      encodeURIComponent("/trains?date=2026-07-25&scoresReady=1"),
    );
  });

  it("links processing jobs to the video queue with that job in context", () => {
    const pending = toTrainsPendingVsVideo({
      scoreDate: "2026-07-24",
      jobId: "job-2",
      status: "queued",
    });
    const cta = buildPendingVsVideoCta({
      pending,
      trainDate: "2026-07-25",
      returnMode: "autoSpin",
      uploadHref,
    });
    expect(cta.kind).toBe("processing");
    expect(cta.href.startsWith("/tools/video-upload/queue?")).toBe(true);
    expect(cta.href).toContain("job=job-2");
    expect(cta.href).toContain("returnTo=");
    expect(cta.href).not.toContain("/tools/video-jobs/");
  });

  it("links pending_approval jobs to the video queue so the officer can approve", () => {
    const pending = toTrainsPendingVsVideo({
      scoreDate: "2026-07-24",
      jobId: "clever-sparrow-046a9d54",
      status: "pending_approval",
    });
    const cta = buildPendingVsVideoCta({
      pending,
      trainDate: "2026-12-23",
      returnMode: "scoresReady",
      uploadHref,
    });
    expect(cta.kind).toBe("processing");
    expect(cta.href).toContain("job=clever-sparrow-046a9d54");
    expect(cta.href).toContain(
      encodeURIComponent("/trains?date=2026-12-23&scoresReady=1"),
    );
  });
});

describe("appendReturnToQuery / buildVideoQueueReviewHref", () => {
  it("appends returnTo safely", () => {
    expect(
      appendReturnToQuery("/tools/video-upload/j1/review", "/trains?date=2026-07-25&autoSpin=1"),
    ).toBe(
      "/tools/video-upload/j1/review?returnTo=%2Ftrains%3Fdate%3D2026-07-25%26autoSpin%3D1",
    );
  });

  it("preserves inbound autoSpin returnTo on queue review", () => {
    expect(
      buildVideoQueueReviewHref({
        jobId: "j1",
        scoreTarget: "vs-performance",
        recordedDate: "2026-07-24",
        inboundReturnTo: "/trains?date=2026-07-25&autoSpin=1",
      }),
    ).toContain("autoSpin%3D1");
  });

  it("invents scoresReady when inbound returnTo is absent", () => {
    const href = buildVideoQueueReviewHref({
      jobId: "j1",
      scoreTarget: "vs-performance",
      recordedDate: "2026-07-24",
    });
    expect(href).toContain(
      encodeURIComponent("/trains?date=2026-07-25&scoresReady=1"),
    );
  });

  it("does not invent returnTo for non-VS targets", () => {
    expect(
      buildVideoQueueReviewHref({
        jobId: "j1",
        scoreTarget: "desert-storm",
        recordedDate: "2026-07-24",
      }),
    ).toBe("/tools/video-upload/j1/review");
  });
});

describe("parseVideoQueueFocusJobId / buildVideoQueueFocusHref", () => {
  it("accepts slug job ids and rejects junk", () => {
    expect(parseVideoQueueFocusJobId("clever-sparrow-046a9d54")).toBe(
      "clever-sparrow-046a9d54",
    );
    expect(parseVideoQueueFocusJobId("../etc")).toBeNull();
    expect(parseVideoQueueFocusJobId("")).toBeNull();
  });

  it("builds a queue href with job and returnTo", () => {
    expect(
      buildVideoQueueFocusHref({
        jobId: "job-2",
        returnTo: "/trains?date=2026-07-25&scoresReady=1",
      }),
    ).toBe(
      "/tools/video-upload/queue?job=job-2&returnTo=%2Ftrains%3Fdate%3D2026-07-25%26scoresReady%3D1",
    );
  });
});
