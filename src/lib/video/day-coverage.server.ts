import "server-only";

import { and, eq, inArray, ne, notInArray, sql } from "drizzle-orm";

import type { ParsedConnection } from "@/lib/connectionString";
import { getDb, schema } from "@/lib/db";
import { getObjectSize } from "@/lib/storage";
import { getWeekStartMonday } from "@/lib/trains/game-time";
import { findStormScoreOverlap } from "@/lib/video/storm-score-overlap.server";
import { getScoreTarget } from "@/lib/video/score-targets";
import { resolveJobVideoStorageKey } from "@/lib/video/resolve-job-video-storage";
import {
  dayCoverageJobHref,
  pickDayCoverageJobs,
  type DayCoverage,
  type DayCoverageLink,
} from "@/lib/video/day-coverage.shared";

const IGNORED_STATUSES = ["discarded", "pending_upload", "failed"] as const;

type JobRow = {
  id: string;
  status: string;
  recordedDate: string | null;
  updatedAt: Date;
  storageKey: string | null;
  archiveStorageKey: string | null;
  groupId: string | null;
  fileName: string | null;
};

function linkForJob(job: { id: string; status: string }, videoAvailable: boolean): DayCoverageLink {
  return {
    jobId: job.id,
    href: dayCoverageJobHref(job.status, job.id),
    videoAvailable,
    status: job.status,
  };
}

function resultsLink(href: string): DayCoverageLink {
  return { jobId: null, href, videoAvailable: false };
}

async function sourceVideoAvailable(job: JobRow): Promise<boolean> {
  try {
    const storageKey = await resolveJobVideoStorageKey(job);
    if (!storageKey) return false;
    const size = await getObjectSize(storageKey);
    return size > 0;
  } catch {
    return false;
  }
}

function emptyCoverage(): DayCoverage {
  return { pending: null, submitted: null };
}

export async function findDayCoverage(input: {
  allianceId: string;
  scoreTarget: string;
  recordedDates: string[];
  team?: "A" | "B" | null;
  /** Ashed event id used by Desert/Canyon Storm overlap. */
  eventId?: string | null;
  hqEventId?: string | null;
  boardId?: string | null;
  excludeJobId?: string | null;
  connection?: ParsedConnection | null;
  ashedAllianceId?: string | null;
}): Promise<Record<string, DayCoverage>> {
  const dates = [...new Set(input.recordedDates)].slice(0, 6);
  const eventMode = Boolean(input.hqEventId && input.boardId) && dates.length === 0;
  if (dates.length === 0 && !eventMode) return {};

  const db = getDb();
  const filters = [
    eq(schema.videoJobs.allianceId, input.allianceId),
    eq(schema.videoJobs.scoreTarget, input.scoreTarget),
    notInArray(schema.videoJobs.status, [...IGNORED_STATUSES]),
  ];
  if (input.excludeJobId) {
    filters.push(ne(schema.videoJobs.id, input.excludeJobId));
  }
  if (input.team) {
    filters.push(eq(schema.videoJobs.team, input.team));
  }
  if (eventMode) {
    filters.push(sql`${schema.videoJobs.eventContext}->>'eventId' = ${input.hqEventId}`);
    filters.push(sql`${schema.videoJobs.eventContext}->>'boardId' = ${input.boardId}`);
  } else {
    filters.push(inArray(schema.videoJobs.recordedDate, dates));
  }

  const jobs = await db
    .select({
      id: schema.videoJobs.id,
      status: schema.videoJobs.status,
      recordedDate: schema.videoJobs.recordedDate,
      updatedAt: schema.videoJobs.updatedAt,
      storageKey: schema.videoJobs.storageKey,
      archiveStorageKey: schema.videoJobs.archiveStorageKey,
      groupId: schema.videoJobs.groupId,
      fileName: schema.videoJobs.fileName,
    })
    .from(schema.videoJobs)
    .where(and(...filters));

  const keys = eventMode ? ["event"] : dates;
  const byKey = new Map<string, JobRow[]>();
  for (const key of keys) byKey.set(key, []);
  for (const job of jobs) {
    const key = eventMode ? "event" : job.recordedDate;
    if (!key || !byKey.has(key)) continue;
    byKey.get(key)!.push(job);
  }

  const chosen = new Map<string, JobRow>();
  for (const rows of byKey.values()) {
    const picked = pickDayCoverageJobs(rows);
    if (picked.pending) {
      const row = rows.find((job) => job.id === picked.pending!.id);
      if (row) chosen.set(row.id, row);
    }
    if (picked.submitted) {
      const row = rows.find((job) => job.id === picked.submitted!.id);
      if (row) chosen.set(row.id, row);
    }
  }
  const available = new Map<string, boolean>();
  await Promise.all(
    [...chosen.values()].map(async (job) => {
      available.set(job.id, await sourceVideoAvailable(job));
    }),
  );

  const scoreDates = new Set<string>();
  const scoreJobByDate = new Map<string, string | null>();
  if (!eventMode && input.scoreTarget === "vs-performance" && dates.length > 0) {
    const heads = await db
      .select({
        recordedDate: schema.vsScoreHeads.recordedDate,
        sourceJobId: schema.vsScoreHeads.sourceJobId,
      })
      .from(schema.vsScoreHeads)
      .where(
        and(
          eq(schema.vsScoreHeads.allianceId, input.allianceId),
          eq(schema.vsScoreHeads.period, "daily"),
          inArray(schema.vsScoreHeads.recordedDate, dates),
        ),
      );
    for (const head of heads) {
      scoreDates.add(head.recordedDate);
      if (!scoreJobByDate.has(head.recordedDate) && head.sourceJobId) {
        scoreJobByDate.set(head.recordedDate, head.sourceJobId);
      }
    }
    const matchDays = await db
      .select({
        recordedDate: schema.vsMatchDayResults.recordedDate,
        ourScore: schema.vsMatchDayResults.ourScore,
        outcome: schema.vsMatchDayResults.outcome,
        finality: schema.vsMatchDayResults.finality,
      })
      .from(schema.vsMatchDayResults)
      .where(
        and(
          eq(schema.vsMatchDayResults.allianceId, input.allianceId),
          inArray(schema.vsMatchDayResults.recordedDate, dates),
        ),
      );
    for (const day of matchDays) {
      const saved =
        day.ourScore != null ||
        day.outcome === "won" ||
        day.outcome === "lost" ||
        day.finality === "final";
      if (saved) scoreDates.add(day.recordedDate);
    }
  }

  let eventHasResults = false;
  if (eventMode && input.hqEventId && input.boardId) {
    const [row] = await db
      .select({ id: schema.hqEventMemberResults.id })
      .from(schema.hqEventMemberResults)
      .where(
        and(
          eq(schema.hqEventMemberResults.allianceId, input.allianceId),
          eq(schema.hqEventMemberResults.hqEventId, input.hqEventId),
          eq(schema.hqEventMemberResults.boardId, input.boardId),
          sql`${schema.hqEventMemberResults.evidenceClass} <> 'none'`,
        ),
      )
      .limit(1);
    eventHasResults = Boolean(row);
  }

  const target = getScoreTarget(input.scoreTarget);
  let stormSubmitted = false;
  if (
    !eventMode &&
    dates.length === 1 &&
    input.team &&
    input.eventId &&
    target?.submitContext.includes("team")
  ) {
    const overlap = await findStormScoreOverlap({
      connection: input.connection ?? null,
      allianceId: input.allianceId,
      ashedAllianceId: input.ashedAllianceId,
      scoreTargetId: input.scoreTarget,
      eventId: input.eventId,
      team: input.team,
      recordedDate: dates[0]!,
      excludeJobId: input.excludeJobId ?? undefined,
    });
    stormSubmitted = overlap.overlaps;
  }

  const result: Record<string, DayCoverage> = {};
  for (const key of keys) {
    const rows = byKey.get(key) ?? [];
    const picked = pickDayCoverageJobs(rows);
    const coverage = emptyCoverage();
    if (picked.pending) {
      coverage.pending = linkForJob(
        picked.pending,
        available.get(picked.pending.id) ?? false,
      );
    }
    if (picked.submitted) {
      coverage.submitted = linkForJob(
        picked.submitted,
        available.get(picked.submitted.id) ?? false,
      );
    } else if (!eventMode && scoreDates.has(key)) {
      const sourceJobId = scoreJobByDate.get(key);
      coverage.submitted = sourceJobId
        ? {
            jobId: sourceJobId,
            href: dayCoverageJobHref("complete", sourceJobId),
            videoAvailable: available.get(sourceJobId) ?? false,
          }
        : resultsLink(
            `/vs-performance?week=${encodeURIComponent(getWeekStartMonday(key))}`,
          );
    } else if (!eventMode && stormSubmitted && dates[0] === key) {
      const params = new URLSearchParams({
        scoreTarget: input.scoreTarget,
        recordedDate: key,
      });
      coverage.submitted = resultsLink(`/data-management?${params.toString()}`);
    } else if (eventMode && eventHasResults && input.hqEventId) {
      coverage.submitted = resultsLink(`/events/${input.hqEventId}`);
    }
    if (coverage.pending || coverage.submitted) {
      result[key] = coverage;
    }
  }
  return result;
}
