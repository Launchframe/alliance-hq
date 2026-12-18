"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import type { DayCoverage } from "@/lib/video/day-coverage.shared";

export function DayCoverageNotice({
  coverage,
}: {
  coverage: DayCoverage | null | undefined;
}) {
  const t = useTranslations("video");
  if (!coverage?.pending && !coverage?.submitted) return null;
  return (
    <div className="space-y-1 text-sm">
      {coverage.submitted ? (
        <p>
          <Link
            href={coverage.submitted.href}
            className="text-hq-warning underline underline-offset-2"
          >
            {t("scoresAlreadyExist")}
          </Link>
        </p>
      ) : null}
      {coverage.pending ? (
        <p>
          <Link
            href={coverage.pending.href}
            className="text-hq-warning underline underline-offset-2"
          >
            {t("pendingVideoForDay")}
          </Link>
        </p>
      ) : null}
    </div>
  );
}

export function useDayCoverage(search: string | null): Record<string, DayCoverage> {
  const [loaded, setLoaded] = useState<{
    search: string;
    days: Record<string, DayCoverage>;
  } | null>(null);
  useEffect(() => {
    if (!search) return;
    const controller = new AbortController();
    const requested = search;
    void fetch(`/api/tools/video-upload/day-coverage?${requested}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { days?: Record<string, DayCoverage> };
      })
      .then((body) => {
        if (!controller.signal.aborted) {
          setLoaded({ search: requested, days: body?.days ?? {} });
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setLoaded({ search: requested, days: {} });
        }
      });
    return () => controller.abort();
  }, [search]);
  if (!search || loaded?.search !== search) return {};
  return loaded.days;
}
