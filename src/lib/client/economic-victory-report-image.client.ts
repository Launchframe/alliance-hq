"use client";

import { formatWheelShareScore } from "@/lib/trains/conductor-wheel-share.shared";
import {
  economicVictoryReportLine,
  economicVictorySharePercents,
  type EconomicVictoryOutcome,
  type EconomicVictoryReport,
  type EconomicVictoryReportMember,
} from "@/lib/trains/economic-victory-report.shared";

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
  highFlyers: string;
  highFlyersEmpty: string;
  leftHanging: string;
  leftHangingEmpty: string;
  andMore: (count: number) => string;
  distributionTitle: string;
  shareLineMarker: string;
  medianMarker: string;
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

function drawMemberList(
  ctx: CanvasRenderingContext2D,
  input: {
    members: readonly EconomicVictoryReportMember[];
    locale: string;
    top: number;
    accent: string;
    andMore: (count: number) => string;
  },
): number {
  const shown = input.members.slice(0, LIST_CAP);
  const extra = input.members.length - shown.length;
  const rowHeight = 48;
  const listLeft = 90;
  const listWidth = WIDTH - 180;
  const listHeight = Math.max(shown.length, 1) * rowHeight + (extra > 0 ? 40 : 16);
  ctx.fillStyle = "rgba(22, 27, 34, 0.92)";
  ctx.strokeStyle = "rgba(48, 54, 61, 0.9)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(listLeft, input.top, listWidth, listHeight, 22);
  ctx.fill();
  ctx.stroke();

  if (shown.length === 0) return input.top + listHeight + 20;

  shown.forEach((member, index) => {
    const textY = input.top + 16 + index * rowHeight + 26;
    ctx.textAlign = "left";
    ctx.fillStyle = "#e6edf3";
    ctx.font = `600 28px ${FONT}`;
    ctx.fillText(truncateName(ctx, member.memberName, listWidth - 220), listLeft + 28, textY);
    ctx.textAlign = "right";
    ctx.fillStyle = input.accent;
    ctx.font = `700 26px ${FONT}`;
    ctx.fillText(
      formatWheelShareScore(member.score, input.locale),
      listLeft + listWidth - 28,
      textY,
    );
  });

  if (extra > 0) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#8b949e";
    ctx.font = `500 24px ${FONT}`;
    ctx.fillText(input.andMore(extra), WIDTH / 2, input.top + listHeight - 16);
  }
  return input.top + listHeight + 20;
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
  ctx.fillStyle = "#facc15";
  ctx.font = `700 32px ${FONT}`;
  ctx.textAlign = "center";
  ctx.fillText(input.title.toUpperCase(), WIDTH / 2, input.top);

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
  ctx.fillText(labels.title.toUpperCase(), WIDTH / 2, 88);

  ctx.fillStyle = "#f0f6fc";
  ctx.font = `700 42px ${FONT}`;
  ctx.fillText(report.scoreDate, WIDTH / 2, 146);

  let y = 214;
  if (report.match) {
    const percents = economicVictorySharePercents(report.match);
    const tone = outcomeTone(report.match.outcome);
    ctx.fillStyle = tone;
    ctx.font = `700 64px ${FONT}`;
    ctx.fillText(`${percents.ours}% vs ${percents.theirs}%`, WIDTH / 2, y);
    y += 56;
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

  ctx.textAlign = "center";
  ctx.fillStyle = "#facc15";
  ctx.font = `700 32px ${FONT}`;
  ctx.fillText(labels.highFlyers.toUpperCase(), WIDTH / 2, y);
  y += 20;
  if (report.highFlyers.length === 0) {
    ctx.fillStyle = "#8b949e";
    ctx.font = `500 26px ${FONT}`;
    ctx.fillText(labels.highFlyersEmpty, WIDTH / 2, y + 28);
    y += 64;
  } else {
    y = drawMemberList(ctx, {
      members: report.highFlyers,
      locale,
      top: y,
      accent: "#facc15",
      andMore: labels.andMore,
    });
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#f0883e";
  ctx.font = `700 32px ${FONT}`;
  ctx.fillText(labels.leftHanging.toUpperCase(), WIDTH / 2, y);
  y += 20;
  if (report.leftHanging.length === 0) {
    ctx.fillStyle = "#8b949e";
    ctx.font = `500 26px ${FONT}`;
    ctx.fillText(labels.leftHangingEmpty, WIDTH / 2, y + 28);
    y += 56;
  } else {
    y = drawMemberList(ctx, {
      members: report.leftHanging,
      locale,
      top: y,
      accent: "#f0883e",
      andMore: labels.andMore,
    });
  }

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
