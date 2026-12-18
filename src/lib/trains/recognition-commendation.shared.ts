/** `member_commendations.commendation_type` for a Recognition-rule conductor. */
export const TRAIN_RECOGNITION_COMMENDATION_TYPE = "train_recognition";

export const TRAIN_RECOGNITION_NOTE_MAX_LENGTH = 500;

/** Stable member-commendation id for "this conductor was awarded Recognition". */
export function trainRecognitionCommendationId(recordId: string): string {
  return `train-recognition:${recordId}`;
}

/** Trim an officer's recognition note; empty becomes `null`. */
export function normalizeTrainRecognitionNote(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, TRAIN_RECOGNITION_NOTE_MAX_LENGTH);
}
