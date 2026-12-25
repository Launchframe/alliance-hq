import { SERVER_TIME_IANA } from "@/lib/timezone/constants";

/**
 * Parse Base44 / Ashed timestamp strings without treating timezone-less values
 * as server-local wall time (Node's default for `YYYY-MM-DD` / `YYYY-MM-DD HH:mm:ss`).
 */
export function parseAshedTimestamp(value: string | null | undefined): Date | null {
  if (!value?.trim()) return null;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const anchor = new Date(`${trimmed}T12:00:00.000Z`);
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: SERVER_TIME_IANA,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(anchor);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (`${y}-${m}-${d}` !== trimmed) return null;
    return new Date(`${trimmed}T02:00:00.000Z`);
  }
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(trimmed) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    const normalized = trimmed.replace(" ", "T");
    return new Date(`${normalized}Z`);
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}