/** Lowercase tag segment for alliance-scoped HQ routes (e.g. LFgo → lfgo). */
export function allianceTagPathSegment(tag: string): string {
  return tag.trim().toLowerCase();
}

export function allianceSeasonApiPath(tag: string): string {
  return `/api/alliance/${encodeURIComponent(allianceTagPathSegment(tag))}/season`;
}

export function allianceTrainMinimumsApiPath(tag: string): string {
  return `/api/alliance/${encodeURIComponent(allianceTagPathSegment(tag))}/train-minimums`;
}

export function allianceTrainTopScoreEligibilityApiPath(tag: string): string {
  return `/api/alliance/${encodeURIComponent(allianceTagPathSegment(tag))}/train-top-score-eligibility`;
}

export function allianceTrainEconomyThresholdApiPath(tag: string): string {
  return `/api/alliance/${encodeURIComponent(allianceTagPathSegment(tag))}/train-economy-threshold`;
}

export function allianceTrainWeekApiPath(tag: string): string {
  return `/api/alliance/${encodeURIComponent(allianceTagPathSegment(tag))}/train-week`;
}

export function allianceTrainTrackTimesApiPath(tag: string): string {
  return `/api/alliance/${encodeURIComponent(allianceTagPathSegment(tag))}/train-track-times`;
}

export function allianceTrainLeadTimeApiPath(tag: string): string {
  return `/api/alliance/${encodeURIComponent(allianceTagPathSegment(tag))}/train-lead-time`;
}

export function allianceTrainDiscordApiPath(tag: string): string {
  return `/api/alliance/${encodeURIComponent(allianceTagPathSegment(tag))}/train-discord`;
}

export function allianceRegularEventsApiPath(tag: string): string {
  return `/api/alliance/${encodeURIComponent(allianceTagPathSegment(tag))}/regular-events`;
}

export function allianceVrSandboxApiPath(tag: string): string {
  return `/api/alliance/${encodeURIComponent(allianceTagPathSegment(tag))}/vr-sandbox`;
}

export function allianceMemberOnboardingApiPath(tag: string): string {
  return `/api/alliance/${encodeURIComponent(allianceTagPathSegment(tag))}/member-onboarding`;
}
