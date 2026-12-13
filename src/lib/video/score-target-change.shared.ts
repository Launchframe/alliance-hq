import { isOfficerChatVideoTarget } from "@/lib/video/chat-video.shared";
import {
  getScoreTarget,
  isBankDepositSlipHistoryTarget,
} from "@/lib/video/score-targets";
import { isWarzoneEvidenceTarget } from "@/lib/video/warzone-evidence.shared";

/**
 * A leaderboard can still be corrected while the job is waiting or extracting
 * frames. Once frame parsing starts, the worker has committed to a parser.
 */
export const VIDEO_JOB_SCORE_TARGET_EDITABLE_STATUSES = [
  "pending_upload",
  "pending_approval",
  "queued",
  "extracting",
] as const;

export function videoJobScoreTargetEditable(status: string): boolean {
  return (
    VIDEO_JOB_SCORE_TARGET_EDITABLE_STATUSES as readonly string[]
  ).includes(status);
}

export type ScoreTargetChangePlan =
  | {
      ok: false;
      code: "locked" | "not_primary" | "unavailable" | "event_required" | "unchanged";
    }
  | {
      ok: true;
      scoreTarget: string;
      boardKey: string | null;
      recordedDate: null;
      team: string | null;
      bankId: string | null;
      hqEventId: string | null;
      eventContext: unknown;
      clearVsEvidence: boolean;
    };

export function planScoreTargetChange(input: {
  status: string;
  passRole: string | null;
  currentScoreTarget: string | null;
  currentCategory: string | null;
  nextScoreTarget: string;
  boardKey: string | null;
  team: string | null;
  bankId: string | null;
  hqEventId: string | null;
  eventContext: unknown;
}): ScoreTargetChangePlan {
  if (!videoJobScoreTargetEditable(input.status)) {
    return { ok: false, code: "locked" };
  }
  if (input.passRole != null && input.passRole !== "primary") {
    return { ok: false, code: "not_primary" };
  }

  const current = input.currentScoreTarget ?? input.currentCategory ?? "";
  const nextId = input.nextScoreTarget.trim();
  if (
    isOfficerChatVideoTarget(current) ||
    isOfficerChatVideoTarget(nextId)
  ) {
    return { ok: false, code: "unavailable" };
  }

  const next = getScoreTarget(nextId);
  if (!next?.enabled) {
    return { ok: false, code: "unavailable" };
  }
  if (next.id === current) {
    return { ok: false, code: "unchanged" };
  }
  if (isWarzoneEvidenceTarget(next.id) && input.eventContext == null) {
    return { ok: false, code: "event_required" };
  }

  const boards = next.boardTypes ?? [];
  const keptBoard =
    input.boardKey &&
    (boards as readonly string[]).includes(input.boardKey)
      ? input.boardKey
      : (boards[0] ?? null);
  const boardKey = next.leaderboardModel === "multi-board" ? keptBoard : null;

  return {
    ok: true,
    scoreTarget: next.id,
    boardKey,
    recordedDate: null,
    team: next.submitContext.includes("team") ? input.team : null,
    bankId: isBankDepositSlipHistoryTarget(next.id) ? input.bankId : null,
    hqEventId: isWarzoneEvidenceTarget(next.id) ? input.hqEventId : null,
    eventContext: isWarzoneEvidenceTarget(next.id) ? input.eventContext : null,
    clearVsEvidence: current === "vs-performance",
  };
}
