import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { postDiscordChannelMessage } from "@/lib/discord/post-message.server";
import { getDb, schema } from "@/lib/db";
import { addCalendarDays, getServerCalendarDate } from "@/lib/trains/game-time";
import { buildVsDailyAnnouncementPreview } from "@/lib/vs-calculator/announcement-build.server";
import { resolveVsAnnouncementLocaleForAlliance } from "@/lib/vs-calculator/announcement-locale.server";
import { listActiveVsCatalogDefs } from "@/lib/vs-calculator/inventory.server";

type ChannelTarget = {
  guildId: string;
  allianceId: string;
  channelId: string;
};

/** Prefer dedicated VS channel; fall back to regular-events channel from `/set-regular-events-channel`. */
function vsAnnouncementsChannelExpr() {
  return sql<string>`coalesce(nullif(trim(${schema.discordGuildAlliances.vsAnnouncementsChannelId}), ''), nullif(trim(${schema.discordGuildAlliances.regularEventsChannelId}), ''))`;
}

export async function listGuildsWithVsAnnouncementsChannel(options?: {
  requirePreviewOptIn?: boolean;
}): Promise<ChannelTarget[]> {
  const db = getDb();
  const channelId = vsAnnouncementsChannelExpr();
  const requirePreviewOptIn = options?.requirePreviewOptIn !== false;
  const rows = await db
    .select({
      guildId: schema.discordGuildAlliances.guildId,
      allianceId: schema.discordGuildAlliances.allianceId,
      channelId,
    })
    .from(schema.discordGuildAlliances)
    .innerJoin(
      schema.alliances,
      eq(schema.discordGuildAlliances.allianceId, schema.alliances.id),
    )
    .where(
      and(
        requirePreviewOptIn
          ? eq(schema.alliances.vsAnnouncementsEnabled, 1)
          : undefined,
        sql`${channelId} is not null`,
      ),
    );
  return rows.filter(
    (r): r is ChannelTarget => Boolean(r.channelId?.trim()),
  );
}

function groupByAlliance(targets: ChannelTarget[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const t of targets) {
    const list = map.get(t.allianceId) ?? [];
    list.push(t.channelId);
    map.set(t.allianceId, list);
  }
  return map;
}

export async function processVsDailyAnnouncements(options?: {
  now?: Date;
}): Promise<{ posted: number; skipped: number }> {
  const targets = await listGuildsWithVsAnnouncementsChannel();
  if (targets.length === 0) return { posted: 0, skipped: 0 };

  const channelsByAlliance = groupByAlliance(targets);
  const today = getServerCalendarDate(options?.now);
  const targetDate = addCalendarDays(today, 1);
  const db = getDb();
  let posted = 0;
  let skipped = 0;

  const catalog = await listActiveVsCatalogDefs();

  for (const [allianceId, channels] of channelsByAlliance) {
    // Claim before post so concurrent crons cannot double-post. Clear the claim
    // when every channel fails (or build throws) so a later tick can retry —
    // same pattern as regular-events / departing-soon / battle-plan announcements.
    const claimId = nanoid();
    const [claimed] = await db
      .insert(schema.vsAnnouncementPosts)
      .values({
        id: claimId,
        allianceId,
        targetDate,
      })
      .onConflictDoNothing({
        target: [
          schema.vsAnnouncementPosts.allianceId,
          schema.vsAnnouncementPosts.targetDate,
        ],
      })
      .returning({ id: schema.vsAnnouncementPosts.id });

    if (!claimed) {
      skipped += channels.length;
      continue;
    }

    let alliancePosted = 0;
    let channelsHandled = 0;
    try {
      const locale = await resolveVsAnnouncementLocaleForAlliance(allianceId);
      const { message } = await buildVsDailyAnnouncementPreview({
        allianceId,
        locale,
        now: options?.now,
        catalog,
      });

      for (const channelId of channels) {
        const ok = await postDiscordChannelMessage(channelId, message, {
          source: "vs.daily_announcement",
        });
        channelsHandled += 1;
        if (ok) {
          posted += 1;
          alliancePosted += 1;
        } else {
          skipped += 1;
        }
      }
    } catch (error) {
      console.error(
        "[vs-daily-announcement] alliance delivery failed",
        { allianceId, targetDate, error },
      );
      skipped += channels.length - channelsHandled;
    }

    if (alliancePosted === 0) {
      await db
        .delete(schema.vsAnnouncementPosts)
        .where(eq(schema.vsAnnouncementPosts.id, claimed.id));
    }
  }

  return { posted, skipped };
}
