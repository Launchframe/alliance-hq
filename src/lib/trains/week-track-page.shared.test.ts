import { describe, expect, it } from "vitest";

import type { WeekSchedulePagePayload } from "@/lib/trains/load-dashboard";
import {
  mirrorPageOntoTrack,
  mirrorTrackSliceToPage,
} from "@/lib/trains/week-track-page.shared";

function pageWithTracks(): WeekSchedulePagePayload {
  const track1Configs = [
    {
      id: "t1-d1",
      date: "2026-12-08",
      conductorRule: { kind: "rank_pool", pool: "r4_plus", draw: "wheel" } as const,
      vipRule: null,
      isOverride: false,
      sourceTemplateId: null,
    },
  ];
  const track2Configs = [
    {
      id: "t2-d1",
      date: "2026-12-08",
      conductorRule: { kind: "rank_pool", pool: "r3", draw: "wheel" } as const,
      vipRule: null,
      isOverride: false,
      sourceTemplateId: null,
    },
  ];
  const track1Records = [
    {
      id: "r1",
      date: "2026-12-08",
      conductorMemberId: "m-boggle",
      conductorMemberName: "BOGGLE",
      vipMemberId: null,
      vipMemberName: null,
      conductorRule: track1Configs[0]!.conductorRule,
      vipRule: null,
      conductorMechanism: "r4_plus",
      vipMechanism: null,
      guardianIsVip: false,
      lockedAt: null,
      substituteForMemberId: null,
      substituteForMemberName: null,
      eligibilityOverridden: false,
    },
  ];
  const track2Records = [
    {
      id: "r2",
      date: "2026-12-08",
      conductorMemberId: "m-uncle",
      conductorMemberName: "UncleRichAtomic",
      vipMemberId: null,
      vipMemberName: null,
      conductorRule: track2Configs[0]!.conductorRule,
      vipRule: null,
      conductorMechanism: "r3_lottery",
      vipMechanism: null,
      guardianIsVip: false,
      lockedAt: null,
      substituteForMemberId: null,
      substituteForMemberName: null,
      eligibilityOverridden: false,
    },
  ];
  return {
    weekStart: "2026-12-08",
    weekEnd: "2026-12-14",
    templateId: "tpl-1",
    dayConfigs: track1Configs,
    weekRecords: track1Records,
    dayScoreStats: {},
    tracks: [
      {
        track: 1,
        templateId: "tpl-1",
        dayConfigs: track1Configs,
        weekRecords: track1Records,
        dayScoreStats: {},
      },
      {
        track: 2,
        templateId: "tpl-2",
        dayConfigs: track2Configs,
        weekRecords: track2Records,
        dayScoreStats: {},
      },
    ],
  };
}

describe("mirrorTrackSliceToPage", () => {
  it("copies the selected track into flat week fields without mutating other tracks", () => {
    const page = pageWithTracks();
    const next = mirrorTrackSliceToPage(page, 2);
    expect(next.dayConfigs[0]?.id).toBe("t2-d1");
    expect(next.weekRecords[0]?.conductorMemberName).toBe("UncleRichAtomic");
    expect(next.tracks[0]?.dayConfigs[0]?.id).toBe("t1-d1");
    expect(next.tracks[1]?.dayConfigs[0]?.id).toBe("t2-d1");
  });
});

describe("mirrorPageOntoTrack", () => {
  it("writes flat optimistic edits onto only the selected track row", () => {
    const page = pageWithTracks();
    const optimistic = {
      ...page,
      weekRecords: [
        {
          ...page.weekRecords[0]!,
          conductorMemberName: "New Conductor",
        },
      ],
    };
    const next = mirrorPageOntoTrack(optimistic, 1);
    expect(next.tracks[0]?.weekRecords[0]?.conductorMemberName).toBe(
      "New Conductor",
    );
    expect(next.tracks[1]?.weekRecords[0]?.conductorMemberName).toBe(
      "UncleRichAtomic",
    );
  });
});
