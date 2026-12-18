export const STORM_TOP_CATEGORIES = [
  "total",
  "capture",
  "gathering",
  "kills",
] as const;

export type StormTopCategory = (typeof STORM_TOP_CATEGORIES)[number];

export function isStormTopCategory(value: unknown): value is StormTopCategory {
  return (
    value === "total" ||
    value === "capture" ||
    value === "gathering" ||
    value === "kills"
  );
}
