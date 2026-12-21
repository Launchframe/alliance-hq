import "server-only";

import { loadAllianceRow } from "@/lib/members/game-roster";
import { loadTimeOffAvailability } from "@/lib/time-off/availability.server";
import {
  buildDaySpinExclusionSet,
  filterDaySpinCandidates,
} from "@/lib/trains/day-spin-exclusions.shared";
import { listDaySpinExcludedMemberIds } from "@/lib/trains/day-spin-exclusions.server";
import { previewEventEligibility } from "@/lib/trains/event-eligibility.server";
import { fetchNativeVrTopScorers } from "@/lib/trains/native-scores.server";
import {
  isNumberedSpinFallbackEligible,
  resolveNumberedSpinPoolSize,
} from "@/lib/trains/numbered-spin.shared";
import { getConductorRecord } from "@/lib/trains/repository";
import { TrainRollError } from "@/lib/trains/roll-errors.server";
import type { ConductorRule, VipRule } from "@/lib/trains/rules/catalog.shared";
import { assertRollAllowed } from "@/lib/trains/service";
import {
  DEFAULT_TRAIN_TRACK,
  type TrainTrack,
} from "@/lib/trains/track.shared";
import { fetchAllianceVsTopScorersForTrainDate } from "@/lib/trains/vs-scores.server";
import { isVrTopScopeUnlocked } from "@/lib/trains/conductor-top-n.shared";
import { countAllianceVrReporters } from "@/lib/trains/vr-reporter-count.server";
import type { TrainRollErrorDetails } from "@/lib/trains/roll-errors.shared";

function rejectFallback(message: string): never {
  throw new TrainRollError(message, { code: "NO_WHEEL_CANDIDATES" });
}

function allowIfMissingEvidence(
  details: TrainRollErrorDetails,
  rule: ConductorRule | VipRule | null,
): void {
  if (isNumberedSpinFallbackEligible(details, rule)) return;
  rejectFallback("Numbered fallback is only available when scores or event evidence are missing.");
}

/**
 * Numbered 1..N draws are allowed only on a rollable date, and only when the
 * normal wheel is blocked by missing scores or unready event evidence.
 */
export async function assertNumberedSpinFallbackAllowed(input: {
  allianceId: string;
  date: string;
  role: "conductor" | "vip";
  seasonKey: string;
  track?: TrainTrack;
  rule: ConductorRule | VipRule | null;
}): Promise<void> {
  assertRollAllowed(input.date);

  const poolSize = resolveNumberedSpinPoolSize(input.rule);
  if (poolSize === null || !input.rule) {
    rejectFallback("Numbered spin fallback is only available for Top-N score rules.");
  }

  const track = input.track ?? DEFAULT_TRAIN_TRACK;
  const rule = input.rule;

  if (rule.kind === "vs_top_n") {
    const allianceRow = await loadAllianceRow(input.allianceId);
    const leadDays = allianceRow?.trainConductorLeadTimeDays ?? 0;
    const limit = input.role === "vip" ? poolSize + 1 : poolSize;
    const top = await fetchAllianceVsTopScorersForTrainDate(
      input.allianceId,
      input.date,
      limit,
      leadDays,
    );
    const record =
      input.role === "vip"
        ? await getConductorRecord(
            input.allianceId,
            input.date,
            input.seasonKey,
            undefined,
            track,
          )
        : null;
    const scoped =
      input.role === "vip"
        ? top.filter((candidate) => candidate.memberId !== record?.conductorMemberId)
        : top;
    if (scoped.length === 0) {
      allowIfMissingEvidence(
        { code: "NO_WHEEL_CANDIDATES", candidateKind: "vs" },
        rule,
      );
      return;
    }
    const { awayMemberIds } = await loadTimeOffAvailability(
      input.allianceId,
      input.date,
    );
    const available = scoped.filter(
      (candidate) => !awayMemberIds.has(candidate.memberId),
    );
    if (available.length === 0) {
      rejectFallback("No available VS candidates remain for the normal wheel.");
    }
    const excluded = buildDaySpinExclusionSet({
      storedMemberIds: await listDaySpinExcludedMemberIds(
        input.allianceId,
        input.date,
        undefined,
        track,
      ),
    });
    if (filterDaySpinCandidates(available, excluded).length === 0) {
      allowIfMissingEvidence(
        {
          code: "NO_WHEEL_CANDIDATES",
          candidateKind: "vs",
          spinBlockReason: "day_spin_exhausted",
        },
        rule,
      );
    }
    rejectFallback("VS scores are already available for the normal wheel.");
  }

  if (rule.kind === "vr_top_n") {
    const reporterCount = await countAllianceVrReporters(input.allianceId);
    // Locked Top-N scope means the normal wheel cannot form yet — the same
    // missing-reports condition the numbered fallback is meant to cover.
    if (!isVrTopScopeUnlocked(rule.topN, reporterCount)) {
      allowIfMissingEvidence(
        { code: "NO_WHEEL_CANDIDATES", candidateKind: "vr" },
        rule,
      );
      return;
    }
    const top = await fetchNativeVrTopScorers(
      input.allianceId,
      poolSize,
      input.seasonKey,
    );
    if (top.length < poolSize) {
      allowIfMissingEvidence(
        { code: "NO_WHEEL_CANDIDATES", candidateKind: "vr" },
        rule,
      );
      return;
    }
    const { awayMemberIds } = await loadTimeOffAvailability(
      input.allianceId,
      input.date,
    );
    const available = top.filter(
      (candidate) => !awayMemberIds.has(candidate.memberId),
    );
    if (available.length === 0) {
      rejectFallback("No available VR candidates remain for the normal wheel.");
    }
    const excluded = buildDaySpinExclusionSet({
      storedMemberIds: await listDaySpinExcludedMemberIds(
        input.allianceId,
        input.date,
        undefined,
        track,
      ),
    });
    if (filterDaySpinCandidates(available, excluded).length === 0) {
      allowIfMissingEvidence(
        {
          code: "NO_WHEEL_CANDIDATES",
          candidateKind: "vr",
          spinBlockReason: "day_spin_exhausted",
        },
        rule,
      );
    }
    rejectFallback("VR standings are already available for the normal wheel.");
  }

  if (rule.kind === "event_scores") {
    const preview = await previewEventEligibility(
      { allianceId: input.allianceId, hqUserId: null, sessionId: null },
      {
        date: input.date,
        role: input.role,
        rule,
        seasonKey: input.seasonKey,
        track,
      },
    );
    if (!preview.eligibility.ok) {
      allowIfMissingEvidence(
        {
          code:
            preview.eligibility.reason === "unbound"
              ? "EVENT_NOT_READY"
              : "PENDING_EVIDENCE",
          candidateKind: "event",
        },
        rule,
      );
      return;
    }
    if (preview.eligibility.candidates.length === 0) {
      allowIfMissingEvidence(
        { code: "PENDING_EVIDENCE", candidateKind: "event" },
        rule,
      );
      return;
    }
    rejectFallback("Event evidence is already ready for the normal wheel.");
  }

  rejectFallback("Numbered spin fallback is only available for Top-N score rules.");
}
