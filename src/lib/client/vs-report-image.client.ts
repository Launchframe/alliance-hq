"use client";

import type { VsReportViewModel } from "@/lib/vs-performance/report-view.shared";

const WIDTH = 1080;
const HEIGHT = 1350;
const FONT = "system-ui, -apple-system, Segoe UI, sans-serif";

export type VsReportImageLabels = {
  title: string;
  won: string;
  lost: string;
  pending: string;
  attentionTitle: string;
  attentionEmpty: string;
  noTarget: string;
  target: (score: string) => string;
  scored: string;
  zeros: (count: number) => string;
  missing: string;
  median: string;
  topScore: string;
};

function formatCompact(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function truncate(
  ctx: CanvasRenderingContext2D,
  name: string,
  maxWidth: number,
): string {
  if (ctx.measureText(name).width <= maxWidth) return name;
  let trimmed = name;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function outcomeColor(outcome: VsReportViewModel["outcome"]): string {
  if (outcome === "won") return "#16a34a";
  if (outcome === "lost") return "#dc2626";
  return "#64748b";
}

export async function renderVsReportSharePngBlob(input: {
  report: VsReportViewModel;
  locale: string;
  labels: VsReportImageLabels;
}): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");

  const { report, locale, labels } = input;

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.fillStyle = "#f8fafc";
  ctx.font = `700 42px ${FONT}`;
  ctx.fillText(labels.title, 48, 72);

  const outcomeLabel =
    report.outcome === "won"
      ? labels.won
      : report.outcome === "lost"
        ? labels.lost
        : labels.pending;
  ctx.fillStyle = outcomeColor(report.outcome);
  ctx.font = `600 28px ${FONT}`;
  ctx.fillText(outcomeLabel, 48, 120);

  ctx.fillStyle = "#94a3b8";
  ctx.font = `400 22px ${FONT}`;
  if (report.target != null) {
    ctx.fillText(
      labels.target(formatCompact(report.target, locale)),
      48,
      160,
    );
  } else {
    ctx.fillText(labels.noTarget, 48, 160);
  }

  // Stat tiles
  const tileKeys = ["scored", "zeros", "missing", "median", "topScore"] as const;
  let x = 48;
  const tileY = 200;
  for (const key of tileKeys) {
    const stat = report.stats.find((s) => s.key === key);
    if (!stat) continue;
    ctx.fillStyle = "#1e293b";
    roundRect(ctx, x, tileY, 180, 100, 12);
    ctx.fill();
    ctx.fillStyle = "#94a3b8";
    ctx.font = `500 16px ${FONT}`;
    const label =
      key === "scored"
        ? labels.scored
        : key === "zeros"
          ? labels.zeros(stat.value)
          : key === "missing"
            ? labels.missing
            : key === "median"
              ? labels.median
              : labels.topScore;
    ctx.fillText(truncate(ctx, label, 160), x + 12, tileY + 28);
    ctx.fillStyle = "#f8fafc";
    ctx.font = `700 28px ${FONT}`;
    const display =
      key === "zeros"
        ? String(stat.value)
        : key === "median" || key === "topScore"
          ? formatCompact(stat.value, locale)
          : String(Math.round(stat.value));
    if (key !== "zeros") {
      ctx.fillText(display, x + 12, tileY + 72);
    } else {
      ctx.fillText(display, x + 12, tileY + 72);
    }
    x += 196;
  }

  // Mini distribution bars
  const scores = report.distribution;
  const chartTop = 340;
  const chartH = 280;
  const chartLeft = 48;
  const chartW = WIDTH - 96;
  ctx.fillStyle = "#1e293b";
  roundRect(ctx, chartLeft, chartTop, chartW, chartH, 16);
  ctx.fill();
  if (scores.length > 0) {
    const max = Math.max(...scores, 1);
    const barW = Math.max(2, chartW / scores.length - 1);
    scores.forEach((score, i) => {
      const h = (score / max) * (chartH - 40);
      ctx.fillStyle =
        score === 0 ? "#991b1b" : score < (report.floor ?? 0) ? "#f87171" : "#3b82f6";
      ctx.fillRect(
        chartLeft + 16 + i * (chartW / scores.length),
        chartTop + chartH - 20 - h,
        barW,
        Math.max(h, 2),
      );
    });
  }

  // Attention list
  let ay = chartTop + chartH + 48;
  ctx.fillStyle = "#f8fafc";
  ctx.font = `600 26px ${FONT}`;
  ctx.fillText(labels.attentionTitle, 48, ay);
  ay += 36;
  ctx.font = `400 20px ${FONT}`;
  const attention = report.attention.slice(0, 8);
  if (attention.length === 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(labels.attentionEmpty, 48, ay);
  } else {
    for (const item of attention) {
      ctx.fillStyle =
        item.kind === "zero_streak" || item.kind === "multi_zero"
          ? "#fca5a5"
          : "#fdba74";
      ctx.fillText(
        truncate(ctx, `${item.name} · ${item.count}`, WIDTH - 96),
        48,
        ay,
      );
      ay += 32;
    }
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("blob"))),
      "image/png",
    );
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
