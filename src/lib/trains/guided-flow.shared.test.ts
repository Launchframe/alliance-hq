import { describe, expect, it } from "vitest";

import {
  currentGuidedStep,
  guidedFlowPrerequisitesBlocking,
  guidedFlowRosterBlocking,
  type GuidedFlowInput,
} from "@/lib/trains/guided-flow.shared";

const base: GuidedFlowInput = {
  hasConductor: true,
  hasVip: true,
  locked: true,
};

describe("currentGuidedStep", () => {
  it("returns conductor when no conductor assigned", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasConductor: false,
        hasVip: false,
        locked: false,
      }),
    ).toBe("conductor");
  });

  it("returns vip when conductor assigned, VIP needed, and VIP missing (before lock)", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasVip: false,
        locked: false,
      }),
    ).toBe("vip");
  });

  it("returns lock when conductor and VIP are pending but unlocked", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasVip: true,
        locked: false,
      }),
    ).toBe("lock");
  });

  it("does not advance to lock when a pending numbered conductor occupies the step", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasConductor: true,
        hasVip: true,
        locked: false,
        readyToLock: false,
      }),
    ).toBe("vip");
  });

  it("still asks for a VIP record when the day has no selection rule", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasVip: false,
        locked: false,
      }),
    ).toBe("vip");
    expect(
      currentGuidedStep({
        ...base,
        hasVip: false,
        locked: true,
      }),
    ).toBe("vip");
  });

  it("returns done when locked and VIP complete", () => {
    expect(currentGuidedStep(base)).toBe("done");
  });

  it("blocks on roster before prerequisites when both are missing", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasConductor: false,
        locked: false,
        rosterDataRequired: true,
        rosterDataReady: false,
        vsDataRequired: true,
        vsDataReady: false,
      }),
    ).toBe("roster");
  });

  it("blocks on prerequisites when roster is ready but VS data missing", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasConductor: false,
        locked: false,
        rosterDataRequired: true,
        rosterDataReady: true,
        vsDataRequired: true,
        vsDataReady: false,
      }),
    ).toBe("prerequisites");
  });

  it("blocks on prerequisites when VS data required but missing", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasConductor: false,
        locked: false,
        vsDataRequired: true,
        vsDataReady: false,
      }),
    ).toBe("prerequisites");
  });

  it("proceeds to conductor when VS data is not required (Economy Week)", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasConductor: false,
        locked: false,
        vsDataRequired: false,
        vsDataReady: true,
      }),
    ).toBe("conductor");
  });

  it("proceeds to conductor when manual pick is available without scores", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasConductor: false,
        locked: false,
        vsDataRequired: true,
        vsDataReady: false,
        conductorManualPickAvailable: true,
      }),
    ).toBe("conductor");
  });

  it("blocks prerequisites when VS data missing even without persisted week schedule", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasConductor: false,
        locked: false,
        vsDataRequired: true,
        vsDataReady: false,
      }),
    ).toBe("prerequisites");
  });

  it("blocks on prerequisites when an event rule's evidence is not ready", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasConductor: false,
        locked: false,
        eventEvidenceRequired: true,
        eventEvidenceReady: false,
      }),
    ).toBe("prerequisites");
    // VIP evidence never blocks the conductor step ordering.
    expect(
      currentGuidedStep({
        ...base,
        hasConductor: false,
        locked: false,
        eventEvidenceRequired: true,
        eventEvidenceReady: true,
      }),
    ).toBe("conductor");
  });

  it("returns vip with missing VIP once scores are ready or the day is locked", () => {
    expect(
      currentGuidedStep({
        ...base,
        hasVip: false,
        locked: false,
        vsDataRequired: true,
        vsDataReady: true,
      }),
    ).toBe("vip");
    expect(
      currentGuidedStep({
        ...base,
        hasVip: false,
        locked: true,
        vsDataRequired: true,
        vsDataReady: false,
      }),
    ).toBe("vip");
  });
});

describe("guidedFlowRosterBlocking", () => {
  it("is true when roster required, not ready, not locked", () => {
    expect(
      guidedFlowRosterBlocking({
        ...base,
        locked: false,
        rosterDataRequired: true,
        rosterDataReady: false,
      }),
    ).toBe(true);
  });

  it("is false when roster is ready", () => {
    expect(
      guidedFlowRosterBlocking({
        ...base,
        locked: false,
        rosterDataRequired: true,
        rosterDataReady: true,
      }),
    ).toBe(false);
  });
});

describe("guidedFlowPrerequisitesBlocking", () => {
  it("is true when VS data required, not ready, not locked", () => {
    expect(
      guidedFlowPrerequisitesBlocking({
        ...base,
        locked: false,
        vsDataRequired: true,
        vsDataReady: false,
      }),
    ).toBe(true);
  });

  it("is false when data is ready", () => {
    expect(
      guidedFlowPrerequisitesBlocking({
        ...base,
        locked: false,
        vsDataRequired: true,
        vsDataReady: true,
      }),
    ).toBe(false);
  });

  it("is false when data is not required", () => {
    expect(
      guidedFlowPrerequisitesBlocking({
        ...base,
        locked: false,
        vsDataRequired: false,
        vsDataReady: false,
      }),
    ).toBe(false);
  });

  it("is false when locked even if scores are missing", () => {
    expect(
      guidedFlowPrerequisitesBlocking({
        ...base,
        locked: true,
        vsDataRequired: true,
        vsDataReady: false,
      }),
    ).toBe(false);
  });

  it("is false when manual conductor pick is available", () => {
    expect(
      guidedFlowPrerequisitesBlocking({
        ...base,
        locked: false,
        vsDataRequired: true,
        vsDataReady: false,
        conductorManualPickAvailable: true,
      }),
    ).toBe(false);
  });

  it("is true when an event rule's evidence is not ready", () => {
    expect(
      guidedFlowPrerequisitesBlocking({
        ...base,
        locked: false,
        eventEvidenceRequired: true,
        eventEvidenceReady: false,
      }),
    ).toBe(true);
  });

  it("is false while event readiness is unknown (loading stays non-blocking)", () => {
    expect(
      guidedFlowPrerequisitesBlocking({
        ...base,
        locked: false,
        eventEvidenceRequired: true,
        eventEvidenceReady: undefined,
      }),
    ).toBe(false);
  });

  it("is false when event evidence is ready", () => {
    expect(
      guidedFlowPrerequisitesBlocking({
        ...base,
        locked: false,
        eventEvidenceRequired: true,
        eventEvidenceReady: true,
      }),
    ).toBe(false);
  });
});
