import "server-only";

import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { createTranslator } from "next-intl";

import enUS from "../../../messages/en-US.json";
import { resolveAppOrigin } from "@/lib/app-origin";
import { getDb, schema } from "@/lib/db";
import { listDonationScoreDates } from "@/lib/donation-scores/repository.server";
import {
  emailPlatformMaintainers,
} from "@/lib/ops/platform-maintainer-alert.server";
import {
  allianceHasMissingScores,
  closedDigestDates,
  expectedVsPeriod,
  type MissingScoreGap,
} from "@/lib/ops/missing-score-digest.shared";
import {
  inboundScoreSyncBlocked,
  inboundScoreSyncIsFresh,
} from "@/lib/scores/inbound-sync.shared";
import {
  readInboundScoreSyncState,
  syncInboundScoresForAlliance,
} from "@/lib/scores/inbound-sync.server";
import { getServerCalendarDate } from "@/lib/trains/game-time";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function vsDatesWithScores(
  allianceId: string,
  dates: string[],
  period: "daily" | "weekly",
): Promise<Set<string>> {
  if (!dates.length) return new Set();
  const rows = await getDb()
    .select({ recordedDate: schema.vsScoreHeads.recordedDate })
    .from(schema.vsScoreHeads)
    .where(
      and(
        eq(schema.vsScoreHeads.allianceId, allianceId),
        eq(schema.vsScoreHeads.period, period),
        inArray(schema.vsScoreHeads.recordedDate, dates),
        isNotNull(schema.vsScoreHeads.score),
      ),
    );
  return new Set(rows.map((row) => row.recordedDate));
}

export async function collectMissingScoreGaps(
  today = getServerCalendarDate(),
): Promise<MissingScoreGap[]> {
  const dates = closedDigestDates(today);
  const dailyDates = dates.filter((date) => expectedVsPeriod(date) === "daily");
  const weeklyDates = dates.filter((date) => expectedVsPeriod(date) === "weekly");
  const db = getDb();
  const alliances = await db
    .select({
      id: schema.alliances.id,
      tag: schema.alliances.tag,
      mode: schema.alliances.operatingMode,
    })
    .from(schema.alliances);

  const gaps: MissingScoreGap[] = [];
  for (const alliance of alliances) {
    const [member] = await db
      .select({ id: schema.allianceMembers.id })
      .from(schema.allianceMembers)
      .where(
        and(
          eq(schema.allianceMembers.allianceId, alliance.id),
          eq(schema.allianceMembers.status, "active"),
        ),
      )
      .limit(1);
    if (!member) continue;

    let syncBlocked = false;
    if (alliance.mode === "ashed") {
      const lastSync = await readInboundScoreSyncState(alliance.id);
      if (inboundScoreSyncIsFresh(lastSync)) {
        syncBlocked = inboundScoreSyncBlocked(lastSync?.status);
      } else {
        const sync = await syncInboundScoresForAlliance(alliance.id, today);
        syncBlocked = inboundScoreSyncBlocked(sync.status);
      }
    }

    const [dailyPresent, weeklyPresent, donationPresent] = await Promise.all([
      vsDatesWithScores(alliance.id, dailyDates, "daily"),
      vsDatesWithScores(alliance.id, weeklyDates, "weekly"),
      listDonationScoreDates(alliance.id, dates),
    ]);

    const gap: MissingScoreGap = {
      allianceId: alliance.id,
      allianceTag: alliance.tag?.trim() || "untagged",
      missingVsDaily: dailyDates.filter((date) => !dailyPresent.has(date)),
      missingVsWeekly: weeklyDates.filter((date) => !weeklyPresent.has(date)),
      missingDonations: dates.filter((date) => !donationPresent.has(date)),
      syncBlocked,
    };
    if (allianceHasMissingScores(gap)) gaps.push(gap);
  }
  return gaps;
}

export function buildMissingScoreDigestEmail(gaps: MissingScoreGap[]): {
  subject: string;
  text: string;
  html: string;
} {
  const t = createTranslator({
    locale: "en-US",
    messages: enUS,
  }) as unknown as (key: string, values?: Record<string, string>) => string;

  const lines = [t("missingScoreDigest.intro"), ""];
  for (const gap of gaps) {
    lines.push(gap.allianceTag);
    if (gap.missingVsDaily.length) {
      lines.push(
        t("missingScoreDigest.missingVsDaily", {
          dates: gap.missingVsDaily.join(", "),
        }),
      );
    }
    if (gap.missingVsWeekly.length) {
      lines.push(
        t("missingScoreDigest.missingVsWeekly", {
          dates: gap.missingVsWeekly.join(", "),
        }),
      );
    }
    if (gap.missingDonations.length) {
      lines.push(
        t("missingScoreDigest.missingDonations", {
          dates: gap.missingDonations.join(", "),
        }),
      );
    }
    if (gap.syncBlocked) lines.push(t("missingScoreDigest.syncBlocked"));
    lines.push("");
  }
  lines.push(t("missingScoreDigest.footer"));
  lines.push(resolveAppOrigin());

  const text = lines.join("\n");
  const html = `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;">
<p>${escapeHtml(t("missingScoreDigest.intro"))}</p>
${gaps
  .map((gap) => {
    const items = [
      gap.missingVsDaily.length
        ? t("missingScoreDigest.missingVsDaily", {
            dates: gap.missingVsDaily.join(", "),
          })
        : null,
      gap.missingVsWeekly.length
        ? t("missingScoreDigest.missingVsWeekly", {
            dates: gap.missingVsWeekly.join(", "),
          })
        : null,
      gap.missingDonations.length
        ? t("missingScoreDigest.missingDonations", {
            dates: gap.missingDonations.join(", "),
          })
        : null,
      gap.syncBlocked ? t("missingScoreDigest.syncBlocked") : null,
    ].filter((item): item is string => Boolean(item));
    return `<p style="margin:16px 0 4px;font-weight:600;">${escapeHtml(gap.allianceTag)}</p><ul>${items
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join("")}</ul>`;
  })
  .join("")}
<p style="margin:16px 0 0;font-size:12px;color:#9ca3af;">${escapeHtml(t("missingScoreDigest.footer"))}</p>
</div>`;

  return {
    subject: t("missingScoreDigest.subject"),
    text,
    html,
  };
}

export async function runMissingScoreDigestPass(
  today = getServerCalendarDate(),
): Promise<{ gaps: number; sent: boolean }> {
  const gaps = await collectMissingScoreGaps(today);
  if (!gaps.length) return { gaps: 0, sent: false };
  const email = buildMissingScoreDigestEmail(gaps);
  const result = await emailPlatformMaintainers({
    ...email,
    dedupeFingerprint: `missing-score-digest:${today}`,
  });
  return { gaps: gaps.length, sent: result.sent };
}
