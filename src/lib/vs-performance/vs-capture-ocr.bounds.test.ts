import { describe, expect, it } from "vitest";

import { VsPerformanceError } from "./weekly-plan.shared";
import {
  VS_CAPTURE_MAX_FIELD_OUTPUT_PIXELS,
  assertVsCaptureImageShape,
  boundedVsCaptureFieldResizeWidth,
  vsCaptureImageAspectRatio,
} from "./vs-capture-ocr.server";

describe("vs capture OCR bounds", () => {
  it("rejects extreme aspect ratios before OCR resize", () => {
    expect(vsCaptureImageAspectRatio(100, 500)).toBe(5);
    expect(() => assertVsCaptureImageShape(100, 500)).toThrow(VsPerformanceError);
    expect(() => assertVsCaptureImageShape(800, 2000)).not.toThrow();
  });

  it("caps field resize width so padded output stays within the pixel budget", () => {
    const width = boundedVsCaptureFieldResizeWidth({
      fieldWidth: 900,
      fieldHeight: 4_000,
      scale: 4,
      padding: 24,
    });
    const height = Math.round(width * (4_000 / 900));
    const pixels = (width + 48) * (height + 48);
    expect(pixels).toBeLessThanOrEqual(VS_CAPTURE_MAX_FIELD_OUTPUT_PIXELS);
    expect(width).toBeLessThan(900 * 4);
  });

  it("throws when a field crop cannot be bounded", () => {
    expect(() =>
      boundedVsCaptureFieldResizeWidth({
        fieldWidth: 4_000,
        fieldHeight: 40_000,
        scale: 8,
        padding: 24,
        maxOutputPixels: 1_000,
      }),
    ).toThrow(VsPerformanceError);
  });
});