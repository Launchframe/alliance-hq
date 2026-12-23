"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import {
  VsReportContributionChart,
  VsReportDistributionChart,
  VsReportScatterChart,
} from "@/components/vs-performance/VsReportCharts";
import { renderVsReportSharePngBlob } from "@/lib/client/vs-report-image.client";
import {
  buildVsReportView,
  type VsReportScope,
  type VsReportViewModel,
} from "@/lib/vs-performance/report-view.shared";
import type { VsMemberRow } from "@/lib/vs-performance/member-performance.shared";
import {
  formatVsScore,
  type VsMemberWeekResponse,
} from "@/lib/vs-performance/member-performance-view.shared";
import { vsDatesForWeek } from "@/lib/vs-performance/weekly-plan.shared";
import type { VsWeekPayload } from "@/lib/vs-performance/weekly-view.shared";
import type { VsReportPeriodDelta } from "@/lib/vs-performance/report.shared";

type Props = {
  payload: VsWeekPayload;
  canEdit: boolean;
  navBusy: boolean;
  reportDay?: string | null;
  reportScope?: string | null;
};

function formatReportTotal(value: string, locale: string): string {
  try {
    return formatVsScore(value, locale);
  } catch {
    return value;
  }
}

function formatScore(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
    value,
  );
}

function formatPercent(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
  }).format(value);
}

function DeltaTile({
  delta,
  week,
}: {
  delta: VsReportPeriodDelta;
  week: boolean;
}) {
  const t = useTranslations("vsPerformance.report");
  const locale = useLocale();
  if (delta.direction === "flat") {
    return (
      <span className="text-[11px] text-hq-fg-muted">
        {formatPercent(0, locale)}
      </span>
    );
  }
  const percent = formatPercent(delta.percent, locale);
  const key =
    delta.direction === "up"
      ? week
        ? "deltaUpWeek"
        : "deltaUpMonth"
      : week
        ? "deltaDownWeek"
        : "deltaDownMonth";
  const color = delta.worse
    ? "text-hq-danger"
    : "text-emerald-600 dark:text-emerald-400";
  return (
    <span className={`text-[11px] ${color}`}>{t(key, { percent })}</span>
  );
}

export function VsPerformanceReport({
  payload,
  canEdit,
  navBusy,
  reportDay,
  reportScope,
}: Props) {
  const t = useTranslations("vsPerformance.report");
  const tResults = useTranslations("vsPerformance.results");
  const tPlan = useTranslations("vsPerformance");
  const tErrors = useTranslations("vsPerformance.errors");
  const locale = useLocale();
  const printRef = useRef<HTMLDivElement>(null);

  const dates = useMemo(
    () => vsDatesForWeek(payload.weekStart),
    [payload.weekStart],
  );
  const [scope, setScope] = useState<VsReportScope>(() => {
    if (reportScope === "week") return "week";
    if (reportDay && dates.includes(reportDay)) return reportDay;
    const today = payload.today;
    return dates.includes(today) ? today : dates[0] ?? "week";
  });
  const [rows, setRows] = useState<VsMemberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<"load" | "forbidden" | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [subscribeDaily, setSubscribeDaily] = useState(false);
  const [subscribeWeekly, setSubscribeWeekly] = useState(false);
  const [subscribeSaved, setSubscribeSaved] = useState(false);
  const [subscribeBusy, setSubscribeBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(null);
      setRows([]);
      try {
        const params = new URLSearchParams({
          weekStart: payload.weekStart,
          pageSize: "100",
          page: "1",
          sort: "name",
          direction: "asc",
        });
        const res = await fetch(`/api/vs-performance/members?${params}`);
        if (res.status === 403) throw new Error("forbidden");
        if (!res.ok) throw new Error("load");
        const body = (await res.json()) as VsMemberWeekResponse;
        let all = body.rows ?? [];
        const totalPages = Math.max(
          1,
          Math.ceil((body.total ?? all.length) / (body.pageSize || 100)),
        );
        for (let page = 2; page <= totalPages; page++) {
          params.set("page", String(page));
          const next = await fetch(`/api/vs-performance/members?${params}`);
          if (next.status === 403) throw new Error("forbidden");
          if (!next.ok) throw new Error("load");
          const nextBody = (await next.json()) as VsMemberWeekResponse;
          all = all.concat(nextBody.rows ?? []);
        }
        if (!cancelled) setRows(all);
      } catch (error) {
        if (!cancelled) {
          setLoadError(
            error instanceof Error && error.message === "forbidden"
              ? "forbidden"
              : "load",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [payload.weekStart, payload.contextScope]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/vs-performance/report-delivery");
        if (!res.ok) return;
        const body = (await res.json()) as {
          daily?: boolean;
          weekly?: boolean;
        };
        if (cancelled) return;
        setSubscribeDaily(Boolean(body.daily));
        setSubscribeWeekly(Boolean(body.weekly));
      } catch {
        /* optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [payload.contextScope]);

  const report: VsReportViewModel | null = useMemo(() => {
    if (rows.length === 0 && loading) return null;
    return buildVsReportView({
      payload,
      rows,
      scope,
    });
  }, [payload, rows, scope, loading]);

  const onShare = useCallback(async () => {
    if (!report) return;
    setShareError(null);
    try {
      const blob = await renderVsReportSharePngBlob({
        report,
        locale,
        labels: {
          title:
            report.titleKind === "weekly"
              ? t("titleWeekly")
              : t("titleDaily", {
                  day: new Date(`${report.date}T12:00:00Z`).toLocaleDateString(
                    locale,
                    { weekday: "long" },
                  ),
                }),
          won: tResults("won"),
          lost: tResults("lost"),
          pending: tResults("pending"),
          attentionTitle: t("attentionTitle"),
          attentionEmpty: t("attentionEmpty"),
          noTarget: t("noTarget"),
          target: (score) => t("target", { score }),
          scored: t("statScored"),
          zeros: (count) => t("statZeros", { count }),
          missing: t("statMissing"),
          median: t("statMedian"),
          topScore: t("statTopScore"),
        },
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vs-report-${report.date}.png`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setShareError(t("shareFailed"));
    }
  }, [report, locale, t, tResults]);

  const onPdf = useCallback(() => {
    setPdfError(null);
    try {
      window.print();
    } catch {
      setPdfError(t("pdfFailed"));
    }
  }, [t]);

  const saveSubscribe = useCallback(
    async (next: { daily: boolean; weekly: boolean }) => {
      if (!canEdit || navBusy) return;
      setSubscribeBusy(true);
      setSubscribeSaved(false);
      try {
        const res = await fetch("/api/vs-performance/report-delivery", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(next),
        });
        if (!res.ok) throw new Error("save");
        setSubscribeDaily(next.daily);
        setSubscribeWeekly(next.weekly);
        setSubscribeSaved(true);
      } catch {
        /* surface via lack of saved */
      } finally {
        setSubscribeBusy(false);
      }
    },
    [canEdit, navBusy],
  );

  if (loading && !report) {
    return (
      <p className="text-sm text-hq-fg-muted" role="status">
        …
      </p>
    );
  }

  if (loadError || !report) {
    return (
      <p className="text-sm text-hq-danger" role="alert">
        {loadError === "forbidden" ? tErrors("forbidden") : tErrors("load")}
      </p>
    );
  }

  const outcomeLabel =
    report.outcome === "won"
      ? tResults("won")
      : report.outcome === "lost"
        ? tResults("lost")
        : tResults("pending");

  const title =
    report.titleKind === "weekly"
      ? t("titleWeekly")
      : t("titleDaily", {
          day: new Date(`${report.date}T12:00:00Z`).toLocaleDateString(locale, {
            weekday: "long",
          }),
        });

  return (
    <div className="space-y-4" data-testid="vs-report-view">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #vs-report-print-root, #vs-report-print-root * { visibility: visible !important; }
          #vs-report-print-root {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            border: none !important;
            box-shadow: none !important;
          }
        }
      `}</style>
      <div className="flex flex-wrap gap-1 rounded-xl border border-hq-border bg-hq-surface p-1">
        {dates.map((date) => {
          const label = new Date(`${date}T12:00:00Z`).toLocaleDateString(
            locale,
            { weekday: "short" },
          );
          return (
            <button
              key={date}
              type="button"
              onClick={() => setScope(date)}
              className={
                scope === date
                  ? "rounded-lg bg-hq-accent/15 px-3 py-1.5 text-sm font-medium text-hq-accent"
                  : "rounded-lg px-3 py-1.5 text-sm text-hq-fg-muted hover:text-hq-fg"
              }
              data-testid={`vs-report-day-${date}`}
            >
              {label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setScope("week")}
          className={
            scope === "week"
              ? "rounded-lg bg-hq-accent/15 px-3 py-1.5 text-sm font-medium text-hq-accent"
              : "rounded-lg px-3 py-1.5 text-sm text-hq-fg-muted hover:text-hq-fg"
          }
          data-testid="vs-report-week"
        >
          {t("week")}
        </button>
      </div>

      <div className="flex flex-wrap gap-2 print:hidden">
        <button
          type="button"
          onClick={onPdf}
          className="rounded-lg border border-hq-border bg-hq-surface px-3 py-1.5 text-sm font-medium text-hq-fg hover:bg-hq-surface-muted"
          data-testid="vs-report-download-pdf"
        >
          {t("downloadPdf")}
        </button>
        <button
          type="button"
          onClick={onShare}
          className="rounded-lg border border-hq-border bg-hq-surface px-3 py-1.5 text-sm font-medium text-hq-fg hover:bg-hq-surface-muted"
          data-testid="vs-report-share"
        >
          {t("share")}
        </button>
        {shareError ? (
          <p className="text-sm text-hq-danger" role="alert">
            {shareError}
          </p>
        ) : null}
        {pdfError ? (
          <p className="text-sm text-hq-danger" role="alert">
            {pdfError}
          </p>
        ) : null}
      </div>

      <div
        ref={printRef}
        id="vs-report-print-root"
        className="space-y-4 rounded-xl border border-hq-border bg-hq-surface p-4 print:border-0"
      >
        <header className="space-y-1">
          <h2 className="text-lg font-semibold text-hq-fg">{title}</h2>
          <p className="text-sm text-hq-fg">
            <span
              className={
                report.outcome === "won"
                  ? "font-medium text-emerald-600 dark:text-emerald-400"
                  : report.outcome === "lost"
                    ? "font-medium text-hq-danger"
                    : "font-medium text-hq-fg-muted"
              }
            >
              {outcomeLabel}
            </span>
            {report.pointValue != null ? (
              <span className="text-hq-fg-muted">
                {" "}
                · {report.pointValue}
              </span>
            ) : null}
            {report.strategyLabelKey ? (
              <span className="text-hq-fg-muted">
                {" "}
                · {tPlan(report.strategyLabelKey as "plan.push")}
              </span>
            ) : report.mixedWeek ? null : (
              <span className="text-hq-fg-muted"> · {t("noPlan")}</span>
            )}
          </p>
          <p className="text-sm text-hq-fg-muted">
            {report.target != null
              ? t("target", { score: formatScore(report.target, locale) })
              : t("noTarget")}
            {report.ourTotal != null ? (
              <>
                {" "}
                · {tResults("ourTotal")}: {formatReportTotal(report.ourTotal, locale)}
              </>
            ) : null}
            {report.opponentTotal != null ? (
              <>
                {" "}
                · {tResults("opponentTotal")}:{" "}
                {formatReportTotal(report.opponentTotal, locale)}
              </>
            ) : null}
          </p>
          {report.weekEffectiveness != null ? (
            <p className="text-sm text-hq-fg-muted">
              {t("weekEffectiveness", {
                percent: formatPercent(report.weekEffectiveness, locale),
              })}
            </p>
          ) : null}
        </header>

        <div
          className="grid grid-cols-6 gap-1"
          data-testid="vs-report-week-strip"
        >
          {report.weekStrip.map((cell) => (
            <div
              key={cell.date}
              className="rounded-lg border border-hq-border px-1 py-2 text-center"
            >
              <p className="text-[10px] uppercase text-hq-fg-muted">
                {new Date(`${cell.date}T12:00:00Z`).toLocaleDateString(locale, {
                  weekday: "short",
                })}
              </p>
              <p className="text-xs font-medium text-hq-fg">
                {cell.outcome === "pending"
                  ? "—"
                  : `${cell.ourPoints ?? 0}–${cell.opponentPoints ?? 0}`}
              </p>
              <p className="text-[10px] text-hq-fg-muted">
                {cell.pointValue}
              </p>
            </div>
          ))}
        </div>

        {!report.hasScores ? (
          <p className="text-sm text-hq-fg-muted">{t("noScores")}</p>
        ) : (
          <>
            <div
              className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
              data-testid="vs-report-stats"
            >
              {report.stats.map((stat) => {
                const label =
                  stat.key === "scored"
                    ? t("statScored")
                    : stat.key === "zeros"
                      ? t("statZeros", { count: Math.round(stat.value) })
                      : stat.key === "missing"
                        ? t("statMissing")
                        : stat.key === "median"
                          ? t("statMedian")
                          : stat.key === "middleHalf"
                            ? t("statMiddleHalf")
                            : stat.key === "topScore"
                              ? t("statTopScore")
                              : t("statTopTenth");
                const display =
                  stat.key === "topTenth"
                    ? `${formatPercent(stat.value, locale)}%`
                    : stat.key === "median" ||
                        stat.key === "middleHalf" ||
                        stat.key === "topScore"
                      ? formatScore(stat.value, locale)
                      : String(Math.round(stat.value));
                return (
                  <div
                    key={stat.key}
                    className="rounded-lg border border-hq-border px-3 py-2"
                  >
                    <p className="text-xs text-hq-fg-muted">{label}</p>
                    {stat.key !== "zeros" ? (
                      <p className="text-base font-semibold text-hq-fg">
                        {display}
                      </p>
                    ) : (
                      <p className="text-base font-semibold text-hq-fg">
                        {Math.round(stat.value)}
                      </p>
                    )}
                    <div className="mt-1 flex flex-col gap-0.5">
                      {stat.weekDelta ? (
                        <DeltaTile delta={stat.weekDelta} week />
                      ) : null}
                      {stat.monthDelta ? (
                        <DeltaTile delta={stat.monthDelta} week={false} />
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {report.waitingOpponent ? (
              <p className="text-sm text-hq-fg-muted">{t("waitingOpponent")}</p>
            ) : null}

            {report.mixedWeek && scope === "week" ? (
              <p className="text-sm text-hq-fg-muted">{t("mixedWeek")}</p>
            ) : null}

            {report.chartMode === "scatter" && report.target != null ? (
              <VsReportScatterChart
                points={report.scatter}
                target={report.target}
              />
            ) : null}

            {report.chartMode === "distribution" ||
            report.chartMode === "scatter" ||
            report.chartMode === "mixed" ? (
              <VsReportDistributionChart
                scores={report.distribution}
                marker={report.target ?? report.floor}
              />
            ) : null}

            <VsReportContributionChart curve={report.contribution} />

            <section data-testid="vs-report-attention">
              <h3 className="mb-2 text-sm font-semibold text-hq-fg">
                {t("attentionTitle")}
              </h3>
              {report.attention.length === 0 ? (
                <p className="text-sm text-hq-fg-muted">{t("attentionEmpty")}</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {report.attention.map((item) => {
                    const text =
                      item.kind === "below_streak"
                        ? t("belowStreak", {
                            name: item.name,
                            count: item.count,
                          })
                        : item.kind === "zero_streak"
                          ? t("zeroStreak", {
                              name: item.name,
                              count: item.count,
                            })
                          : t("multiZero", {
                              name: item.name,
                              count: item.count,
                            });
                    const tone =
                      item.kind === "zero_streak" || item.kind === "multi_zero"
                        ? "text-red-800 dark:text-red-300"
                        : "text-red-600 dark:text-red-400";
                    return (
                      <li
                        key={`${item.memberId}-${item.kind}`}
                        className={tone}
                      >
                        {text}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {(report.consistentlyHigh.length > 0 ||
              report.letDown.length > 0 ||
              report.promotionNames.length > 0 ||
              report.demotionNames.length > 0) && (
              <div className="grid gap-3 sm:grid-cols-2">
                {report.consistentlyHigh.length > 0 ? (
                  <ListBlock
                    title={t("consistentlyHigh")}
                    names={report.consistentlyHigh}
                  />
                ) : null}
                {report.letDown.length > 0 ? (
                  <ListBlock title={t("letDown")} names={report.letDown} />
                ) : null}
                {report.promotionNames.length > 0 ? (
                  <ListBlock
                    title={t("promotionSignals")}
                    names={report.promotionNames}
                  />
                ) : null}
                {report.demotionNames.length > 0 ? (
                  <ListBlock
                    title={t("demotionSignals")}
                    names={report.demotionNames}
                  />
                ) : null}
              </div>
            )}
          </>
        )}
      </div>

      {canEdit ? (
        <section
          className="rounded-xl border border-hq-border bg-hq-surface p-4 print:hidden"
          data-testid="vs-report-subscribe"
        >
          <h3 className="text-sm font-semibold text-hq-fg">
            {t("subscribeTitle")}
          </h3>
          <p className="mt-1 text-xs text-hq-fg-muted">{t("subscribeHint")}</p>
          <div className="mt-3 space-y-2">
            <label className="flex items-center gap-2 text-sm text-hq-fg">
              <input
                type="checkbox"
                checked={subscribeDaily}
                disabled={subscribeBusy || navBusy}
                onChange={(e) =>
                  saveSubscribe({
                    daily: e.target.checked,
                    weekly: subscribeWeekly,
                  })
                }
                data-testid="vs-report-subscribe-daily"
              />
              {t("subscribeDaily")}
            </label>
            <label className="flex items-center gap-2 text-sm text-hq-fg">
              <input
                type="checkbox"
                checked={subscribeWeekly}
                disabled={subscribeBusy || navBusy}
                onChange={(e) =>
                  saveSubscribe({
                    daily: subscribeDaily,
                    weekly: e.target.checked,
                  })
                }
                data-testid="vs-report-subscribe-weekly"
              />
              {t("subscribeWeekly")}
            </label>
          </div>
          {subscribeSaved ? (
            <p className="mt-2 text-xs text-emerald-600 dark:text-emerald-400">
              {t("subscribeSaved")}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function ListBlock({ title, names }: { title: string; names: string[] }) {
  return (
    <div>
      <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-hq-fg-muted">
        {title}
      </h4>
      <ul className="text-sm text-hq-fg">
        {names.slice(0, 12).map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </div>
  );
}
