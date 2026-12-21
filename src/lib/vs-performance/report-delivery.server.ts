import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { resolveAppOrigin } from "@/lib/app-origin";
import { getDb, schema } from "@/lib/db";
import { postDiscordChannelMessage } from "@/lib/discord/post-message.server";
import {
  PRODUCTION_EMAIL_FROM,
  RESEND_DEV_EMAIL_FROM,
} from "@/lib/public-site";
import { addCalendarDays, getServerCalendarDate, getWeekStartMonday } from "@/lib/trains/game-time";
import { resolveVsAnnouncementLocaleForAlliance } from "@/lib/vs-calculator/announcement-locale.server";
import { listGuildsWithVsAnnouncementsChannel } from "@/lib/vs-calculator/discord-announcements.server";
import { loadVsMatchup } from "@/lib/vs-performance/match-results.repository.server";
import {
  policyFloorForKind,
  policyKindForRule,
} from "@/lib/vs-performance/policy-score.shared";
import {
  isReportScopeSettled,
  scanAttention,
} from "@/lib/vs-performance/report.shared";
import { attentionDatesForScope } from "@/lib/vs-performance/report-view.shared";
import {
  conductorRuleForVsPlanDay,
  vsDatesForWeek,
} from "@/lib/vs-performance/weekly-plan.shared";
import {
  loadVsWeekPlan,
  planDraftFromRow,
} from "@/lib/vs-performance/weekly-plan.repository.server";
import { listVsHeads } from "@/lib/vs-scores/repository.server";

import enUS from "../../../messages/en-US.json";
import ptBR from "../../../messages/pt-BR.json";
import idMessages from "../../../messages/id.json";

type ReportCopy = (typeof enUS)["vsPerformance"]["report"];
type ResultsCopy = (typeof enUS)["vsPerformance"]["results"];

const COPY: Record<string, ReportCopy> = {
  "en-US": enUS.vsPerformance.report,
  "pt-BR": ptBR.vsPerformance.report,
  id: idMessages.vsPerformance.report,
};

const RESULTS: Record<string, ResultsCopy> = {
  "en-US": enUS.vsPerformance.results,
  "pt-BR": ptBR.vsPerformance.results,
  id: idMessages.vsPerformance.results,
};

const DAILY_BACKLOG_DAYS = 14;
const WEEKLY_BACKLOG_WEEKS = 4;

function resolveEmailFromAddress(): string {
  return (
    process.env.EMAIL_FROM ??
    (process.env.NODE_ENV === "production"
      ? PRODUCTION_EMAIL_FROM
      : RESEND_DEV_EMAIL_FROM)
  );
}

function reportCopy(locale: string): ReportCopy {
  return COPY[locale] ?? COPY["en-US"]!;
}

function resultsCopy(locale: string): ResultsCopy {
  return RESULTS[locale] ?? RESULTS["en-US"]!;
}

export function reportUrl(weekStart: string, viewScope: string): string {
  const origin = resolveAppOrigin();
  const params = new URLSearchParams({
    week: weekStart,
    view: "report",
  });
  if (viewScope === "week") params.set("reportScope", "week");
  else params.set("reportDay", viewScope);
  return `${origin}/vs-performance?${params.toString()}`;
}

export function destinationScopeKey(
  scopeKey: string,
  destination: string,
): string {
  return `${scopeKey}|${destination}`;
}

async function sendReportEmail(input: {
  to: string;
  subject: string;
  intro: string;
  openLabel: string;
  href: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return false;
  try {
    const html = `<p>${input.intro}</p><p><a href="${input.href}">${input.openLabel}</a></p>`;
    const text = `${input.intro}\n\n${input.openLabel}: ${input.href}`;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: resolveEmailFromAddress(),
        to: input.to,
        subject: input.subject,
        html,
        text,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function listOfficerEmails(allianceId: string): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({ email: schema.hqUsers.email })
    .from(schema.allianceMemberships)
    .innerJoin(
      schema.hqUsers,
      eq(schema.allianceMemberships.hqUserId, schema.hqUsers.id),
    )
    .innerJoin(
      schema.roles,
      eq(schema.allianceMemberships.roleId, schema.roles.id),
    )
    .where(
      and(
        eq(schema.allianceMemberships.allianceId, allianceId),
        eq(schema.allianceMemberships.status, "active"),
        inArray(schema.roles.name, ["owner", "officer", "maintainer"]),
      ),
    );
  return [
    ...new Set(
      rows
        .map((r) => r.email?.trim().toLowerCase())
        .filter((e): e is string => Boolean(e)),
    ),
  ];
}

function daySettled(
  matchup: Awaited<ReturnType<typeof loadVsMatchup>>,
  date: string,
  dayIndex: number,
): boolean {
  if (!matchup) return false;
  const saved = matchup.days.find((d) => d.recordedDate === date);
  const ourPresent =
    saved?.finality === "final" &&
    saved.totals?.ourScore != null &&
    saved.totals.ourScore !== "";
  const opp = matchup.opponentDailyScores?.[dayIndex];
  const opponentPresent = opp != null && String(opp) !== "";
  // Also treat a final day with both totals as settled even if opponentDailyScores lags.
  const totalsBoth =
    saved?.finality === "final" &&
    saved.totals?.ourScore != null &&
    saved.totals?.opponentScore != null;
  return (
    isReportScopeSettled({
      ourScoresPresent: Boolean(ourPresent || totalsBoth),
      opponentTotalPresent: Boolean(opponentPresent || totalsBoth),
    })
  );
}

function weekSettled(
  matchup: Awaited<ReturnType<typeof loadVsMatchup>>,
  weekStart: string,
): boolean {
  if (!matchup) return false;
  const dates = vsDatesForWeek(weekStart);
  return dates.every((date, index) => daySettled(matchup, date, index));
}

async function claimDelivery(
  allianceId: string,
  scopeKind: "daily" | "weekly",
  scopeKey: string,
): Promise<boolean> {
  const db = getDb();
  const [claimed] = await db
    .insert(schema.vsReportDeliveries)
    .values({
      id: nanoid(),
      allianceId,
      scopeKind,
      scopeKey,
    })
    .onConflictDoNothing({
      target: [
        schema.vsReportDeliveries.allianceId,
        schema.vsReportDeliveries.scopeKind,
        schema.vsReportDeliveries.scopeKey,
      ],
    })
    .returning({ id: schema.vsReportDeliveries.id });
  return Boolean(claimed);
}

async function legacyScopeClaimed(
  allianceId: string,
  scopeKind: "daily" | "weekly",
  scopeKey: string,
): Promise<boolean> {
  const db = getDb();
  const [row] = await db
    .select({ id: schema.vsReportDeliveries.id })
    .from(schema.vsReportDeliveries)
    .where(
      and(
        eq(schema.vsReportDeliveries.allianceId, allianceId),
        eq(schema.vsReportDeliveries.scopeKind, scopeKind),
        eq(schema.vsReportDeliveries.scopeKey, scopeKey),
      ),
    )
    .limit(1);
  return Boolean(row);
}

async function releaseDelivery(
  allianceId: string,
  scopeKind: "daily" | "weekly",
  scopeKey: string,
): Promise<void> {
  const db = getDb();
  await db
    .delete(schema.vsReportDeliveries)
    .where(
      and(
        eq(schema.vsReportDeliveries.allianceId, allianceId),
        eq(schema.vsReportDeliveries.scopeKind, scopeKind),
        eq(schema.vsReportDeliveries.scopeKey, scopeKey),
      ),
    );
}

async function countDailyAttentionMembers(
  allianceId: string,
  weekStart: string,
  reportDate: string,
  today: string,
): Promise<number> {
  const dates = attentionDatesForScope(
    vsDatesForWeek(weekStart),
    reportDate,
    today,
  );
  if (dates.length === 0) return 0;
  const [heads, planRow, alliance] = await Promise.all([
    listVsHeads(allianceId, { dates, period: "daily" }),
    loadVsWeekPlan(allianceId, weekStart),
    getDb()
      .select({
        economyThreshold: schema.alliances.trainEconomyThresholdPoints,
      })
      .from(schema.alliances)
      .where(eq(schema.alliances.id, allianceId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);
  const economyThresholdPoints =
    alliance?.economyThreshold == null
      ? null
      : Number(alliance.economyThreshold);
  const draft = planRow ? planDraftFromRow(planRow) : null;
  const weekDates = vsDatesForWeek(weekStart);
  const floors = new Map<string, number | null>();
  for (const date of dates) {
    const index = weekDates.indexOf(date);
    const planDay = index >= 0 ? draft?.days[index] : undefined;
    const rule = planDay ? conductorRuleForVsPlanDay(planDay) : null;
    floors.set(
      date,
      policyFloorForKind(
        policyKindForRule(rule),
        economyThresholdPoints != null && Number.isFinite(economyThresholdPoints)
          ? economyThresholdPoints
          : null,
      ),
    );
  }
  const members = new Map<
    string,
    { name: string; scores: Map<string, number | null> }
  >();
  for (const head of heads) {
    const current = members.get(head.memberId) ?? {
      name: head.memberName,
      scores: new Map<string, number | null>(),
    };
    current.scores.set(
      head.recordedDate,
      head.score == null || !Number.isFinite(head.score) ? null : head.score,
    );
    members.set(head.memberId, current);
  }
  const items = scanAttention({
    members: [...members.entries()].map(([memberId, member]) => ({
      memberId,
      name: member.name,
      days: dates.map((date) => ({
        score: member.scores.has(date) ? (member.scores.get(date) ?? null) : null,
        floor: floors.get(date) ?? null,
      })),
    })),
  });
  return new Set(items.map((item) => item.memberId)).size;
}

async function deliverToDestinations(input: {
  allianceId: string;
  scopeKind: "daily" | "weekly";
  scopeKey: string;
  emails: readonly string[];
  channels: readonly string[];
  subject: string;
  intro: string;
  openLabel: string;
  href: string;
  discordBody: string;
  discordSource: string;
}): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (const to of input.emails) {
    const claimKey = destinationScopeKey(input.scopeKey, `email:${to}`);
    if (!(await claimDelivery(input.allianceId, input.scopeKind, claimKey))) {
      continue;
    }
    const ok = await sendReportEmail({
      to,
      subject: input.subject,
      intro: input.intro,
      openLabel: input.openLabel,
      href: input.href,
    });
    if (ok) {
      sent += 1;
    } else {
      await releaseDelivery(input.allianceId, input.scopeKind, claimKey);
      failed += 1;
    }
  }
  for (const channelId of input.channels) {
    const claimKey = destinationScopeKey(
      input.scopeKey,
      `discord:${channelId}`,
    );
    if (!(await claimDelivery(input.allianceId, input.scopeKind, claimKey))) {
      continue;
    }
    let ok = false;
    try {
      ok = await postDiscordChannelMessage(channelId, input.discordBody, {
        source: input.discordSource,
      });
    } catch {
      ok = false;
    }
    if (ok) {
      sent += 1;
    } else {
      await releaseDelivery(input.allianceId, input.scopeKind, claimKey);
      failed += 1;
    }
  }
  return { sent, failed };
}

export async function getVsReportDeliveryPrefs(allianceId: string): Promise<{
  daily: boolean;
  weekly: boolean;
}> {
  const db = getDb();
  const [row] = await db
    .select({
      daily: schema.alliances.vsReportDailyEnabled,
      weekly: schema.alliances.vsReportWeeklyEnabled,
    })
    .from(schema.alliances)
    .where(eq(schema.alliances.id, allianceId))
    .limit(1);
  return {
    daily: row?.daily === 1,
    weekly: row?.weekly === 1,
  };
}

export async function setVsReportDeliveryPrefs(
  allianceId: string,
  prefs: { daily: boolean; weekly: boolean },
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.alliances)
    .set({
      vsReportDailyEnabled: prefs.daily ? 1 : 0,
      vsReportWeeklyEnabled: prefs.weekly ? 1 : 0,
    })
    .where(eq(schema.alliances.id, allianceId));
}

function dailyBacklogDates(today: string): string[] {
  const dates: string[] = [];
  for (let offset = 1; offset <= DAILY_BACKLOG_DAYS; offset++) {
    const date = addCalendarDays(today, -offset);
    if (vsDatesForWeek(getWeekStartMonday(date)).includes(date)) {
      dates.push(date);
    }
  }
  return dates;
}

function weeklyBacklogStarts(today: string): string[] {
  const weeks: string[] = [];
  const seen = new Set<string>();
  for (let offset = 1; offset <= WEEKLY_BACKLOG_WEEKS * 7; offset++) {
    const date = addCalendarDays(today, -offset);
    const weekStart = getWeekStartMonday(date);
    const saturday = addCalendarDays(weekStart, 5);
    if (today <= saturday || seen.has(weekStart)) continue;
    seen.add(weekStart);
    weeks.push(weekStart);
    if (weeks.length >= WEEKLY_BACKLOG_WEEKS) break;
  }
  return weeks;
}

export async function processVsReportDeliveries(options?: {
  now?: Date;
}): Promise<{ delivered: number; skipped: number }> {
  const now = options?.now ?? new Date();
  const today = getServerCalendarDate(now);

  const db = getDb();
  const alliances = await db
    .select({
      id: schema.alliances.id,
      daily: schema.alliances.vsReportDailyEnabled,
      weekly: schema.alliances.vsReportWeeklyEnabled,
    })
    .from(schema.alliances)
    .where(
      sql`${schema.alliances.vsReportDailyEnabled} = 1 or ${schema.alliances.vsReportWeeklyEnabled} = 1`,
    );

  const channelTargets = await listGuildsWithVsAnnouncementsChannel({
    requirePreviewOptIn: false,
  });
  const channelsByAlliance = new Map<string, string[]>();
  for (const t of channelTargets) {
    const list = channelsByAlliance.get(t.allianceId) ?? [];
    list.push(t.channelId);
    channelsByAlliance.set(t.allianceId, list);
  }

  let delivered = 0;
  let skipped = 0;

  for (const alliance of alliances) {
    const locale = await resolveVsAnnouncementLocaleForAlliance(alliance.id);
    const copy = reportCopy(locale);
    const results = resultsCopy(locale);
    const emails = await listOfficerEmails(alliance.id);
    const channels = channelsByAlliance.get(alliance.id) ?? [];

    if (alliance.daily === 1) {
      for (const targetDate of dailyBacklogDates(today)) {
        const weekStart = getWeekStartMonday(targetDate);
        const dayIndex = vsDatesForWeek(weekStart).indexOf(targetDate);
        const matchup = await loadVsMatchup(alliance.id, weekStart);
        if (dayIndex < 0 || !daySettled(matchup, targetDate, dayIndex)) {
          skipped += 1;
          continue;
        }
        if (emails.length === 0 && channels.length === 0) {
          skipped += 1;
          continue;
        }
        if (await legacyScopeClaimed(alliance.id, "daily", targetDate)) {
          skipped += 1;
          continue;
        }
        const href = reportUrl(weekStart, targetDate);
        const outcome =
          matchup?.days.find((d) => d.recordedDate === targetDate)?.outcome ??
          "pending";
        const outcomeLabel =
          outcome === "won"
            ? results.won
            : outcome === "lost"
              ? results.lost
              : results.pending;
        const attentionCount = await countDailyAttentionMembers(
          alliance.id,
          weekStart,
          targetDate,
          today,
        );
        const subject = copy.emailSubjectDaily.replace("{date}", targetDate);
        const discordBody = `${copy.discordDaily
          .replace("{date}", targetDate)
          .replace("{outcome}", outcomeLabel)
          .replace("{count}", String(attentionCount))}\n${href}`;
        const result = await deliverToDestinations({
          allianceId: alliance.id,
          scopeKind: "daily",
          scopeKey: targetDate,
          emails,
          channels,
          subject,
          intro: copy.emailIntro,
          openLabel: copy.emailOpen,
          href,
          discordBody,
          discordSource: "vs.report_daily",
        });
        if (result.sent > 0) delivered += 1;
        else skipped += 1;
      }
    }

    if (alliance.weekly === 1) {
      for (const finishedWeek of weeklyBacklogStarts(today)) {
        if (
          !weekSettled(
            await loadVsMatchup(alliance.id, finishedWeek),
            finishedWeek,
          )
        ) {
          skipped += 1;
          continue;
        }
        if (emails.length === 0 && channels.length === 0) {
          skipped += 1;
          continue;
        }
        if (await legacyScopeClaimed(alliance.id, "weekly", finishedWeek)) {
          skipped += 1;
          continue;
        }
        const href = reportUrl(finishedWeek, "week");
        const subject = copy.emailSubjectWeekly.replace("{date}", finishedWeek);
        const discordBody = `${copy.discordWeekly.replace("{date}", finishedWeek)}\n${href}`;
        const result = await deliverToDestinations({
          allianceId: alliance.id,
          scopeKind: "weekly",
          scopeKey: finishedWeek,
          emails,
          channels,
          subject,
          intro: copy.emailIntro,
          openLabel: copy.emailOpen,
          href,
          discordBody,
          discordSource: "vs.report_weekly",
        });
        if (result.sent > 0) delivered += 1;
        else skipped += 1;
      }
    }
  }

  return { delivered, skipped };
}
