import { NextResponse } from "next/server";
import { z } from "zod";

import { requireApiSession } from "@/lib/session";
import { requireTrainOfficer } from "@/lib/rbac/require-permission";
import { saveEconomicVictoryDayTotals } from "@/lib/trains/economic-victory-day-totals.server";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    trainDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    ourScore: z.string().min(1).max(40),
    opponentScore: z.string().min(1).max(40),
  })
  .strict();

export async function POST(request: Request) {
  const sessionOrError = await requireApiSession();
  if (sessionOrError instanceof NextResponse) return sessionOrError;
  const denied = await requireTrainOfficer(sessionOrError.id);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }

  const result = await saveEconomicVictoryDayTotals({
    session: sessionOrError,
    trainDate: parsed.data.trainDate,
    ourScore: parsed.data.ourScore,
    opponentScore: parsed.data.opponentScore,
  });
  if (result instanceof NextResponse) return result;
  return NextResponse.json({ ok: true, scoreDate: result.scoreDate });
}
