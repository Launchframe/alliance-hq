"use client";

import { useCallback, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Dialog } from "@/components/ui/dialog";
import {
  FORM_SUBMIT_ENTER_KEY_HINT,
  handleTextareaEnterSubmit,
  preventDefaultFormSubmit,
} from "@/lib/client/form-enter-submit.shared";
import { SERVER_TIME_IANA } from "@/lib/timezone/constants";
import type { CoverageAcceptance, CoverageConflict } from "@/lib/time-off/coverage.shared";

function coverageSlotKey(conflict: CoverageConflict): string {
  return `${conflict.assignmentId}:${conflict.dutyRole}:${conflict.dutyDate}:${conflict.dutyStartAt ?? ""}`;
}

export function CoverageDescription({ conflict }: { conflict: CoverageConflict }) {
  const t = useTranslations("teamWork");
  const trains = useTranslations("trains.conductorHistory");
  const professions = useTranslations("videoReview.rosterProfession");
  const locale = useLocale();
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${conflict.dutyDate}T12:00:00Z`));
  const shiftFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: SERVER_TIME_IANA });
  return <div><p>{t("coverageConflict", { member: conflict.memberName, duty: conflict.dutyRole === "engineer" ? professions("engineer") : trains(conflict.dutyRole), date })}</p>
    {conflict.dutyStartAt && conflict.dutyEndAt ? <p>{shiftFormat.formatRange(new Date(conflict.dutyStartAt), new Date(conflict.dutyEndAt))}</p> : null}
  </div>;
}

export function useCoverageFetch() {
  const t = useTranslations("teamWork");
  const timeOff = useTranslations("timeOff.workflow");
  const [conflicts, setConflicts] = useState<CoverageConflict[] | null>(null);
  const [note, setNote] = useState("");
  const pending = useRef<((acceptance: CoverageAcceptance | null) => void) | null>(null);
  const finish = useCallback((acceptance: CoverageAcceptance | null) => {
    pending.current?.(acceptance);
    pending.current = null;
    setConflicts(null);
  }, []);
  const submitKeep = useCallback(() => {
    if (!note.trim() || !conflicts?.length) return;
    finish({ conflicts, note, requestId: crypto.randomUUID() });
  }, [conflicts, finish, note]);
  const coverageFetch = useCallback(async (url: string, init?: RequestInit): Promise<Response> => {
    let response = await fetch(url, init);
    let reviewed: CoverageConflict[] = [];
    while (response.status === 409) {
      const data = await response.clone().json().catch(() => null);
      if (data?.code !== "coverage_conflict" || !data.conflicts?.length || pending.current) return response;
      const current = data.conflicts as CoverageConflict[];
      const currentKeys = new Set(current.map(coverageSlotKey));
      reviewed = [...reviewed.filter((old) => !currentKeys.has(coverageSlotKey(old))), ...current];
      setNote("");
      setConflicts(reviewed);
      const acceptance = await new Promise<CoverageAcceptance | null>((resolve) => { pending.current = resolve; });
      if (!acceptance) return response;
      response = await fetch(url, { ...init, body: JSON.stringify({ ...JSON.parse(String(init?.body ?? "{}")), coverage: acceptance }) });
    }
    return response;
  }, []);
  const coverageDialog = <Dialog zIndex={300} open={conflicts !== null} onOpenChange={(open) => { if (!open) finish(null); }} title={t("keep")} data-testid="coverage-confirmation">
    <form
      className="space-y-4 p-4"
      onSubmit={(event) => {
        preventDefaultFormSubmit(event);
        submitKeep();
      }}
    >
      <h2 className="text-lg font-semibold">{t("keep")}</h2>
      {conflicts?.map((conflict) => <CoverageDescription key={coverageSlotKey(conflict)} conflict={conflict} />)}
      <p>{t("keepHint")}</p>
      <label className="block">{t("auditReason")}
        <textarea
          className="mt-2 w-full rounded border border-hq-border bg-hq-surface p-2"
          value={note}
          maxLength={500}
          onChange={(event) => setNote(event.target.value)}
          onKeyDown={(event) => handleTextareaEnterSubmit(event, submitKeep)}
          enterKeyHint={FORM_SUBMIT_ENTER_KEY_HINT}
        />
      </label>
      <div className="flex gap-3">
        <button type="button" onClick={() => finish(null)}>{timeOff("back")}</button>
        <button type="submit" disabled={!note.trim()}>{t("keep")}</button>
      </div>
    </form>
  </Dialog>;
  return { coverageFetch, coverageDialog };
}
