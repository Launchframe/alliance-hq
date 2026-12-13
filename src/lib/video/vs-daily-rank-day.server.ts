import "server-only";

import sharp from "sharp";

import { runTesseract } from "@/lib/members/roster-ocr/tesseract";
import {
  classifyDailyRankHeader,
  parseRankDayLabel,
  parseRankToggle,
  rankDayLabelsInText,
  rankTabSlots,
  type DailyRankClassification,
  type RankDayLabelHit,
} from "@/lib/video/vs-daily-rank-day.shared";

const HEADER_CROP_FRACTION = 0.36;
const LIGHT_BACKGROUND = 150;

export async function backgroundLuminance(
  image: Buffer,
  box: { x0: number; x1: number; y0: number; y1: number },
): Promise<number | null> {
  const meta = await sharp(image).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width < 2 || height < 2) return null;
  const left = Math.max(0, Math.floor(box.x0));
  const top = Math.max(0, Math.floor(box.y0));
  const right = Math.min(width, Math.ceil(box.x1));
  const bottom = Math.min(height, Math.ceil(box.y1));
  if (right - left < 2 || bottom - top < 2) return null;
  const raw = await sharp(image)
    .extract({ left, top, width: right - left, height: bottom - top })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let lightSum = 0;
  let lightCount = 0;
  let allSum = 0;
  const channels = raw.info.channels;
  for (let index = 0; index < raw.info.width * raw.info.height; index += 1) {
    const offset = index * channels;
    const red = raw.data[offset] ?? 0;
    const green = raw.data[offset + 1] ?? 0;
    const blue = raw.data[offset + 2] ?? 0;
    const luminance = (red + green + blue) / 3;
    allSum += luminance;
    if (Math.min(red, green, blue) >= LIGHT_BACKGROUND) {
      lightSum += luminance;
      lightCount += 1;
    }
  }
  const pixels = raw.info.width * raw.info.height;
  if (pixels === 0) return null;
  if (lightCount >= pixels * 0.25) return lightSum / lightCount;
  return allSum / pixels;
}

export async function detectDailyRankDay(image: Buffer): Promise<DailyRankClassification> {
  const prepared = await sharp(image, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize({ width: 900, withoutEnlargement: true })
    .png()
    .toBuffer();
  const meta = await sharp(prepared).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width < 40 || height < 40) return { status: "undetected" };
  const cropHeight = Math.max(24, Math.min(height, Math.round(height * HEADER_CROP_FRACTION)));
  const header = await sharp(prepared)
    .extract({ left: 0, top: 0, width, height: cropHeight })
    .png()
    .toBuffer();
  const lines = await runTesseract(header, { tesseractPsm: 6, minWordConfidence: 0 });
  const menuText = lines.map((line) => line.text).join("\n");
  const hits: RankDayLabelHit[] = [];
  let dailyBox: RankDayLabelHit | null = null;
  let weeklyBox: RankDayLabelHit | null = null;
  for (const line of lines) {
    if (!line.bbox) continue;
    const folded = line.text.toLowerCase();
    const toggle = /\bdaily\b/.test(folded) && /\bweekly\b/.test(folded) ? null : parseRankToggle(line.text);
    const box = {
      day: 1 as const,
      x0: line.bbox.x0,
      x1: line.bbox.x1,
      y0: line.bbox.y0,
      y1: line.bbox.y1,
    };
    if (toggle === "daily" && !dailyBox) dailyBox = box;
    if (toggle === "weekly" && !weeklyBox) weeklyBox = box;
    const labels = rankDayLabelsInText(line.text);
    if (labels.length > 1 && line.bbox) {
      const span = line.bbox.x1 - line.bbox.x0;
      const width = Math.max(line.text.length, 1);
      for (const label of labels) {
        hits.push({
          day: label.day,
          x0: line.bbox.x0 + (label.start / width) * span,
          x1: line.bbox.x0 + (label.end / width) * span,
          y0: line.bbox.y0,
          y1: line.bbox.y1,
        });
      }
    } else if (labels.length === 1) {
      hits.push({ ...box, day: labels[0]!.day });
    }
  }
  const dailyToggleLuminance = dailyBox ? await backgroundLuminance(header, dailyBox) : null;
  const weeklyToggleLuminance = weeklyBox ? await backgroundLuminance(header, weeklyBox) : null;
  const slots = rankTabSlots(hits);
  if (!slots) {
    return classifyDailyRankHeader({
      menuText,
      dailyToggleLuminance,
      weeklyToggleLuminance,
      slotLuminance: [],
      slotLabel: [],
    });
  }
  const slotLuminance: number[] = [];
  const slotLabel: Array<ReturnType<typeof parseRankDayLabel>> = [];
  for (const slot of slots) {
    const luminance = await backgroundLuminance(header, slot);
    slotLuminance.push(luminance ?? 0);
    let fromCrop: ReturnType<typeof parseRankDayLabel> = null;
    try {
      const left = Math.max(0, Math.floor(slot.x0));
      const top = Math.max(0, Math.floor(slot.y0));
      const crop = await sharp(header)
        .extract({
          left,
          top,
          width: Math.max(2, Math.min(width - left, Math.ceil(slot.x1) - left)),
          height: Math.max(2, Math.min(cropHeight - top, Math.ceil(slot.y1) - top)),
        })
        .png()
        .toBuffer();
      const slotLines = await runTesseract(crop, { tesseractPsm: 7, minWordConfidence: 0 });
      fromCrop = slotLines.map((line) => parseRankDayLabel(line.text)).find((day) => day != null) ?? null;
    } catch {
      fromCrop = null;
    }
    const fromHeader =
      hits.find((hit) => {
        const center = (hit.x0 + hit.x1) / 2;
        return center >= slot.x0 && center < slot.x1;
      })?.day ?? null;
    slotLabel.push(fromCrop ?? fromHeader);
  }
  return classifyDailyRankHeader({
    menuText,
    dailyToggleLuminance,
    weeklyToggleLuminance,
    slotLuminance,
    slotLabel,
  });
}
