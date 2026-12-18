import {
  isStormTopCategory,
  type StormTopCategory,
} from "@/lib/trains/storm-categories.shared";

/**
 * Header text on a Desert/Canyon individual-points screenshot.
 * Order matters: capture / gathering / kills are more specific than a
 * generic "points" or "total" line that can appear on every board.
 */
export function detectStormCategoryFromLines(
  lines: readonly string[],
): StormTopCategory | null {
  const text = lines.join("\n").toLowerCase();
  if (/captur\w*\s*points?/.test(text)) return "capture";
  if (/gather\w*\s*points?/.test(text)) return "gathering";
  if (/enemy\s*kills?/.test(text)) return "kills";
  if (
    /highest\s*total|individual\s*points|top\s*scorer|mvp/.test(text)
  ) {
    return "total";
  }
  return null;
}

export function readStormCategoryFromRawExtract(
  rawExtractJson: unknown,
): StormTopCategory | null {
  if (!rawExtractJson || typeof rawExtractJson !== "object") return null;
  const candidate = (rawExtractJson as { stormCategory?: unknown })
    .stormCategory;
  return isStormTopCategory(candidate) ? candidate : null;
}
