import { describe, expect, it } from "vitest";

import {
  planScoreTargetChange,
  videoJobScoreTargetEditable,
} from "@/lib/video/score-target-change.shared";

const base = {
  status: "pending_approval",
  passRole: "primary" as string | null,
  currentScoreTarget: "desert-storm",
  currentCategory: "desert-storm",
  nextScoreTarget: "canyon-storm",
  boardKey: null,
  team: "A",
  bankId: null,
  hqEventId: null,
  eventContext: null,
};

describe("videoJobScoreTargetEditable", () => {
  it("stays open through frame extraction and closes when parsing starts", () => {
    expect(videoJobScoreTargetEditable("pending_approval")).toBe(true);
    expect(videoJobScoreTargetEditable("queued")).toBe(true);
    expect(videoJobScoreTargetEditable("extracting")).toBe(true);
    expect(videoJobScoreTargetEditable("parsing")).toBe(false);
    expect(videoJobScoreTargetEditable("review")).toBe(false);
  });
});

describe("planScoreTargetChange", () => {
  it("keeps a storm side when the new leaderboard still asks for one", () => {
    const plan = planScoreTargetChange(base);
    expect(plan).toMatchObject({
      ok: true,
      scoreTarget: "canyon-storm",
      team: "A",
      recordedDate: null,
      clearVsEvidence: false,
    });
  });

  it("drops VS day binding when leaving VS", () => {
    const plan = planScoreTargetChange({
      ...base,
      currentScoreTarget: "vs-performance",
      currentCategory: "vs-performance",
      nextScoreTarget: "desert-storm",
    });
    expect(plan).toMatchObject({
      ok: true,
      clearVsEvidence: true,
      recordedDate: null,
      team: "A",
    });
  });

  it("defaults the seasonal board", () => {
    const plan = planScoreTargetChange({
      ...base,
      nextScoreTarget: "seasonal",
    });
    expect(plan).toMatchObject({ ok: true, boardKey: "kills" });
  });

  it("refuses a warzone target that has no event binding", () => {
    expect(
      planScoreTargetChange({
        ...base,
        nextScoreTarget: "warzone-evidence",
      }),
    ).toEqual({ ok: false, code: "event_required" });
  });

  it("refuses a job that is already parsing, a shadow pass, and an unchanged target", () => {
    expect(
      planScoreTargetChange({ ...base, status: "parsing" }).ok,
    ).toBe(false);
    expect(
      planScoreTargetChange({ ...base, passRole: "shadow" }),
    ).toEqual({ ok: false, code: "not_primary" });
    expect(
      planScoreTargetChange({ ...base, nextScoreTarget: "desert-storm" }),
    ).toEqual({ ok: false, code: "unchanged" });
  });
});
