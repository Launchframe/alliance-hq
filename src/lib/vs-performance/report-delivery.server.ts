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
import { isReportScopeSettled } from "@/lib/vs-performance/report.shared";
import { vsDatesForWeek } from "@/lib/vs-performance/weekly-plan.shared";

import enUS from "../../../messages/en-US.json";
import ptBR from "../../../messages/pt-BR.json";
import idMessages from "../../../messages/id.json";

type ReportCopy = (typeof enUS)["vsPerformance"]["report"];

const COPY: Record<string, ReportCopy> = {
  "en-US": enUS.vsPerformance.report,
  "pt-BR": ptBR.vsPerformance.report,
  id: idMessages.vsPerformance.report,
};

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

function reportUrl(weekStart: string, viewScope: string): string {
  const origin = resolveAppOrigin();
  const params = new URLSearchParams({
    week: weekStart,
    view: "report",
  });
  if (viewScope !== "week") params.set("reportDay", viewScope);
  return `${origin}/vs-performance?${params.toString()}`;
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

export async function processVsReportDeliveries(options?: {
  now?: Date;
}): Promise<{ delivered: number; skipped: number }> {
  const now = options?.now ?? new Date();
  const today = getServerCalendarDate(now);
  // Deliver for yesterday once scores are typically settled after reset.
  const targetDate = addCalendarDays(today, -1);
  const weekStart = getWeekStartMonday(targetDate);
  const dayIndex = vsDatesForWeek(weekStart).indexOf(targetDate);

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

  const channelTargets = await listGuildsWithVsAnnouncementsChannel();
  const channelsByAlliance = new Map<string, string[]>();
  for (const t of channelTargets) {
    const list = channelsByAlliance.get(t.allianceId) ?? [];
    list.push(t.channelId);
    channelsByAlliance.set(t.allianceId, list);
  }

  let delivered = 0;
  let skipped = 0;

  for (const alliance of alliances) {
    const matchup = await loadVsMatchup(alliance.id, weekStart);
    const locale = await resolveVsAnnouncementLocaleForAlliance(alliance.id);
    const copy = reportCopy(locale);
    const emails = await listOfficerEmails(alliance.id);
    const channels = channelsByAlliance.get(alliance.id) ?? [];

    if (alliance.daily === 1 && dayIndex >= 0) {
      if (!daySettled(matchup, targetDate, dayIndex)) {
        skipped += 1;
      } else if (!(await claimDelivery(alliance.id, "daily", targetDate))) {
        skipped += 1;
      } else {
        const href = reportUrl(weekStart, targetDate);
        const outcome =
          matchup?.days.find((d) => d.recordedDate === targetDate)?.outcome ??
          "pending";
        const outcomeLabel =
          outcome === "won"
            ? "Won"
            : outcome === "lost"
              ? "Lost"
              : "Pending";
        const subject = copy.emailSubjectDaily.replace("{date}", targetDate);
        const discordBody = copy.discordDaily
          .replace("{date}", targetDate)
          .replace("{outcome}", outcomeLabel)
          .replace("{count}", "0");
        let ok = false;
        for (const to of emails) {
          ok =
            (await sendReportEmail({
              to,
              subject,
              intro: copy.emailIntro,
              openLabel: copy.emailOpen,
              href,
            })) || ok;
        }
        for (const channelId of channels) {
          ok =
            (await postDiscordChannelMessage(channelId, discordBody, {
              source: "vs.report_daily",
            })) || ok;
        }
        if (!ok && emails.length === 0 && channels.length === 0) {
          await releaseDelivery(alliance.id, "daily", targetDate);
          skipped += 1;
        } else if (!ok) {
          await releaseDelivery(alliance.id, "daily", targetDate);
          skipped += 1;
        } else {
          delivered += 1;
        }
      }
    }

    // Weekly delivery on Sunday (break day) for the week that just finished Sat.
    const dow = new Date(`${today}T12:00:00.000Z`).getUTCDay();
    if (alliance.weekly === 1 && dow === 0) {
      const finishedWeek = getWeekStartMonday(addCalendarDays(today, -1));
      if (!weekSettled(await loadVsMatchup(alliance.id, finishedWeek), finishedWeek)) {
        skipped += 1;
      } else if (!(await claimDelivery(alliance.id, "weekly", finishedWeek))) {
        skipped += 1;
      } else {
        const href = reportUrl(finishedWeek, "week");
        const subject = copy.emailSubjectWeekly.replace("{date}", finishedWeek);
        const discordBody = copy.discordWeekly.replace("{date}", finishedWeek);
        let ok = false;
        for (const to of emails) {
          ok =
            (await sendReportEmail({
              to,
              subject,
              intro: copy.emailIntro,
              openLabel: copy.emailOpen,
              href,
            })) || ok;
        }
        for (const channelId of channels) {
          ok =
            (await postDiscordChannelMessage(channelId, discordBody, {
              source: "vs.report_weekly",
            })) || ok;
        }
        if (!ok) {
          await releaseDelivery(alliance.id, "weekly", finishedWeek);
          skipped += 1;
        } else {
          delivered += 1;
        }
      }
    }
  }

  return { delivered, skipped };
}
