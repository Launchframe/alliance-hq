"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";

type Props = {
  issueCount: number;
  onPrevIssue: () => void;
  onNextIssue: () => void;
  showSaveDraft: boolean;
  saveDraftDisabled?: boolean;
  onSaveDraft: () => void;
  submitDisabled: boolean;
  submitting: boolean;
  onSubmit: () => void;
  /** Lift the stack above a bottom preview dock. */
  bottomOffsetPx?: number;
};

const FAB_BASE =
  "pointer-events-auto inline-flex h-12 min-w-12 items-center justify-center rounded-full px-4 text-sm font-semibold shadow-lg disabled:opacity-40";

/** Phone-only review actions. Desktop keeps the sticky issue nav and footer buttons. */
export function ReviewMobileFabs({
  issueCount,
  onPrevIssue,
  onNextIssue,
  showSaveDraft,
  saveDraftDisabled = false,
  onSaveDraft,
  submitDisabled,
  submitting,
  onSubmit,
  bottomOffsetPx = 0,
}: Props) {
  const t = useTranslations("videoReview");
  const lifted = bottomOffsetPx > 0;

  return (
    <div
      className={`pointer-events-none fixed left-4 z-40 flex flex-col gap-2 md:hidden ${
        lifted
          ? ""
          : "bottom-[max(9.5rem,calc(env(safe-area-inset-bottom)+8.5rem))]"
      }`}
      style={lifted ? { bottom: bottomOffsetPx + 16 } : undefined}
      data-testid="video-review-fabs"
    >
      {issueCount > 0 ? (
        <>
          <button
            type="button"
            data-testid="video-review-prev-issue-fab"
            onClick={onPrevIssue}
            aria-label={t("reviewNavPrev")}
            className={`${FAB_BASE} border border-hq-border bg-hq-surface text-hq-fg hover:bg-hq-surface-muted`}
          >
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </button>
          <button
            type="button"
            data-testid="video-review-next-issue-fab"
            onClick={onNextIssue}
            aria-label={t("reviewNavNext")}
            className={`${FAB_BASE} border border-hq-border bg-hq-surface text-hq-fg hover:bg-hq-surface-muted`}
          >
            <ChevronRight className="h-5 w-5" aria-hidden />
          </button>
        </>
      ) : (
        <>
          {showSaveDraft ? (
            <button
              type="button"
              data-testid="video-review-save-draft-fab"
              disabled={saveDraftDisabled}
              onClick={onSaveDraft}
              className={`${FAB_BASE} border border-hq-border bg-hq-surface text-hq-fg hover:bg-hq-surface-muted`}
            >
              {t("saveDraft")}
            </button>
          ) : null}
          <button
            type="button"
            data-testid="video-review-submit-fab"
            disabled={submitDisabled || submitting}
            onClick={onSubmit}
            className={`${FAB_BASE} bg-hq-accent px-5 text-white hover:opacity-90`}
          >
            {submitting ? t("submitting") : t("submit")}
          </button>
        </>
      )}
    </div>
  );
}
