"use client";

import { useMemo, useState } from "react";

import {
  formatTrackDepartTime,
  hourFromClockFace,
  minuteFromClockFace,
  parseTrackDepartTimeInput,
} from "@/lib/trains/track.shared";

const FACE = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTE_FACE = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

function facePosition(index: number, radius: number) {
  const angle = (index / 12) * 2 * Math.PI - Math.PI / 2;
  return {
    x: 60 + radius * Math.cos(angle),
    y: 60 + radius * Math.sin(angle),
  };
}

export function ServerTimeClockPicker({
  value,
  onChange,
  label,
  disabled = false,
  testId,
  defaultOpen = false,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  disabled?: boolean;
  testId: string;
  /** Open the clock face on mount (inline editors). */
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [mode, setMode] = useState<"hour" | "minute">("hour");
  const minutes = parseTrackDepartTimeInput(value) ?? 0;
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const afternoon = hour >= 12;
  const faceIndex = hour % 12;
  const minuteIndex = Math.round(minute / 5) % 12;

  const handTarget = useMemo(() => {
    return facePosition(mode === "hour" ? faceIndex : minuteIndex, 30);
  }, [faceIndex, minuteIndex, mode]);

  function commit(nextHour: number, nextMinute: number) {
    onChange(formatTrackDepartTime(nextHour * 60 + nextMinute));
  }

  function selectHour(index: number) {
    commit(hourFromClockFace(index, afternoon), minute);
    setMode("minute");
  }

  function selectMinute(index: number) {
    commit(hour, minuteFromClockFace(index));
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-hq-fg">{label}</p>
      <button
        type="button"
        disabled={disabled}
        data-testid={testId}
        onClick={() => {
          setMode("hour");
          setOpen((current) => !current);
        }}
        className="w-full rounded-lg border border-hq-border bg-hq-canvas px-3 py-2 text-left font-mono text-lg tabular-nums text-hq-fg hover:border-hq-accent disabled:cursor-not-allowed disabled:opacity-60"
      >
        {formatTrackDepartTime(minutes)}
      </button>
      {open && !disabled ? (
        <div className="rounded-xl border border-hq-border bg-hq-canvas p-3">
          <div className="mb-2 flex items-center justify-center gap-1 font-mono text-2xl tabular-nums">
            <button
              type="button"
              onClick={() => setMode("hour")}
              className={`rounded-md px-2 py-0.5 ${
                mode === "hour" ? "bg-hq-accent text-white" : "text-hq-fg"
              }`}
            >
              {formatTrackDepartTime(minutes).slice(0, 2)}
            </button>
            <span className="text-hq-fg-muted">:</span>
            <button
              type="button"
              onClick={() => setMode("minute")}
              className={`rounded-md px-2 py-0.5 ${
                mode === "minute" ? "bg-hq-accent text-white" : "text-hq-fg"
              }`}
            >
              {formatTrackDepartTime(minutes).slice(3)}
            </button>
          </div>
          <svg viewBox="0 0 120 120" className="mx-auto h-52 w-52 text-hq-fg">
            <circle
              cx="60"
              cy="60"
              r="56"
              className="fill-hq-surface stroke-hq-border"
              strokeWidth="1.5"
            />
            {(mode === "hour" ? FACE : MINUTE_FACE).map((mark, index) => {
              const { x, y } = facePosition(index, 44);
              const selected =
                mode === "hour" ? faceIndex === index : minuteIndex === index;
              return (
                <g
                  key={mark}
                  onClick={() =>
                    mode === "hour" ? selectHour(index) : selectMinute(index)
                  }
                  style={{ cursor: "pointer" }}
                >
                  <circle
                    cx={x}
                    cy={y}
                    r={selected ? 12 : 10}
                    className={selected ? "fill-hq-accent" : "fill-hq-surface-muted"}
                  />
                  <text
                    x={x}
                    y={y + 4}
                    textAnchor="middle"
                    className={`text-[10px] ${selected ? "fill-white" : "fill-hq-fg"}`}
                    style={{ pointerEvents: "none" }}
                  >
                    {mode === "hour" ? mark : String(mark).padStart(2, "0")}
                  </text>
                </g>
              );
            })}
            <line
              x1="60"
              y1="60"
              x2={handTarget.x}
              y2={handTarget.y}
              className="text-hq-accent"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle cx="60" cy="60" r="3.5" className="fill-hq-accent" />
          </svg>
          {mode === "hour" ? (
            <div className="mt-2 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => commit(hour % 12, minute)}
                className={`rounded-md px-3 py-1 text-xs font-medium ${
                  afternoon
                    ? "bg-hq-surface-muted text-hq-fg-muted"
                    : "bg-hq-accent text-white"
                }`}
              >
                0–11
              </button>
              <button
                type="button"
                onClick={() => commit((hour % 12) + 12, minute)}
                className={`rounded-md px-3 py-1 text-xs font-medium ${
                  afternoon
                    ? "bg-hq-accent text-white"
                    : "bg-hq-surface-muted text-hq-fg-muted"
                }`}
              >
                12–23
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
