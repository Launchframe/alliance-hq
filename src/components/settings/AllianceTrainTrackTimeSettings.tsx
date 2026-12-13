"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { ServerTimeClockPicker } from "@/components/settings/ServerTimeClockPicker";
import { Button } from "@/components/ui/button";
import { allianceTrainTrackTimesApiPath } from "@/lib/alliance/alliance-settings-path.shared";
import { preventDefaultFormSubmit } from "@/lib/client/form-enter-submit.shared";
import {
  parseTrackDepartTimeInput,
  TRAIN_TRACKS,
} from "@/lib/trains/track.shared";

export function AllianceTrainTrackTimeSettings({
  allianceTag,
}: {
  allianceTag: string;
}) {
  const t = useTranslations("settings.trains.trackTimes");
  const tTracks = useTranslations("trains.tracks");
  const [times, setTimes] = useState({ track1: "00:00", track2: "12:00" });
  const [canManage, setCanManage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadedTag, setLoadedTag] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loading = loadedTag !== allianceTag;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(allianceTrainTrackTimesApiPath(allianceTag));
        const body = (await res.json()) as {
          track1?: string;
          track2?: string;
          canManage?: boolean;
        };
        if (!res.ok) {
          if (!cancelled) {
            setError(t("loadFailed"));
            setLoadedTag(allianceTag);
          }
          return;
        }
        if (!cancelled) {
          setTimes({
            track1: body.track1 ?? "00:00",
            track2: body.track2 ?? "12:00",
          });
          setCanManage(body.canManage === true);
          setError(null);
          setLoadedTag(allianceTag);
        }
      } catch {
        if (!cancelled) {
          setError(t("loadFailed"));
          setLoadedTag(allianceTag);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [allianceTag, t]);

  const save = async () => {
    if (
      parseTrackDepartTimeInput(times.track1) == null ||
      parseTrackDepartTimeInput(times.track2) == null
    ) {
      setError(t("saveFailed"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(allianceTrainTrackTimesApiPath(allianceTag), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(times),
      });
      const body = (await res.json()) as { track1?: string; track2?: string };
      if (!res.ok) {
        setError(t("saveFailed"));
        return;
      }
      setTimes({
        track1: body.track1 ?? times.track1,
        track2: body.track2 ?? times.track2,
      });
    } catch {
      setError(t("saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-hq-border bg-hq-surface p-6">
      <h2 className="text-lg font-semibold text-hq-fg">{t("title")}</h2>
      <p className="mt-1 text-sm text-hq-fg-muted">{t("description")}</p>
      {loading ? (
        <p className="mt-4 text-sm text-hq-fg-muted">{t("loading")}</p>
      ) : (
        <form
          className="mt-4 space-y-4"
          onSubmit={(event) => {
            preventDefaultFormSubmit(event);
            void save();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {TRAIN_TRACKS.map((track) => {
              const key = track === 1 ? "track1" : "track2";
              return (
                <ServerTimeClockPicker
                  key={track}
                  label={tTracks("weekRow", { n: track })}
                  value={times[key]}
                  disabled={!canManage || busy}
                  testId={`train-track-time-${track}`}
                  onChange={(next) =>
                    setTimes((current) => ({ ...current, [key]: next }))
                  }
                />
              );
            })}
          </div>
          <p className="text-sm text-hq-fg-muted">{t("serverTimeHint")}</p>
          {error ? (
            <p className="text-sm text-red-400" role="alert">
              {error}
            </p>
          ) : null}
          {!canManage ? (
            <p className="text-sm text-hq-fg-muted">{t("adminsOnly")}</p>
          ) : null}
          <Button type="submit" disabled={!canManage || busy}>
            {busy ? t("saving") : t("save")}
          </Button>
        </form>
      )}
    </section>
  );
}
