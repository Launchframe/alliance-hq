/**
 * Pure step derivation for Trains Simple Mode guided conductor flow.
 *
 * When roster or VS / Price Is Freight prerequisites are missing, the flow
 * blocks before spinning for conductor.
 */

export type GuidedFlowStep =
  | "roster"
  | "prerequisites"
  | "conductor"
  | "vip"
  | "lock"
  | "done";

export type GuidedFlowInput = {
  /** Conductor assigned for the selected day. */
  hasConductor: boolean;
  /**
   * Lock is allowed only with a real assigned conductor.
   * Pending numbered-spin ranks occupy the conductor step without enabling lock.
   * Defaults to `hasConductor` when omitted.
   */
  readyToLock?: boolean;
  /**
   * VIP outcome recorded: a member, or an explicit "no VIP".
   * Every train records one of those. A selection rule is not required.
   */
  hasVip: boolean;
  /** Conductor record locked for the selected day. */
  locked: boolean;
  /**
   * Roster data is required for today's conductor actions
   * (`rosterDataStatus.required`).
   */
  rosterDataRequired?: boolean;
  /** Roster ready (`rosterDataStatus.ready`). */
  rosterDataReady?: boolean;
  /**
   * VS/PIF score data is required for today's mechanism/paint
   * (`vsDataStatus.required`).
   */
  vsDataRequired?: boolean;
  /** Score data ready (`vsDataStatus.ready`). */
  vsDataReady?: boolean;
  /**
   * Manual conductor pick is available today. Missing scores must not block
   * the flow (e.g. R3 recognition, or officer override when data is late).
   */
  conductorManualPickAvailable?: boolean;
  /**
   * Conductor rule is `event_scores`: the bound event's reviewed evidence must
   * be ready before the wheel (event-not-ready blocks like missing VS data).
   */
  eventEvidenceRequired?: boolean;
  /** Bound event boards are ready (`eligibility.ok`). Unknown stays non-blocking. */
  eventEvidenceReady?: boolean;
};

/**
 * Whether the roster step should show as blocking.
 */
export function guidedFlowRosterBlocking(input: GuidedFlowInput): boolean {
  if (input.locked) return false;
  return Boolean(input.rosterDataRequired) && !input.rosterDataReady;
}

/**
 * Whether the prerequisites step should show as blocking.
 * True when VS/PIF data is required for a wheel spin, not ready, not locked,
 * and manual pick is not an available bypass.
 */
export function guidedFlowPrerequisitesBlocking(
  input: GuidedFlowInput,
): boolean {
  if (input.locked) return false;
  if (guidedFlowRosterBlocking(input)) return false;
  if (input.conductorManualPickAvailable) return false;
  if (Boolean(input.vsDataRequired) && !input.vsDataReady) return true;
  return Boolean(input.eventEvidenceRequired) && input.eventEvidenceReady === false;
}

/**
 * First incomplete step for the guided flow primary CTA.
 *
 * Every train records a VIP (a member, or an explicit absence). Officers can
 * still lock while that record is open; after lock, a missing VIP still
 * surfaces so they can finish the seat on the locked train.
 */
export function currentGuidedStep(input: GuidedFlowInput): GuidedFlowStep {
  if (guidedFlowRosterBlocking(input)) return "roster";
  if (guidedFlowPrerequisitesBlocking(input)) return "prerequisites";
  if (!input.hasConductor) return "conductor";
  if (!input.hasVip) return "vip";
  if (!input.locked) {
    const readyToLock = input.readyToLock ?? input.hasConductor;
    return readyToLock ? "lock" : "vip";
  }
  return "done";
}
