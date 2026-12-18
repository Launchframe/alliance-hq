"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { AppSelect } from "@/components/ui/AppSelect";
import { videoQueueTargetLabelKey } from "@/lib/video/video-queue-display.shared";
import { ENABLED_SCORE_TARGETS } from "@/lib/video/score-targets";
import { videoJobScoreTargetEditable } from "@/lib/video/score-target-change.shared";

const GROUP_ORDER = ["events", "recurring", "hq-native"] as const;

type Props = {
  jobId: string;
  scoreTarget: string | null | undefined;
  status: string;
  /** Queue rows use the short target names. The upload page uses nav names. */
  labels?: "nav" | "queue";
  onChanged?: (scoreTarget: string) => void;
};

export function JobScoreTargetControl({
  jobId,
  scoreTarget,
  status,
  labels = "nav",
  onChanged,
}: Props) {
  const t = useTranslations("video");
  const tNav = useTranslations("nav");
  const tQueue = useTranslations("videoQueue");
  const [value, setValue] = useState(scoreTarget ?? "");
  const [syncedTarget, setSyncedTarget] = useState(scoreTarget);
  const [pending, setPending] = useState(false);
  const editable = videoJobScoreTargetEditable(status);

  if (scoreTarget !== syncedTarget) {
    setSyncedTarget(scoreTarget);
    setValue(scoreTarget ?? "");
  }

  const labelKey = videoQueueTargetLabelKey(scoreTarget);
  const label = labelKey
    ? labels === "queue"
      ? tQueue(`targets.${labelKey}` as "targets.desertStorm")
      : tNav(labelKey as "desertStorm")
    : (scoreTarget ?? "—");

  if (!editable) {
    return <span>{label}</span>;
  }

  async function change(next: string) {
    if (!next || next === value || pending) return;
    const previous = value;
    setValue(next);
    setPending(true);
    try {
      const res = await fetch(
        `/api/tools/video-upload/${jobId}/score-target`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ scoreTarget: next }),
        },
      );
      if (!res.ok) {
        setValue(previous);
        return;
      }
      const body = (await res.json()) as { scoreTarget?: string };
      const saved = body.scoreTarget ?? next;
      setValue(saved);
      onChanged?.(saved);
    } catch {
      setValue(previous);
    } finally {
      setPending(false);
    }
  }

  return (
    <AppSelect
      value={value}
      onChange={(next) => void change(next)}
      disabled={pending}
      aria-label={t("scoreTargetLabel")}
      triggerClassName="py-1 text-xs"
      groups={GROUP_ORDER.map((group) => {
        const options = ENABLED_SCORE_TARGETS.filter(
          (target) => target.group === group,
        );
        if (options.length === 0) return null;
        return {
          label: tNav(`groups.${group}`),
          options: options.map((target) => ({
            value: target.id,
            searchText: tNav(target.labelKey),
            label: tNav(target.labelKey),
          })),
        };
      }).filter((group): group is NonNullable<typeof group> => group !== null)}
    />
  );
}
