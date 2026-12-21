"use client";

import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { TrainDayScoreStatsSummary } from "@/components/trains/TrainDayScoreStatsSummary";
import { Link } from "@/i18n/navigation";
import {
  currentGuidedStep,
  type GuidedFlowStep,
} from "@/lib/trains/guided-flow.shared";
import { buildConnectHref } from "@/lib/connect/connect-return-path.shared";
import { rosterSyncCapabilityAllowsInPageSync } from "@/lib/trains/roster-data-status.shared";
import type { TrainsRosterDataStatus } from "@/lib/trains/roster-data-status.shared";
import type { TrainDayScoreStats } from "@/lib/trains/day-score-stats.shared";
import type { TrainsVsDataStatus } from "@/lib/trains/vs-data-status.shared";
import type { ConductorMinimumsDataStatus } from "@/lib/trains/train-conductor-minimums.shared";
import type { PendingVsVideoCta } from "@/lib/trains/pending-vs-video-cta.shared";
import {
  conductorRuleLabelKey,
  eventUnboundLabelKey,
  ruleLabelText,
  type ConductorRule,
} from "@/lib/trains/rules/catalog.shared";
import {
  paletteIdForRule,
  scopeForRule,
} from "@/lib/trains/rules/palette.shared";

/** Default destination for the "upload score video" prerequisites link. */
const DEFAULT_VIDEO_UPLOAD_HREF =
  "/tools/video-upload?scoreTarget=vs-performance";

export type TrainsGuidedConductorFlowProps = {
  /** Rule painted on this day; null is free choice. */
  conductorRule: ConductorRule | null;
  /**
   * Readiness of the bound event's reviewed evidence (event_scores rules).
   * `ready` null = still loading/unknown (non-blocking); false = blocked.
   */
  eventEvidence?: { ready: boolean | null; eventId: string | null } | null;
  /** Opens the shared event rule picker (unbound / legacy event days). */
  onConfigureEvent?: () => void;
  /**
   * Template this day was painted from. When set and the conductor rule is
   * an unbound `event_scores` intent, the unbound label uses the
   * shared-template helper (`importedEventNeedsSelection`).
   */
  eventSourceTemplateId?: string | null;
  /** Pre-translated template explainer; falls back to `trains.templateDetails.*` when omitted. */
  templateDetailHint?: string | null;
  vsDataStatus: TrainsVsDataStatus | null;
  /** When minimums apply but HQ has no VS rows for the evaluation window. */
  conductorMinimumsDataStatus?: ConductorMinimumsDataStatus | null;
  /** VS upload deep link for the minimums evaluation window (when missing). */
  conductorMinimumsUploadHref?: string;
  /** Score source stats for the selected/today train day when scores apply. */
  scoreStats?: TrainDayScoreStats | null;
  rosterDataStatus: TrainsRosterDataStatus | null;
  hasConductor: boolean;
  /**
   * Real conductor assigned. Pending numbered ranks occupy the conductor step
   * without enabling lock.
   */
  readyToLock?: boolean;
  conductorName?: string | null;
  eligibilityOverridden?: boolean;
  /** A member is recorded as VIP. */
  hasVip: boolean;
  /** Officers recorded that this train has no VIP. */
  vipAbsent?: boolean;
  vipName?: string | null;
  locked: boolean;
  canRoll: boolean;
  canManualPick: boolean;
  canManualPickVip: boolean;
  /** Precomputed via `canSpinConductor(...)` in the dashboard — not re-derived here. */
  canSpinConductorWheel: boolean;
  /** VS Save Days with a free-choice VIP: one click draws both. */
  drawsPairedVip?: boolean;
  /** Precomputed via `canSpinVip(...)` in the dashboard — not re-derived here. */
  canSpinVipWheel: boolean;
  /** Used only to choose the "pick top scorer" label vs. the wheel/manual CTAs. */

  vipMech?: string | null;
  busy: boolean;
  onChangeTemplate: () => void;
  onRollConductor: () => void;
  onPickTopScorer: () => void;
  onPickConductorManual: () => void;
  /** Clear an unlocked pending conductor draft (releases the pool slot). */
  onClearPendingConductor?: () => void;
  onRollVip: () => void;
  onPickVipManual: () => void;
  /** Record an explicit "no VIP" and a violation against the conductor. */
  onMarkNoVip?: () => void;
  onLock: () => void;
  /** R4 confirmation gate before lock when alliance auto-nomination is enabled. */
  pendingConfirmation?: boolean;
  canConfirmNomination?: boolean;
  confirmationDeadlineLabel?: string;
  onConfirmNomination?: () => void;
  confirmNominationBusy?: boolean;
  /** Inline lock confirmation (e.g. Discord announce) — replaces the lock CTA in the Lock step. */
  lockConfirm?: ReactNode;
  /** Pool remaining + View pool — same panel as advanced mode, for depleting pools. */
  poolPanel?: ReactNode;
  /** Rendered inside the "Show advanced actions" disclosure (swap / reseed / unlock, etc). */
  advancedActions?: ReactNode;
  videoUploadHref?: string;
  /**
   * When a VS video for the score day is already pending/ready, prefer
   * Finalize / View video job over Upload (entry-aware returnTo baked in).
   */
  pendingVsVideoCta?: PendingVsVideoCta | null;
  /** Inline VS score upload. Replaces the prerequisites link when today's scores are missing. */
  scoreUpload?: ReactNode;
  rosterSyncBusy?: boolean;
  rosterSyncNotice?: string | null;
  rosterSyncNoticeTone?: "success" | "warning" | "error";
  onSyncRoster?: () => void;
  /** Share image export when a conductor is already assigned. */
  onShareImage?: () => void;
  shareBusy?: boolean;
  /** Copy-paste invite shown once both the conductor and VIP are known. */
  conductorInvite?: ReactNode;
};

type StepId =
  | "roster"
  | "prerequisites"
  | "template"
  | "conductor"
  | "vip"
  | "lock"
  | "done";
type StepStatus = "completed" | "current" | "upcoming" | "skipped" | "pending";

const STEP_ORDER: StepId[] = [
  "template",
  "roster",
  "prerequisites",
  "conductor",
  "vip",
  "lock",
  "done",
];

function stepStatus(
  step: StepId,
  current: GuidedFlowStep,
  vsDataRequired: boolean,
  rosterDataRequired: boolean,
): StepStatus {
  if (step === "prerequisites" && !vsDataRequired) return "skipped";
  if (step === "roster" && !rosterDataRequired) return "skipped";
  const stepIndex = STEP_ORDER.indexOf(step);
  const currentIndex = STEP_ORDER.indexOf(current);
  if (stepIndex < currentIndex) return "completed";
  if (stepIndex === currentIndex) return "current";
  return "upcoming";
}

type PrimaryAction = { label: string; onClick: () => void } | null;

function StepMarker({ status }: { status: StepStatus }) {
  if (status === "completed") {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cyan-500 text-white">
        <Check className="h-3.5 w-3.5" aria-hidden />
      </span>
    );
  }
  if (status === "current") {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-cyan-500 bg-cyan-500/15">
        <span className="h-2 w-2 rounded-full bg-cyan-500" aria-hidden />
      </span>
    );
  }
  if (status === "pending") {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-amber-500 bg-amber-100 dark:bg-amber-500/15">
        <span className="h-2 w-2 rounded-full bg-amber-600 dark:bg-amber-300" aria-hidden />
      </span>
    );
  }
  return (
    <span
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-hq-border bg-hq-canvas"
      aria-hidden
    />
  );
}

function PrimaryCtaButton({
  action,
  busy,
}: {
  action: PrimaryAction;
  busy: boolean;
}) {
  if (!action) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={action.onClick}
      data-testid="trains-guided-primary-cta"
      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-400 disabled:opacity-50 sm:w-auto"
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
      {action.label}
    </button>
  );
}

function ChangeLink({
  label,
  onClick,
  testId,
}: {
  label: string;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="text-xs font-medium text-cyan-300 hover:text-cyan-200 hover:underline"
    >
      {label}
    </button>
  );
}

function StepRow({
  status,
  title,
  isLast = false,
  children,
}: {
  status: StepStatus;
  title: string;
  isLast?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {!isLast ? (
        <span
          aria-hidden
          className={`absolute left-3 top-6 h-[calc(100%-1.5rem)] w-px ${
            status === "completed" ? "bg-cyan-500/50" : "bg-hq-border"
          }`}
        />
      ) : null}
      <StepMarker status={status} />
      <div className="min-w-0 flex-1 pt-0.5">
        <h4
          className={`text-sm font-medium ${
            status === "upcoming" || status === "skipped"
              ? "text-hq-fg-muted"
              : "text-hq-fg"
          }`}
        >
          {title}
        </h4>
        {children ? <div className="mt-1.5">{children}</div> : null}
      </div>
    </li>
  );
}

export function TrainsGuidedConductorFlow(props: TrainsGuidedConductorFlowProps) {
  const {
    conductorRule,
    eventEvidence = null,
    onConfigureEvent,
    eventSourceTemplateId = null,
    templateDetailHint,
    vsDataStatus,
    conductorMinimumsDataStatus = null,
    conductorMinimumsUploadHref,
    scoreStats = null,
    rosterDataStatus,
    hasConductor,
    readyToLock,
    conductorName,
    eligibilityOverridden = false,
    hasVip,
    vipAbsent = false,
    vipName,
    locked,
    canRoll,
    canManualPick,
    canManualPickVip,
    canSpinConductorWheel,
    drawsPairedVip = false,
    canSpinVipWheel,
    busy,
    onChangeTemplate,
    onRollConductor,
    onPickTopScorer,
    onPickConductorManual,
    onClearPendingConductor,
    onRollVip,
    onPickVipManual,
    onMarkNoVip,
    onLock,
    pendingConfirmation = false,
    canConfirmNomination = false,
    confirmationDeadlineLabel,
    onConfirmNomination,
    confirmNominationBusy = false,
    lockConfirm,
    poolPanel,
    advancedActions,
    videoUploadHref,
    pendingVsVideoCta = null,
    scoreUpload,
    rosterSyncBusy = false,
    rosterSyncNotice = null,
    rosterSyncNoticeTone = "success",
    onSyncRoster,
    onShareImage,
    shareBusy = false,
    conductorInvite = null,
  } = props;
  const tWheel = useTranslations("trains.wheel");

  const connectAshedHref = buildConnectHref("/trains");

  const t = useTranslations("trains.guidedFlow");
  const tTrains = useTranslations("trains");
  const tConfirmation = useTranslations("trains.conductorConfirmation");
  const tRules = useTranslations("trains.rules");
  const tEventEvidence = useTranslations("eventEvidence");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const lockStepRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!lockConfirm || !lockStepRef.current) return;
    lockStepRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [lockConfirm]);

  const vsRequired = Boolean(vsDataStatus?.required && !canManualPick);
  // Legacy event_top_x and unbound event_scores days block like missing
  // evidence, but with a "choose the event" recovery instead.
  const eventUnbound =
    conductorRule?.kind === "event_top_x" ||
    (conductorRule?.kind === "event_scores" &&
      !conductorRule.source.occurrenceId);
  const eventEvidenceRequired =
    conductorRule?.kind === "event_scores" ||
    conductorRule?.kind === "event_top_x";
  const eventEvidenceReady = eventEvidenceRequired
    ? eventUnbound
      ? false
      : eventEvidence
        ? eventEvidence.ready
        : null
    : null;
  const prerequisiteRequired = vsRequired || eventEvidenceRequired;
  const rosterRequired = Boolean(rosterDataStatus?.required);
  const vipResolved = hasVip || vipAbsent;
  const lockReady = readyToLock ?? hasConductor;
  const guidedInput = {
    hasConductor,
    readyToLock: lockReady,
    hasVip: vipResolved,
    locked,
    rosterDataRequired: rosterDataStatus?.required,
    rosterDataReady: rosterDataStatus?.ready,
    vsDataRequired: vsDataStatus?.required,
    vsDataReady: vsDataStatus?.ready,
    conductorManualPickAvailable: canManualPick,
    eventEvidenceRequired,
    eventEvidenceReady: eventEvidenceReady ?? undefined,
  };
  const current = currentGuidedStep(guidedInput);

  const rulePaletteId = paletteIdForRule(conductorRule);
  const ruleScope = scopeForRule(conductorRule);
  const eventUnboundKey = eventUnbound
    ? (eventUnboundLabelKey(conductorRule, eventSourceTemplateId) ??
      "eventNotSelected")
    : null;
  const conductorPickLabel = eventUnboundKey
    ? tEventEvidence(eventUnboundKey)
    : `${ruleLabelText(
        conductorRuleLabelKey(conductorRule),
        tRules,
        tEventEvidence,
      )}${ruleScope != null ? ` ${ruleScope}` : ""}`;
  const ruleDetailKey = `ruleDetails.${rulePaletteId}` as const;
  const conductorPickHint =
    templateDetailHint ??
    (rulePaletteId === "event_scores"
      ? tEventEvidence("chooseOccurrenceHint")
      : tTrains.has(ruleDetailKey)
        ? tTrains(ruleDetailKey)
        : null);

  const conductorAction: PrimaryAction = canSpinConductorWheel
    ? {
        label: drawsPairedVip
          ? tTrains("spinConductorAndVip")
          : t("steps.conductor.spin"),
        onClick: onRollConductor,
      }
    : canRoll &&
        (conductorRule?.kind === "vs_top_n" ||
          conductorRule?.kind === "donations_top") &&
        !canSpinConductorWheel
      ? { label: t("steps.conductor.pickTop"), onClick: onPickTopScorer }
      : null;

  const showSecondaryPickConductor =
    canManualPick &&
    conductorAction != null &&
    conductorAction.onClick !== onPickConductorManual;

  const vipAction: PrimaryAction = canSpinVipWheel
    ? { label: t("steps.vip.spin"), onClick: onRollVip }
    : canManualPickVip
      ? { label: t("steps.vip.pickManual"), onClick: onPickVipManual }
      : null;

  const showSecondaryPickVip =
    canManualPickVip &&
    vipAction != null &&
    vipAction.onClick !== onPickVipManual;

  const prerequisitesStatus = stepStatus(
    "prerequisites",
    current,
    prerequisiteRequired,
    rosterRequired,
  );
  const rosterStatus = stepStatus(
    "roster",
    current,
    prerequisiteRequired,
    rosterRequired,
  );
  const templateStatus = stepStatus(
    "template",
    current,
    prerequisiteRequired,
    rosterRequired,
  );
  const conductorStatus = stepStatus(
    "conductor",
    current,
    prerequisiteRequired,
    rosterRequired,
  );
  const vipStatus: StepStatus = !hasConductor
    ? "upcoming"
    : vipResolved
      ? "completed"
      : "current";
  const vipDisplayStatus: StepStatus =
    vipStatus === "completed" && !locked && hasVip && vipName ? "pending" : vipStatus;
  const lockStatus: StepStatus = !lockReady
    ? "upcoming"
    : locked
      ? "completed"
      : "current";
  const doneStatus = stepStatus("done", current, prerequisiteRequired, rosterRequired);
  const lockLabel =
    hasVip && !vipAbsent
      ? t("steps.lock.lockWithVip")
      : t("steps.lock.lockCta");

  const rosterRankLabel =
    rosterDataStatus?.poolType != null
      ? t(`steps.roster.rankLabels.${rosterDataStatus.poolType}`)
      : null;
  const rosterBodyKey =
    rosterDataStatus?.blockerKind === "conductor_minimums"
      ? "steps.roster.bodyConductorMinimums"
      : rosterDataStatus?.blockerKind === "missing_rank_pool"
        ? "steps.roster.bodyMissingRanks"
        : rosterDataStatus?.activeMemberCount === 0
          ? "steps.roster.bodyEmpty"
          : "steps.roster.bodyEmpty";
  const canInPageRosterSync =
    rosterDataStatus != null &&
    rosterSyncCapabilityAllowsInPageSync(rosterDataStatus.syncCapability);
  const showRosterSyncCta =
    canInPageRosterSync &&
    onSyncRoster != null &&
    (rosterDataStatus?.blockerKind === "empty_roster" ||
      rosterDataStatus?.blockerKind === "missing_rank_pool");
  const showRosterMembersLink =
    rosterDataStatus?.blockerKind === "missing_rank_pool" &&
    !canInPageRosterSync;
  const showRosterUploadScores =
    rosterDataStatus?.blockerKind === "conductor_minimums" &&
    canSpinConductorWheel &&
    !canManualPick;
  const rosterPrimaryLabel =
    rosterDataStatus?.syncCapability === "native_reload"
      ? t("steps.roster.refreshNative")
      : t("steps.roster.syncAshed");

  return (
    <div
      className="flex flex-col gap-3"
      data-testid="trains-guided-conductor-flow"
    >
      <h3 className="text-sm font-medium text-hq-fg-muted">{t("heading")}</h3>

      {poolPanel ? (
        <div data-testid="trains-guided-pool-panel">{poolPanel}</div>
      ) : null}

      <ol className="flex flex-col">
        <StepRow status={templateStatus} title={t("steps.template.title")}>
          <div className="flex flex-wrap items-center gap-2">
            {conductorPickLabel ? (
              <span className="text-sm text-hq-fg-muted">{conductorPickLabel}</span>
            ) : null}
            {!locked ? (
              <ChangeLink label={t("steps.template.change")} onClick={onChangeTemplate} />
            ) : null}
          </div>
          {conductorPickHint ? (
            <p className="mt-1.5 text-xs leading-relaxed text-hq-fg-muted">
              {conductorPickHint}
            </p>
          ) : null}
        </StepRow>

        {rosterStatus !== "skipped" ? (
          <StepRow status={rosterStatus} title={t("steps.roster.title")}>
            {rosterStatus === "current" ? (
              <div
                className="flex flex-col gap-2"
                data-testid="trains-guided-roster"
              >
                <p className="text-sm text-hq-fg">
                  {rosterDataStatus?.syncCapability === "none"
                    ? t("steps.roster.bodyNoSyncPath")
                    : t(rosterBodyKey, {
                        rankLabel: rosterRankLabel ?? "",
                      })}
                </p>
                {rosterSyncNotice ? (
                  <p
                    className={
                      rosterSyncNoticeTone === "warning"
                        ? "text-xs text-amber-600 dark:text-amber-400"
                        : rosterSyncNoticeTone === "error"
                          ? "text-xs text-hq-danger"
                          : "text-xs text-hq-success"
                    }
                  >
                    {rosterSyncNotice}
                  </p>
                ) : null}
                {showRosterSyncCta ? (
                  <PrimaryCtaButton
                    action={{
                      label: rosterSyncBusy
                        ? t("steps.roster.syncing")
                        : rosterPrimaryLabel,
                      onClick: onSyncRoster,
                    }}
                    busy={busy || rosterSyncBusy}
                  />
                ) : null}
                {rosterDataStatus?.syncCapability === "none" ? (
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                    <Link
                      href={connectAshedHref}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-400 sm:w-auto"
                    >
                      {t("steps.roster.connectAshed")}
                    </Link>
                    <Link
                      href="/members"
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface sm:w-auto"
                    >
                      {t("steps.roster.goToMembers")}
                    </Link>
                  </div>
                ) : showRosterUploadScores ? (
                  <Link
                    href={videoUploadHref ?? DEFAULT_VIDEO_UPLOAD_HREF}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-400 sm:w-auto"
                  >
                    {t("steps.prerequisites.uploadLink")}
                  </Link>
                ) : showRosterMembersLink ? (
                  <Link
                    href="/members"
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface sm:w-auto"
                  >
                    {t("steps.roster.goToMembers")}
                  </Link>
                ) : null}
              </div>
            ) : rosterStatus === "completed" ? (
              <p className="text-xs text-hq-fg-muted">
                {t("steps.roster.syncSuccess", {
                  count: rosterDataStatus?.activeMemberCount ?? 0,
                })}
              </p>
            ) : null}
          </StepRow>
        ) : null}

        {prerequisitesStatus !== "skipped" ? (
          <StepRow
            status={prerequisitesStatus}
            title={t("steps.prerequisites.title")}
          >
            {prerequisitesStatus === "current" &&
            eventEvidenceRequired &&
            eventUnbound ? (
              <div
                className="flex flex-col gap-2"
                data-testid="trains-guided-prerequisites"
              >
                <p className="text-sm text-hq-fg">
                  {tEventEvidence(eventUnboundKey ?? "eventNotSelected")}
                </p>
                {onConfigureEvent ? (
                  <button
                    type="button"
                    data-testid="trains-guided-configure-event"
                    onClick={onConfigureEvent}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-400 sm:w-auto"
                  >
                    {tEventEvidence("chooseEvent")}
                  </button>
                ) : null}
              </div>
            ) : prerequisitesStatus === "current" && eventEvidenceRequired ? (
              <div
                className="flex flex-col gap-2"
                data-testid="trains-guided-prerequisites"
              >
                <p className="text-sm text-hq-fg">
                  {tEventEvidence("pendingEvidence")}
                </p>
                <Link
                  href={
                    eventEvidence?.eventId
                      ? `/events/${eventEvidence.eventId}`
                      : "/events"
                  }
                  data-testid="trains-guided-review-event"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-400 sm:w-auto"
                >
                  {tEventEvidence("reviewEvent")}
                </Link>
              </div>
            ) : prerequisitesStatus === "current" ? (
              <div
                className="flex flex-col gap-2"
                data-testid="trains-guided-prerequisites"
              >
                <p className="text-sm text-hq-fg">
                  {t("steps.prerequisites.bodyMissing")}
                </p>
                {scoreStats ? (
                  <TrainDayScoreStatsSummary stats={scoreStats} />
                ) : null}
                {scoreUpload ?? (
                <Link
                  href={videoUploadHref ?? DEFAULT_VIDEO_UPLOAD_HREF}
                  data-testid="trains-guided-upload-link"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-400 sm:w-auto"
                >
                  {t("steps.prerequisites.uploadLink")}
                </Link>
                )}
              </div>
            ) : prerequisitesStatus === "completed" && eventEvidenceRequired ? (
              <p className="text-xs text-hq-fg-muted">
                {tEventEvidence("readyForDraws")}
              </p>
            ) : prerequisitesStatus === "completed" ? (
              scoreStats ? (
                <TrainDayScoreStatsSummary stats={scoreStats} />
              ) : (
                <p className="text-xs text-hq-fg-muted">
                  {t("steps.prerequisites.bodyReady", {
                    count: vsDataStatus?.scoreCount ?? 0,
                  })}
                </p>
              )
            ) : null}
          </StepRow>
        ) : null}

        <StepRow status={conductorStatus} title={t("steps.conductor.title")}>
          {conductorStatus === "completed" ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-hq-fg-muted">
                  {t("steps.conductor.assigned", { name: conductorName ?? "—" })}
                </span>
                {eligibilityOverridden ? (
                  <span
                    className="rounded-full bg-hq-warning/15 px-2 py-0.5 text-xs font-medium text-hq-warning"
                    data-testid="trains-conductor-eligibility-override"
                    title={tTrains("conductorEligibilityOverrideHint")}
                  >
                    {tTrains("conductorEligibilityOverrideBadge")}
                  </span>
                ) : null}
                {!locked && canSpinConductorWheel ? (
                  <ChangeLink
                    label={
                      drawsPairedVip
                        ? tTrains("spinConductorAndVip")
                        : tWheel("spinAgain")
                    }
                    onClick={onRollConductor}
                    testId="trains-guided-spin-again"
                  />
                ) : null}
                {!locked &&
                canRoll &&
                conductorRule?.kind === "vs_top_n" &&
                !canSpinConductorWheel ? (
                  <ChangeLink
                    label={t("steps.conductor.pickTop")}
                    onClick={onPickTopScorer}
                  />
                ) : null}
                {!locked && canManualPick ? (
                  <ChangeLink
                    label={t("steps.conductor.change")}
                    onClick={onPickConductorManual}
                  />
                ) : null}
                {!locked && onClearPendingConductor ? (
                  <button
                    type="button"
                    disabled={busy}
                    data-testid="trains-clear-pending-conductor"
                    onClick={onClearPendingConductor}
                    className="rounded-lg border border-hq-border bg-hq-canvas px-3 py-1.5 text-xs font-medium text-hq-fg hover:bg-hq-surface disabled:opacity-50"
                  >
                    {t("steps.conductor.clear")}
                  </button>
                ) : null}
              </div>
              {onShareImage ? (
                <button
                  type="button"
                  disabled={shareBusy || busy}
                  data-testid="trains-guided-share-image"
                  onClick={onShareImage}
                  className="inline-flex w-full items-center justify-center rounded-lg border border-[#8957e5]/50 bg-[#8957e5]/10 px-4 py-2 text-sm font-medium text-[#8250df] hover:bg-[#8957e5]/20 disabled:opacity-50 sm:w-auto dark:text-[#d2a8ff]"
                >
                  {shareBusy
                    ? tWheel("share.exporting")
                    : tWheel("share.action")}
                </button>
              ) : null}
              {conductorInvite}
            </div>
          ) : conductorStatus === "current" ? (
            <div className="flex flex-col gap-2">
              {conductorMinimumsDataStatus?.applies &&
              conductorMinimumsDataStatus.missingVsScores ? (
                <div
                  className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2"
                  data-testid="trains-conductor-minimums-warning"
                >
                  <p className="text-sm text-hq-fg">
                    {conductorMinimumsDataStatus.evaluationWindow === "weekly"
                      ? t("steps.conductor.minimumsMissingScores.bodyWeekly", {
                          start: conductorMinimumsDataStatus.periodStart,
                          end: conductorMinimumsDataStatus.periodEnd,
                        })
                      : t("steps.conductor.minimumsMissingScores.bodyDaily", {
                          date: conductorMinimumsDataStatus.periodStart,
                        })}
                  </p>
                  <Link
                    href={
                      conductorMinimumsUploadHref ??
                      videoUploadHref ??
                      DEFAULT_VIDEO_UPLOAD_HREF
                    }
                    data-testid="trains-conductor-minimums-upload-link"
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-400 sm:w-auto"
                  >
                    {t("steps.conductor.minimumsMissingScores.uploadLink")}
                  </Link>
                </div>
              ) : null}
              {vsDataStatus?.required && vsDataStatus.ready ? (
                scoreStats ? (
                  <TrainDayScoreStatsSummary stats={scoreStats} />
                ) : (
                  <p className="text-xs text-hq-fg-muted">
                    {t("steps.prerequisites.bodyReady", {
                      count: vsDataStatus.scoreCount,
                    })}
                  </p>
                )
              ) : null}
              {vsDataStatus?.required &&
              !vsDataStatus.ready &&
              vsDataStatus.kind === "prior_day_vs" ? (
                <div
                  className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2"
                  data-testid="trains-guided-missing-scores"
                >
                  <p className="text-sm text-hq-fg">
                    {pendingVsVideoCta?.kind === "finalize"
                      ? t("steps.prerequisites.bodyPendingReview")
                      : pendingVsVideoCta?.kind === "processing"
                        ? t("steps.prerequisites.bodyProcessing")
                        : t("steps.prerequisites.bodyMissing")}
                  </p>
                  {scoreUpload ?? (
                    <Link
                      href={
                        pendingVsVideoCta?.href ??
                        videoUploadHref ??
                        DEFAULT_VIDEO_UPLOAD_HREF
                      }
                      data-testid={
                        pendingVsVideoCta?.kind === "finalize"
                          ? "trains-guided-missing-scores-review"
                          : pendingVsVideoCta?.kind === "processing"
                            ? "trains-guided-missing-scores-processing"
                            : "trains-guided-missing-scores-upload"
                      }
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-400 sm:w-auto"
                    >
                      {pendingVsVideoCta?.kind === "finalize"
                        ? t("steps.prerequisites.linkReview")
                        : pendingVsVideoCta?.kind === "processing"
                          ? t("steps.prerequisites.linkProcessing")
                          : t("steps.prerequisites.uploadLink")}
                    </Link>
                  )}
                </div>
              ) : null}
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                {conductorAction ? (
                  <PrimaryCtaButton action={conductorAction} busy={busy} />
                ) : canManualPick ? (
                  <PrimaryCtaButton
                    action={{
                      label: t("steps.conductor.pickManual"),
                      onClick: onPickConductorManual,
                    }}
                    busy={busy}
                  />
                ) : null}
                {showSecondaryPickConductor ? (
                  <button
                    type="button"
                    onClick={onPickConductorManual}
                    data-testid="trains-guided-pick-conductor"
                    className="inline-flex w-full items-center justify-center rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface sm:w-auto"
                  >
                    {t("steps.conductor.pickManual")}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </StepRow>

        <StepRow status={vipDisplayStatus} title={t("steps.vip.title")}>
          {vipDisplayStatus === "pending" ? (
            <p className="text-sm text-hq-fg" data-testid="trains-guided-vip-pending">
              {t("steps.vip.assigned", { name: vipName ?? "—" })}
            </p>
          ) : vipStatus === "completed" ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-hq-fg-muted">
                {vipAbsent
                  ? tRules("vipNone")
                  : t("steps.vip.assigned", { name: vipName ?? "—" })}
              </span>
              {canManualPickVip ? (
                <ChangeLink label={t("steps.vip.change")} onClick={onPickVipManual} />
              ) : null}
            </div>
          ) : vipStatus === "current" ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {vipAction ? (
                <PrimaryCtaButton action={vipAction} busy={busy} />
              ) : null}
              {canManualPickVip && !vipAction ? (
                <PrimaryCtaButton
                  action={{
                    label: t("steps.vip.pickManual"),
                    onClick: onPickVipManual,
                  }}
                  busy={busy}
                />
              ) : null}
              {showSecondaryPickVip ? (
                <button
                  type="button"
                  onClick={onPickVipManual}
                  data-testid="trains-guided-pick-vip"
                  className="inline-flex w-full items-center justify-center rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface sm:w-auto"
                >
                  {t("steps.vip.pickManual")}
                </button>
              ) : null}
              {onMarkNoVip ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onMarkNoVip}
                  data-testid="trains-guided-no-vip"
                  className="inline-flex w-full items-center justify-center rounded-lg border border-hq-border bg-hq-canvas px-4 py-2 text-sm font-medium text-hq-fg hover:bg-hq-surface disabled:opacity-50 sm:w-auto"
                >
                  {tRules("vipNone")}
                </button>
              ) : null}
            </div>
          ) : null}
        </StepRow>

        <StepRow status={lockStatus} title={t("steps.lock.title")}>
          {lockStatus === "current" ? (
            <div ref={lockStepRef} className="flex flex-col gap-2">
              {pendingConfirmation && canConfirmNomination ? (
                <div
                  className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2"
                  data-testid="trains-conductor-pending-confirmation"
                >
                  <p className="text-sm text-hq-fg">
                    {tConfirmation("pending", {
                      name: conductorName?.trim() || "—",
                      time: confirmationDeadlineLabel ?? "—",
                    })}
                  </p>
                  <button
                    type="button"
                    disabled={busy || confirmNominationBusy}
                    onClick={() => onConfirmNomination?.()}
                    className="inline-flex w-full items-center justify-center rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-400 disabled:opacity-50 sm:w-auto"
                  >
                    {confirmNominationBusy
                      ? tConfirmation("confirming")
                      : tConfirmation("confirmButton")}
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-sm text-hq-fg-muted">{t("steps.lock.ready")}</p>
                  {lockConfirm ?? (
                    <PrimaryCtaButton
                      action={{ label: lockLabel, onClick: onLock }}
                      busy={busy}
                    />
                  )}
                </>
              )}
            </div>
          ) : null}
        </StepRow>

        <StepRow status={doneStatus} title={t("steps.done.title")} isLast>
          <div className="flex flex-col gap-2">
            {doneStatus === "current" ? (
              <p className="text-sm text-hq-fg-muted">{t("steps.done.summary")}</p>
            ) : null}
            {advancedActions ? (
              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  data-testid="trains-guided-advanced-toggle"
                  className="inline-flex items-center gap-1 text-sm font-medium text-cyan-300 hover:text-cyan-200 hover:underline"
                >
                  {showAdvanced ? t("steps.done.hideAdvanced") : t("steps.done.showAdvanced")}
                  {showAdvanced ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                  )}
                </button>
                {/* Keep advanced actions mounted (hidden) so spin-week hotkey /
                    walkthrough targets remain queryable while collapsed. */}
                <div
                  className={
                    showAdvanced
                      ? "mt-3 flex flex-col gap-3 border-t border-hq-border pt-3"
                      : "hidden"
                  }
                >
                  {advancedActions}
                </div>
              </div>
            ) : null}
          </div>
        </StepRow>
      </ol>
    </div>
  );
}
