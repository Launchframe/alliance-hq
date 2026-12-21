import { NextResponse } from "next/server";

import { requireApiSession } from "@/lib/session";
import { changeVideoJobScoreTarget } from "@/lib/video/score-target-change.server";
import {
  resolveVideoJobAccess,
  videoJobAccessErrorResponse,
} from "@/lib/video/video-job-access.server";

type Props = { params: Promise<{ jobId: string }> };

/**
 * Correct the leaderboard on a job that has not started parsing frames.
 */
export async function PATCH(request: Request, { params }: Props) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;

  const session = sessionOrError;
  const { jobId } = await params;
  const access = await resolveVideoJobAccess(jobId, session.id, "mutate");
  if (!access.ok) return videoJobAccessErrorResponse(access);

  const body = (await request.json().catch(() => null)) as {
    scoreTarget?: unknown;
  } | null;
  const scoreTarget =
    typeof body?.scoreTarget === "string" ? body.scoreTarget.trim() : "";
  if (!scoreTarget) {
    return NextResponse.json(
      { error: "invalid", code: "unavailable" },
      { status: 400 },
    );
  }

  const result = await changeVideoJobScoreTarget({
    job: access.job,
    scoreTarget,
    sessionId: session.id,
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.code, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json({
    scoreTarget: result.scoreTarget,
    boardKey: result.boardKey,
    status: result.status,
  });
}
