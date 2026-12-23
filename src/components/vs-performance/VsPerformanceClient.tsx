"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { AshedEmbedPane } from "@/components/hybrid-ashed/AshedEmbedPane";
import { useRegisterPageHotkeys } from "@/components/hotkeys/HotkeyProvider";
import { VsMatchupResults } from "@/components/vs-performance/VsMatchupResults";
import { VsMemberPerformance } from "@/components/vs-performance/VsMemberPerformance";
import { VsScreenshotCapture } from "@/components/vs-performance/VsScreenshotCapture";
import { VsSpreadsheetImportDialog } from "@/components/vs-performance/VsSpreadsheetImportDialog";
import { VsPerformanceReport } from "@/components/vs-performance/VsPerformanceReport";
import { WeeklyPriceIsFreightPodium } from "@/components/vs-performance/WeeklyPriceIsFreightPodium";
import { WeeklyVsPlan } from "@/components/vs-performance/WeeklyVsPlan";
import { useFeedback } from "@/components/feedback";
import { recordVsMatchupImportTransaction } from "@/lib/connect/ashed-network-log.shared";
import { addCalendarDays, getWeekStartMonday } from "@/lib/trains/game-time";
import { buildVideoUploadHref } from "@/lib/video/score-target-nav";
import { resolveVsPerformanceBusyState } from "@/lib/vs-performance/nav-busy.shared";
import { isVsCalendarDate } from "@/lib/vs-performance/weekly-plan.shared";
import {
  applyImportedVsMatchup,
  type VsWeekPayload,
} from "@/lib/vs-performance/weekly-view.shared";

type Props = {
  initial: VsWeekPayload;
  canUseAshedEmbeds: boolean;
  canViewMembers: boolean;
  scoreTargetId: string | null;
};

function VsPerformanceMoreMenu(props: {
  disabled: boolean;
  onCapture: () => void;
  onImport: () => void;
}) {
  const t = useTranslations("vsPerformance");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative shrink-0 sm:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        disabled={props.disabled}
        onClick={() => setOpen((value) => !value)}
        className="rounded-lg border border-hq-border bg-hq-surface-muted px-3 py-1.5 text-sm font-medium text-hq-fg hover:bg-hq-border disabled:opacity-50"
        data-testid="vs-performance-more"
      >
        {t("moreActions")}
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 z-20 mt-2 min-w-[14rem] rounded-xl border border-hq-border bg-hq-surface p-2 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            className="block w-full rounded-lg px-3 py-2 text-left text-sm text-hq-fg hover:bg-hq-surface-muted"
            onClick={() => {
              setOpen(false);
              props.onCapture();
            }}
          >
            {t("capture.open")}
          </button>
          <button
            type="button"
            role="menuitem"
            className="block w-full rounded-lg px-3 py-2 text-left text-sm text-hq-fg hover:bg-hq-surface-muted"
            onClick={() => {
              setOpen(false);
              props.onImport();
            }}
          >
            {t("import.button")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function VsPerformanceClient({
  initial,
  canUseAshedEmbeds,
  canViewMembers,
  scoreTargetId,
}: Props) {
  const t = useTranslations("vsPerformance");
  const tEmbed = useTranslations("ashedEmbed");
  const tNav = useTranslations("nav");
  const tHybrid = useTranslations("hybridAshed");
  const tAshed = useTranslations("shell.ashedStatus");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { showReportIssue } = useFeedback();

  const [payload, setPayload] = useState<VsWeekPayload>(initial);
  const [weekStart, setWeekStart] = useState(initial.weekStart);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<"native" | "ashed">("native");
  const viewParam = searchParams.get("view");
  const pageView =
    viewParam === "podium"
      ? "podium"
      : viewParam === "report" && canViewMembers
        ? "report"
        : "scores";
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [captureOpen, setCaptureOpen] = useState(false);
  const [spreadsheetOpen, setSpreadsheetOpen] = useState(false);
  const [opponentOpen, setOpponentOpen] = useState(
    () => initial.matchup == null,
  );
  const [planOpen, setPlanOpen] = useState(() => initial.plan == null);
  const [autoPull, setAutoPull] = useState<{ attemptedScope: string | null; pullingScope: string | null; errorScope: string | null }>({ attemptedScope: null, pullingScope: null, errorScope: null });
  const autoPullSeq = useRef(0);
  const payloadRevision = useRef(0);
  const requestSeq = useRef(0);
  const failedTarget = useRef<string | null>(null);
  const attemptedTarget = useRef<string | null>(null);
  const contextRef = useRef(initial.contextScope);

  const setDraftFlag = useCallback((key: string, dirty: boolean) => {
    setFlags((prev) =>
      prev[key] === dirty ? prev : { ...prev, [key]: dirty },
    );
  }, []);

  const hasDraft = editing || Object.values(flags).some(Boolean);
  const needsAutoPull =
    tab === "native" &&
    payload.canImportAshed &&
    payload.canEdit &&
    autoPull.attemptedScope !== payload.scope;
  const { navLocked, matchupImportBusy } = resolveVsPerformanceBusyState({
    hasDraft,
    loading,
    needsAutoPull,
    autoPulling: autoPull.pullingScope === payload.scope,
  });

  const setPageView = useCallback(
    (next: "scores" | "podium" | "report") => {
      if (navLocked || next === pageView) return;
      const params = new URLSearchParams(searchParams.toString());
      if (next === "scores") params.delete("view");
      else params.set("view", next);
      const query = params.toString();
      router.push(query ? `${pathname}?${query}` : pathname);
    },
    [navLocked, pageView, pathname, router, searchParams],
  );

  const hasDraftRef = useRef(hasDraft);
  useEffect(() => {
    hasDraftRef.current = hasDraft;
  });

  const prevInitial = useRef(initial);
  useEffect(() => {
    if (prevInitial.current === initial) return;
    prevInitial.current = initial;
    if (initial.contextScope !== contextRef.current) {
      requestSeq.current += 1;
      payloadRevision.current += 1;
      autoPullSeq.current += 1;
      setAutoPull({ attemptedScope: null, pullingScope: null, errorScope: null });
      contextRef.current = initial.contextScope;
      failedTarget.current = null;
      attemptedTarget.current = initial.weekStart;
      setPayload(initial);
      setWeekStart(initial.weekStart);
      setEditing(false);
      setFlags({});
      setTab("native");
      setCaptureOpen(false);
      setLoadError(null);
      setLoading(false);
    } else if (!hasDraftRef.current) {
      requestSeq.current += 1;
      payloadRevision.current += 1;
      failedTarget.current = null;
      attemptedTarget.current = initial.weekStart;
      setPayload(initial);
      setWeekStart(initial.weekStart);
      setLoadError(null);
      setLoading(false);
    }
  }, [initial]);

  const handleSaved = useCallback((next: VsWeekPayload) => {
    if (next.contextScope !== contextRef.current) return;
    payloadRevision.current += 1;
    setPayload((current) =>
      next.scope === current.scope &&
      next.weekStart === current.weekStart &&
      next.contextScope === current.contextScope
        ? next
        : current,
    );
  }, []);

  const loadWeek = useCallback(
    async (target: string) => {
      const seq = ++requestSeq.current;
      const ctx = contextRef.current;
      const stillActive = () =>
        seq === requestSeq.current && ctx === contextRef.current;
      setLoading(true);
      setLoadError(null);
      try {
        const res = await fetch(
          `/api/vs-performance/week?weekStart=${encodeURIComponent(target)}`,
        );
        if (!res.ok) {
          if (stillActive()) {
            failedTarget.current = target;
            setLoadError("load");
          }
          return;
        }
        const body = (await res.json()) as VsWeekPayload;
        const expectedWeek = getWeekStartMonday(target);
        if (
          stillActive() &&
          body.contextScope === ctx &&
          body.weekStart === expectedWeek
        ) {
          failedTarget.current = null;
          if (body.weekStart !== weekStart) {
            setEditing(false);
            setFlags({});
          }
          setPayload(body);
          setWeekStart(body.weekStart);
        } else if (stillActive()) {
          setLoadError("load");
        }
      } catch {
        if (stillActive()) {
          failedTarget.current = target;
          setLoadError("load");
        }
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [weekStart],
  );

  const goWeek = useCallback(
    (delta: number) => {
      if (navLocked) return;
      const next = getWeekStartMonday(
        addCalendarDays(weekStart, delta * 7),
      );
      const params = new URLSearchParams(searchParams.toString());
      params.set("week", next);
      params.delete("page");
      router.push(`${pathname}?${params.toString()}`);
    },
    [navLocked, weekStart, searchParams, router, pathname],
  );

  const startEditing = useCallback(() => {
    if (
      payload.canEdit &&
      !editing &&
      !navLocked &&
      tab === "native" &&
      pageView === "scores"
    ) {
      setPlanOpen(true);
      setEditing(true);
    }
  }, [payload.canEdit, editing, navLocked, tab, pageView]);

  useRegisterPageHotkeys(
    {
      "vsPerformance.editPlan": () => startEditing(),
      "vsPerformance.capture": () => {
        if (payload.canEdit && !navLocked && tab === "native")
          setCaptureOpen(true);
      },
      "vsPerformance.importSpreadsheet": () => {
        if (payload.canEdit && !navLocked && tab === "native")
          setSpreadsheetOpen(true);
      },
    },
    payload.canEdit && !navLocked,
  );

  useEffect(() => {
    if (!needsAutoPull || loading || hasDraftRef.current) return;
    const seq = ++autoPullSeq.current;
    const revision = payloadRevision.current;
    const ctx = payload.contextScope;
    const scope = payload.scope;
    const active = () => seq === autoPullSeq.current && ctx === contextRef.current;
    setAutoPull({ attemptedScope: scope, pullingScope: scope, errorScope: null });
    recordVsMatchupImportTransaction({ status: "running" });
    void (async () => {
      try {
        const res = await fetch("/api/vs-performance/matchup/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ weekStart: payload.weekStart, scope, reason: "auto" }),
        });
        const body = (await res.json()) as VsWeekPayload;
        if (!active()) return;
        const responseOk =
          res.ok && body.contextScope === ctx && body.scope === scope;
        if (!responseOk) {
          recordVsMatchupImportTransaction({
            status: "failed",
            lastErrorCode: "vs_import_failed",
          });
          setAutoPull((previous) => ({ ...previous, errorScope: scope }));
          return;
        }
        recordVsMatchupImportTransaction({ status: "idle" });
        const stale =
          revision !== payloadRevision.current || hasDraftRef.current;
        if (stale) {
          setPayload(
            (current) => applyImportedVsMatchup(current, body) ?? current,
          );
          return;
        }
        handleSaved(body);
      } catch {
        if (active()) {
          recordVsMatchupImportTransaction({
            status: "failed",
            lastErrorCode: "vs_import_failed",
          });
          setAutoPull((previous) => ({ ...previous, errorScope: scope }));
        }
      } finally {
        if (active()) {
          setAutoPull((previous) =>
            previous.pullingScope === scope
              ? { ...previous, pullingScope: null }
              : previous,
          );
        }
      }
    })();
  }, [needsAutoPull, loading, payload, handleSaved]);

  useEffect(() => {
    if (navLocked) return;
    const param = searchParams.get("week");
    const target =
      param != null && isVsCalendarDate(param)
        ? getWeekStartMonday(param)
        : getWeekStartMonday(payload.today);
    if (target === weekStart) {
      attemptedTarget.current = null;
      return;
    }
    if (attemptedTarget.current === target) return;
    attemptedTarget.current = target;
    queueMicrotask(() => void loadWeek(target));
  }, [searchParams, weekStart, navLocked, payload.today, loadWeek]);

  const weekTitle = t("week.title", {
    date: new Date(`${weekStart}T12:00:00`).toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
    }),
  });
  const isCurrentWeek = weekStart === getWeekStartMonday(payload.today);

  const tabCls = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium ${
      active
        ? "bg-hq-accent/15 text-hq-accent"
        : "text-hq-fg-muted hover:bg-hq-surface-muted"
    }`;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex w-full flex-col gap-2 sm:w-auto">
          <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start">
            <button
              type="button"
              onClick={() => goWeek(-1)}
              disabled={navLocked}
              aria-label={t("week.previous")}
              className="rounded-lg border border-hq-border bg-hq-surface px-2.5 py-1.5 text-sm text-hq-fg hover:bg-hq-surface-muted disabled:opacity-50"
            >
              ‹
            </button>
            <h2 className="min-w-0 flex-1 text-center text-lg font-semibold text-hq-fg sm:flex-none sm:text-left">
              {weekTitle}
            </h2>
            <button
              type="button"
              onClick={() => goWeek(1)}
              disabled={navLocked}
              aria-label={t("week.next")}
              className="rounded-lg border border-hq-border bg-hq-surface px-2.5 py-1.5 text-sm text-hq-fg hover:bg-hq-surface-muted disabled:opacity-50"
            >
              ›
            </button>
          </div>
          {!isCurrentWeek ? (
            <button
              type="button"
              onClick={() => {
                if (navLocked) return;
                const current = getWeekStartMonday(payload.today);
                const params = new URLSearchParams(searchParams.toString());
                params.set("week", current);
                router.push(`${pathname}?${params.toString()}`);
              }}
              disabled={navLocked}
              className="self-center rounded-lg border border-hq-border bg-hq-surface px-3 py-1.5 text-xs text-hq-fg-muted hover:bg-hq-surface-muted disabled:opacity-50 sm:self-start"
            >
              {t("week.current")}
            </button>
          ) : null}
        </div>
        <div className="flex w-full items-stretch gap-2 sm:w-auto sm:items-center">
          {payload.canEdit && tab === "native" ? (
            <button
              type="button"
              onClick={() => {
                if (!navLocked) setCaptureOpen(true);
              }}
              disabled={navLocked}
              className="hidden rounded-lg border border-hq-border bg-hq-surface-muted px-3 py-1.5 text-sm font-medium text-hq-fg hover:bg-hq-border disabled:opacity-50 sm:inline-flex"
              data-testid="vs-capture-open"
            >
              {t("capture.open")}
            </button>
          ) : null}
          {payload.canEdit && tab === "native" ? (
            <button
              type="button"
              onClick={() => {
                if (!navLocked) setSpreadsheetOpen(true);
              }}
              disabled={navLocked}
              className="hidden rounded-lg border border-hq-border bg-hq-surface-muted px-3 py-1.5 text-sm font-medium text-hq-fg hover:bg-hq-border disabled:opacity-50 sm:inline-flex"
              data-testid="vs-spreadsheet-import-open"
            >
              {t("import.button")}
            </button>
          ) : null}
          {scoreTargetId ? (
            <Link
              href={buildVideoUploadHref(scoreTargetId)}
              className="min-w-0 flex-1 rounded-lg border border-hq-success bg-hq-success px-3 py-1.5 text-center text-sm font-medium text-white hover:bg-hq-success-hover sm:flex-none"
            >
              {tEmbed("uploadVideoScores")}
            </Link>
          ) : null}
          <Link
            href="/vs-performance/buster-day"
            className="min-w-0 flex-1 rounded-lg border border-hq-border bg-hq-surface-muted px-3 py-1.5 text-center text-sm font-medium text-hq-fg hover:bg-hq-border sm:flex-none"
          >
            {tEmbed("busterDayEfficiency")}
          </Link>
          {payload.canEdit && tab === "native" ? (
            <VsPerformanceMoreMenu
              disabled={navLocked}
              onCapture={() => {
                if (!navLocked) setCaptureOpen(true);
              }}
              onImport={() => {
                if (!navLocked) setSpreadsheetOpen(true);
              }}
            />
          ) : null}
        </div>
      </div>

      {canUseAshedEmbeds ? (
        <div
          className="flex gap-1 rounded-xl border border-hq-border bg-hq-surface p-1"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "native"}
            onClick={() => setTab("native")}
            disabled={navLocked}
            className={tabCls(tab === "native")}
          >
            {tHybrid("hqPane")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "ashed"}
            onClick={() => setTab("ashed")}
            disabled={navLocked}
            className={tabCls(tab === "ashed")}
          >
            {tHybrid("ashedPane")}
          </button>
        </div>
      ) : null}

      {loadError ? (
        <div className="flex items-center gap-3 rounded-xl border border-hq-border bg-hq-surface p-5" role="alert">
          <p className="text-sm text-hq-danger">{t("errors.load")}</p>
          <button
            type="button"
            onClick={() =>
              failedTarget.current != null &&
              void loadWeek(failedTarget.current)
            }
            className="rounded-lg border border-hq-border bg-hq-surface-muted px-3 py-1.5 text-xs font-medium text-hq-fg hover:bg-hq-border"
          >
            {t("actions.retry")}
          </button>
        </div>
      ) : null}

      {tab === "ashed" ? (
        <div className="overflow-hidden rounded-xl border border-hq-border">
          <AshedEmbedPane path="/vsperformance" title={tNav("vsPerformance")} />
        </div>
      ) : (
        <div className={loading ? "space-y-4 opacity-60" : "space-y-4"}>
          <div
            className="flex gap-1 rounded-xl border border-hq-border bg-hq-surface p-1"
            role="tablist"
            aria-label={tNav("vsPerformance")}
            data-testid="vs-page-view-tabs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={pageView === "scores"}
              onClick={() => setPageView("scores")}
              disabled={navLocked}
              className={tabCls(pageView === "scores")}
              data-testid="vs-view-scores"
            >
              {t("views.scores")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={pageView === "podium"}
              onClick={() => setPageView("podium")}
              disabled={navLocked}
              className={tabCls(pageView === "podium")}
              data-testid="vs-view-podium"
            >
              {t("views.podium")}
            </button>
            {canViewMembers ? (
            <button
              type="button"
              role="tab"
              aria-selected={pageView === "report"}
              onClick={() => setPageView("report")}
              disabled={navLocked}
              className={tabCls(pageView === "report")}
              data-testid="vs-view-report"
            >
              {t("report.view")}
            </button>
            ) : null}
          </div>

          {pageView === "podium" ? (
            payload.pif || payload.pifError ? (
              <WeeklyPriceIsFreightPodium
                board={payload.pif}
                error={payload.pifError}
              />
            ) : (
              <p className="text-sm text-hq-fg-muted">{t("podium.noData")}</p>
            )
          ) : pageView === "report" && canViewMembers ? (
            <VsPerformanceReport
              key={`${payload.contextScope}:${payload.weekStart}`}
              payload={payload}
              canEdit={payload.canEdit}
              navBusy={navLocked}
              reportDay={searchParams.get("reportDay")}
              reportScope={searchParams.get("reportScope")}
            />
          ) : (
            <>
              <details
                className="overflow-hidden rounded-xl border border-hq-border bg-hq-surface"
                open={opponentOpen}
                onToggle={(event) =>
                  setOpponentOpen((event.target as HTMLDetailsElement).open)
                }
                data-testid="vs-opponent-collapsible"
              >
                <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-hq-fg marker:content-none [&::-webkit-details-marker]:hidden">
                  {t("sections.opponent")}
                </summary>
                <div className="border-t border-hq-border px-1 pb-2">
                  {autoPull.errorScope === payload.scope ? (
                    <div className="flex flex-wrap items-center gap-3 px-3 pt-3" role="alert">
                      <p className="text-sm text-hq-danger">{t("matchup.importFailed")}</p>
                      <p className="text-xs text-hq-warning">{tAshed("unexpectedErrorHint")}</p>
                      <button
                        type="button"
                        onClick={() => showReportIssue()}
                        className="rounded-lg border border-hq-accent bg-hq-accent/10 px-3 py-1.5 text-xs font-medium text-hq-accent hover:bg-hq-accent/20"
                      >
                        {tAshed("reportProblem")}
                      </button>
                    </div>
                  ) : null}
                  {matchupImportBusy ? (
                    <p role="status" className="px-3 pt-3 text-sm text-hq-fg-muted">
                      {t("actions.loading")}
                    </p>
                  ) : null}
                  <VsMatchupResults
                    key={`${payload.scope}:results`}
                    payload={payload}
                    onSaved={handleSaved}
                    setDraftFlag={setDraftFlag}
                    navBusy={navLocked || matchupImportBusy}
                  />
                </div>
              </details>

              <details
                className="overflow-hidden rounded-xl border border-hq-border bg-hq-surface"
                open={planOpen}
                onToggle={(event) =>
                  setPlanOpen((event.target as HTMLDetailsElement).open)
                }
                data-testid="vs-plan-collapsible"
              >
                <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-hq-fg marker:content-none [&::-webkit-details-marker]:hidden">
                  {t("sections.plan")}
                </summary>
                <div className="border-t border-hq-border p-4">
                  <WeeklyVsPlan
                    key={`${payload.scope}:plan`}
                    payload={payload}
                    editing={editing}
                    onEditingChange={setEditing}
                    onSaved={handleSaved}
                    reportDirty={(dirty) => setDraftFlag("plan", dirty)}
                    navBusy={navLocked}
                  />
                </div>
              </details>

              {canViewMembers ? (
                <VsMemberPerformance
                  key={`${weekStart}:${payload.plan?.version ?? 0}:${payload.matchup?.version ?? 0}`}
                  weekStart={weekStart}
                  searchParams={searchParams}
                />
              ) : null}
            </>
          )}

          <VsScreenshotCapture
            key={payload.contextScope}
            payload={payload}
            onSaved={handleSaved}
            setDraftFlag={setDraftFlag}
            open={captureOpen}
            onOpenChange={setCaptureOpen}
          />
          <VsSpreadsheetImportDialog
            open={spreadsheetOpen}
            onClose={() => setSpreadsheetOpen(false)}
          />
        </div>
      )}
    </div>
  );
}
