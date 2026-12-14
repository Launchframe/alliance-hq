"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { ServerTimeClockPicker } from "@/components/settings/ServerTimeClockPicker";
import {
  formatTrackDepartTime,
  parseTrackDepartTimeInput,
  type TrainTrack,
} from "@/lib/trains/track.shared";

type Props = {
  track: TrainTrack;
  minutes: number;
  canEdit: boolean;
  busy?: boolean;
  onSave: (track: TrainTrack, nextMinutes: number) => Promise<boolean>;
};

export function TrackDepartTimeButton({
  track,
  minutes,
  canEdit,
  busy = false,
  onSave,
}: Props) {
  const tCommon = useTranslations("common");
  const tTracks = useTranslations("trains.tracks");
  const tTimes = useTranslations("settings.trains.trackTimes");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(formatTrackDepartTime(minutes));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setError(null);
        setDraft(formatTrackDepartTime(minutes));
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [minutes, open]);

  if (!canEdit) {
    return (
      <span className="font-mono tabular-nums text-hq-fg-muted">
        {formatTrackDepartTime(minutes)}
      </span>
    );
  }

  return (
    <div className="relative inline-block" ref={panelRef}>
      <button
        type="button"
        disabled={busy || saving}
        data-testid={`trains-track-depart-time-${track}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          setError(null);
          setDraft(formatTrackDepartTime(minutes));
          setOpen((current) => !current);
        }}
        className="font-mono tabular-nums text-hq-accent underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
      >
        {formatTrackDepartTime(minutes)}
      </button>
      {open ? (
        <div
          className="absolute left-0 top-full z-40 mt-2 w-[min(100vw-2rem,18rem)] rounded-xl border border-hq-border bg-hq-surface p-3 shadow-xl"
          role="dialog"
          aria-label={tTracks("weekRow", { n: track })}
        >
          <ServerTimeClockPicker
            label={tTracks("weekRow", { n: track })}
            value={draft}
            defaultOpen
            disabled={saving}
            testId={`trains-track-depart-clock-${track}`}
            onChange={setDraft}
          />
          {error ? (
            <p className="mt-2 text-sm text-hq-warning" role="alert">
              {error}
            </p>
          ) : null}
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setOpen(false);
                setError(null);
                setDraft(formatTrackDepartTime(minutes));
              }}
              className="rounded-lg border border-hq-border px-3 py-1.5 text-sm text-hq-fg hover:bg-hq-canvas disabled:opacity-50"
            >
              {tCommon("cancel")}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                const next = parseTrackDepartTimeInput(draft);
                if (next == null) {
                  setError(tTimes("saveFailed"));
                  return;
                }
                setSaving(true);
                setError(null);
                void onSave(track, next).then((ok) => {
                  setSaving(false);
                  if (ok) {
                    setOpen(false);
                  } else {
                    setError(tTimes("saveFailed"));
                  }
                });
              }}
              className="rounded-lg bg-hq-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {saving ? tTimes("saving") : tTimes("save")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
