"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import {
  ConductorWheelSharePreviewDialog,
  type ConductorWheelSharePreview,
} from "@/components/trains/ConductorWheelSharePreviewDialog";
import { ScoreLeaderboardDisplay } from "@/components/trains/ScoreLeaderboardDisplay";
import { renderScoreLeaderboardSharePngBlob } from "@/lib/client/score-leaderboard-share-image.client";
import type { WeeklyPifBoard } from "@/lib/vs-performance/weekly-pif.shared";

type Props = {
  board: WeeklyPifBoard | null;
  error: string | null;
};

function formatScore(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
  }).format(value);
}

export function WeeklyPriceIsFreightPodium({ board, error }: Props) {
  const t = useTranslations("vsPerformance");
  const tRank = useTranslations("trains.scoreLeaderboard.podium");
  const tShare = useTranslations("trains.scoreLeaderboard.share");
  const tWheel = useTranslations("trains.wheel");
  const locale = useLocale();
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [sharePreview, setSharePreview] =
    useState<ConductorWheelSharePreview | null>(null);

  useEffect(() => {
    return () => {
      setSharePreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return null;
      });
    };
  }, []);

  if (error) {
    return (
      <section
        className="overflow-hidden rounded-xl border border-hq-border bg-hq-surface p-5"
        data-testid="weekly-pif-podium"
      >
        <h3 className="text-base font-semibold text-hq-fg">
          {t("podium.title")}
        </h3>
        <p className="mt-1 text-sm text-hq-danger" role="alert">
          {t("errors.load")}
        </p>
      </section>
    );
  }

  if (board == null) return null;

  if (board.scheduledDates.length === 0) {
    return (
      <section
        className="overflow-hidden rounded-xl border border-hq-border bg-hq-surface p-5"
        data-testid="weekly-pif-podium"
      >
        <h3 className="text-base font-semibold text-hq-fg">
          {t("podium.title")}
        </h3>
        <p className="mt-1 text-sm text-hq-fg-muted">{t("podium.noPif")}</p>
      </section>
    );
  }

  const noData = board.countedDates.length === 0;
  const noQualifiers = !noData && board.entries.length === 0;

  const toDisplayEntry = (entry: WeeklyPifBoard["entries"][number]) => ({
    rank: entry.rank,
    memberId: entry.memberId,
    memberName: entry.memberName,
    label: tRank("rankScore", {
      rank: entry.rank,
      score: t("podium.averageScore", {
        score: formatScore(entry.averageScore, locale),
      }),
    }),
    sublabel: t("podium.averageOver", {
      points: formatScore(entry.averageExcess, locale),
    }),
    isViewer: entry.isViewer,
  });

  const shareEntries = board.entries.slice(0, 10).map((entry) => ({
    rank: entry.rank,
    memberId: entry.memberId,
    memberName: entry.memberName,
    score: entry.averageScore,
    ...(entry.isViewer ? { isViewer: true as const } : {}),
  }));

  const handleShare = async () => {
    if (shareBusy || shareEntries.length === 0) return;
    setShareBusy(true);
    setShareError(null);
    try {
      const blob = await renderScoreLeaderboardSharePngBlob({
        title: t("podium.title"),
        subtitle: t("podium.subtitle"),
        entries: shareEntries,
        locale,
        scoreFormat: "absolute",
      });
      const filename = `weekly-pif-podium-${board.countedDates.length}-days.png`;
      const url = URL.createObjectURL(blob);
      setSharePreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { blob, url, filename };
      });
    } catch {
      setShareError(tShare("failed"));
    } finally {
      setShareBusy(false);
    }
  };

  const notices = (
    <div className="mt-3 space-y-1">
      <p className="text-xs text-hq-fg-muted">
        {t("podium.coverage", {
          count: board.countedDates.length,
          total: board.scheduledDates.length,
        })}
        {" · "}
        {t("podium.qualification")}
      </p>
      {board.provisional && !noData ? (
        <p className="text-xs font-medium text-[#b08800] dark:text-[#e3b341]">
          {t("podium.provisional")}
        </p>
      ) : null}
      {shareError ? (
        <p className="text-sm text-hq-danger" role="alert">
          {shareError}
        </p>
      ) : null}
    </div>
  );

  return (
    <>
      <div data-testid="weekly-pif-podium">
        <ScoreLeaderboardDisplay
          title={t("podium.title")}
          subtitle={t("podium.subtitle")}
          podium={[1, 2, 3].map((rank) => {
            const entry = board.podium.find((e) => e.rank === rank);
            return entry ? toDisplayEntry(entry) : undefined;
          })}
          remaining={board.remaining.map(toDisplayEntry)}
          podiumAria={t("podium.aria")}
          listAria={t("podium.listAria")}
          emptySlotLabel={t("results.pending")}
          notices={notices}
          showRanks
          listStart={4}
          headerAction={
            shareEntries.length > 0 ? (
              <button
                type="button"
                disabled={shareBusy}
                onClick={() => void handleShare()}
                data-testid="weekly-pif-podium-share"
                className="inline-flex shrink-0 items-center justify-center rounded-lg border border-[#8957e5]/50 bg-[#8957e5]/10 px-3 py-1.5 text-sm font-medium text-[#8250df] hover:bg-[#8957e5]/20 disabled:opacity-50 dark:text-[#d2a8ff]"
              >
                {shareBusy ? tWheel("share.exporting") : t("podium.share")}
              </button>
            ) : null
          }
        />
        {noData ? (
          <p className="mt-2 px-5 text-sm text-hq-fg-muted" role="status">
            {t("podium.noData")}
          </p>
        ) : null}
        {noQualifiers ? (
          <p className="mt-2 px-5 text-sm text-hq-fg-muted" role="status">
            {t("podium.noQualifiers")}
          </p>
        ) : null}
      </div>
      <ConductorWheelSharePreviewDialog
        open={sharePreview != null}
        preview={sharePreview}
        onClose={() => {
          setSharePreview((prev) => {
            if (prev) URL.revokeObjectURL(prev.url);
            return null;
          });
        }}
      />
    </>
  );
}
