import { describe, expect, it } from "vitest";

import {
  detectStormCategoryFromLines,
  readStormCategoryFromRawExtract,
} from "@/lib/video/desert-storm-category.shared";

describe("detectStormCategoryFromLines", () => {
  it("reads capture, gathering, kills, and total headers", () => {
    expect(detectStormCategoryFromLines(["Capture Points", "Alpha 1200"])).toBe(
      "capture",
    );
    expect(detectStormCategoryFromLines(["Gathering points"])).toBe("gathering");
    expect(detectStormCategoryFromLines(["Enemy Kills"])).toBe("kills");
    expect(detectStormCategoryFromLines(["Highest Total Score"])).toBe("total");
  });

  it("prefers a specific category over a generic total line", () => {
    expect(
      detectStormCategoryFromLines(["Highest Total", "Capture Points"]),
    ).toBe("capture");
  });

  it("returns null when the header is not a known board", () => {
    expect(detectStormCategoryFromLines(["Battle Status", "#123 Alliance"])).toBe(
      null,
    );
    expect(readStormCategoryFromRawExtract({ stormCategory: "kills" })).toBe(
      "kills",
    );
    expect(readStormCategoryFromRawExtract({ stormCategory: "nope" })).toBeNull();
  });
});
