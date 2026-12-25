import { describe, expect, it } from "vitest";

import {
  HQ_STATUS_PILL_VARIANTS,
  hqStatusPillClassName,
} from "./hq-status-pill.shared";

describe("hqStatusPillClassName", () => {
  it("includes base pill chrome for every variant", () => {
    for (const variant of HQ_STATUS_PILL_VARIANTS) {
      const className = hqStatusPillClassName(variant);
      expect(className).toContain("rounded-full");
      expect(className).toContain("border");
      expect(className).toContain("text-xs");
    }
  });

  it("merges optional caller classes", () => {
    const className = hqStatusPillClassName("neutral", "  mt-2  ");
    expect(className).toContain("mt-2");
    expect(className).toContain("bg-hq-pill");
  });

  it("uses tabular numerics for flat delta variant", () => {
    const className = hqStatusPillClassName("deltaFlat");
    expect(className).toContain("tabular-nums");
  });
});