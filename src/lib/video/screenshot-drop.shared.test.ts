import { describe, expect, it } from "vitest";

import { screenshotDropOffersDrag } from "./screenshot-drop.shared";

describe("screenshotDropOffersDrag", () => {
  it("keeps drag wording for a desktop browser", () => {
    expect(screenshotDropOffersDrag({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
      maxTouchPoints: 0,
      platform: "MacIntel",
    })).toBe(true);
  });

  it("drops drag wording for phones, tablets, and iPadOS", () => {
    expect(screenshotDropOffersDrag({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
    })).toBe(false);
    expect(screenshotDropOffersDrag({
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
    })).toBe(false);
    expect(screenshotDropOffersDrag({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15",
      maxTouchPoints: 5,
      platform: "MacIntel",
    })).toBe(false);
  });
});
