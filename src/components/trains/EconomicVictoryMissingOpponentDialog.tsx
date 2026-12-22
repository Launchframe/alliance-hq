"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { Dialog } from "@/components/ui/dialog";
import { Link } from "@/i18n/navigation";

type Props = {
  open: boolean;
  busy?: boolean;
  uploadHref: string;
  onClose: () => void;
  onContinueAnyway: () => void;
  onSaveTotals: (input: {
    ourScore: string;
    opponentScore: string;
  }) => Promise<boolean>;
};

export function EconomicVictoryMissingOpponentDialog({
  open,
  busy = false,
  uploadHref,
  onClose,
  onContinueAnyway,
  onSaveTotals,
}: Props) {
  const t = useTranslations("trains");
  const [enteringTotals, setEnteringTotals] = useState(false);
  const [ourScore, setOurScore] = useState("");
  const [opponentScore, setOpponentScore] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const dialogBusy = busy || saving;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !dialogBusy) {
          setEnteringTotals(false);
          setSaveError(null);
          onClose();
        }
      }}
      title={
        enteringTotals
          ? t("economicVictory.enterTotals.title")
          : t("economicVictory.missingOpponent.title")
      }
    >
      <div
        className="flex flex-col gap-4"
        data-testid="trains-ev-missing-opponent"
      >
        {enteringTotals ? (
          <>
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm text-hq-fg">
                <span>{t("economicVictory.enterTotals.ourLabel")}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={ourScore}
                  disabled={dialogBusy}
                  onChange={(event) =>
                    setOurScore(event.target.value.replace(/[^\d]/g, ""))
                  }
                  className="rounded-lg border border-hq-border bg-hq-canvas px-3 py-2 font-mono text-sm"
                  data-testid="trains-ev-our-score"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm text-hq-fg">
                <span>{t("economicVictory.enterTotals.opponentLabel")}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={opponentScore}
                  disabled={dialogBusy}
                  onChange={(event) =>
                    setOpponentScore(event.target.value.replace(/[^\d]/g, ""))
                  }
                  className="rounded-lg border border-hq-border bg-hq-canvas px-3 py-2 font-mono text-sm"
                  data-testid="trains-ev-opponent-score"
                />
              </label>
              {saveError ? (
                <p className="text-sm text-hq-danger">{saveError}</p>
              ) : null}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={dialogBusy}
                onClick={() => {
                  setEnteringTotals(false);
                  setSaveError(null);
                }}
                className="rounded-lg border border-hq-border px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-canvas disabled:opacity-50"
              >
                {t("economicVictory.enterTotals.cancel")}
              </button>
              <button
                type="button"
                disabled={
                  dialogBusy ||
                  ourScore.trim() === "" ||
                  opponentScore.trim() === ""
                }
                onClick={() => {
                  void (async () => {
                    setSaving(true);
                    setSaveError(null);
                    try {
                      const ok = await onSaveTotals({
                        ourScore,
                        opponentScore,
                      });
                      if (!ok) {
                        setSaveError(t("rollFailed"));
                        return;
                      }
                      setEnteringTotals(false);
                    } finally {
                      setSaving(false);
                    }
                  })();
                }}
                className="rounded-lg bg-hq-success px-4 py-2 text-sm font-medium text-white hover:bg-hq-success-hover disabled:opacity-50"
                data-testid="trains-ev-save-and-spin"
              >
                {t("economicVictory.enterTotals.save")}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm leading-relaxed text-hq-fg-muted">
              {t("economicVictory.missingOpponent.body")}
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <button
                type="button"
                disabled={dialogBusy}
                onClick={onClose}
                className="rounded-lg border border-hq-border px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-canvas disabled:opacity-50"
              >
                {t("wheelBlocked.close")}
              </button>
              <button
                type="button"
                disabled={dialogBusy}
                onClick={onContinueAnyway}
                className="rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface disabled:opacity-50"
                data-testid="trains-ev-continue-median"
              >
                {t("economicVictory.missingOpponent.continueAnyway")}
              </button>
              <button
                type="button"
                disabled={dialogBusy}
                onClick={() => setEnteringTotals(true)}
                className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-sm font-medium text-cyan-800 hover:bg-cyan-500/20 dark:text-cyan-100 disabled:opacity-50"
                data-testid="trains-ev-enter-totals"
              >
                {t("economicVictory.missingOpponent.enterTotals")}
              </button>
              <Link
                href={uploadHref}
                onClick={onClose}
                className="inline-flex justify-center rounded-lg bg-hq-success px-4 py-2 text-sm font-medium text-white hover:bg-hq-success-hover"
                data-testid="trains-ev-upload-screenshot"
              >
                {t("economicVictory.missingOpponent.uploadScreenshot")}
              </Link>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
