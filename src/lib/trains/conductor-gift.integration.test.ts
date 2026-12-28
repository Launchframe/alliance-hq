import { afterAll, describe, expect, it } from "vitest";
import { nanoid } from "nanoid";

import {
  closeE2eSql,
  createAllianceRosterMember,
  createNativeAlliance,
  getE2eSql,
} from "../../../e2e/fixtures/db";
import { getSqlClient } from "@/lib/db";
import { getDatabaseUrl } from "@/lib/db/url";
import { assertE2eDatabaseUrl } from "../../../scripts/e2e-database-url-guard.mjs";
import { giftConductorTurn } from "@/lib/trains/conductor-gift.server";
import {
  clearConductorAssignment,
  getConductorStats,
  getMemberTrainDutyStats,
  listMemberLastLockedConducts,
  lockConductorRecord,
  upsertConductorDraft,
} from "@/lib/trains/repository";
import { swapConductorDrafts } from "@/lib/trains/swap-coverage.server";

const createdAllianceIds: string[] = [];
let usedDatabase = false;

async function createFixture() {
  const url = getDatabaseUrl();
  assertE2eDatabaseUrl(url);
  usedDatabase = true;
  const sql = getE2eSql();
  const alliance = await createNativeAlliance(sql, {
    tag: `G${nanoid(5).toUpperCase()}`,
    name: "Gift Test Alliance",
  });
  createdAllianceIds.push(alliance.allianceId);

  const stitch = await createAllianceRosterMember(sql, {
    allianceId: alliance.allianceId,
    currentName: "Stitch",
    allianceRank: 3,
  });
  const mira = await createAllianceRosterMember(sql, {
    allianceId: alliance.allianceId,
    currentName: "Mira",
    allianceRank: 3,
  });
  const zara = await createAllianceRosterMember(sql, {
    allianceId: alliance.allianceId,
    currentName: "Zara",
    allianceRank: 3,
  });
  const former = await createAllianceRosterMember(sql, {
    allianceId: alliance.allianceId,
    currentName: "OldTimer",
    allianceRank: 3,
    status: "former",
  });

  // Seed a depleting r3 pool where Stitch is consumed for 2026-12-29 and Mira is open.
  await sql`INSERT INTO conductor_pool_entries (id, alliance_id, pool_type, generation, member_id, member_name, selected_at, selected_for_date, selected_for_track)
    VALUES (${nanoid()}, ${alliance.allianceId}, 'r3', 1, ${stitch.ashedMemberId}, 'Stitch', now(), '2026-12-29', 1)`;
  await sql`INSERT INTO conductor_pool_entries (id, alliance_id, pool_type, generation, member_id, member_name)
    VALUES (${nanoid()}, ${alliance.allianceId}, 'r3', 1, ${mira.ashedMemberId}, 'Mira')`;

  const recordId = `grec-${nanoid(8)}`;
  await sql`INSERT INTO train_conductor_records (id, alliance_id, date, track, conductor_member_id, conductor_member_name, conductor_nomination_status)
    VALUES (${recordId}, ${alliance.allianceId}, '2026-12-29', 1, ${stitch.ashedMemberId}, 'Stitch', 'pending_confirmation')`;

  return {
    sql,
    allianceId: alliance.allianceId,
    recordId,
    stitchId: stitch.ashedMemberId,
    miraId: mira.ashedMemberId,
    thirdId: zara.ashedMemberId,
    formerId: former.ashedMemberId,
  };
}

describe.skipIf(process.env.TRAINS_DB_TEST !== "1")(
  "giftConductorTurn (guarded DB)",
  () => {
    afterAll(async () => {
      if (usedDatabase && createdAllianceIds.length > 0) {
        await getE2eSql()`DELETE FROM alliances WHERE id IN ${getE2eSql()(createdAllianceIds)}`;
      }
      await closeE2eSql();
      if (usedDatabase) await getSqlClient().end({ timeout: 5 });
    });

    it("gifts once, keeps winner pool consumed and recipient pool open, rejects chaining, and credits recipient in stats", async () => {
      const { sql, allianceId, recordId, stitchId, miraId, thirdId, formerId } =
        await createFixture();

      // Rejects self-gift
      await expect(
        giftConductorTurn({
          allianceId,
          recordId,
          recipientMemberId: stitchId,
          via: "discord",
        }),
      ).rejects.toMatchObject({ code: "same_member" });

      // Rejects former member
      await expect(
        giftConductorTurn({
          allianceId,
          recordId,
          recipientMemberId: formerId,
          via: "discord",
        }),
      ).rejects.toMatchObject({ code: "recipient_not_active" });

      // Gift Stitch -> Mira
      const gifted = await giftConductorTurn({
        allianceId,
        recordId,
        recipientMemberId: miraId,
        via: "discord",
      });
      expect(gifted.conductorMemberId).toBe(stitchId);
      expect(gifted.conductorMemberName).toBe("Stitch");
      expect(gifted.giftedToMemberId).toBe(miraId);
      expect(gifted.giftedToMemberName).toBe("Mira");
      expect(gifted.giftedVia).toBe("discord");
      expect(gifted.conductorNominationStatus).toBe("confirmed");

      // Pool check: Stitch remains consumed, Mira remains unselected
      const poolRows = await sql`
        SELECT member_id, selected_at, selected_for_date
        FROM conductor_pool_entries
        WHERE alliance_id = ${allianceId} AND pool_type = 'r3'
        ORDER BY member_id
      `;
      const stitchPool = poolRows.find((r) => r.member_id === stitchId);
      const miraPool = poolRows.find((r) => r.member_id === miraId);
      expect(stitchPool?.selected_at).not.toBeNull();
      expect(stitchPool?.selected_for_date).toBe("2026-12-29");
      expect(miraPool?.selected_at).toBeNull();
      expect(miraPool?.selected_for_date).toBeNull();

      // Chaining rejected
      await expect(
        giftConductorTurn({
          allianceId,
          recordId,
          recipientMemberId: thirdId,
          via: "discord",
        }),
      ).rejects.toMatchObject({ code: "already_gifted" });

      // Lock and verify stats credit Mira, not Stitch
      await lockConductorRecord(recordId, allianceId, null);

      const miraStats = await getConductorStats(allianceId, miraId);
      const stitchStats = await getConductorStats(allianceId, stitchId);
      expect(miraStats.lastConductedDate).toBe("2026-12-29");
      expect(stitchStats.lastConductedDate).toBeNull();

      const miraDuty = await getMemberTrainDutyStats(allianceId, miraId, {
        maxDate: "2026-12-31",
      });
      const stitchDuty = await getMemberTrainDutyStats(allianceId, stitchId, {
        maxDate: "2026-12-31",
      });
      expect(miraDuty.allTimeConducted).toBe(1);
      expect(stitchDuty.allTimeConducted).toBe(0);

      const lastConducts = await listMemberLastLockedConducts(
        allianceId,
        "2026-12-31",
      );
      expect(lastConducts.find((r) => r.memberId === miraId)?.date).toBe(
        "2026-12-29",
      );
      expect(lastConducts.find((r) => r.memberId === stitchId)).toBeUndefined();
    });

    it("clears gift metadata on clear, replace, and swap", async () => {
      const { sql, allianceId, recordId, miraId, thirdId } =
        await createFixture();

      await giftConductorTurn({
        allianceId,
        recordId,
        recipientMemberId: miraId,
        via: "web",
      });

      // Replace conductor clears gift
      const replaced = await upsertConductorDraft({
        allianceId,
        date: "2026-12-29",
        conductorMemberId: thirdId,
        conductorMemberName: "Zara",
      });
      expect(replaced.giftedToMemberId).toBeNull();
      expect(replaced.giftedToMemberName).toBeNull();

      // Re-gift and clear assignment
      await giftConductorTurn({
        allianceId,
        recordId: replaced.id,
        recipientMemberId: miraId,
        via: "discord",
      });
      const cleared = await clearConductorAssignment(allianceId, "2026-12-29");
      expect(cleared?.giftedToMemberId).toBeNull();

      // Re-assign on future date, gift, and swap clears gift
      const futureA = "2099-06-10";
      const futureB = "2099-06-11";
      const recA = await upsertConductorDraft({
        allianceId,
        date: futureA,
        conductorMemberId: thirdId,
        conductorMemberName: "Zara",
      });
      await giftConductorTurn({
        allianceId,
        recordId: recA.id,
        recipientMemberId: miraId,
        via: "discord",
      });
      await swapConductorDrafts({ allianceId, dateA: futureA, dateB: futureB });
      const swappedRows = await sql`
        SELECT date, gifted_to_member_id FROM train_conductor_records
        WHERE alliance_id = ${allianceId} AND date IN (${futureA}, ${futureB})
      `;
      for (const r of swappedRows) {
        expect(r.gifted_to_member_id).toBeNull();
      }
    });
  },
);
