import { describe, expect, it } from "vitest";

import {
  effectiveConductorMemberId,
  effectiveConductorName,
  isConductorGifted,
} from "./conductor-record.shared";
import { ConductorGiftError, isConductorGiftError } from "./conductor-gift.server";

describe("conductor-record gift helpers", () => {
  it("returns original conductor when not gifted", () => {
    const rec = {
      conductorMemberId: "m-stitch",
      conductorMemberName: "Stitch",
      giftedToMemberId: null,
      giftedToMemberName: null,
    };
    expect(effectiveConductorMemberId(rec)).toBe("m-stitch");
    expect(effectiveConductorName(rec)).toBe("Stitch");
    expect(isConductorGifted(rec)).toBe(false);
  });

  it("returns recipient when gifted", () => {
    const rec = {
      conductorMemberId: "m-stitch",
      conductorMemberName: "Stitch",
      giftedToMemberId: "m-mira",
      giftedToMemberName: "Mira",
    };
    expect(effectiveConductorMemberId(rec)).toBe("m-mira");
    expect(effectiveConductorName(rec)).toBe("Mira");
    expect(isConductorGifted(rec)).toBe(true);
  });

  it("handles null/undefined records", () => {
    expect(effectiveConductorMemberId(null)).toBeNull();
    expect(effectiveConductorName(undefined)).toBeNull();
    expect(isConductorGifted(null)).toBe(false);
  });

  it("identifies ConductorGiftError instances", () => {
    const err = new ConductorGiftError("already_gifted", "Already gifted");
    expect(isConductorGiftError(err)).toBe(true);
    expect(err.code).toBe("already_gifted");
    expect(isConductorGiftError(new Error("other"))).toBe(false);
  });
});
