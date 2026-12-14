"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import { ConductorHistoryTable } from "@/components/trains/ConductorHistoryTable";
import { Link } from "@/i18n/navigation";
import type { WeekConductorRecordSummary } from "@/lib/trains/conductor-record.shared";

export type ConductorHistoryRosterMember = {
  memberId: string;
  memberName: string;
  allianceRank?: number | null;
};

export type MemberTrainDutyStatsPayload = {
  allTimeConducted: number;
  allTimeVip: number;
  lastConductedDate: string | null;
  lastVipDate: string | null;
};

type HistoryApiRecord = {
  id: string;
  date: string;
  track?: 1 | 2;
  conductorMemberId: string | null;
  conductorMemberName: string | null;
  vipMemberId: string | null;
  vipMemberName: string | null;
  conductorMechanism: string | null;
  vipMechanism: string | null;
  guardianIsVip: boolean;
  lockedAt: string | null;
};

type Props = {
  initialRows: WeekConductorRecordSummary[];
  roster: ConductorHistoryRosterMember[];
  mechanismLabels: Record<string, string>;
  canManageTrains: boolean;
  onOpenFullHistory: () => void;
  historyImportHref: string;
  historyImportLabel: string;
};

const SEARCH_DEBOUNCE_MS = 150;
const MEMBER_HISTORY_LIMIT = 50;

function mapApiRecord(row: HistoryApiRecord): WeekConductorRecordSummary {
  return {
    id: row.id,
    date: row.date,
    track: row.track === 2 ? 2 : 1,
    conductorMemberId: row.conductorMemberId,
    conductorMemberName: row.conductorMemberName,
    vipMemberId: row.vipMemberId,
    vipMemberName: row.vipMemberName,
    conductorMechanism: row.conductorMechanism,
    vipMechanism: row.vipMechanism,
    conductorRule: null,
    vipRule: null,
    guardianIsVip: row.guardianIsVip,
    lockedAt: row.lockedAt,
    substituteForMemberId: null,
    substituteForMemberName: null,
  };
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

export function ConductorHistorySection({
  initialRows,
  roster,
  mechanismLabels,
  canManageTrains,
  onOpenFullHistory,
  historyImportHref,
  historyImportLabel,
}: Props) {
  const t = useTranslations("trains.conductorHistory");
  const tRoot = useTranslations("trains");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [memberResult, setMemberResult] = useState<{
    memberId: string;
    rows: WeekConductorRecordSummary[];
    stats: MemberTrainDutyStatsPayload | null;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  const matches = useMemo(() => {
    const q = normalizeName(debouncedQuery);
    if (!q) return [];
    return roster
      .filter((member) => normalizeName(member.memberName).includes(q))
      .slice()
      .sort((a, b) => a.memberName.localeCompare(b.memberName));
  }, [debouncedQuery, roster]);

  const exactOrSingle =
    matches.length === 1
      ? matches[0]!
      : matches.find(
          (member) =>
            normalizeName(member.memberName) === normalizeName(debouncedQuery),
        ) ?? null;

  const searching = Boolean(debouncedQuery.trim());
  const activeMemberId = searching
    ? (selectedMemberId ?? exactOrSingle?.memberId ?? null)
    : null;
  const activeMember = activeMemberId
    ? (roster.find((member) => member.memberId === activeMemberId) ??
      exactOrSingle ??
      null)
    : null;

  useEffect(() => {
    if (!searching || !activeMemberId) {
      return;
    }

    let cancelled = false;
    const requestedMemberId = activeMemberId;
    void (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const params = new URLSearchParams({
          memberId: requestedMemberId,
          limit: String(MEMBER_HISTORY_LIMIT),
          offset: "0",
        });
        const res = await fetch(
          `/api/trains/conductor/history?${params.toString()}`,
        );
        const body = (await res.json()) as {
          records?: HistoryApiRecord[];
          memberStats?: MemberTrainDutyStatsPayload | null;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok) {
          setLoadError(body.error ?? t("loadFailed"));
          setMemberResult({
            memberId: requestedMemberId,
            rows: [],
            stats: null,
          });
          return;
        }
        setMemberResult({
          memberId: requestedMemberId,
          rows: (body.records ?? []).map(mapApiRecord),
          stats: body.memberStats ?? null,
        });
      } catch {
        if (!cancelled) {
          setLoadError(t("loadFailed"));
          setMemberResult({
            memberId: requestedMemberId,
            rows: [],
            stats: null,
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeMemberId, searching, t]);

  const tableLabels = {
    title: t("title"),
    empty: t("empty"),
    date: t("date"),
    conductor: t("conductor"),
    vip: t("vip"),
    guardian: tRoot("guardian"),
    locked: t("locked"),
    noneYet: tRoot("noneYet"),
    guardianIsVip: tRoot("guardianIsVipHint"),
    guardianIsConductor: tRoot("guardianIsConductorHint"),
    trackLabel: (track: 1 | 2) =>
      track === 2 ? tRoot("tracks.track2") : tRoot("tracks.track1"),
  };

  const showMatchPicker =
    searching &&
    !exactOrSingle &&
    matches.length > 1 &&
    selectedMemberId == null;

  const showNoMatch = searching && matches.length === 0;

  const memberResultForActive =
    activeMemberId && memberResult?.memberId === activeMemberId
      ? memberResult
      : null;
  const memberStats = memberResultForActive?.stats ?? null;
  // While searching without a resolved member (picker / no match), do not
  // show the previous member's rows. While loading a new member, omit stale
  // results until memberResult matches activeMemberId.
  const rows = !searching
    ? initialRows
    : memberResultForActive
      ? memberResultForActive.rows
      : [];

  return (
    <section className="space-y-3" data-testid="trains-conductor-history-section">
      {canManageTrains ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onOpenFullHistory}
            className="rounded-lg border border-hq-border bg-hq-surface px-3 py-1.5 text-sm font-medium text-hq-fg hover:bg-hq-canvas"
            data-testid="trains-conductor-history-view-all"
          >
            {t("viewAll")}
          </button>
          <Link
            href={historyImportHref}
            className="rounded-lg border border-hq-border bg-hq-surface px-3 py-1.5 text-sm font-medium text-hq-fg hover:bg-hq-canvas"
            data-testid="trains-history-import-open"
          >
            {historyImportLabel}
          </Link>
        </div>
      ) : null}

      <div className="space-y-3">
        <label className="block">
          <span className="sr-only">{t("searchPlaceholder")}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => {
              const next = event.target.value;
              setQuery(next);
              setSelectedMemberId(null);
              if (!next.trim()) {
                setMemberResult(null);
                setLoadError(null);
                setLoading(false);
              }
            }}
            placeholder={t("searchPlaceholder")}
            className="w-full rounded-lg border border-hq-border bg-hq-surface px-3 py-2 text-sm text-hq-fg placeholder:text-hq-fg-muted focus:border-hq-accent focus:outline-none"
            data-testid="trains-conductor-history-search"
            autoComplete="off"
          />
        </label>

        {showNoMatch ? (
          <p className="text-sm text-hq-fg-muted">{t("searchNoMatch")}</p>
        ) : null}

        {showMatchPicker ? (
          <ul className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-hq-border bg-hq-surface p-2">
            {matches.map((member) => (
              <li key={member.memberId}>
                <button
                  type="button"
                  onClick={() => setSelectedMemberId(member.memberId)}
                  className="w-full rounded-lg px-3 py-2 text-left text-sm text-hq-fg hover:bg-hq-canvas"
                >
                  {member.memberName}
                  {member.allianceRank != null
                    ? ` (R${member.allianceRank})`
                    : ""}
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {activeMember && memberStats ? (
          <div
            className="grid gap-3 rounded-2xl border border-hq-border bg-hq-surface p-4 sm:grid-cols-2 lg:grid-cols-4"
            data-testid="trains-conductor-history-member-stats"
          >
            <div>
              <div className="text-xs uppercase tracking-wide text-hq-fg-muted">
                {t("stats.allTimeConducted")}
              </div>
              <div className="text-lg font-semibold tabular-nums text-hq-fg">
                {memberStats.allTimeConducted}
              </div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wide text-hq-fg-muted">
                {t("stats.allTimeVip")}
              </div>
              <div className="text-lg font-semibold tabular-nums text-hq-fg">
                {memberStats.allTimeVip}
              </div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wide text-hq-fg-muted">
                {t("stats.lastConducted")}
              </div>
              <div className="text-sm font-medium tabular-nums text-hq-fg">
                {memberStats.lastConductedDate ?? tRoot("noneYet")}
              </div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wide text-hq-fg-muted">
                {t("stats.lastVip")}
              </div>
              <div className="text-sm font-medium tabular-nums text-hq-fg">
                {memberStats.lastVipDate ?? tRoot("noneYet")}
              </div>
            </div>
          </div>
        ) : null}

        {activeMember ? (
          <p className="text-sm text-hq-fg-muted">
            {t("memberScope", { name: activeMember.memberName })}
          </p>
        ) : null}

        {loadError ? (
          <p className="text-sm text-hq-warning">{loadError}</p>
        ) : null}

        {loading && searching && activeMemberId && !memberResultForActive ? (
          <p className="text-sm text-hq-fg-muted">{t("loading")}</p>
        ) : (
          <ConductorHistoryTable
            rows={rows}
            mechanismLabels={mechanismLabels}
            labels={tableLabels}
          />
        )}
      </div>
    </section>
  );
}
