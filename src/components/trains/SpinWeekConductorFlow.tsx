"use client";

import { useCallback, useMemo, useRef, useState, useImperativeHandle, forwardRef, type RefObject } from "react";
import { useTranslations } from "next-intl";

import { ConductorWheelModal } from "@/components/trains/ConductorWheelModal";
import { EconomicVictoryMissingOpponentDialog } from "@/components/trains/EconomicVictoryMissingOpponentDialog";
import { EconomyWeekScoresOptionalDialog } from "@/components/trains/EconomyWeekScoresOptionalDialog";
import { SpinWeekConfirmDialog } from "@/components/trains/SpinWeekConfirmDialog";
import {
  applyOptimisticConductorRoll,
  type TrainsDashboardSnapshot,
} from "@/lib/trains/optimistic-dashboard.shared";
import {
  isWheelBlockedError,
  parseTrainRollError,
  type TrainRollErrorDetails,
} from "@/lib/trains/roll-errors.shared";
import type {
  ConductorRule,
  VipRule,
} from "@/lib/trains/rules/catalog.shared";
import type { EconomicVictoryReport } from "@/lib/trains/economic-victory-report.shared";
import type { PoolRefreshedInfo, RollResult } from "@/lib/trains/types";
import type { MemberQualificationPayload } from "@/lib/trains/train-conductor-minimums.shared";
import {
  spinWeekDayLabel,
  spinWheelDatesForRestOfWeek,
  type SpinWeekDayConfig,
  type SpinWeekDayRecord,
  type SpinWeekResultRow,
} from "@/lib/trains/spin-week.shared";
import {
  shouldConfirmEconomyWeekWithoutScores,
  type TrainsVsDataStatus,
} from "@/lib/trains/vs-data-status.shared";

const MAX_DISQUALIFIED_RETRIES = 10;

type RollResponse = {
  result?: RollResult;
  stats?: {
    lastConductedDate: string | null;
    conductsThisYear: number;
  };
  error?: string;
};

export type SpinWeekConductorFlowHandle = {
  spinDates: (dates: string[]) => void;
};

type Props = {
  weekStart: string;
  weekEnd: string;
  today: string;
  dayConfigs: SpinWeekDayConfig[];
  weekRecords: SpinWeekDayRecord[];
  canManageTrains: boolean;
  canSpinViewedWeek: boolean;
  wheelSpeedMultiplier?: number;
  snapshotRef: RefObject<TrainsDashboardSnapshot>;
  applySnapshot: (next: TrainsDashboardSnapshot) => void;
  presentPoolRefreshedHints: (items: PoolRefreshedInfo[]) => void;
  onError: (message: string) => void;
  /** Surface structured wheel/pool blocks with recovery CTAs on the dashboard. */
  onWheelBlocked?: (details: TrainRollErrorDetails) => void;
  onRefresh: () => void;
  /** Fires when every wheel animation in a batch finishes and the confirm dialog opens. */
  onSpinBatchComplete?: () => void;
  /** Hide the week spin trigger button (month toolbar uses imperative spin). */
  showTrigger?: boolean;
  vsDataStatus?: TrainsVsDataStatus | null;
  videoUploadHref?: string;
};

type FlowPhase = "idle" | "spinning" | "confirm";

export const SpinWeekConductorFlow = forwardRef<
  SpinWeekConductorFlowHandle,
  Props
>(function SpinWeekConductorFlow(
  {
    weekStart,
    weekEnd,
    today,
    dayConfigs,
    weekRecords,
    canManageTrains,
    canSpinViewedWeek,
    wheelSpeedMultiplier = 1,
    snapshotRef,
    applySnapshot,
    presentPoolRefreshedHints,
    onError,
    onWheelBlocked,
    onRefresh,
    onSpinBatchComplete,
    showTrigger = true,
    vsDataStatus = null,
    videoUploadHref = "/tools/video-upload?scoreTarget=vs-performance",
  },
  ref,
) {
  const t = useTranslations("trains.spinWeek");
  const tTrains = useTranslations("trains");
  const [phase, setPhase] = useState<FlowPhase>("idle");
  const [confirmResults, setConfirmResults] = useState<SpinWeekResultRow[]>([]);
  const [wheelOpen, setWheelOpen] = useState(false);
  const [wheelCandidates, setWheelCandidates] = useState<
    Array<{ memberId: string; memberName: string; priorDayVsScore?: number }>
  >([]);
  const [wheelWinner, setWheelWinner] = useState<{
    memberId: string;
    memberName: string;
    priorDayVsScore?: number;
  } | null>(null);
  const [wheelRule, setWheelRule] = useState<ConductorRule | VipRule | null>(
    null,
  );
  const [wheelStats, setWheelStats] = useState<RollResponse["stats"] | null>(
    null,
  );
  const [wheelQualification, setWheelQualification] =
    useState<MemberQualificationPayload | null>(null);
  const [wheelDayLabel, setWheelDayLabel] = useState<string | null>(null);
  const [wheelRoleLabel, setWheelRoleLabel] = useState<string | null>(null);
  const [wheelReport, setWheelReport] = useState<EconomicVictoryReport | null>(
    null,
  );
  const [pendingEconomyConfirmDates, setPendingEconomyConfirmDates] = useState<
    string[] | null
  >(null);
  const [evMissingOpponentDate, setEvMissingOpponentDate] = useState<
    string | null
  >(null);
  const evOpponentGateRef = useRef<{
    date: string;
    resolve: (proceed: boolean) => void;
  } | null>(null);

  const pendingRollRef = useRef<{
    date: string;
    role: "conductor" | "vip";
    result: RollResult;
  } | null>(null);
  const pairedVipFollowUpRef = useRef<{
    vip: NonNullable<RollResult["pairedVip"]>;
    boardRule: ConductorRule | VipRule | null;
  } | null>(null);
  const wheelDoneRef = useRef<(() => void) | null>(null);
  const abortRef = useRef(false);

  const defaultEligibleDates = useMemo(
    () =>
      spinWheelDatesForRestOfWeek({
        today,
        weekStart,
        weekEnd,
        dayConfigs,
        weekRecords,
      }),
    [today, weekStart, weekEnd, dayConfigs, weekRecords],
  );

  const disabled =
    !canSpinViewedWeek || defaultEligibleDates.length === 0 || phase !== "idle";
  const disabledReason = !canSpinViewedWeek
    ? t("disabledReason.pastWeek")
    : defaultEligibleDates.length === 0
      ? t("disabledReason.noEligibleDays")
      : null;

  const waitForWheel = useCallback(
    () =>
      new Promise<void>((resolve) => {
        wheelDoneRef.current = resolve;
      }),
    [],
  );

  const resolveEvOpponentGate = useCallback((proceed: boolean) => {
    const pending = evOpponentGateRef.current;
    evOpponentGateRef.current = null;
    setEvMissingOpponentDate(null);
    pending?.resolve(proceed);
  }, []);

  const ensureEconomicVictoryOpponent = useCallback(
    async (date: string) => {
      const rule =
        dayConfigs.find((row) => row.date === date)?.conductorRule ?? null;
      if (rule?.kind !== "economic_victory") return true;
      const statusRes = await fetch(
        `/api/trains/economic-victory/match-status?date=${encodeURIComponent(date)}`,
      );
      const statusBody = (await statusRes.json().catch(() => null)) as {
        opponentPresent?: boolean;
      } | null;
      if (!statusRes.ok || statusBody?.opponentPresent === true) return true;
      return new Promise<boolean>((resolve) => {
        evOpponentGateRef.current = { date, resolve };
        setEvMissingOpponentDate(date);
      });
    },
    [dayConfigs],
  );

  const rollConductorForDate = useCallback(async (date: string) => {
    const res = await fetch("/api/trains/conductor/roll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "conductor", date }),
    });
    return (await res.json()) as RollResponse;
  }, []);

  const rollUntilQualified = useCallback(
    async (date: string) => {
      for (let attempt = 0; attempt < MAX_DISQUALIFIED_RETRIES; attempt += 1) {
        const body = await rollConductorForDate(date);
        if (!body.result) {
          const blocked = parseTrainRollError(body);
          if (isWheelBlockedError(blocked)) {
            const err = new Error(body.error ?? t("rollFailed")) as Error & {
              wheelBlocked?: TrainRollErrorDetails;
            };
            err.wheelBlocked = blocked;
            throw err;
          }
          throw new Error(body.error ?? t("rollFailed"));
        }
        if (
          !body.result.qualification ||
          body.result.qualification.qualified
        ) {
          return body;
        }
      }
      throw new Error(t("disqualifiedExhausted"));
    },
    [rollConductorForDate, t],
  );

  const handleAutomatedRevealComplete = useCallback(() => {
    const pending = pendingRollRef.current;
    const followUp =
      pending?.role === "conductor" &&
      pending.result.draftPersisted !== false
        ? pairedVipFollowUpRef.current
        : null;
    pairedVipFollowUpRef.current = null;

    if (pending && pending.result.draftPersisted !== false) {
      applySnapshot(
        applyOptimisticConductorRoll(
          snapshotRef.current,
          pending.date,
          pending.role,
          pending.result,
        ),
      );
      if (pending.result.poolRefreshed) {
        presentPoolRefreshedHints([pending.result.poolRefreshed]);
      }
    }

    pendingRollRef.current = null;
    setWheelQualification(null);
    setWheelReport(null);

    if (followUp && pending) {
      pendingRollRef.current = {
        date: pending.date,
        role: "vip",
        result: {
          memberId: followUp.vip.memberId,
          memberName: followUp.vip.memberName,
          mechanism: "r3_lottery",
          isAutomatic: false,
          wheelCandidates: followUp.vip.wheelCandidates,
          draftPersisted: true,
        },
      };
      setWheelCandidates(followUp.vip.wheelCandidates ?? []);
      setWheelWinner({
        memberId: followUp.vip.memberId,
        memberName: followUp.vip.memberName,
      });
      setWheelRule(followUp.boardRule);
      setWheelRoleLabel(tTrains("spinSource.vipRole"));
      setWheelOpen(true);
      return;
    }

    setWheelOpen(false);
    setWheelDayLabel(null);
    setWheelRoleLabel(null);
    wheelDoneRef.current?.();
    wheelDoneRef.current = null;
  }, [applySnapshot, presentPoolRefreshedHints, snapshotRef, tTrains]);

  const runSpinDates = useCallback(
    async (dates: string[]) => {
      if (dates.length === 0 || phase !== "idle") return;

      abortRef.current = false;
      setPhase("spinning");
      const accumulated: SpinWeekResultRow[] = [];

      try {
        for (const date of dates) {
          if (abortRef.current) break;

          const opponentReady = await ensureEconomicVictoryOpponent(date);
          if (!opponentReady) {
            abortRef.current = true;
            break;
          }

          const body = await rollUntilQualified(date);
          const result = body.result;
          if (!result) continue;

          pairedVipFollowUpRef.current = result.pairedVip
            ? {
                vip: result.pairedVip,
                boardRule:
                  result.rule !== undefined
                    ? result.rule
                    : (dayConfigs.find((row) => row.date === date)
                        ?.conductorRule ?? null),
              }
            : null;
          setWheelRoleLabel(
            result.pairedVip ? tTrains("spinSource.conductorRole") : null,
          );
          pendingRollRef.current = { date, role: "conductor", result };
          setWheelCandidates(
            result.wheelCandidates?.length
              ? result.wheelCandidates
              : [{ memberId: result.memberId, memberName: result.memberName }],
          );
          setWheelWinner(result);
          setWheelRule(
            result.rule !== undefined
              ? result.rule
              : (dayConfigs.find((row) => row.date === date)?.conductorRule ??
                  null),
          );
          setWheelStats(body.stats ?? null);
          setWheelQualification(result.qualification ?? null);
          setWheelReport(result.economicVictoryReport ?? null);
          setWheelDayLabel(spinWeekDayLabel(date));
          setWheelOpen(true);

          await waitForWheel();

          accumulated.push({
            date,
            dayLabel: spinWeekDayLabel(date),
            memberId: result.memberId,
            memberName: result.memberName,
          });
        }

        if (abortRef.current || accumulated.length === 0) {
          setPhase("idle");
          return;
        }

        setConfirmResults(accumulated);
        setPhase("confirm");
        onSpinBatchComplete?.();
      } catch (error) {
        setWheelOpen(false);
        setWheelQualification(null);
        pendingRollRef.current = null;
        setPhase("idle");
        const wheelBlocked =
          error instanceof Error
            ? (error as Error & { wheelBlocked?: TrainRollErrorDetails })
                .wheelBlocked
            : undefined;
        if (wheelBlocked && onWheelBlocked) {
          onWheelBlocked(wheelBlocked);
          return;
        }
        onError(error instanceof Error ? error.message : t("rollFailed"));
      }
    },
    [
      dayConfigs,
      ensureEconomicVictoryOpponent,
      onError,
      onSpinBatchComplete,
      onWheelBlocked,
      phase,
      rollUntilQualified,
      t,
      waitForWheel,
    ],
  );

  const startSpinDates = useCallback(
    (dates: string[]) => {
      const firstDate = dates[0];
      const firstRule = firstDate
        ? (dayConfigs.find((row) => row.date === firstDate)?.conductorRule ??
          null)
        : null;
      if (
        firstDate === today &&
        shouldConfirmEconomyWeekWithoutScores({
          rule: firstRule,
          vsDataStatus,
        })
      ) {
        setPendingEconomyConfirmDates(dates);
        return;
      }
      void runSpinDates(dates);
    },
    [dayConfigs, runSpinDates, today, vsDataStatus],
  );

  const startSpinWeek = useCallback(() => {
    startSpinDates(defaultEligibleDates);
  }, [defaultEligibleDates, startSpinDates]);

  useImperativeHandle(
    ref,
    () => ({
      spinDates: (dates: string[]) => {
        startSpinDates(dates);
      },
    }),
    [startSpinDates],
  );

  const dismissConfirm = useCallback(() => {
    setConfirmResults([]);
    setPhase("idle");
    void onRefresh();
  }, [onRefresh]);

  if (!canManageTrains && phase === "idle") {
    return null;
  }

  return (
    <>
      {canManageTrains && showTrigger ? (
        <button
          type="button"
          disabled={disabled}
          title={disabled && disabledReason ? disabledReason : undefined}
          data-testid="trains-spin-week-btn"
          onClick={() => void startSpinWeek()}
          className="rounded-lg bg-[#8957e5] px-4 py-2 text-sm font-medium text-white hover:bg-[#9d6ff0] disabled:cursor-not-allowed disabled:opacity-60 w-full sm:w-auto"
        >
          {phase === "spinning"
            ? t("spinningProgress", { count: defaultEligibleDates.length })
            : t("spinForWeek")}
        </button>
      ) : null}

      <ConductorWheelModal
        open={wheelOpen}
        candidates={wheelCandidates}
        winner={wheelWinner}
        stats={wheelStats ?? null}
        qualification={wheelQualification}
        dayLabel={wheelDayLabel}
        rule={wheelRule}
        roleLabel={wheelRoleLabel}
        report={wheelReport}
        speedMultiplier={wheelSpeedMultiplier}
        automated
        onAutomatedRevealComplete={handleAutomatedRevealComplete}
        onClose={handleAutomatedRevealComplete}
      />

      <EconomyWeekScoresOptionalDialog
        open={pendingEconomyConfirmDates != null}
        uploadHref={videoUploadHref}
        onCancel={() => setPendingEconomyConfirmDates(null)}
        onContinue={() => {
          const dates = pendingEconomyConfirmDates;
          setPendingEconomyConfirmDates(null);
          if (dates) void runSpinDates(dates);
        }}
      />

      <EconomicVictoryMissingOpponentDialog
        open={evMissingOpponentDate != null}
        uploadHref={videoUploadHref}
        onClose={() => resolveEvOpponentGate(false)}
        onContinueAnyway={() => resolveEvOpponentGate(true)}
        onSaveTotals={async ({ ourScore, opponentScore }) => {
          const trainDate = evMissingOpponentDate;
          if (!trainDate) return false;
          const res = await fetch("/api/trains/economic-victory/day-totals", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ trainDate, ourScore, opponentScore }),
          });
          if (!res.ok) return false;
          resolveEvOpponentGate(true);
          return true;
        }}
      />

      <SpinWeekConfirmDialog
        open={phase === "confirm"}
        results={confirmResults}
        onClose={dismissConfirm}
      />
    </>
  );
});
