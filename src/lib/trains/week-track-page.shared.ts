import type { WeekSchedulePagePayload } from "@/lib/trains/load-dashboard";
import type { TrainTrack } from "@/lib/trains/track.shared";

/**
 * Flat week fields mirror one selected track. `tracks[]` holds both rows for
 * the week strip — keep them aligned when switching selection or applying
 * optimistic edits so one track cannot paint over the other.
 */
export function mirrorTrackSliceToPage(
  page: WeekSchedulePagePayload,
  track: TrainTrack,
): WeekSchedulePagePayload {
  if (page.tracks.length === 0) return page;
  const slice = page.tracks.find((row) => row.track === track);
  if (!slice) return page;
  if (
    page.dayConfigs === slice.dayConfigs &&
    page.weekRecords === slice.weekRecords &&
    page.templateId === slice.templateId &&
    page.dayScoreStats === slice.dayScoreStats
  ) {
    return page;
  }
  return {
    ...page,
    templateId: slice.templateId,
    dayConfigs: slice.dayConfigs,
    weekRecords: slice.weekRecords,
    dayScoreStats: slice.dayScoreStats,
  };
}

/** Push flat (selected-track) fields back into that row inside `tracks[]`. */
export function mirrorPageOntoTrack(
  page: WeekSchedulePagePayload,
  track: TrainTrack,
): WeekSchedulePagePayload {
  if (page.tracks.length === 0) return page;
  let changed = false;
  const tracks = page.tracks.map((row) => {
    if (row.track !== track) return row;
    if (
      row.dayConfigs === page.dayConfigs &&
      row.weekRecords === page.weekRecords &&
      row.templateId === page.templateId &&
      row.dayScoreStats === page.dayScoreStats
    ) {
      return row;
    }
    changed = true;
    return {
      ...row,
      templateId: page.templateId,
      dayConfigs: page.dayConfigs,
      weekRecords: page.weekRecords,
      dayScoreStats: page.dayScoreStats,
    };
  });
  return changed ? { ...page, tracks } : page;
}
