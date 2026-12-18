export const TRAIN_TRACKS = [1, 2] as const;

export type TrainTrack = (typeof TRAIN_TRACKS)[number];

export const DEFAULT_TRAIN_TRACK: TrainTrack = 1;

/** Omitted or unrecognized values stay on track 1 so existing callers keep working. */
export function parseTrainTrack(value: unknown): TrainTrack {
  if (value === 2 || value === "2") return 2;
  return DEFAULT_TRAIN_TRACK;
}

/** Minutes after midnight, server time. Track 1 is reset; track 2 is noon. */
export const DEFAULT_TRACK_DEPART_MINUTES: Record<TrainTrack, number> = {
  1: 0,
  2: 12 * 60,
};

export type TrackDepartMinutes = Record<TrainTrack, number>;

export function defaultTrackDepartMinutes(): TrackDepartMinutes {
  return { ...DEFAULT_TRACK_DEPART_MINUTES };
}

export function clampTrackDepartMinutes(value: unknown, fallback: number): number {
  const minutes = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 23 * 60 + 59) {
    return fallback;
  }
  return minutes;
}

/** 24-hour server time, such as 00:00 or 12:00. */
export function formatTrackDepartTime(minutes: number): string {
  const clamped = clampTrackDepartMinutes(minutes, 0);
  const hours = Math.floor(clamped / 60);
  const remainder = clamped % 60;
  return `${String(hours).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

/** Clock face index 0 is 12, at the top, then 1 through 11 clockwise. */
export function hourFromClockFace(faceIndex: number, afternoon: boolean): number {
  const index = ((faceIndex % 12) + 12) % 12;
  const hour12 = index === 0 ? 0 : index;
  return hour12 + (afternoon ? 12 : 0);
}

/** Five-minute marks: 0 at the top, then 5, 10, … clockwise. */
export function minuteFromClockFace(faceIndex: number): number {
  const index = ((faceIndex % 12) + 12) % 12;
  return index * 5;
}

export function parseTrackDepartTimeInput(value: string): number | null {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}
