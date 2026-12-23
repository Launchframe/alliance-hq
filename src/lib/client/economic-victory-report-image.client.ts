"use client";

import { formatWheelShareScore } from "@/lib/trains/conductor-wheel-share.shared";
import {
  economicVictoryReportLine,
  economicVictorySharePercents,
  type EconomicVictoryOutcome,
  type EconomicVictoryReport,
  type EconomicVictoryReportMember,
} from "@/lib/trains/economic-victory-report.shared";
import { formatVsShareWeekdayDate } from "@/lib/trains/vs-day-display.shared";

const WIDTH = 1080;
const FONT = "system-ui, -apple-system, Segoe UI, sans-serif";
const LIST_CAP = 5;

export type EconomicVictoryReportImageLabels = {
  title: string;
  economicVictory: string;
  overshot: string;
  overcooked: string;
  pyrrhic: string;
  noMatch: string;
  highFlyersEmpty: string;
  leftHangingEmpty: string;
  andMore: (count: number) => string;
  distributionTitle: string;
  shareLineMarker: string;
  medianMarker: string;
  highFlyersCount: (count: number) => string;
  leftHangingCount: (count: number) => string;
  /** Same weekday label as the wheel share image, e.g. Wednesday, Dec 23. */
  dayLabel?: string | null;
  vsDayLabel?: string | null;
};

function outcomeTone(outcome: EconomicVictoryOutcome): string {
  switch (outcome) {
    case "economic_victory":
      return "#3fb950";
    case "overshot":
      return "#facc15";
    case "overcooked":
      return "#f0883e";
    case "pyrrhic":
      return "#f85149";
  }
}

function outcomeLabel(
  labels: EconomicVictoryReportImageLabels,
  outcome: EconomicVictoryOutcome,
): string {
  switch (outcome) {
    case "economic_victory":
      return labels.economicVictory;
    case "overshot":
      return labels.overshot;
    case "overcooked":
      return labels.overcooked;
    case "pyrrhic":
      return labels.pyrrhic;
  }
}

function truncateName(ctx: CanvasRenderingContext2D, name: string, maxWidth: number) {
  if (ctx.measureText(name).width <= maxWidth) return name;
  let trimmed = name;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function columnListHeight(count: number, extra: boolean): number {
  const rows = Math.max(Math.min(count, LIST_CAP), 1);
  return rows * 48 + (extra ? 40 : 16);
}

function drawMemberColumn(
  ctx: CanvasRenderingContext2D,
  input: {
    members: readonly EconomicVictoryReportMember[];
    locale: string;
    top: number;
    left: number;
    width: number;
    height: number;
    accent: string;
    emptyLabel: string;
    andMore: (count: number) => string;
  },
): void {
  const shown = input.members.slice(0, LIST_CAP);
  const extra = input.members.length - shown.length;
  const rowHeight = 48;
  ctx.fillStyle = "rgba(22, 27, 34, 0.92)";
  ctx.strokeStyle = "rgba(48, 54, 61, 0.9)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(input.left, input.top, input.width, input.height, 22);
  ctx.fill();
  ctx.stroke();

  if (shown.length === 0) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#8b949e";
    ctx.font = `500 22px ${FONT}`;
    ctx.fillText(
      truncateName(ctx, input.emptyLabel, input.width - 36),
      input.left + input.width / 2,
      input.top + 42,
    );
    return;
  }

  shown.forEach((member, index) => {
    const textY = input.top + 16 + index * rowHeight + 26;
    const scoreLabel = formatWheelShareScore(member.score, input.locale);
    ctx.font = `700 24px ${FONT}`;
    const scoreWidth = ctx.measureText(scoreLabel).width;
    ctx.textAlign = "left";
    ctx.fillStyle = "#e6edf3";
    ctx.font = `600 24px ${FONT}`;
    ctx.fillText(
      truncateName(ctx, member.memberName, input.width - scoreWidth - 56),
      input.left + 20,
      textY,
    );
    ctx.textAlign = "right";
    ctx.fillStyle = input.accent;
    ctx.font = `700 24px ${FONT}`;
    ctx.fillText(scoreLabel, input.left + input.width - 20, textY);
  });

  if (extra > 0) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#8b949e";
    ctx.font = `500 22px ${FONT}`;
    ctx.fillText(
      input.andMore(extra),
      input.left + input.width / 2,
      input.top + input.height - 16,
    );
  }
}

function drawDistributionChart(
  ctx: CanvasRenderingContext2D,
  input: {
    members: readonly EconomicVictoryReportMember[];
    line: number | null;
    lineLabel: string;
    title: string;
    locale: string;
    top: number;
  },
): number {
  const chartLeft = 90;
  const chartWidth = WIDTH - 180;
  const chartHeight = 340;
  const pad = { top: 56, right: 28, bottom: 52, left: 28 };
  ctx.fillStyle = "#8b949e";
  ctx.font = `600 32px ${FONT}`;
  ctx.textAlign = "center";
  ctx.fillText(input.title, WIDTH / 2, input.top);

  const boxTop = input.top + 18;
  ctx.fillStyle = "rgba(22, 27, 34, 0.92)";
  ctx.strokeStyle = "rgba(48, 54, 61, 0.9)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(chartLeft, boxTop, chartWidth, chartHeight, 22);
  ctx.fill();
  ctx.stroke();

  const scores = input.members
    .map((member) => member.score)
    .filter((score) => Number.isFinite(score) && score >= 0)
    .sort((a, b) => a - b);
  if (scores.length === 0) return boxTop + chartHeight + 28;

  const maxScore = Math.max(...scores, input.line ?? 0, 1);
  const innerLeft = chartLeft + pad.left;
  const innerRight = chartLeft + chartWidth - pad.right;
  const innerTop = boxTop + pad.top;
  const innerBottom = boxTop + chartHeight - pad.bottom;
  const innerW = innerRight - innerLeft;
  const innerH = innerBottom - innerTop;
  const mapX = (score: number) => innerLeft + (Math.max(0, score) / maxScore) * innerW;
  const mapY = (rank: number) =>
    innerBottom - ((rank - 1) / Math.max(scores.length - 1, 1)) * innerH;

  ctx.strokeStyle = "rgba(139, 148, 158, 0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(innerLeft, innerBottom);
  ctx.lineTo(innerRight, innerBottom);
  ctx.stroke();

  ctx.beginPath();
  scores.forEach((score, index) => {
    const x = mapX(score);
    const y = mapY(index + 1);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = "#79c0ff";
  ctx.lineWidth = 3;
  ctx.stroke();

  scores.forEach((score, index) => {
    const x = mapX(score);
    const y = mapY(index + 1);
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle =
      score <= 0 ? "#f85149" : input.line != null && score >= input.line ? "#3fb950" : "#f0883e";
    ctx.fill();
  });

  if (input.line != null && Number.isFinite(input.line)) {
    const x = mapX(input.line);
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(x, innerTop);
    ctx.lineTo(x, innerBottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#facc15";
    ctx.font = `700 20px ${FONT}`;
    ctx.textAlign = "center";
    const label = `${input.lineLabel} ${formatWheelShareScore(input.line, input.locale)}`;
    const labelX = Math.min(Math.max(x, innerLeft + 80), innerRight - 80);
    ctx.fillText(label, labelX, boxTop + 28);
  }

  ctx.fillStyle = "#8b949e";
  ctx.font = `500 20px ${FONT}`;
  ctx.textAlign = "left";
  ctx.fillText(formatWheelShareScore(0, input.locale), innerLeft, innerBottom + 32);
  ctx.textAlign = "right";
  ctx.fillText(formatWheelShareScore(maxScore, input.locale), innerRight, innerBottom + 32);

  return boxTop + chartHeight + 28;
}

function paintReport(
  ctx: CanvasRenderingContext2D,
  report: EconomicVictoryReport,
  labels: EconomicVictoryReportImageLabels,
  locale: string,
  height: number,
): number {
  const gradient = ctx.createLinearGradient(0, 0, WIDTH, height);
  gradient.addColorStop(0, "#0d1117");
  gradient.addColorStop(0.55, "#161b22");
  gradient.addColorStop(1, "#10261a");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, WIDTH, height);

  ctx.textAlign = "center";
  ctx.fillStyle = "#8b949e";
  ctx.font = `600 34px ${FONT}`;
  ctx.fillText(labels.title, WIDTH / 2, 78);

  ctx.fillStyle = "#f0f6fc";
  ctx.font = `700 42px ${FONT}`;
  ctx.fillText(
    labels.dayLabel?.trim() || formatVsShareWeekdayDate(report.scoreDate, locale),
    WIDTH / 2,
    132,
  );

  if (labels.vsDayLabel) {
    ctx.fillStyle = "#8b949e";
    ctx.font = `600 26px ${FONT}`;
    ctx.fillText(labels.vsDayLabel, WIDTH / 2, 172);
  }

  let y = labels.vsDayLabel ? 236 : 206;
  if (report.match) {
    const percents = economicVictorySharePercents(report.match);
    const tone = outcomeTone(report.match.outcome);
    const ours = `${percents.ours}%`;
    const rest = ` vs ${percents.theirs}%`;
    ctx.font = `700 64px ${FONT}`;
    const oursWidth = ctx.measureText(ours).width;
    const restWidth = ctx.measureText(rest).width;
    const startX = WIDTH / 2 - (oursWidth + restWidth) / 2;
    ctx.textAlign = "left";
    ctx.fillStyle = tone;
    ctx.fillText(ours, startX, y);
    ctx.fillStyle = "#8b949e";
    ctx.fillText(rest, startX + oursWidth, y);
    y += 56;
    ctx.textAlign = "center";
    ctx.fillStyle = tone;
    ctx.font = `700 40px ${FONT}`;
    ctx.fillText(outcomeLabel(labels, report.match.outcome), WIDTH / 2, y);
    y += 64;
  } else {
    ctx.fillStyle = "#8b949e";
    ctx.font = `500 32px ${FONT}`;
    ctx.fillText(labels.noMatch, WIDTH / 2, y);
    y += 64;
  }

  const line = economicVictoryReportLine(report);
  y = drawDistributionChart(ctx, {
    members: report.members ?? [],
    line,
    lineLabel: report.mode === "share" ? labels.shareLineMarker : labels.medianMarker,
    title: labels.distributionTitle,
    locale,
    top: y,
  });

  const columnGap = 24;
  const columnLeft = 70;
  const columnWidth = (WIDTH - columnLeft * 2 - columnGap) / 2;
  const rightLeft = columnLeft + columnWidth + columnGap;
  const highExtra = report.highFlyers.length > LIST_CAP;
  const hangingExtra = report.leftHanging.length > LIST_CAP;
  const columnHeight = Math.max(
    columnListHeight(report.highFlyers.length, highExtra),
    columnListHeight(report.leftHanging.length, hangingExtra),
  );

  ctx.textAlign = "center";
  ctx.font = `700 28px ${FONT}`;
  ctx.fillStyle = "#facc15";
  ctx.fillText(
    truncateName(
      ctx,
      labels.highFlyersCount(report.highFlyers.length),
      columnWidth - 12,
    ),
    columnLeft + columnWidth / 2,
    y,
  );
  ctx.fillStyle = "#f0883e";
  ctx.fillText(
    truncateName(
      ctx,
      labels.leftHangingCount(report.leftHanging.length),
      columnWidth - 12,
    ),
    rightLeft + columnWidth / 2,
    y,
  );
  y += 18;
  drawMemberColumn(ctx, {
    members: report.highFlyers,
    locale,
    top: y,
    left: columnLeft,
    width: columnWidth,
    height: columnHeight,
    accent: "#facc15",
    emptyLabel: labels.highFlyersEmpty,
    andMore: labels.andMore,
  });
  drawMemberColumn(ctx, {
    members: report.leftHanging,
    locale,
    top: y,
    left: rightLeft,
    width: columnWidth,
    height: columnHeight,
    accent: "#f0883e",
    emptyLabel: labels.leftHangingEmpty,
    andMore: labels.andMore,
  });
  y += columnHeight + 20;

  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(139, 148, 158, 0.75)";
  ctx.font = `500 24px ${FONT}`;
  ctx.fillText("Alliance HQ", WIDTH / 2, y + 28);
  return y + 64;
}

export function renderEconomicVictoryReportCanvas(
  report: EconomicVictoryReport,
  labels: EconomicVictoryReportImageLabels,
  locale = "en-US",
): HTMLCanvasElement {
  const measure = document.createElement("canvas");
  measure.width = WIDTH;
  measure.height = 8;
  const measureCtx = measure.getContext("2d");
  if (!measureCtx) throw new Error("Could not create share image canvas context");
  const height = Math.max(720, Math.ceil(paintReport(measureCtx, report, labels, locale, 8)));

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create share image canvas context");
  paintReport(ctx, report, labels, locale, height);
  return canvas;
}

export async function renderEconomicVictoryReportPngBlob(
  report: EconomicVictoryReport,
  labels: EconomicVictoryReportImageLabels,
  locale = "en-US",
): Promise<Blob> {
  const canvas = renderEconomicVictoryReportCanvas(report, labels, locale);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
        return;
      }
      reject(new Error("Share image export returned empty blob"));
    }, "image/png");
  });
}
