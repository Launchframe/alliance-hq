"use client";

import { formatWheelShareScore } from "@/lib/trains/conductor-wheel-share.shared";
import {
  economicVictorySharePercents,
  type EconomicVictoryOutcome,
  type EconomicVictoryReport,
  type EconomicVictoryReportMember,
} from "@/lib/trains/economic-victory-report.shared";

const WIDTH = 1080;
const HEIGHT = 1350;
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
  const rowHeight = 52;
  const listLeft = 90;
  const listWidth = WIDTH - 180;
  const listHeight = Math.max(shown.length, 1) * rowHeight + (extra > 0 ? 44 : 20);
  ctx.fillStyle = "rgba(22, 27, 34, 0.92)";
  ctx.strokeStyle = "rgba(48, 54, 61, 0.9)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(listLeft, input.top, listWidth, listHeight, 22);
  ctx.fill();
  ctx.stroke();

  if (shown.length === 0) return input.top + 8;

  shown.forEach((member, index) => {
    const textY = input.top + 18 + index * rowHeight + 28;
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
    ctx.fillText(input.andMore(extra), WIDTH / 2, input.top + listHeight - 22);
  }
  return input.top + listHeight + 28;
}

export function renderEconomicVictoryReportCanvas(
  report: EconomicVictoryReport,
  labels: EconomicVictoryReportImageLabels,
  locale = "en-US",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create share image canvas context");

  const gradient = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  gradient.addColorStop(0, "#0d1117");
  gradient.addColorStop(0.55, "#161b22");
  gradient.addColorStop(1, "#10261a");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.textAlign = "center";
  ctx.fillStyle = "#8b949e";
  ctx.font = `600 34px ${FONT}`;
  ctx.fillText(labels.title.toUpperCase(), WIDTH / 2, 110);

  ctx.fillStyle = "#f0f6fc";
  ctx.font = `700 42px ${FONT}`;
  ctx.fillText(report.scoreDate, WIDTH / 2, 175);

  let y = 250;
  if (report.match) {
    const percents = economicVictorySharePercents(report.match);
    const tone = outcomeTone(report.match.outcome);
    ctx.fillStyle = tone;
    ctx.font = `700 64px ${FONT}`;
    ctx.fillText(`${percents.ours}% vs ${percents.theirs}%`, WIDTH / 2, y);
    y += 64;
    ctx.font = `700 40px ${FONT}`;
    ctx.fillText(outcomeLabel(labels, report.match.outcome), WIDTH / 2, y);
    y += 78;
  } else {
    ctx.fillStyle = "#8b949e";
    ctx.font = `500 32px ${FONT}`;
    ctx.fillText(labels.noMatch, WIDTH / 2, y);
    y += 80;
  }

  ctx.fillStyle = "#facc15";
  ctx.font = `700 32px ${FONT}`;
  ctx.fillText(labels.highFlyers.toUpperCase(), WIDTH / 2, y);
  y += 24;
  if (report.highFlyers.length === 0) {
    ctx.fillStyle = "#8b949e";
    ctx.font = `500 26px ${FONT}`;
    ctx.fillText(labels.highFlyersEmpty, WIDTH / 2, y + 36);
    y += 80;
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
  y += 24;
  if (report.leftHanging.length === 0) {
    ctx.fillStyle = "#8b949e";
    ctx.font = `500 26px ${FONT}`;
    ctx.fillText(labels.leftHangingEmpty, WIDTH / 2, y + 36);
  } else {
    drawMemberList(ctx, {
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
  ctx.fillText("Alliance HQ", WIDTH / 2, HEIGHT - 48);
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
