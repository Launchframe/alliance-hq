"use client";

import { useId, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import {
  distributionDomain,
  type VsReportScatterPoint,
} from "@/lib/vs-performance/report.shared";

const W = 640;
const H = 280;
const PAD = { top: 24, right: 20, bottom: 40, left: 64 };

function formatCompact(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

export function VsReportScatterChart({
  points,
  target,
  className,
}: {
  points: readonly VsReportScatterPoint[];
  target: number;
  className?: string;
}) {
  const t = useTranslations("vsPerformance.report");
  const locale = useLocale();
  const clipId = useId();

  const { xMin, xMax, yMax, mapX, mapY } = useMemo(() => {
    const xs = points.map((p) => p.effectiveness);
    const ys = points.map((p) => p.score);
    const xAbs = Math.max(
      Math.abs(Math.min(0, ...xs, -1)),
      Math.abs(Math.max(0, ...xs, 1)),
      target * 0.15,
    );
    const yMaxLocal = Math.max(target * 1.2, ...ys, 1);
    const innerW = W - PAD.left - PAD.right;
    const innerH = H - PAD.top - PAD.bottom;
    return {
      xMin: -xAbs,
      xMax: xAbs,
      yMax: yMaxLocal,
      mapX: (x: number) =>
        PAD.left + ((x - -xAbs) / (xAbs * 2)) * innerW,
      mapY: (y: number) =>
        PAD.top + innerH - (y / yMaxLocal) * innerH,
    };
  }, [points, target]);

  const crossX = mapX(0);
  const crossY = mapY(target);

  return (
    <div className={className} data-testid="vs-report-scatter">
      <p className="mb-2 text-sm font-medium text-hq-fg">{t("scatterTitle")}</p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={t("scatterTitle")}
      >
        <defs>
          <clipPath id={clipId}>
            <rect
              x={PAD.left}
              y={PAD.top}
              width={W - PAD.left - PAD.right}
              height={H - PAD.top - PAD.bottom}
            />
          </clipPath>
        </defs>
        {/* Soft quadrant washes */}
        <rect
          x={PAD.left}
          y={crossY}
          width={crossX - PAD.left}
          height={H - PAD.bottom - crossY}
          fill="rgb(248 113 113 / 0.08)"
        />
        <rect
          x={crossX}
          y={PAD.top}
          width={W - PAD.right - crossX}
          height={crossY - PAD.top}
          fill="rgb(251 146 60 / 0.06)"
        />
        <line
          x1={crossX}
          y1={PAD.top}
          x2={crossX}
          y2={H - PAD.bottom}
          stroke="currentColor"
          className="text-hq-border"
          strokeWidth={1.5}
        />
        <line
          x1={PAD.left}
          y1={crossY}
          x2={W - PAD.right}
          y2={crossY}
          stroke="currentColor"
          className="text-hq-border"
          strokeWidth={1.5}
        />
        <g clipPath={`url(#${clipId})`}>
          {points.map((point) => {
            const fill =
              point.callout === "no_show"
                ? "#991b1b"
                : point.callout === "below_minimum"
                  ? "#f87171"
                  : point.callout === "high_flyer"
                    ? "#ea580c"
                    : point.callout === "on_target"
                      ? "#16a34a"
                      : point.callout === "outsized_share"
                        ? "#ca8a04"
                        : "#64748b";
            return (
              <circle
                key={point.memberId}
                cx={mapX(point.effectiveness)}
                cy={mapY(point.score)}
                r={5}
                fill={fill}
                opacity={0.9}
              >
                <title>{`${point.name}: ${formatCompact(point.score, locale)}`}</title>
              </circle>
            );
          })}
        </g>
        <text
          x={(PAD.left + W - PAD.right) / 2}
          y={H - 8}
          textAnchor="middle"
          className="fill-hq-fg-muted text-[11px]"
        >
          {t("scatterX")}
        </text>
        <text
          x={14}
          y={(PAD.top + H - PAD.bottom) / 2}
          textAnchor="middle"
          transform={`rotate(-90 14 ${(PAD.top + H - PAD.bottom) / 2})`}
          className="fill-hq-fg-muted text-[11px]"
        >
          {t("scatterY")}
        </text>
        <text
          x={PAD.left}
          y={H - PAD.bottom + 16}
          className="fill-hq-fg-muted text-[10px]"
        >
          {t("underTarget")}
        </text>
        <text
          x={W - PAD.right}
          y={H - PAD.bottom + 16}
          textAnchor="end"
          className="fill-hq-fg-muted text-[10px]"
        >
          {t("overTarget")}
        </text>
        <text
          x={PAD.left - 8}
          y={mapY(yMax) + 4}
          textAnchor="end"
          className="fill-hq-fg-muted text-[10px]"
        >
          {formatCompact(yMax, locale)}
        </text>
        <text
          x={PAD.left - 8}
          y={crossY + 4}
          textAnchor="end"
          className="fill-hq-fg-muted text-[10px]"
        >
          {formatCompact(target, locale)}
        </text>
        <text
          x={mapX(xMin)}
          y={H - PAD.bottom + 28}
          textAnchor="start"
          className="fill-hq-fg-muted text-[10px]"
        >
          {formatCompact(xMin, locale)}
        </text>
        <text
          x={mapX(xMax)}
          y={H - PAD.bottom + 28}
          textAnchor="end"
          className="fill-hq-fg-muted text-[10px]"
        >
          {formatCompact(xMax, locale)}
        </text>
      </svg>
    </div>
  );
}

export function VsReportDistributionChart({
  scores,
  marker,
  className,
}: {
  scores: readonly number[];
  marker?: number | null;
  className?: string;
}) {
  const t = useTranslations("vsPerformance.report");
  const locale = useLocale();
  const [scale, setScale] = useState<"linear" | "log">("linear");
  const domain = useMemo(
    () => distributionDomain(scores, scale),
    [scores, scale],
  );

  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const barW = scores.length > 0 ? Math.max(2, innerW / scores.length - 1) : 2;

  return (
    <div className={className} data-testid="vs-report-distribution">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-hq-fg">{t("distributionTitle")}</p>
        <div
          className="flex gap-1 rounded-lg border border-hq-border p-0.5"
          role="group"
          aria-label={t("scaleAria")}
        >
          {(["linear", "log"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setScale(mode)}
              className={
                scale === mode
                  ? "rounded-md bg-hq-accent/15 px-2 py-1 text-xs font-medium text-hq-accent"
                  : "rounded-md px-2 py-1 text-xs text-hq-fg-muted hover:text-hq-fg"
              }
              data-testid={`vs-report-scale-${mode}`}
            >
              {mode === "linear" ? t("scaleLinear") : t("scaleLog")}
            </button>
          ))}
        </div>
      </div>
      {scores.length === 0 ? null : (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full"
          role="img"
          aria-label={t("distributionTitle")}
        >
          {scores.map((score, index) => {
            const h = domain.map(score) * innerH;
            const x = PAD.left + index * (innerW / scores.length);
            const y = PAD.top + innerH - h;
            return (
              <rect
                key={`${index}-${score}`}
                x={x}
                y={y}
                width={barW}
                height={Math.max(h, 1)}
                fill="#64748b"
                opacity={0.85}
              >
                <title>{formatCompact(score, locale)}</title>
              </rect>
            );
          })}
          {marker != null && Number.isFinite(marker) ? (
            <line
              x1={PAD.left}
              y1={PAD.top + innerH - domain.map(marker) * innerH}
              x2={W - PAD.right}
              y2={PAD.top + innerH - domain.map(marker) * innerH}
              stroke="#ea580c"
              strokeDasharray="4 3"
              strokeWidth={1.5}
            />
          ) : null}
        </svg>
      )}
    </div>
  );
}

export function VsReportContributionChart({
  curve,
  className,
}: {
  curve: ReadonlyArray<{
    score: number;
    running: number;
    opponentTotal: number | null;
  }>;
  className?: string;
}) {
  const t = useTranslations("vsPerformance.report");
  const locale = useLocale();

  if (curve.length === 0) return null;
  const opp = curve[0]?.opponentTotal ?? null;
  if (opp == null) {
    return (
      <div className={className} data-testid="vs-report-contribution">
        <p className="mb-2 text-sm font-medium text-hq-fg">
          {t("contributionTitle")}
        </p>
        <p className="text-sm text-hq-fg-muted">{t("contributionWaiting")}</p>
      </div>
    );
  }

  const maxY = Math.max(opp, curve[curve.length - 1]?.running ?? 0, 1);
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const mapX = (i: number) =>
    PAD.left + (curve.length <= 1 ? innerW / 2 : (i / (curve.length - 1)) * innerW);
  const mapY = (v: number) => PAD.top + innerH - (v / maxY) * innerH;
  const polyline = curve
    .map((c, i) => `${mapX(i)},${mapY(c.running)}`)
    .join(" ");

  return (
    <div className={className} data-testid="vs-report-contribution">
      <p className="mb-2 text-sm font-medium text-hq-fg">
        {t("contributionTitle")}
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={t("contributionTitle")}
      >
        <line
          x1={PAD.left}
          y1={mapY(opp)}
          x2={W - PAD.right}
          y2={mapY(opp)}
          stroke="#ea580c"
          strokeDasharray="5 4"
          strokeWidth={1.5}
        />
        <text
          x={W - PAD.right}
          y={mapY(opp) - 6}
          textAnchor="end"
          className="fill-hq-warning text-[10px]"
        >
          {t("contributionOpponent")}: {formatCompact(opp, locale)}
        </text>
        <polyline
          fill="none"
          stroke="#3b82f6"
          strokeWidth={2}
          points={polyline}
        />
      </svg>
    </div>
  );
}
