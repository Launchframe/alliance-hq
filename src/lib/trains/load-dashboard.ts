import { resolveMergedDayConfigsForDateRange } from "@/lib/trains/train-day-context.server";
import { resolveWeekFillTemplateResolver } from "@/lib/trains/rules/week-template-resolve.server";
import {
  listRuleTemplatesForAlliance,
  type RuleTemplate,
} from "@/lib/trains/rules/templates.server";
import type { TemplateWeekRules } from "@/lib/trains/rules/template-days.shared";
import {
  parseConductorRule,
  parseVipRule,
  type ConductorRule,
  type VipRule,
} from "@/lib/trains/rules/catalog.shared";
import { resolveWeekDisplayDayConfigs } from "@/lib/trains/week-schedule-day-configs.shared";
import { isDevOrPreviewEnvironment } from "@/lib/dev/env-guard";
import { getAllianceOperatingMode } from "@/lib/native-alliance/operating-mode";
import type { AllianceOperatingMode } from "@/lib/native-alliance/constants";
import { getEffectiveSeasonForAlliance } from "@/lib/game-season/sync";
import { loadActiveAlliancePoolMembers, loadAllianceRow } from "@/lib/members/game-roster";
import { loadPriceIsRightTicketSettings } from "@/lib/trains/train-economy-threshold.server";
import {
  loadAllianceTrainLeadTimeDays,
  loadAllianceTrainLeadTimeSettings,
} from "@/lib/trains/alliance-train-lead-time.server";
import { resolveCliffPoints } from "@/lib/trains/train-price-is-right-tickets.shared";
import { countAllianceVrReporters } from "@/lib/trains/vr-reporter-count.server";
import { loadSession } from "@/lib/session";
import { sessionHasPermission, sessionIsPlatformMaintainer } from "@/lib/rbac/context";
import { canUnlockLockedConductor } from "@/lib/trains/train-ownership.shared";
import {
  resolveTrainActorHqUserId,
  sessionCanUnlimitedUnlockConductor,
} from "@/lib/trains/train-ownership.server";
import {
  getConductorStats,
  getWeekSchedule,
  listConductorRecordsForWeek,
  listConductorRecordsInRange,
  listDayConfigsForWeek,
  listInventoryItems,
  listLockedConductorHistory,
} from "@/lib/trains/repository";
import {
  addCalendarDays,
  monthEndFromKey,
  monthStartFromKey,
} from "@/lib/trains/game-time";
import { getPoolSummary } from "@/lib/trains/pool";
import { loadAllianceTrackDepartMinutes } from "@/lib/trains/alliance-track-depart.server";
import {
  toTrainsPendingVsVideo,
  type TrainsPendingVsVideo,
} from "@/lib/trains/pending-vs-video-cta.shared";
import { findDayCoverage } from "@/lib/video/day-coverage.server";
import {
  DEFAULT_TRAIN_TRACK,
  defaultTrackDepartMinutes,
  parseTrainTrack,
  TRAIN_TRACKS,
  type TrackDepartMinutes,
  type TrainTrack,
} from "@/lib/trains/track.shared";
import {
  allianceTrainWeekFromRow,
  getTrainWeekStart,
  type AllianceTrainWeekConfig,
  weekDatesInTrainWeek,
} from "@/lib/trains/train-week-calendar.shared";
import {
  loadTrainDiscordSettings,
  trainDiscordConfigured,
} from "@/lib/trains/train-discord-settings.server";
import { loadTrainsUserPreferences } from "@/lib/trains/trains-user-preferences.server";
import { loadMemberInviteProfiles } from "@/lib/trains/conductor-invite.server";
import type { MemberInviteProfile } from "@/lib/trains/conductor-invite.shared";
import type { TrainsDisplayWeekStartDow } from "@/lib/trains/trains-display-calendar.shared";
import type { TrainsWheelSpinSpeed } from "@/lib/trains/trains-wheel-speed.shared";
import {
  loadTrainDayScoreStatsForDates,
} from "@/lib/trains/day-score-stats.server";
import {
  trainDayScoreStatsToVsDataStatus,
  type TrainDayScoreStats,
} from "@/lib/trains/day-score-stats.shared";
import type { TrainsVsDataStatus } from "@/lib/trains/vs-data-status.server";
import type { ConductorMinimumsDataStatus } from "@/lib/trains/train-conductor-minimums.shared";
import { loadWeekConductorMinimumsDataStatus } from "@/lib/trains/train-conductor-minimums.server";
import {
  loadTrainsRosterDataStatus,
  type TrainsRosterDataStatus,
} from "@/lib/trains/roster-data-status.server";
import { getServerCalendarDate } from "@/lib/trains/service";
import type { MergedWeekScheduleDayConfig } from "@/lib/trains/week-schedule-day-configs.shared";

export type { TrainsVsDataStatus, TrainsRosterDataStatus, ConductorMinimumsDataStatus };
export type { WeekConductorRecordSummary } from "@/lib/trains/conductor-record.shared";
import {
  effectiveConductorMemberId,
  type WeekConductorRecordSummary,
} from "@/lib/trains/conductor-record.shared";

export type WeekScheduleDayConfig = TrainsDashboardPayload["dayConfigs"][number];

/** Template as the picker needs it — name, shape, and who owns it. */
export type RuleTemplateSummary = {
  id: string;
  name: string;
  description: string | null;
  presetKey: string | null;
  isPreset: boolean;
  archived: boolean;
  days: TemplateWeekRules;
};

export function toRuleTemplateSummary(
  template: RuleTemplate,
): RuleTemplateSummary {
  return {
    id: template.id,
    name: template.name,
    description: template.description,
    presetKey: template.presetKey,
    isPreset: template.isPreset,
    archived: template.archived,
    days: template.days,
  };
}

export type WeekTrackSchedule = {
  track: 1 | 2;
  templateId: string | null;
  dayConfigs: WeekScheduleDayConfig[];
  weekRecords: WeekConductorRecordSummary[];
  dayScoreStats: Record<string, TrainDayScoreStats | null>;
};

export type WeekSchedulePagePayload = {
  weekStart: string;
  weekEnd: string;
  /** Week template row applied to this week; null when painted ad hoc. */
  templateId: string | null;
  dayConfigs: WeekScheduleDayConfig[];
  weekRecords: WeekConductorRecordSummary[];
  /** Per train-date score source stats; null when the day's rule does not use scores. */
  dayScoreStats: Record<string, TrainDayScoreStats | null>;
  /** Both tracks. Flat fields above mirror the requested track. */
  tracks: WeekTrackSchedule[];
};

export type MonthSchedulePagePayload = {
  monthKey: string;
  monthStart: string;
  monthEnd: string;
  dayConfigs: WeekScheduleDayConfig[];
  monthRecords: WeekConductorRecordSummary[];
};

function mapConductorRecord(
  row: {
    id: string;
    date: string;
    track?: number | null;
    conductorMemberId: string | null;
    conductorMemberName: string | null;
    vipMemberId: string | null;
    vipMemberName: string | null;
    conductorNumberedRank?: number | null;
    conductorNumberedPoolSize?: number | null;
    vipNumberedRank?: number | null;
    vipNumberedPoolSize?: number | null;
    noVip?: number | null;
    conductorMechanism: string | null;
    vipMechanism: string | null;
    conductorRule?: unknown;
    vipRule?: unknown;
    guardianIsVip?: number | null;
    lockedAt: Date | null;
    lockedByHqUserId?: string | null;
    substituteForMemberId?: string | null;
    substituteForMemberName?: string | null;
    giftedToMemberId?: string | null;
    giftedToMemberName?: string | null;
    giftedAt?: Date | null;
    conductorNominationStatus?: string | null;
    nominationTrigger?: string | null;
    confirmationDeadlineAt?: Date | null;
    successorAttempt?: number | null;
    conductorEligibilityOverridden?: number | null;
  },
  access: {
    today: string;
    actorHqUserId: string | null;
    unlimitedUnlock: boolean;
  },
): WeekConductorRecordSummary {
  const lockedAt = row.lockedAt?.toISOString() ?? null;
  return {
    id: row.id,
    date: row.date,
    track: parseTrainTrack(row.track),
    conductorMemberId: row.conductorMemberId,
    conductorMemberName: row.conductorMemberName,
    vipMemberId: row.vipMemberId,
    vipMemberName: row.vipMemberName,
    conductorNumberedRank: row.conductorNumberedRank ?? null,
    conductorNumberedPoolSize: row.conductorNumberedPoolSize ?? null,
    vipNumberedRank: row.vipNumberedRank ?? null,
    vipNumberedPoolSize: row.vipNumberedPoolSize ?? null,
    noVip: row.noVip === 1,
    conductorMechanism: row.conductorMechanism,
    vipMechanism: row.vipMechanism,
    conductorRule: parseConductorRule(row.conductorRule),
    vipRule: parseVipRule(row.vipRule),
    guardianIsVip: row.guardianIsVip === 1,
    lockedAt,
    canUnlock: canUnlockLockedConductor({
      unlimitedUnlock: access.unlimitedUnlock,
      actorHqUserId: access.actorHqUserId,
      lockedByHqUserId: row.lockedByHqUserId,
      trainDate: row.date,
      today: access.today,
      lockedAt,
    }),
    substituteForMemberId: row.substituteForMemberId ?? null,
    substituteForMemberName: row.substituteForMemberName ?? null,
    giftedToMemberId: row.giftedToMemberId ?? null,
    giftedToMemberName: row.giftedToMemberName ?? null,
    giftedAt: row.giftedAt?.toISOString() ?? null,
    conductorNominationStatus: row.conductorNominationStatus ?? null,
    nominationTrigger: row.nominationTrigger ?? null,
    confirmationDeadlineAt:
      row.confirmationDeadlineAt?.toISOString() ?? null,
    successorAttempt: row.successorAttempt ?? 0,
    eligibilityOverridden: row.conductorEligibilityOverridden === 1,
  };
}

export type TrainsDashboardPayload = {
  today: string;
  weekStart: string;
  weekEnd: string;
  displayWeekStartDow: TrainsDisplayWeekStartDow;
  wheelSpinSpeed: TrainsWheelSpinSpeed;
  /** Guided conductor flow (Simple Mode); defaults true. */
  simpleModeEnabled: boolean;
  /** Officer's saved conductor invite. Null uses the locale default. */
  conductorInviteTemplate: string | null;
  /** Canonical name and power for roster members, keyed by ashed member id. */
  memberInviteProfiles: Record<string, MemberInviteProfile>;
  trainWeekStartDow: number;
  trackDepartMinutes: TrackDepartMinutes;
  canManageTrains: boolean;
  /** Pre-production only: train managers may clear a persisted week schedule. */
  canClearWeekSchedule: boolean;
  /** Alliance owner or platform maintainer — unlock any locked conductor. */
  canUnlockConductor: boolean;
  /** Platform maintainer — paint / change templates on past days. */
  canPaintPastDays: boolean;
  trainDiscordAnnouncementsEnabled: boolean;
  trainDiscordConfigured: boolean;
  activeMemberCount: number;
  operatingMode: AllianceOperatingMode;
  schedule: {
    id: string;
    weekStart: string;
    templateId: string | null;
    isPivot: boolean;
  } | null;
  /** Presets + this alliance's templates, for the week picker and settings. */
  ruleTemplates: RuleTemplateSummary[];
  /** True when `train_week_schedules` has a row for the current train week. */
  schedulePersisted: boolean;
  dayConfigs: MergedWeekScheduleDayConfig[];
  weekRecords: WeekConductorRecordSummary[];
  roster: Array<{
    memberId: string;
    memberName: string;
    allianceRank?: number | null;
  }>;
  conductorRecord: WeekConductorRecordSummary | null;
  todayDayConfig: {
    conductorRule: ConductorRule | null;
    vipRule: VipRule | null;
  } | null;
  /**
   * Non-blocking VS / PIF score readiness for today's conductor actions.
   * Null when there is no alliance / day context to evaluate.
   * Includes eligibleCount / vsDayKey when score stats apply.
   */
  vsDataStatus: TrainsVsDataStatus | null;
  /** Score source stats for today (same as vsDataStatus when scores apply). */
  todayScoreStats: TrainDayScoreStats | null;
  /** Per-date score stats for the loaded train week (week view tiles). */
  weekDayScoreStats: Record<string, TrainDayScoreStats | null>;
  /**
   * Pending VS video jobs keyed by score recorded date (not train date).
   * Used to prefer Finalize / View video job over Upload on missing scores.
   */
  pendingVsVideoByScoreDate: Record<string, TrainsPendingVsVideo>;
  /** Non-blocking roster readiness for today's conductor actions. */
  rosterDataStatus: TrainsRosterDataStatus | null;
  /** Season VR reporters with highest_base_vr > 0 — Top VR scope locks. */
  vrReporterCount: number;
  pools: Record<
    string,
    {
      generation: number;
      total: number;
      remaining: number;
      exhausted: boolean;
      nextInSequence: { memberId: string; memberName: string } | null;
    }
  >;
  conductorHistory: WeekConductorRecordSummary[];
  conductorStats: {
    lastConductedDate: string | null;
    conductsThisYear: number;
  } | null;
  inventoryCount: number;
  priceIsRightWeightingEnabled: boolean;
  priceIsRightCliffPoints: number | null;
  trainConductorLeadTimeDays: number;
  trainConductorConfirmationEnabled: boolean;
  /** Per-date conductor minimums score readiness for the loaded train week. */
  weekConductorMinimumsDataStatus: Record<string, ConductorMinimumsDataStatus | null>;
  tracks: WeekTrackSchedule[];
};

const EMPTY_DASHBOARD_FIELDS: Pick<
  TrainsDashboardPayload,
  | "schedule"
  | "schedulePersisted"
  | "dayConfigs"
  | "weekRecords"
  | "roster"
  | "conductorRecord"
  | "todayDayConfig"
  | "vsDataStatus"
  | "todayScoreStats"
  | "weekDayScoreStats"
  | "pendingVsVideoByScoreDate"
  | "rosterDataStatus"
  | "vrReporterCount"
  | "pools"
  | "conductorHistory"
  | "conductorStats"
  | "inventoryCount"
  | "operatingMode"
  | "priceIsRightWeightingEnabled"
  | "priceIsRightCliffPoints"
  | "trainConductorLeadTimeDays"
  | "trainConductorConfirmationEnabled"
  | "weekConductorMinimumsDataStatus"
  | "memberInviteProfiles"
  | "tracks"
> = {
  operatingMode: "ashed",
  schedule: null,
  schedulePersisted: false,
  dayConfigs: [],
  weekRecords: [],
  roster: [],
  conductorRecord: null,
  todayDayConfig: null,
  vsDataStatus: null,
  todayScoreStats: null,
  weekDayScoreStats: {},
  pendingVsVideoByScoreDate: {},
  rosterDataStatus: null,
  vrReporterCount: 0,
  pools: {},
  conductorHistory: [],
  conductorStats: null,
  inventoryCount: 0,
  priceIsRightWeightingEnabled: false,
  priceIsRightCliffPoints: null,
  trainConductorLeadTimeDays: 0,
  trainConductorConfirmationEnabled: false,
  weekConductorMinimumsDataStatus: {},
  memberInviteProfiles: {},
  tracks: [],
};

async function loadConductorRecordAccess(sessionId: string, allianceId: string) {
  const [actorHqUserId, unlimitedUnlock] = await Promise.all([
    resolveTrainActorHqUserId(sessionId),
    sessionCanUnlimitedUnlockConductor(sessionId, allianceId),
  ]);
  return {
    today: getServerCalendarDate(),
    actorHqUserId,
    unlimitedUnlock,
  };
}

async function loadTrainWeekConfigForAlliance(
  allianceId: string,
): Promise<AllianceTrainWeekConfig> {
  const row = await loadAllianceRow(allianceId);
  return allianceTrainWeekFromRow(row ?? {});
}

export async function loadTrainsDashboard(
  sessionId: string,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<TrainsDashboardPayload> {
  const session = await loadSession(sessionId);
  if (!session) {
    throw new Error("Session not found.");
  }

  const userPreferences = await loadTrainsUserPreferences(session.hqUserId);
  const allianceId = session.currentAllianceId ?? session.allianceId;
  const today = getServerCalendarDate();
  const canManageTrains = await sessionHasPermission(sessionId, "trains:write");
  const canClearWeekSchedule =
    canManageTrains && isDevOrPreviewEnvironment();
  const canPaintPastDays = await sessionIsPlatformMaintainer(sessionId);
  const actorHqUserId = await resolveTrainActorHqUserId(sessionId);
  const canUnlockConductor = await sessionCanUnlimitedUnlockConductor(
    sessionId,
    allianceId,
  );
  const recordAccess = {
    today,
    actorHqUserId,
    unlimitedUnlock: canUnlockConductor,
  };
  const trainDiscordSettings = allianceId
    ? await loadTrainDiscordSettings(allianceId, canManageTrains)
    : {
        announcementsEnabled: false,
        channelSetterMinRank: "officer" as const,
        guildChannelCount: 0,
        guilds: [],
        canManage: false,
        canConfigureChannelSetterMinRank: false,
      };
  const trainDiscordFields = {
    trainDiscordAnnouncementsEnabled: trainDiscordSettings.announcementsEnabled,
    trainDiscordConfigured: trainDiscordConfigured(trainDiscordSettings),
  };
  const trainWeekConfig = allianceId
    ? await loadTrainWeekConfigForAlliance(allianceId)
    : allianceTrainWeekFromRow({});
  const weekStart = getTrainWeekStart(today, trainWeekConfig);
  const preferenceFields = {
    displayWeekStartDow: userPreferences.displayWeekStartDow,
    wheelSpinSpeed: userPreferences.wheelSpinSpeed,
    simpleModeEnabled: userPreferences.simpleModeEnabled,
    conductorInviteTemplate: userPreferences.conductorInviteTemplate,
    trainWeekStartDow: trainWeekConfig.trainWeekStartDow,
    trackDepartMinutes: allianceId
      ? await loadAllianceTrackDepartMinutes(allianceId)
      : defaultTrackDepartMinutes(),
  };

  if (!allianceId) {
    return {
      today,
      weekStart,
      weekEnd: addCalendarDays(weekStart, 6),
      ...preferenceFields,
      ruleTemplates: [],
      canManageTrains,
      canClearWeekSchedule,
      canUnlockConductor,
      canPaintPastDays,
      ...trainDiscordFields,
      activeMemberCount: 0,
      ...EMPTY_DASHBOARD_FIELDS,
    };
  }

  const members = await loadActiveAlliancePoolMembers({ allianceId });
  const activeMemberCount = members.length;
  const memberInviteProfilesPromise = loadMemberInviteProfiles(
    allianceId,
    members.map((member) => member.ashedMemberId),
  );

  const effectiveSeason = await getEffectiveSeasonForAlliance(allianceId);
  const operatingMode = await getAllianceOperatingMode(allianceId);
  const scheduleRow = await getWeekSchedule(
    allianceId,
    weekStart,
    effectiveSeason.seasonKey,
    { track },
  );
  const weekEnd = addCalendarDays(weekStart, 6);
  const dayConfigRows = await listDayConfigsForWeek(
    allianceId,
    weekStart,
    weekEnd,
    undefined,
    track,
  );
  const [templateForDate, ruleTemplates] = await Promise.all([
    resolveWeekFillTemplateResolver(
      allianceId,
      weekDatesInTrainWeek(weekStart),
      effectiveSeason.seasonKey,
      undefined,
      { track },
    ),
    listRuleTemplatesForAlliance(allianceId),
  ]);
  const dayConfigs: WeekScheduleDayConfig[] = resolveWeekDisplayDayConfigs(
    weekStart,
    templateForDate,
    dayConfigRows,
  );

  const weekRecordRows = await listConductorRecordsForWeek(
    allianceId,
    weekStart,
    weekEnd,
    effectiveSeason.seasonKey,
    undefined,
    track,
  );

  const mapRecord = (
    row: Parameters<typeof mapConductorRecord>[0],
  ) => mapConductorRecord(row, recordAccess);

  const weekRecords = weekRecordRows.map(mapRecord);
  const record = weekRecords.find((r) => r.date === today) ?? null;
  const todayDayConfig = dayConfigs.find((d) => d.date === today) ?? null;

  const poolTypes = [
    "r3",
    "r4_plus",
    "all_members",
    "event_top_x",
    "heavy_hitter",
  ] as const;
  const pools: TrainsDashboardPayload["pools"] = {};
  for (const poolType of poolTypes) {
    pools[poolType] = await getPoolSummary(allianceId, poolType);
  }

  let conductorStats = null;
  const statsMemberId = effectiveConductorMemberId(record);
  if (statsMemberId) {
    conductorStats = await getConductorStats(allianceId, statsMemberId, {
      beforeDate: today,
    });
  }

  const inventory = await listInventoryItems();
  const historyResult = await listLockedConductorHistory({
    allianceId,
    maxDate: today,
    limit: 10,
  });
  const conductorHistory = historyResult.rows.map(mapRecord);
  const pirSettings = await loadPriceIsRightTicketSettings(allianceId);
  const leadTimeSettings = await loadAllianceTrainLeadTimeSettings(
    allianceId,
    canManageTrains,
  );
  const leadDays = leadTimeSettings.trainConductorLeadTimeDays;
  const [rosterDataStatus, vrReporterCount, weekDayScoreStats, weekConductorMinimumsDataStatus] =
    await Promise.all([
      loadTrainsRosterDataStatus({
        sessionId,
        allianceId,
        trainDate: today,
        rule: todayDayConfig?.conductorRule ?? null,
        activeMemberCount,
      }),
      countAllianceVrReporters(allianceId),
      loadTrainDayScoreStatsForDates(
        allianceId,
        dayConfigs.map((day) => ({
          trainDate: day.date,
          rule: day.conductorRule,
        })),
        leadDays,
        effectiveSeason.seasonKey,
      ),
      loadWeekConductorMinimumsDataStatus({
        allianceId,
        leadDays,
        days: dayConfigs.map((day) => ({
          trainDate: day.date,
          rule: day.conductorRule,
        })),
      }),
    ]);

  const todayScoreStats = todayDayConfig
    ? (weekDayScoreStats[today] ?? null)
    : null;
  const vsDataStatus = todayScoreStats
    ? trainDayScoreStatsToVsDataStatus(todayScoreStats)
    : null;
  const scoreDatesForCoverage = [
    ...new Set(
      Object.values(weekDayScoreStats)
        .map((stats) => stats?.scoreDate)
        .filter((date): date is string => Boolean(date)),
    ),
  ];
  const coverageByDate =
    scoreDatesForCoverage.length > 0
      ? await findDayCoverage({
          allianceId,
          scoreTarget: "vs-performance",
          recordedDates: scoreDatesForCoverage,
        })
      : {};
  const pendingVsVideoByScoreDate: Record<string, TrainsPendingVsVideo> = {};
  for (const scoreDate of scoreDatesForCoverage) {
    const pending = coverageByDate[scoreDate]?.pending;
    if (!pending?.jobId || !pending.status) continue;
    const mapped = toTrainsPendingVsVideo({
      scoreDate,
      jobId: pending.jobId,
      status: pending.status,
      href: pending.href,
    });
    if (mapped) pendingVsVideoByScoreDate[scoreDate] = mapped;
  }
  const memberInviteProfiles = await memberInviteProfilesPromise;
  const bothTracks = await loadWeekSchedulePage(sessionId, weekStart, track);

  return {
    today,
    weekStart,
    weekEnd,
    ...preferenceFields,
    canManageTrains,
    canClearWeekSchedule,
    canUnlockConductor,
    canPaintPastDays,
    ...trainDiscordFields,
    activeMemberCount,
    operatingMode,
    schedule: scheduleRow
      ? {
          id: scheduleRow.id,
          weekStart: scheduleRow.weekStart,
          templateId: scheduleRow.templateId,
          isPivot: scheduleRow.isPivot === 1,
        }
      : null,
    ruleTemplates: ruleTemplates.map(toRuleTemplateSummary),
    schedulePersisted: scheduleRow != null,
    dayConfigs,
    weekRecords,
    memberInviteProfiles,
    roster: members.map((m) => ({
      memberId: m.ashedMemberId,
      memberName: m.currentName,
      allianceRank: m.allianceRank ?? null,
    })),
    conductorRecord: record,
    todayDayConfig: todayDayConfig
      ? {
          conductorRule: todayDayConfig.conductorRule,
          vipRule: todayDayConfig.vipRule,
        }
      : null,
    vsDataStatus,
    todayScoreStats,
    weekDayScoreStats,
    pendingVsVideoByScoreDate,
    rosterDataStatus,
    vrReporterCount,
    pools,
    conductorHistory,
    conductorStats,
    inventoryCount: inventory.length,
    priceIsRightWeightingEnabled: pirSettings.weightingEnabled,
    priceIsRightCliffPoints: pirSettings.weightingEnabled
      ? resolveCliffPoints(pirSettings)
      : null,
    trainConductorLeadTimeDays: leadDays,
    trainConductorConfirmationEnabled:
      leadTimeSettings.trainConductorConfirmationEnabled,
    weekConductorMinimumsDataStatus,
    tracks: bothTracks?.tracks ?? [],
  };
}

export async function loadWeekSchedulePage(
  sessionId: string,
  weekStartInput: string,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<WeekSchedulePagePayload | null> {
  const session = await loadSession(sessionId);
  if (!session) return null;

  const allianceId = session.currentAllianceId ?? session.allianceId;
  if (!allianceId) return null;

  const trainWeekConfig = await loadTrainWeekConfigForAlliance(allianceId);
  const weekStart = getTrainWeekStart(weekStartInput, trainWeekConfig);
  const weekEnd = addCalendarDays(weekStart, 6);
  const effectiveSeason = await getEffectiveSeasonForAlliance(allianceId);
  const recordAccess = await loadConductorRecordAccess(sessionId, allianceId);
  const leadDays = await loadAllianceTrainLeadTimeDays(allianceId);
  const tracks: WeekTrackSchedule[] = await Promise.all(
    TRAIN_TRACKS.map(async (trainTrack) => {
      const [scheduleRow, dayConfigRows, templateFn, weekRecordRows] =
        await Promise.all([
          getWeekSchedule(allianceId, weekStart, effectiveSeason.seasonKey, {
            track: trainTrack,
          }),
          listDayConfigsForWeek(allianceId, weekStart, weekEnd, undefined, trainTrack),
          resolveWeekFillTemplateResolver(
            allianceId,
            weekDatesInTrainWeek(weekStart),
            effectiveSeason.seasonKey,
            undefined,
            { track: trainTrack },
          ),
          listConductorRecordsForWeek(
            allianceId,
            weekStart,
            weekEnd,
            effectiveSeason.seasonKey,
            undefined,
            trainTrack,
          ),
        ]);
      const dayConfigs: WeekScheduleDayConfig[] = resolveWeekDisplayDayConfigs(
        weekStart,
        templateFn,
        dayConfigRows,
      );
      const dayScoreStats = await loadTrainDayScoreStatsForDates(
        allianceId,
        dayConfigs.map((day) => ({
          trainDate: day.date,
          rule: day.conductorRule,
        })),
        leadDays,
        effectiveSeason.seasonKey,
      );
      return {
        track: trainTrack,
        templateId: scheduleRow?.templateId ?? null,
        dayConfigs,
        weekRecords: weekRecordRows.map((row) => mapConductorRecord(row, recordAccess)),
        dayScoreStats,
      };
    }),
  );
  const selected = tracks.find((row) => row.track === track) ?? tracks[0]!;

  return {
    weekStart,
    weekEnd,
    templateId: selected.templateId,
    dayConfigs: selected.dayConfigs,
    weekRecords: selected.weekRecords,
    dayScoreStats: selected.dayScoreStats,
    tracks,
  };
}

export async function loadMonthSchedulePage(
  sessionId: string,
  monthKeyInput: string,
  track: TrainTrack = DEFAULT_TRAIN_TRACK,
): Promise<MonthSchedulePagePayload | null> {
  const session = await loadSession(sessionId);
  if (!session) return null;

  const allianceId = session.currentAllianceId ?? session.allianceId;
  if (!allianceId) return null;

  const monthKey = monthKeyInput.slice(0, 7);
  const monthStart = monthStartFromKey(monthKey);
  const monthEnd = monthEndFromKey(monthKey);
  const effectiveSeason = await getEffectiveSeasonForAlliance(allianceId);

  const mergedByDate = await resolveMergedDayConfigsForDateRange({
    allianceId,
    startDate: monthStart,
    endDate: monthEnd,
    seasonKey: effectiveSeason.seasonKey,
    track,
  });

  const dayConfigs: WeekScheduleDayConfig[] = [];
  for (
    let date = monthStart;
    date <= monthEnd;
    date = addCalendarDays(date, 1)
  ) {
    const merged = mergedByDate.get(date);
    if (merged) {
      dayConfigs.push(merged);
      continue;
    }
    // Outside any week that has a schedule row — no template, no rule.
    dayConfigs.push({
      id: `preview-${date}`,
      date,
      conductorRule: null,
      vipRule: null,
      isOverride: false,
      sourceTemplateId: null,
    });
  }

  const recordRows = await listConductorRecordsInRange(
    allianceId,
    monthStart,
    monthEnd,
    effectiveSeason.seasonKey,
    undefined,
    track,
  );
  const recordAccess = await loadConductorRecordAccess(sessionId, allianceId);

  return {
    monthKey,
    monthStart,
    monthEnd,
    dayConfigs,
    monthRecords: recordRows.map((row) =>
      mapConductorRecord(row, recordAccess),
    ),
  };
}
