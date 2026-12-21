"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { AppSelect } from "@/components/ui/AppSelect";
import {
  DayCoverageNotice,
  useDayCoverage,
} from "@/components/video/DayCoverageNotice";
import { dayCoverageHasNotice } from "@/lib/video/day-coverage.shared";
import { screenshotDropOffersDrag } from "@/lib/video/screenshot-drop.shared";
import {
  FORM_SUBMIT_ENTER_KEY_HINT,
  preventDefaultFormSubmit,
} from "@/lib/client/form-enter-submit.shared";
import { uploadVideoFile, type UploadConfig } from "@/lib/video/client-upload";
import {
  availableVsWeekDays,
  dayNumberFromRecordedDate,
  listRecentVsWeekStarts,
  recordedDateForWeekDay,
  sortRowsByDayNumber,
  previewDialogKeyAction,
  validateUniqueDayNumbers,
  vsWeekdayLongName,
  VS_WEEK_BATCH_MAX_FILES,
  type VsDayProbe,
} from "@/lib/video/vs-week-batch.shared";
import {
  distinctOpponentTags,
  interpretDailyDuel,
  matchPreviousOpponent,
  type InterpretedDailyDuel,
  type PreviousOpponent,
} from "@/lib/vs-performance/vs-batch-duel.shared";
import { parseLocalizedVsTotal, type VsOutcome } from "@/lib/vs-performance/match-results.shared";
import { VsPerformanceError } from "@/lib/vs-performance/weekly-plan.shared";
import type { VsCaptureCandidate } from "@/lib/vs-performance/vs-capture.shared";
import type { VsWeekDayNumber } from "@/lib/trains/vs-week-days.shared";
import type { VsWeekPayload } from "@/lib/vs-performance/weekly-view.shared";

type VideoRow = {
  key: string;
  file: File | null;
  fileName: string;
  jobId: string | null;
  dayNumber: VsWeekDayNumber | null;
  probe: VsDayProbe | null;
  preview: string | null;
  detecting: boolean;
};

type ShotRow = {
  key: string;
  fileName: string;
  dayNumber: VsWeekDayNumber | null;
  interpreted: InterpretedDailyDuel | null;
  error: string | null;
};

type ManualDay = { outcome: "" | "won" | "lost"; ourScore: string; theirScore: string };

const emptyManual = (): ManualDay[] =>
  Array.from({ length: 6 }, () => ({ outcome: "", ourScore: "", theirScore: "" }));

function droppedScreenshotFiles(files: FileList): File[] {
  return Array.from(files).filter((file) =>
    file.type === "image/png"
    || file.type === "image/jpeg"
    || /\.(png|jpe?g)$/i.test(file.name),
  );
}

export function VsWeekBatchUpload(props: {
  uploadConfig: UploadConfig | null;
  canProcess: boolean;
  onEnqueued?: () => void;
  allianceTag: string | null;
  initialJobIds?: string[];
  disabled?: boolean;
  onPersistedJobIds?: (jobIds: string[]) => void;
}) {
  const t = useTranslations("video.batch");
  const tc = useTranslations("common");
  const tReview = useTranslations("videoReview");
  const tResults = useTranslations("vsPerformance.results");
  const tReport = useTranslations("vsPerformance.report");
  const locale = useLocale();
  const errorRef = useRef<HTMLParagraphElement | null>(null);
  const [weekStart, setWeekStart] = useState(() => listRecentVsWeekStarts()[0] ?? "");
  const [videos, setVideos] = useState<VideoRow[]>([]);
  const [shots, setShots] = useState<ShotRow[]>([]);
  const [manualEntry, setManualEntry] = useState(false);
  const [tag, setTag] = useState("");
  const [name, setName] = useState("");
  const [server, setServer] = useState("");
  const [opponentLocked, setOpponentLocked] = useState(false);
  const [opponentUnlockEdit, setOpponentUnlockEdit] = useState(false);
  const [manualDays, setManualDays] = useState<ManualDay[]>(emptyManual);
  const [opponents, setOpponents] = useState<PreviousOpponent[]>([]);
  const [known, setKnown] = useState(false);
  const [appliedOpponent, setAppliedOpponent] = useState<{
    tag: string;
    opponentKey: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);
  const [readyJobIds, setReadyJobIds] = useState<string[]>([]);
  const [processing, setProcessing] = useState(false);
  const shotInputRef = useRef<HTMLInputElement | null>(null);
  const shotInputId = useId();
  const [shotDragOver, setShotDragOver] = useState(false);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const videoPreviewUrlRef = useRef<string | null>(null);
  const previewDialogRef = useRef<HTMLDivElement | null>(null);
  const previewOpenerRef = useRef<HTMLElement | null>(null);
  const announcedJobIds = useRef(false);
  const offersScreenshotDrag = useSyncExternalStore(
    () => () => {},
    () => screenshotDropOffersDrag({
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints,
      platform: navigator.platform,
    }),
    () => false,
  );

  const weeks = useMemo(() => listRecentVsWeekStarts(), []);
  const dayCoverage = useDayCoverage(
    weekStart
      ? new URLSearchParams({
          scoreTarget: "vs-performance",
          weekStart,
        }).toString()
      : null,
  );
  function coverageForDay(dayNumber: number | null) {
    if (!dayNumber || dayNumber < 1 || dayNumber > 6 || !weekStart) return null;
    return dayCoverage[recordedDateForWeekDay(weekStart, dayNumber as VsWeekDayNumber)] ?? null;
  }
  const dayOptionsFor = (taken: Array<number | null>, current: number | null) =>
    availableVsWeekDays(taken, current).map((day) => ({
      value: String(day),
      label: t("dayOption", { day: String(day), name: vsWeekdayLongName(day, locale) }),
    }));

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  useEffect(() => {
    void fetch("/api/vs-performance/matchup/opponents")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { opponents?: PreviousOpponent[] } | null) => {
        if (Array.isArray(data?.opponents)) setOpponents(data.opponents);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!weekStart) return;
    let cancelled = false;
    void fetch(
      `/api/vs-performance/week?weekStart=${encodeURIComponent(weekStart)}`,
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((week: VsWeekPayload | null) => {
        if (cancelled) return;
        const m = week?.matchup;
        if (
          !m ||
          (m.opponentName == null &&
            m.opponentTag == null &&
            m.opponentServer == null)
        ) {
          setTag("");
          setName("");
          setServer("");
          setOpponentLocked(false);
          setOpponentUnlockEdit(false);
          setKnown(false);
          return;
        }
        setTag(m.opponentTag ?? "");
        setName(m.opponentName ?? "");
        setServer(m.opponentServer != null ? String(m.opponentServer) : "");
        setOpponentLocked(true);
        setOpponentUnlockEdit(false);
        setManualEntry(true);
        setKnown(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [weekStart]);

  useEffect(() => {
    const ids = props.initialJobIds?.filter(Boolean) ?? [];
    if (ids.length === 0) return;
    void fetch(`/api/tools/video-upload/batch?jobIds=${encodeURIComponent(ids.join(","))}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { jobs?: Array<{ jobId: string; fileName: string | null; probe: VsDayProbe | null; preview?: string | null; recordedDate: string | null }> } | null) => {
        if (!data?.jobs) return;
        setVideos((current) => current.length > 0 ? current : data.jobs!.map((job) => ({
            key: job.jobId,
            file: null,
            fileName: job.fileName ?? job.jobId,
            jobId: job.jobId,
            dayNumber: dayNumberFromRecordedDate(job.recordedDate) ?? (job.probe?.status === "detected" ? job.probe.dayNumber : null),
            probe: job.probe,
            preview: job.preview ? `data:image/jpeg;base64,${job.preview}` : null,
            detecting: false,
          })));
      })
      .catch(() => undefined);
  }, [props.initialJobIds]);

  function applyKnown(nextTag: string) {
    if (opponentLocked && !opponentUnlockEdit) return;
    setTag(nextTag);
    const match = matchPreviousOpponent(nextTag, opponents);
    setKnown(match != null);
    if (match) {
      setName(match.name ?? "");
      setServer(match.server != null ? String(match.server) : "");
    }
  }

  async function detectJob(jobId: string): Promise<{ probe: VsDayProbe | null; preview: string | null }> {
    const res = await fetch(`/api/tools/video-upload/${jobId}/detect-vs-day`, { method: "POST" });
    const data = (await res.json()) as { probe?: VsDayProbe; preview?: string | null; error?: string };
    if (!res.ok) throw new Error(data.error ?? t("detectFailed"));
    return {
      probe: data.probe ?? null,
      preview: data.preview ? `data:image/jpeg;base64,${data.preview}` : null,
    };
  }

  const onPersistedJobIds = props.onPersistedJobIds;
  const persistedJobKey = videos.flatMap((video) => (video.jobId ? [video.jobId] : [])).join(",");

  useEffect(() => {
    if (!persistedJobKey && !announcedJobIds.current) return;
    announcedJobIds.current = persistedJobKey.length > 0;
    onPersistedJobIds?.(persistedJobKey ? persistedJobKey.split(",") : []);
  }, [onPersistedJobIds, persistedJobKey]);

  function openVideoPreview(file: File) {
    previewOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setVideoPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      const url = URL.createObjectURL(file);
      videoPreviewUrlRef.current = url;
      return url;
    });
  }

  function closeVideoPreview() {
    setVideoPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      videoPreviewUrlRef.current = null;
      return null;
    });
    previewOpenerRef.current?.focus();
    previewOpenerRef.current = null;
  }

  useEffect(() => () => {
    if (videoPreviewUrlRef.current) {
      URL.revokeObjectURL(videoPreviewUrlRef.current);
      videoPreviewUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!videoPreviewUrl) return;
    const dialog = previewDialogRef.current;
    if (!dialog) return;
    const focusable = () => [...dialog.querySelectorAll<HTMLElement>("button, video, a[href], [tabindex]:not([tabindex='-1'])")]
      .filter((element) => !element.hasAttribute("disabled"));
    const initial = focusable();
    (initial[0] ?? dialog).focus();
    const onKeyDown = (event: KeyboardEvent) => {
      const items = focusable();
      const active = document.activeElement;
      const action = previewDialogKeyAction({
        key: event.key,
        shiftKey: event.shiftKey,
        activeInside: active instanceof Node && dialog.contains(active),
        activeIsFirst: items.length === 0 || active === items[0],
        activeIsLast: items.length === 0 || active === items[items.length - 1],
      });
      if (action !== "close") return;
      event.preventDefault();
      event.stopPropagation();
      closeVideoPreview();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [videoPreviewUrl]);

  async function onVideos(list: File[]) {
    const next = list.slice(0, VS_WEEK_BATCH_MAX_FILES).map((file) => ({
      key: `${file.name}-${file.size}-${file.lastModified}`,
      file,
      fileName: file.name,
      jobId: null,
      dayNumber: null,
      probe: null,
      preview: null,
      detecting: false,
    }));
    setVideos(next);
    setQueued(false);
    setReadyJobIds([]);
  }

  async function onShots(list: File[]) {
    const chosen = list.slice(0, VS_WEEK_BATCH_MAX_FILES);
    setShots(chosen.map((file) => ({
      key: `${file.name}-${file.size}`,
      fileName: file.name,
      dayNumber: null,
      interpreted: null,
      error: null,
    })));
    for (const file of chosen) {
      const key = `${file.name}-${file.size}`;
      const body = new FormData();
      body.set("image", file);
      try {
        const res = await fetch("/api/vs-performance/capture/daily-batch", { method: "POST", body });
        const data = (await res.json()) as {
          candidate?: VsCaptureCandidate;
          leftLabel?: "defeat" | "victory" | null;
          rightLabel?: "defeat" | "victory" | null;
          code?: string;
        };
        if (!res.ok || !data.candidate) {
          setShots((rows) => rows.map((row) => row.key === key ? { ...row, error: t("notDuelThemes") } : row));
          continue;
        }
        const interpreted = interpretDailyDuel({
          candidate: data.candidate,
          leftLabel: data.leftLabel ?? null,
          rightLabel: data.rightLabel ?? null,
          ourTag: props.allianceTag,
        });
        setShots((rows) => rows.map((row) => row.key === key ? {
          ...row,
          interpreted,
          dayNumber: interpreted.recognized ? interpreted.day : null,
          error: interpreted.recognized ? null : t("notDuelThemes"),
        } : row));
      } catch {
        setShots((rows) => rows.map((row) => row.key === key ? { ...row, error: t("notDuelThemes") } : row));
      }
    }
  }

  const detectedOpponentTag = useMemo(() => {
    const tags = distinctOpponentTags(
      shots.map((shot) => shot.interpreted?.opponentTag ?? null),
    );
    return tags.length === 1 ? tags[0] : null;
  }, [shots]);
  const opponentKey = opponents
    .map((opponent) => `${opponent.tag}:${opponent.server ?? ""}:${opponent.name ?? ""}`)
    .join("|");
  if (
    detectedOpponentTag &&
    !(opponentLocked && !opponentUnlockEdit) &&
    (appliedOpponent?.tag !== detectedOpponentTag ||
      appliedOpponent.opponentKey !== opponentKey)
  ) {
    setAppliedOpponent({ tag: detectedOpponentTag, opponentKey });
    setTag(detectedOpponentTag);
    const match = matchPreviousOpponent(detectedOpponentTag, opponents);
    setKnown(match != null);
    if (match) {
      setName(match.name ?? "");
      setServer(match.server != null ? String(match.server) : "");
    }
  }

  async function saveMatchup(): Promise<true | false | "forbidden"> {
    const usingShots = shots.length > 0;
    const manualFilled = manualEntry && manualDays.some((day) => day.outcome || day.ourScore || day.theirScore);
    if (!usingShots && !manualFilled && !(manualEntry && tag.trim())) return true;
    if (manualEntry) {
      const oneSided = manualDays.some((day) => {
        const ours = day.ourScore.trim();
        const theirs = day.theirScore.trim();
        return (ours.length > 0) !== (theirs.length > 0);
      });
      if (oneSided) {
        setError(t("bothScores"));
        return false;
      }
    }
    if (!tag.trim()) {
      setError(t("matchupHint"));
      return false;
    }
    if (usingShots) {
      const shotDays = validateUniqueDayNumbers(shots.map((shot) => shot.dayNumber));
      if (shotDays === "missing") {
        setError(t("screenshotMissing"));
        return false;
      }
      if (shotDays === "duplicate") {
        setError(t("screenshotDuplicate"));
        return false;
      }
      if (shots.some((shot) => shot.interpreted?.labelDisagrees)) {
        setError(t("resultMismatch"));
        return false;
      }
      if (shots.some((shot) => shot.interpreted && !shot.interpreted.ourSide)) {
        setError(t("sideUnknown"));
        return false;
      }
      if (shots.some((shot) => shot.interpreted?.outcome === "unconfirmed")) {
        setError(t("resultMismatch"));
        return false;
      }
      const tags = distinctOpponentTags(shots.map((shot) => shot.interpreted?.opponentTag ?? null));
      if (tags.length > 1) {
        setError(t("opponentMismatch"));
        return false;
      }
    }

    const weekRes = await fetch(`/api/vs-performance/week?weekStart=${encodeURIComponent(weekStart)}`);
    if (weekRes.status === 403) return "forbidden";
    if (!weekRes.ok) {
      setError(t("detectFailed"));
      return false;
    }
    const week = (await weekRes.json()) as VsWeekPayload;
    const serverNumber = server.trim() === "" ? null : Number(server.trim());
    const identity = await fetch("/api/vs-performance/matchup", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        weekStart,
        opponentName: name.trim() || null,
        opponentTag: tag.trim(),
        opponentServer: serverNumber != null && Number.isInteger(serverNumber) ? serverNumber : null,
        expectedVersion: week.matchup?.version ?? 0,
        scope: week.scope,
      }),
    });
    const identityBody = (await identity.json()) as { id?: string; week?: VsWeekPayload; code?: string };
    if (identity.status === 403) return "forbidden";
    if (!identity.ok || !identityBody.week?.matchup) {
      setError(t("resultMismatch"));
      return false;
    }
    const matchup = identityBody.week.matchup;
    const dayRows: Array<{ date: string; ourScore: string | null; opponentScore: string | null; outcome: VsOutcome | null; version: number }> = [];
    if (usingShots) {
      for (const shot of shots) {
        if (!shot.dayNumber || !shot.interpreted || shot.interpreted.outcome === "unconfirmed") continue;
        const date = recordedDateForWeekDay(weekStart, shot.dayNumber);
        const saved = matchup.days.find((day) => day.recordedDate === date);
        dayRows.push({
          date,
          ourScore: shot.interpreted.ourScore,
          opponentScore: shot.interpreted.opponentScore,
          outcome: shot.interpreted.outcome === "pending" ? null : shot.interpreted.outcome,
          version: saved?.version ?? 0,
        });
      }
    }
    if (manualEntry) {
      manualDays.forEach((day, index) => {
        if (!day.outcome && !day.ourScore && !day.theirScore) return;
        const date = recordedDateForWeekDay(weekStart, (index + 1) as VsWeekDayNumber);
        if (dayRows.some((row) => row.date === date)) return;
        let ourScore: string | null = null;
        let opponentScore: string | null = null;
        try {
          if (day.ourScore.trim()) ourScore = parseLocalizedVsTotal(day.ourScore, locale);
          if (day.theirScore.trim()) opponentScore = parseLocalizedVsTotal(day.theirScore, locale);
        } catch {
          throw new VsPerformanceError("invalidTotals");
        }
        const saved = matchup.days.find((row) => row.recordedDate === date);
        dayRows.push({
          date,
          ourScore,
          opponentScore,
          outcome: day.outcome || null,
          version: saved?.version ?? 0,
        });
      });
    }
    for (const row of dayRows) {
      const res = await fetch(`/api/vs-performance/matchup/days/${encodeURIComponent(row.date)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matchupId: matchup.id,
          expectedVersion: row.version,
          requestId: `week-batch-${row.date}-${matchup.id}`,
          totals: row.ourScore && row.opponentScore ? { ourScore: row.ourScore, opponentScore: row.opponentScore } : null,
          reportedOutcome: row.outcome,
          finality: "final",
          scope: week.scope,
        }),
      });
      if (res.status === 403) return "forbidden";
      if (!res.ok) {
        setError(t("resultMismatch"));
        return false;
      }
    }
    return true;
  }

  function dayIsCovered(dayNumber: number | null) {
    return dayCoverageHasNotice(coverageForDay(dayNumber));
  }

  async function dropCoveredJob(jobId: string) {
    await fetch(`/api/tools/video-upload/${jobId}/discard`, { method: "PATCH" });
  }

  async function onSubmit(probeOnly = false) {
    const matchupStarted = shots.length > 0
      || (manualEntry && (
        tag.trim().length > 0
        || manualDays.some((day) => day.outcome || day.ourScore.trim() || day.theirScore.trim())
      ));
    const openVideos = videos.filter((video) => !dayIsCovered(video.dayNumber));
    if (openVideos.length === 0 && !matchupStarted) {
      if (videos.length === 0) setError(t("hint"));
      return;
    }
    if (!props.uploadConfig) {
      setError(t("detectFailed"));
      return;
    }
    const videoCheck = openVideos.length === 0 ? "ok" : validateUniqueDayNumbers(openVideos.map((video) => video.dayNumber));
    const needsDetect = openVideos.some((video) => video.dayNumber == null);
    if (openVideos.length > 0 && videoCheck === "duplicate") {
      setError(t("duplicateDay"));
      return;
    }
    if (openVideos.length > 0 && videoCheck === "missing" && !needsDetect && openVideos.every((video) => video.jobId)) {
      setError(t("missingDay"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const covered = videos.filter((video) => dayIsCovered(video.dayNumber));
      let next = openVideos;
      if (openVideos.some((video) => !video.jobId)) {
        const uploaded: VideoRow[] = [];
        for (const video of openVideos) {
          if (video.jobId || !video.file) {
            uploaded.push(video);
            continue;
          }
          const result = await uploadVideoFile({
            file: video.file,
            scoreTarget: "vs-performance",
            deferVsDay: true,
            uploadConfig: props.uploadConfig,
          });
          uploaded.push({ ...video, jobId: result.jobId, detecting: true });
        }
        next = uploaded;
        setVideos([...covered, ...uploaded]);
      }
      const probed: VideoRow[] = [];
      for (const video of next) {
        if (!video.jobId || video.dayNumber != null) {
          probed.push({ ...video, detecting: false });
          continue;
        }
        const detected = await detectJob(video.jobId);
        const probe = detected.probe;
        const dayNumber = probe?.status === "detected" ? probe.dayNumber : video.dayNumber;
        const preview = detected.preview ?? video.preview;
        if (dayNumber != null && dayIsCovered(dayNumber) && video.jobId) {
          await dropCoveredJob(video.jobId);
          probed.push({ ...video, jobId: null, detecting: false, probe, preview, dayNumber });
          continue;
        }
        probed.push({
          ...video,
          detecting: false,
          probe,
          preview,
          dayNumber,
        });
      }
      const lineup = sortRowsByDayNumber([...covered, ...probed]);
      setVideos(lineup);
      if (probeOnly) {
        const open = lineup.filter((video) => video.jobId && !dayIsCovered(video.dayNumber));
        const after = open.length === 0 ? "ok" : validateUniqueDayNumbers(open.map((video) => video.dayNumber));
        if (open.length > 0 && after !== "ok") {
          setError(after === "duplicate" ? t("duplicateDay") : t("missingDay"));
        }
        return;
      }
      const assignable = probed.filter((video) => video.jobId && !dayIsCovered(video.dayNumber));
      const after = assignable.length === 0 ? "ok" : validateUniqueDayNumbers(assignable.map((video) => video.dayNumber));
      if (assignable.length > 0 && after !== "ok") {
        setError(after === "duplicate" ? t("duplicateDay") : t("missingDay"));
        return;
      }
      if (assignable.length > 0) {
        const assign = await fetch("/api/tools/video-upload/batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            weekStart,
            assignments: assignable.map((video) => ({ jobId: video.jobId, dayNumber: video.dayNumber })),
          }),
        });
        if (!assign.ok) {
          const body = (await assign.json()) as { code?: string };
          setError(body.code === "duplicate" ? t("duplicateDay") : t("missingDay"));
          return;
        }
      }
      const saved = await saveMatchup();
      const ids = assignable.map((video) => video.jobId).filter((id): id is string => id != null);
      if (saved === "forbidden") {
        setError(t("matchupForbidden"));
        if (ids.length > 0) {
          setReadyJobIds(ids);
          props.onEnqueued?.();
          if (!props.canProcess) setQueued(true);
        }
        return;
      }
      if (!saved) return;
      setReadyJobIds(ids);
      if (ids.length > 0) props.onEnqueued?.();
      if (!props.canProcess && ids.length > 0) setQueued(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("detectFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function processAll() {
    setProcessing(true);
    setError(null);
    try {
      for (const jobId of readyJobIds) {
        const res = await fetch(`/api/tools/video-upload/${jobId}/approve`, { method: "POST" });
        if (!res.ok) {
          const body = (await res.json()) as { error?: string };
          setError(body.error ?? t("detectFailed"));
          return;
        }
      }
      setQueued(true);
    } finally {
      setProcessing(false);
    }
  }

  const videoLineup = videos.length === 0 ? "ok" : validateUniqueDayNumbers(videos.map((video) => video.dayNumber));
  const awaitingDetect = videos.some((video) => video.detecting || (video.dayNumber == null && video.jobId == null));
  const videoBlocked = videos.length > 0 && !awaitingDetect && (
    videoLineup === "duplicate"
    || (videos.every((video) => video.jobId != null) && videoLineup !== "ok")
  );
  const shotLineup = shots.length > 0
    ? validateUniqueDayNumbers(shots.map((shot) => shot.dayNumber))
    : "ok";
  const shotsStillReading = shots.some((shot) => shot.interpreted == null && shot.error == null);
  const shotBlocked = shots.length > 0 && (
    shotLineup === "duplicate" || (!shotsStillReading && shotLineup !== "ok")
  );
  const lineupMessage = videoBlocked
    ? t(videoLineup === "duplicate" ? "duplicateDay" : "missingDay")
    : shotBlocked
      ? t(shotLineup === "duplicate" ? "screenshotDuplicate" : "screenshotMissing")
      : null;
  const opponentOptions = opponents.map((opponent, index) => ({
    value: String(index),
    label: [opponent.name, opponent.tag, opponent.server].filter(Boolean).join(" · "),
  }));

  return (
    <form
      className="mt-4 space-y-4"
      data-testid="vs-week-batch"
      onSubmit={(event) => {
        event.stopPropagation();
        preventDefaultFormSubmit(event);
        void onSubmit();
      }}
    >
      <p className="text-sm text-hq-fg-muted">{t("hint")}</p>
      <label className="block">
        <span className="mb-2 block text-sm text-hq-fg-muted">{t("weekLabel")}</span>
        <AppSelect
          value={weekStart}
          onChange={(next) => {
            setWeekStart(next);
            setTag("");
            setName("");
            setServer("");
            setOpponentLocked(false);
            setOpponentUnlockEdit(false);
            setKnown(false);
            setAppliedOpponent(null);
          }}
          aria-label={t("weekLabel")}
          options={weeks.map((week) => ({ value: week, label: week }))}
        />
      </label>
      <label className="block">
        <span className="mb-2 block text-sm text-hq-fg-muted">{t("fileColumn")}</span>
        <input
          data-testid="vs-week-batch-files"
          type="file"
          multiple
          accept="video/mp4,video/quicktime,video/webm,video/*"
          disabled={props.disabled || busy}
          onChange={(event) => void onVideos(Array.from(event.target.files ?? []))}
          className="block w-full text-sm text-hq-fg-muted file:mr-4 file:rounded-lg file:border-0 file:bg-hq-success file:px-4 file:py-2 file:text-sm file:text-white"
        />
      </label>
      {videos.some((video) => dayCoverageHasNotice(coverageForDay(video.dayNumber))) ? (
        <button
          type="button"
          className="text-sm text-hq-fg-muted underline"
          onClick={() =>
            setVideos((rows) =>
              rows.filter((row) => !dayCoverageHasNotice(coverageForDay(row.dayNumber))),
            )
          }
        >
          {t("remove")}
        </button>
      ) : null}
      {videos.length > 0 ? (
        <ul className="space-y-2">
          {videos.map((video) => {
            const dayOptions = dayOptionsFor(videos.map((row) => row.dayNumber), video.dayNumber);
            return (
            <li key={video.key} className="grid gap-2 rounded-lg border border-hq-border p-3 sm:grid-cols-[1fr_auto_auto] sm:items-center">
              <span className="min-w-0">
                <span className="break-all text-sm">{video.fileName}</span>
                {video.preview ? (
                  // The strip is a data URL of this card's own middle frame.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={video.preview}
                    alt=""
                    className="mt-2 h-14 w-full rounded border border-hq-border object-cover object-top"
                  />
                ) : null}
                <DayCoverageNotice coverage={coverageForDay(video.dayNumber)} />
              </span>
              <div className="flex items-center gap-3">
                {video.file && video.probe?.status !== "detected" ? (
                  <button
                    type="button"
                    className="text-sm text-hq-fg underline"
                    onClick={() => openVideoPreview(video.file!)}
                  >
                    {tc("preview")}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="text-sm text-hq-fg-muted underline"
                  onClick={() => setVideos((rows) => rows.filter((row) => row.key !== video.key))}
                >
                  {t("remove")}
                </button>
              </div>
              <label className="block">
                <span className="sr-only">{t("dayColumn")}</span>
                <div className="w-44 shrink-0">
                <AppSelect
                  value={video.dayNumber == null ? "" : String(video.dayNumber)}
                  onChange={(next) => {
                    const dayNumber = next ? (Number(next) as VsWeekDayNumber) : null;
                    setError(null);
                    setVideos((rows) => sortRowsByDayNumber(rows.map((row) => row.key === video.key ? { ...row, dayNumber } : row)));
                  }}
                  aria-label={video.dayNumber == null ? (video.detecting ? t("detecting") : t("chooseDay")) : t("dayOption", { day: String(video.dayNumber), name: vsWeekdayLongName(video.dayNumber, locale) })}
                  options={[{ value: "", label: video.detecting ? t("detecting") : video.probe?.status === "detected" ? t("detected") : t("chooseDay") }, ...dayOptions]}
                />
                </div>
              </label>
            </li>
            );
          })}
        </ul>
      ) : null}
      {videos.some((video) => video.file && video.probe == null) ? (
        <button
          type="button"
          data-testid="vs-week-batch-read-days"
          disabled={busy || props.disabled || !props.uploadConfig}
          onClick={() => void onSubmit(true)}
          className="rounded-lg bg-hq-success px-4 py-2 text-sm text-white disabled:opacity-50"
        >
          {busy ? t("detecting") : t("submitDays")}
        </button>
      ) : null}

      <section
        className={`space-y-3 rounded-lg border border-dashed p-3 ${shotDragOver ? "border-hq-accent bg-hq-surface-muted" : "border-hq-border"}`}
        onClick={(event) => {
          if (busy || props.disabled) return;
          const target = event.target as HTMLElement;
          if (target.closest("button, input, textarea, a, label, [role='option'], [role='listbox']")) return;
          shotInputRef.current?.click();
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (!busy && !props.disabled) setShotDragOver(true);
        }}
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          setShotDragOver(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setShotDragOver(false);
          if (busy || props.disabled) return;
          const images = droppedScreenshotFiles(event.dataTransfer.files);
          if (images.length > 0) void onShots(images);
        }}
      >
        <h2 className="text-sm font-medium text-hq-fg">{t("matchupTitle")}</h2>
        <p className="text-sm text-hq-fg-muted">{t("matchupHint")}</p>
        <input
          ref={shotInputRef}
          id={shotInputId}
          data-testid="vs-week-batch-screenshots"
          type="file"
          multiple
          accept="image/png,image/jpeg"
          disabled={busy || props.disabled}
          className="sr-only"
          onChange={(event) => {
            void onShots(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />
        <label
          htmlFor={shotInputId}
          onClick={(event) => event.stopPropagation()}
          className="flex min-h-24 cursor-pointer items-center justify-center rounded-lg border border-dashed border-hq-border bg-hq-surface px-4 py-6 text-center text-sm font-medium text-hq-fg"
        >
          {offersScreenshotDrag ? t("dropScreenshots") : t("dropScreenshotsTap")}
        </label>
        <ul className="space-y-2">
          {shots.map((shot) => (
            <li key={shot.key} className="grid gap-2 sm:grid-cols-[1fr_auto_7.5rem] sm:items-center">
              <span className="break-all text-sm">{shot.fileName}{shot.error ? ` — ${shot.error}` : ""}{shot.interpreted?.labelDisagrees ? ` — ${t("resultMismatch")}` : ""}</span>
              <button
                type="button"
                className="text-sm text-hq-fg-muted underline"
                onClick={() => setShots((rows) => rows.filter((row) => row.key !== shot.key))}
              >
                {t("remove")}
              </button>
              <div className="w-44 shrink-0">
              <AppSelect
                value={shot.dayNumber == null ? "" : String(shot.dayNumber)}
                onChange={(next) => {
                  setError(null);
                  setShots((rows) => sortRowsByDayNumber(rows.map((row) => row.key === shot.key ? { ...row, dayNumber: next ? Number(next) as VsWeekDayNumber : null } : row)));
                }}
                aria-label={shot.dayNumber == null ? t("chooseDay") : t("dayOption", { day: String(shot.dayNumber), name: vsWeekdayLongName(shot.dayNumber, locale) })}
                options={[{ value: "", label: t("chooseDay") }, ...dayOptionsFor(shots.map((row) => row.dayNumber), shot.dayNumber)]}
              />
              </div>
            </li>
          ))}
        </ul>
        <label className="flex items-center gap-2 text-sm text-hq-fg">
          <input
            type="checkbox"
            checked={manualEntry}
            onChange={(event) => setManualEntry(event.target.checked)}
          />
          {t("typeOpponent")}
        </label>
        {manualEntry ? (
          <>
            {opponentOptions.length > 0 && !(opponentLocked && !opponentUnlockEdit) ? (
              <AppSelect
                value=""
                onChange={(next) => {
                  const picked = opponents[Number(next)];
                  if (picked?.tag) applyKnown(picked.tag);
                }}
                aria-label={t("knownOpponent")}
                options={[{ value: "", label: t("knownOpponent") }, ...opponentOptions]}
              />
            ) : null}
            {opponentLocked && !opponentUnlockEdit ? (
              <div
                className="rounded-lg border border-hq-border px-3 py-2"
                data-testid="vs-batch-opponent-locked"
              >
                <p className="text-sm font-medium text-hq-fg">
                  {tReport("opponentLocked")}
                </p>
                <p className="mt-1 text-xs text-hq-fg-muted">
                  {tReport("opponentHint")}
                </p>
                <p className="mt-2 text-sm text-hq-fg">
                  {[tag, name, server].filter(Boolean).join(" · ")}
                </p>
                <button
                  type="button"
                  className="mt-2 text-xs font-medium text-hq-accent hover:underline"
                  onClick={() => setOpponentUnlockEdit(true)}
                  data-testid="vs-batch-opponent-change"
                >
                  {tReport("opponentChange")}
                </button>
              </div>
            ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-sm">
                <span className="mb-1 block text-hq-fg-muted">{tReview("opponentTagLabel")}</span>
                <input value={tag} onChange={(event) => applyKnown(event.target.value)} enterKeyHint={FORM_SUBMIT_ENTER_KEY_HINT} className="w-full rounded-md border border-hq-border bg-hq-surface px-2 py-1 text-hq-fg" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-hq-fg-muted">{tReview("opponentNameLabel")}</span>
                <input value={name} onChange={(event) => setName(event.target.value)} className="w-full rounded-md border border-hq-border bg-hq-surface px-2 py-1 text-hq-fg" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-hq-fg-muted">{tReview("opponentServerLabel")}</span>
                <input value={server} onChange={(event) => setServer(event.target.value)} inputMode="numeric" className="w-full rounded-md border border-hq-border bg-hq-surface px-2 py-1 text-hq-fg" />
              </label>
            </div>
            )}
            {known ? <p className="text-xs text-hq-fg-muted">{t("knownOpponent")}</p> : null}
            <div className="grid grid-cols-[minmax(0,1.4fr)_7.5rem_minmax(0,1fr)_minmax(0,1fr)] items-end gap-2 text-xs text-hq-fg-muted">
              <span className="sr-only">{t("dayColumn")}</span>
              <span className="truncate">{tReview("matchOutcomeLabel")}</span>
              <span className="truncate">{tResults("ourTotal")}</span>
              <span className="truncate">{tResults("opponentTotal")}</span>
            </div>
            <ul className="space-y-2">
              {manualDays.map((day, index) => (
                <li key={index} className="grid grid-cols-[minmax(0,1.4fr)_7.5rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2">
                  <span className="truncate text-sm">{t("dayOption", { day: String(index + 1), name: vsWeekdayLongName((index + 1) as VsWeekDayNumber, locale) })}</span>
                  <div className="w-[7.5rem] shrink-0">
                  <AppSelect
                    value={day.outcome}
                    onChange={(next) => setManualDays((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, outcome: next as ManualDay["outcome"] } : row))}
                    aria-label={tReview("matchOutcomeLabel")}
                    options={[
                      { value: "", label: tReview("matchOutcomePending") },
                      { value: "won", label: tReview("matchOutcomeWin") },
                      { value: "lost", label: tReview("matchOutcomeLoss") },
                    ]}
                  />
                  </div>
                  <input
                    value={day.ourScore}
                    onChange={(event) => setManualDays((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, ourScore: event.target.value } : row))}
                    inputMode="numeric"
                    aria-label={tResults("ourTotal")}
                    className="min-w-0 rounded-md border border-hq-border bg-hq-surface px-2 py-1 text-sm text-hq-fg"
                  />
                  <input
                    value={day.theirScore}
                    onChange={(event) => setManualDays((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, theirScore: event.target.value } : row))}
                    inputMode="numeric"
                    aria-label={tResults("opponentTotal")}
                    className="min-w-0 rounded-md border border-hq-border bg-hq-surface px-2 py-1 text-sm text-hq-fg"
                  />
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>

      {lineupMessage || error ? <p ref={errorRef} className="text-sm text-hq-danger" role="alert">{lineupMessage ?? error}</p> : null}
      {queued ? <p className="text-sm text-hq-fg">{t("queued")}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" data-testid="vs-week-batch-continue" disabled={busy || props.disabled || !props.uploadConfig || videoBlocked || shotBlocked} className="rounded-lg bg-hq-success px-4 py-2 text-sm text-white disabled:opacity-50">
          {busy ? t("detecting") : t("continue")}
        </button>
        {props.canProcess && readyJobIds.length > 0 ? (
          <button type="button" onClick={() => void processAll()} disabled={processing} className="rounded-lg border border-hq-border px-4 py-2 text-sm">
            {t("processAll")}
          </button>
        ) : null}
      </div>
      {videoPreviewUrl ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center"
          role="presentation"
          onClick={closeVideoPreview}
        >
          <div
            ref={previewDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={tc("preview")}
            tabIndex={-1}
            className="w-full max-w-sm space-y-3 outline-none"
            onClick={(event) => event.stopPropagation()}
          >
            <video src={videoPreviewUrl} controls autoPlay className="w-full rounded-lg bg-black" />
            <button type="button" onClick={closeVideoPreview} className="rounded-lg border border-hq-border bg-hq-surface px-3 py-2 text-sm text-hq-fg">
              {tc("back")}
            </button>
          </div>
        </div>
      ) : null}
    </form>
  );
}
