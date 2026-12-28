"use client";

import { useTranslations } from "next-intl";

import { effectiveConductorName } from "@/lib/trains/conductor-record.shared";

type Props = {
  record: {
    conductorMemberName: string | null;
    vipMemberName: string | null;
    noVip?: boolean;
    guardianIsVip?: boolean;
    conductorMechanism: string | null;
    vipMechanism: string | null;
    lockedAt: string | null;
    substituteForMemberName?: string | null;
    giftedToMemberName?: string | null;
  } | null;
  stats: {
    lastConductedDate: string | null;
    conductsThisYear: number;
  } | null;
  dayLabel: string;
  labels: {
    awaiting: string;
    vip: string;
    guardian: string;
    guardianIsVip: string;
    guardianIsConductor: string;
    locked: string;
    unlocked: string;
    lastConducted: string;
    conductsThisYear: string;
    noneYet: string;
    noVip?: string;
  };
  substituteBadge?: string | null;
  overrideBadge?: string | null;
  overrideHint?: string | null;
  shareActionLabel?: string;
  shareBusyLabel?: string;
  shareBusy?: boolean;
  onShareImage?: () => void;
  "data-testid"?: string;
};

export function TodayConductorCard({
  record,
  stats,
  dayLabel,
  labels,
  substituteBadge,
  overrideBadge,
  overrideHint,
  shareActionLabel,
  shareBusyLabel,
  shareBusy = false,
  onShareImage,
  "data-testid": dataTestId,
}: Props) {
  const t = useTranslations("trains");
  const locked = Boolean(record?.lockedAt);
  const displayConductorName = effectiveConductorName(record);
  const giftedByBadge =
    record?.giftedToMemberName && record?.conductorMemberName
      ? t("gift.giftedBy", { name: record.conductorMemberName })
      : null;
  const guardianName = record?.guardianIsVip
    ? record.vipMemberName
    : displayConductorName;
  const hasGuardianContext = Boolean(
    displayConductorName || record?.vipMemberName,
  );
  const showShare =
    Boolean(displayConductorName) &&
    onShareImage != null &&
    shareActionLabel != null;

  return (
    <section
      className="rounded-2xl border border-hq-border bg-hq-surface p-5"
      data-testid={dataTestId}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-hq-fg">{dayLabel}</h2>
          <p className="mt-1 text-3xl font-bold tracking-tight text-hq-accent">
            {displayConductorName ?? labels.awaiting}
          </p>
          {giftedByBadge ? (
            <p
              className="mt-2 inline-flex rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-300"
              data-testid="trains-conductor-gifted-badge"
            >
              {giftedByBadge}
            </p>
          ) : null}
          {substituteBadge ? (
            <p className="mt-2 inline-flex rounded-full bg-[#8957e5]/15 px-3 py-1 text-xs font-medium text-[#d2a8ff]">
              {substituteBadge}
            </p>
          ) : null}
          {overrideBadge ? (
            <p
              className="mt-2 text-sm text-hq-warning"
              data-testid="trains-conductor-eligibility-override"
            >
              <span className="mr-2 inline-flex rounded-full bg-hq-warning/15 px-3 py-1 text-xs font-medium">
                {overrideBadge}
              </span>
              {overrideHint}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {showShare ? (
            <button
              type="button"
              disabled={shareBusy}
              data-testid="trains-conductor-card-share"
              onClick={onShareImage}
              className="rounded-lg border border-[#8957e5]/50 bg-[#8957e5]/10 px-3 py-1.5 text-xs font-medium text-[#8250df] hover:bg-[#8957e5]/20 disabled:opacity-50 dark:text-[#d2a8ff]"
            >
              {shareBusy ? (shareBusyLabel ?? shareActionLabel) : shareActionLabel}
            </button>
          ) : null}
          <span
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              locked
                ? "bg-emerald-500/15 text-emerald-300"
                : "bg-amber-500/15 text-amber-300"
            }`}
          >
            {locked ? labels.locked : labels.unlocked}
          </span>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-xl border border-hq-border bg-hq-canvas p-3">
          <div className="text-xs uppercase tracking-wide text-hq-fg-muted">
            {labels.vip}
          </div>
          <div className="mt-1 text-lg font-medium text-hq-fg">
            {record?.noVip
              ? (labels.noVip ?? labels.noneYet)
              : (record?.vipMemberName ?? labels.noneYet)}
          </div>
        </div>
        <div className="rounded-xl border border-hq-border bg-hq-canvas p-3">
          <div className="text-xs uppercase tracking-wide text-hq-fg-muted">
            {labels.guardian}
          </div>
          <div className="mt-1 text-lg font-medium text-hq-fg">
            {hasGuardianContext ? (guardianName ?? labels.noneYet) : labels.noneYet}
          </div>
          {hasGuardianContext ? (
            <div className="mt-1 text-xs text-hq-fg-muted">
              {record?.guardianIsVip
                ? labels.guardianIsVip
                : labels.guardianIsConductor}
            </div>
          ) : null}
        </div>
        {stats ? (
          <div className="rounded-xl border border-hq-border bg-hq-canvas p-3 text-sm text-hq-fg-muted sm:col-span-2 lg:col-span-1">
            <div>
              {labels.lastConducted}:{" "}
              <span className="text-hq-fg">
                {stats.lastConductedDate ?? labels.noneYet}
              </span>
            </div>
            <div className="mt-1">
              {labels.conductsThisYear}:{" "}
              <span className="text-hq-fg">{stats.conductsThisYear}</span>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
