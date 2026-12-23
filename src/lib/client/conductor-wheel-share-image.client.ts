"use client";

import { formatWheelShareScore } from "@/lib/trains/conductor-wheel-share.shared";
import { formatPriceIsRightVsScoreDelta } from "@/lib/trains/train-price-is-right-tickets.shared";

const WIDTH = 1080;
const HEIGHT = 1350;
const CONFETTI_COLORS = [
  "#ff0000",
  "#ffa500",
  "#ffff00",
  "#00ff00",
  "#0000ff",
  "#4b0082",
  "#ee82ee",
  "#38bdf8",
  "#f472b6",
];

export type ConductorWheelShareLeaderboardRow = {
  memberId: string;
  memberName: string;
  rank: number;
  score: number;
};

export type ConductorWheelShareImageInput = {
  title: string;
  dayLabel?: string | null;
  /** Qualified VS day for the scores on this card, e.g. Day 1 ∙ Radar Training ∙ Dec 21, 2026. */
  vsDayLabel?: string | null;
  names: string[];
  winnerIndex: number;
  eligibilityLine?: string | null;
  statsLine?: string | null;
  /** Ranked VS/VR board from the result dialog. */
  leaderboard?: {
    title: string;
    winnerMemberId: string;
    rows: ConductorWheelShareLeaderboardRow[];
    /** VS Save Days boards show delta from 7.2M instead of compact absolute. */
    scoreFormat?: "compact" | "tpif_delta";
    /** Fair-share / median line drawn between scores that cleared it and those that did not. */
    shareLine?: number | null;
    shareLineLabel?: string | null;
  } | null;
  winnerScoreLabel?: string | null;
  locale?: string;
};

type ConfettiPiece = {
  x: number;
  y: number;
  size: number;
  rotation: number;
  color: string;
  shape: "rect" | "circle";
};

function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildConfetti(seed: number, count: number): ConfettiPiece[] {
  const random = mulberry32(seed);
  return Array.from({ length: count }, () => ({
    x: random() * WIDTH,
    y: random() * HEIGHT * 0.72,
    size: 6 + random() * 14,
    rotation: random() * Math.PI,
    color: CONFETTI_COLORS[Math.floor(random() * CONFETTI_COLORS.length)]!,
    shape: random() > 0.45 ? "rect" : "circle",
  }));
}

function drawConfetti(ctx: CanvasRenderingContext2D, pieces: ConfettiPiece[]) {
  for (const piece of pieces) {
    ctx.save();
    ctx.translate(piece.x, piece.y);
    ctx.rotate(piece.rotation);
    ctx.fillStyle = piece.color;
    if (piece.shape === "circle") {
      ctx.beginPath();
      ctx.arc(0, 0, piece.size / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
    }
    ctx.restore();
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

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
): number {
  const words = text.split(" ");
  let line = "";
  let currentY = y;
  for (let i = 0; i < words.length; i += 1) {
    const testLine = line ? `${line} ${words[i]}` : words[i]!;
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      line = words[i]!;
      currentY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

function compactReelAroundWinner(
  names: string[],
  winnerIndex: number,
): { names: string[]; winnerIndex: number } {
  if (names.length <= 3) {
    return { names, winnerIndex };
  }
  const start = Math.max(0, Math.min(winnerIndex - 1, names.length - 3));
  const slice = names.slice(start, start + 3);
  return { names: slice, winnerIndex: winnerIndex - start };
}

function drawShareLeaderboard(
  ctx: CanvasRenderingContext2D,
  input: {
    title: string;
    winnerMemberId: string;
    rows: ConductorWheelShareLeaderboardRow[];
    locale: string;
    top: number;
    scoreFormat?: "compact" | "tpif_delta";
    shareLine?: number | null;
    shareLineLabel?: string | null;
  },
): number {
  ctx.textAlign = "center";
  ctx.fillStyle = "#8b949e";
  ctx.font = "600 26px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(input.title.toUpperCase(), WIDTH / 2, input.top);

  const listTop = input.top + 24;
  const listLeft = 90;
  const listWidth = WIDTH - 180;
  const shareLine =
    input.shareLine != null && Number.isFinite(input.shareLine)
      ? input.shareLine
      : null;
  const dividerIndex =
    shareLine == null
      ? -1
      : input.rows.findIndex((row) => row.score < shareLine);
  const showDivider = shareLine != null && input.rows.length > 0;
  const dividerAt = showDivider
    ? dividerIndex === -1
      ? input.rows.length
      : dividerIndex
    : -1;
  const dividerHeight = showDivider ? 44 : 0;
  const available = HEIGHT - 128 - listTop;
  const rowHeight = Math.max(
    32,
    Math.min(
      52,
      Math.floor(
        (available - 24 - dividerHeight) / Math.max(input.rows.length, 1),
      ),
    ),
  );
  const listHeight = input.rows.length * rowHeight + dividerHeight + 20;

  ctx.fillStyle = "rgba(22, 27, 34, 0.92)";
  ctx.strokeStyle = "rgba(48, 54, 61, 0.9)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(listLeft, listTop, listWidth, listHeight, 22);
  ctx.fill();
  ctx.stroke();

  input.rows.forEach((row, index) => {
    const dividerOffset = showDivider && index >= dividerAt ? dividerHeight : 0;
    const y = listTop + 10 + index * rowHeight + dividerOffset;
    const isWinner = row.memberId === input.winnerMemberId;
    const cleared = shareLine != null && row.score >= shareLine;
    if (isWinner) {
      ctx.fillStyle = "rgba(56, 139, 253, 0.16)";
      ctx.beginPath();
      ctx.roundRect(listLeft + 8, y + 2, listWidth - 16, rowHeight - 4, 12);
      ctx.fill();
    }

    const textY = y + rowHeight / 2 + 8;
    ctx.textAlign = "left";
    if (shareLine == null) {
      ctx.fillStyle = "#8b949e";
      ctx.font = "700 24px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText(`#${row.rank}`, listLeft + 24, textY);
    }

    ctx.fillStyle = isWinner ? "#f0f6fc" : cleared || shareLine == null ? "#e6edf3" : "#8b949e";
    ctx.font = isWinner
      ? "700 28px system-ui, -apple-system, Segoe UI, sans-serif"
      : "600 26px system-ui, -apple-system, Segoe UI, sans-serif";
    const nameLeft = shareLine == null ? listLeft + 100 : listLeft + 28;
    const name = truncateName(ctx, row.memberName, listWidth - (shareLine == null ? 280 : 220));
    ctx.fillText(name, nameLeft, textY);

    ctx.textAlign = "right";
    ctx.fillStyle = cleared || shareLine == null ? "#facc15" : "#f0883e";
    ctx.font = "700 26px system-ui, -apple-system, Segoe UI, sans-serif";
    const scoreLabel =
      input.scoreFormat === "tpif_delta"
        ? formatPriceIsRightVsScoreDelta(row.score, input.locale)
        : formatWheelShareScore(row.score, input.locale);
    ctx.fillText(scoreLabel, listLeft + listWidth - 24, textY);
  });

  if (showDivider && shareLine != null) {
    const dividerY = listTop + 10 + dividerAt * rowHeight;
    ctx.strokeStyle = "rgba(250, 204, 21, 0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(listLeft + 20, dividerY + dividerHeight / 2);
    ctx.lineTo(listLeft + listWidth - 20, dividerY + dividerHeight / 2);
    ctx.stroke();
    const label =
      input.shareLineLabel ??
      formatWheelShareScore(shareLine, input.locale);
    ctx.font = "700 22px system-ui, -apple-system, Segoe UI, sans-serif";
    const labelWidth = ctx.measureText(label).width + 24;
    ctx.fillStyle = "rgba(22, 27, 34, 0.96)";
    ctx.fillRect(WIDTH / 2 - labelWidth / 2, dividerY + 4, labelWidth, dividerHeight - 8);
    ctx.textAlign = "center";
    ctx.fillStyle = "#facc15";
    ctx.fillText(label, WIDTH / 2, dividerY + dividerHeight / 2 + 7);
  }

  ctx.textAlign = "center";
  return listTop + listHeight + 8;
}

export function renderConductorWheelShareCanvas(
  input: ConductorWheelShareImageInput,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not create share image canvas context");
  }

  const gradient = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  gradient.addColorStop(0, "#0d1117");
  gradient.addColorStop(0.45, "#161b22");
  gradient.addColorStop(1, "#1f1147");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const confetti = buildConfetti(
    input.names.join("|").length + input.winnerIndex * 997,
    120,
  );
  drawConfetti(ctx, confetti);

  ctx.textAlign = "center";

  ctx.fillStyle = "#8b949e";
  ctx.font = "600 34px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(input.title.toUpperCase(), WIDTH / 2, 110);

  if (input.dayLabel) {
    ctx.fillStyle = "#f0f6fc";
    ctx.font = "700 48px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillText(input.dayLabel, WIDTH / 2, 180);
  }

  if (input.vsDayLabel) {
    ctx.fillStyle = "#8b949e";
    ctx.font = "600 26px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillText(input.vsDayLabel, WIDTH / 2, 220);
  }

  const locale = input.locale ?? "en-US";
  const leaderboardRows = input.leaderboard?.rows ?? [];
  const showLeaderboard = leaderboardRows.length > 0;

  const reelNames = showLeaderboard
    ? compactReelAroundWinner(input.names, input.winnerIndex)
    : { names: input.names, winnerIndex: input.winnerIndex };

  const itemHeight = showLeaderboard ? 108 : 132;
  const reelTop = input.vsDayLabel ? 252 : 240;
  const reelWidth = 860;
  const reelLeft = (WIDTH - reelWidth) / 2;
  const reelHeight = itemHeight * reelNames.names.length;

  ctx.fillStyle = "rgba(22, 27, 34, 0.92)";
  ctx.strokeStyle = "rgba(48, 54, 61, 0.9)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(reelLeft, reelTop, reelWidth, reelHeight, 28);
  ctx.fill();
  ctx.stroke();

  const highlightTop = reelTop + reelNames.winnerIndex * itemHeight;
  ctx.fillStyle = "rgba(56, 139, 253, 0.14)";
  ctx.strokeStyle = "rgba(56, 139, 253, 0.75)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(reelLeft + 18, highlightTop + 10, reelWidth - 36, itemHeight - 20, 18);
  ctx.fill();
  ctx.stroke();

  reelNames.names.forEach((name, index) => {
    const centerY = reelTop + index * itemHeight + itemHeight / 2;
    const isWinner = index === reelNames.winnerIndex;
    ctx.fillStyle = isWinner ? "#f0f6fc" : "rgba(201, 209, 217, 0.82)";
    ctx.font = isWinner
      ? "800 58px system-ui, -apple-system, Segoe UI, sans-serif"
      : "600 40px system-ui, -apple-system, Segoe UI, sans-serif";
    const displayName = truncateName(ctx, name, reelWidth - 120);
    const nameY =
      isWinner && input.winnerScoreLabel
        ? centerY + 4
        : centerY + (isWinner ? 18 : 12);
    ctx.fillText(displayName, WIDTH / 2, nameY);
    if (isWinner && input.winnerScoreLabel) {
      ctx.fillStyle = "#facc15";
      ctx.font = "700 28px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText(input.winnerScoreLabel, WIDTH / 2, nameY + 36);
    }
  });

  const fade = ctx.createLinearGradient(0, reelTop, 0, reelTop + reelHeight);
  fade.addColorStop(0, "rgba(13, 17, 23, 0.82)");
  fade.addColorStop(0.22, "rgba(13, 17, 23, 0)");
  fade.addColorStop(0.78, "rgba(13, 17, 23, 0)");
  fade.addColorStop(1, "rgba(13, 17, 23, 0.82)");
  ctx.fillStyle = fade;
  ctx.fillRect(reelLeft, reelTop, reelWidth, reelHeight);

  let contentY = reelTop + reelHeight + 62;
  if (input.eligibilityLine) {
    ctx.fillStyle = "#79c0ff";
    ctx.font = "600 34px system-ui, -apple-system, Segoe UI, sans-serif";
    contentY = wrapCanvasText(
      ctx,
      input.eligibilityLine,
      WIDTH / 2,
      contentY,
      WIDTH - 140,
      44,
    ) + 12;
  }

  if (showLeaderboard && input.leaderboard) {
    contentY = drawShareLeaderboard(ctx, {
      title: input.leaderboard.title,
      winnerMemberId: input.leaderboard.winnerMemberId,
      rows: leaderboardRows,
      locale,
      top: contentY + 8,
      scoreFormat: input.leaderboard.scoreFormat,
      shareLine: input.leaderboard.shareLine,
      shareLineLabel: input.leaderboard.shareLineLabel,
    });
  }

  if (input.statsLine) {
    ctx.fillStyle = "#8b949e";
    ctx.font = "500 28px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillText(input.statsLine, WIDTH / 2, Math.min(contentY + 28, HEIGHT - 72));
  }

  drawConfetti(ctx, confetti.slice(0, 40));

  ctx.fillStyle = "rgba(139, 148, 158, 0.75)";
  ctx.font = "500 24px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText("Alliance HQ", WIDTH / 2, HEIGHT - 48);

  return canvas;
}

export async function renderConductorWheelSharePngBlob(
  input: ConductorWheelShareImageInput,
): Promise<Blob> {
  const canvas = renderConductorWheelShareCanvas(input);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        reject(new Error("Share image export returned empty blob"));
      },
      "image/png",
      1,
    );
  });
}

export function downloadConductorWheelSharePng(
  blob: Blob,
  filename: string,
): void {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(href);
}

/** Copy a PNG blob to the system clipboard (image/png). */
export async function copyConductorWheelSharePngToClipboard(
  blob: Blob,
): Promise<void> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === "undefined"
  ) {
    throw new Error("Clipboard image copy is unavailable");
  }
  // Safari prefers a Promise-valued ClipboardItem payload.
  await navigator.clipboard.write([
    new ClipboardItem({
      "image/png": Promise.resolve(blob),
    }),
  ]);
}
