/** Client-safe queue row shape for /tools/video-upload/queue. */
export type AllianceQueueJob = {
  id: string;
  status: string;
  fileName: string | null;
  scoreTarget: string | null;
  boardKey: string | null;
  enqueuedBy: string | null;
  createdAt: string;
  frameCount: number | null;
  uploadedFrameCount: number | null;
  errorMessage: string | null;
  /** Set once a VS week-batch video has a day. Null means the lineup is still open. */
  recordedDate?: string | null;
  requiresAshedConnection?: boolean;
};
