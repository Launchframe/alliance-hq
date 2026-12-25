import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  customType,
  doublePrecision,
  foreignKey,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { isNull, sql } from "drizzle-orm";
import type { KnowledgeOwnershipState, KnowledgeResourceKind, KnowledgeGrant } from "@/lib/notes/policy.shared";
import type { NoteFields } from "@/lib/notes/workspace.shared";
import type { IntakeResult } from "@/lib/notes/intake.shared";
import type { CaptureDraftState, CaptureProvenance } from "@/lib/notes/drafts.shared";
import type { SupportBoard, SupportEvent, SupportValue } from "@/lib/support-teams/types.shared";
import type { SupportDisplayPreferences } from "@/lib/support-teams/display-preferences.shared";
import type { TeamWorkDetail } from "@/lib/support-teams/work-routing.shared";
import type { PlanSchedule } from "@/lib/plunder-plan/schedule.shared";
import type { OcrCase, OcrDataset, OcrSplit, OcrTarget } from "@/lib/ocr/benchmark/types.shared";
import type { OcrRunManifest } from "@/lib/ocr/learning/observations.shared";
import type { OcrFeedbackPayload } from "@/lib/ocr/learning/feedback.shared";
import type { OcrMediaPolicy, OcrMediaTaskState, OcrMediaObjectState, OcrMediaUpload } from "@/lib/ocr/learning/media.shared";
import type { PipelineDefinition, WorkerJobInput, WorkerJobState, WorkerPolicy } from "@/lib/ocr/learning/control.shared";
import type { WorkerInferenceResult, WorkerTrainingResult } from "@/lib/ocr/learning/worker.shared";
import type { ActivityPayload } from "@/lib/activity/catalog.shared";

export const ocrWorkerPolicies = pgTable("ocr_worker_policies", {
  allianceId: text("alliance_id").primaryKey().references(() => alliances.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull().default(1),
  policy: jsonb("policy").$type<WorkerPolicy>().notNull(),
  updatedByHqUserId: text("updated_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const ocrModelVersions = pgTable("ocr_model_versions", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  scoreTarget: text("score_target").$type<OcrTarget>().notNull(),
  definition: jsonb("definition").$type<PipelineDefinition>().notNull(),
  trainingJobId: text("training_job_id").unique(),
  datasetId: text("dataset_id").references(() => ocrDatasetVersions.id),
  artifactId: text("artifact_id"),
  state: text("state").$type<"candidate" | "revoked">().notNull().default("candidate"),
  createdByHqUserId: text("created_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("ocr_model_scope_idx").on(table.allianceId, table.scoreTarget)]);

export const ocrWorkerJobs = pgTable("ocr_worker_jobs", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  scoreTarget: text("score_target").$type<OcrTarget>().notNull(),
  kind: text("kind").$type<"train" | "evaluate">().notNull(),
  datasetId: text("dataset_id").notNull().references(() => ocrDatasetVersions.id),
  pipelineId: text("pipeline_id").references(() => ocrModelVersions.id),
  requestId: text("request_id").notNull(),
  requestHash: text("request_hash").notNull(),
  input: jsonb("input").$type<WorkerJobInput>().notNull(),
  inputHash: text("input_hash").notNull(),
  policyRevision: integer("policy_revision").notNull(),
  policySnapshot: jsonb("policy_snapshot").$type<WorkerPolicy>().notNull(),
  state: text("state").$type<WorkerJobState>().notNull().default("queued"),
  leaseToken: text("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  result: jsonb("result").$type<WorkerInferenceResult | WorkerTrainingResult>(),
  metrics: jsonb("metrics").$type<Record<string, unknown>>(),
  resultHash: text("result_hash"),
  errorCode: text("error_code"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdByHqUserId: text("created_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [unique("ocr_worker_request_unique").on(table.allianceId, table.requestId), index("ocr_worker_queue_idx").on(table.state, table.leaseExpiresAt)]);

export const ocrWorkerAttempts = pgTable("ocr_worker_attempts", {
  id: text("id").primaryKey(),
  jobId: text("job_id").notNull().references(() => ocrWorkerJobs.id),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  attempt: integer("attempt").notNull(),
  workerCodeHash: text("worker_code_hash").notNull(),
  reservedSeconds: integer("reserved_seconds").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (table) => [unique("ocr_worker_attempt_unique").on(table.jobId, table.attempt), index("ocr_worker_budget_idx").on(table.allianceId, table.startedAt)]);

export const ocrWorkerArtifacts = pgTable("ocr_worker_artifacts", {
  id: text("id").primaryKey(),
  jobId: text("job_id").notNull().references(() => ocrWorkerJobs.id),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  attempt: integer("attempt").notNull(),
  bytes: bigint("bytes", { mode: "number" }).notNull(),
  sha256: text("sha256").notNull(),
  manifestText: text("manifest_text").notNull(),
  manifestHash: text("manifest_hash").notNull(),
  stagingKey: text("staging_key").notNull().unique(),
  sealedKey: text("sealed_key").notNull().unique(),
  state: text("state").$type<"reserved" | "sealed" | "deleted">().notNull().default("reserved"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("ocr_worker_artifact_quota_idx").on(table.allianceId, table.state)]);

export const ocrMediaPolicies = pgTable("ocr_media_policies", {
  allianceId: text("alliance_id").primaryKey().references(() => alliances.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull().default(1),
  policy: jsonb("policy").$type<OcrMediaPolicy>().notNull(),
  updatedByHqUserId: text("updated_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const ocrMediaTasks = pgTable("ocr_media_tasks", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  scoreTarget: text("score_target").$type<OcrTarget>().notNull(),
  sourceRunId: text("source_run_id").references(() => ocrPipelineRuns.id, { onDelete: "set null" }),
  requestId: text("request_id").notNull(),
  requestHash: text("request_hash").notNull(),
  fileName: text("file_name").notNull(),
  contentType: text("content_type").$type<OcrMediaUpload["contentType"]>().notNull(),
  expectedBytes: bigint("expected_bytes", { mode: "number" }).notNull(),
  expectedSha256: text("expected_sha256").notNull(),
  stagingKey: text("staging_key").notNull(),
  sourceKey: text("source_key").notNull(),
  uploadId: text("upload_id"),
  policyRevision: integer("policy_revision").notNull(),
  policySnapshot: jsonb("policy_snapshot").$type<OcrMediaPolicy>().notNull(),
  state: text("state").$type<OcrMediaTaskState>().notNull().default("uploading"),
  leaseToken: text("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  errorCode: text("error_code"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdByHqUserId: text("created_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("ocr_media_request_unique").on(table.allianceId, table.requestId),
  index("ocr_media_queue_idx").on(table.state, table.leaseExpiresAt),
]);

export const ocrMediaObjects = pgTable("ocr_media_objects", {
  storageKey: text("storage_key").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  taskId: text("task_id").notNull().references(() => ocrMediaTasks.id),
  kind: text("kind").$type<"staging" | "source" | "frame">().notNull(),
  reservedBytes: bigint("reserved_bytes", { mode: "number" }).notNull(),
  sha256: text("sha256"),
  state: text("state").$type<OcrMediaObjectState>().notNull().default("reserved"),
  deleteAfter: timestamp("delete_after", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("ocr_media_quota_idx").on(table.allianceId, table.state), index("ocr_media_expiry_idx").on(table.deleteAfter)]);

export const ocrPipelineRuns = pgTable("ocr_pipeline_runs", {
  id: text("id").primaryKey(),
  jobId: text("job_id").notNull(),
  parseSessionId: text("parse_session_id").notNull().unique(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  scoreTarget: text("score_target").$type<OcrTarget>().notNull(),
  engine: text("engine").notNull(),
  synthetic: boolean("synthetic").notNull().default(false),
  sourceSha256: text("source_sha256"),
  manifest: jsonb("manifest").$type<OcrRunManifest>().notNull(),
  manifestHash: text("manifest_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("ocr_runs_job_idx").on(table.allianceId, table.jobId)]);

export const ocrFeedbackEvents = pgTable("ocr_feedback_events", {
  id: text("id").primaryKey(),
  jobId: text("job_id").notNull(),
  parseSessionId: text("parse_session_id").notNull(),
  runId: text("run_id").references(() => ocrPipelineRuns.id, { onDelete: "set null" }),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  scoreTarget: text("score_target").$type<OcrTarget>().notNull(),
  kind: text("kind").$type<"submit" | "discard" | "rating" | "survey">().notNull(),
  requestKey: text("request_key").notNull(),
  requestDigest: text("request_digest").notNull(),
  status: text("status").$type<"pending" | "confirmed" | "failed">().notNull(),
  payload: jsonb("payload").$type<OcrFeedbackPayload | Record<string, unknown>>().notNull(),
  recordedByHqUserId: text("recorded_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
}, (table) => [
  unique("ocr_feedback_request_unique").on(table.allianceId, table.jobId, table.parseSessionId, table.kind, table.requestKey),
  index("ocr_feedback_pending_idx").on(table.status, table.createdAt),
]);

export const ocrLearningCases = pgTable("ocr_learning_cases", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  scoreTarget: text("score_target").$type<OcrTarget>().notNull(),
  sourceJobId: text("source_job_id"),
  sourceStorageKey: text("source_storage_key").notNull(),
  sourceSha256: text("source_sha256").notNull(),
  sourceBytes: bigint("source_bytes", { mode: "number" }).notNull(),
  fileName: text("file_name").notNull(),
  recordingGroupId: text("recording_group_id").notNull(),
  state: text("state").$type<OcrCase["state"]>().notNull().default("candidate"),
  pairing: text("pairing").$type<OcrCase["pairing"]>().notNull().default("unmatched"),
  labelRevision: integer("label_revision").notNull().default(0),
  snapshot: jsonb("snapshot").$type<OcrCase>().notNull(),
  snapshotHash: text("snapshot_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdByHqUserId: text("created_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("ocr_cases_scope_idx").on(table.allianceId, table.scoreTarget, table.state),
  index("ocr_cases_source_idx").on(table.allianceId, table.sourceSha256),
  index("ocr_cases_expiry_idx").on(table.expiresAt),
]);

export const ocrLearningCaseRevisions = pgTable("ocr_learning_case_revisions", {
  caseId: text("case_id").notNull().references(() => ocrLearningCases.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  snapshot: jsonb("snapshot").$type<OcrCase>().notNull(),
  snapshotHash: text("snapshot_hash").notNull(),
  recordedByHqUserId: text("recorded_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.caseId, table.revision] })]);

export const ocrDatasetVersions = pgTable("ocr_dataset_versions", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  manifest: jsonb("manifest").$type<OcrDataset>().notNull(),
  manifestHash: text("manifest_hash").notNull(),
  createdByHqUserId: text("created_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [unique("ocr_dataset_manifest_unique").on(table.allianceId, table.manifestHash)]);

export const ocrDatasetPartitions = pgTable("ocr_dataset_partitions", {
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  fingerprint: text("fingerprint").notNull(),
  split: text("split").$type<OcrSplit>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.allianceId, table.fingerprint] })]);

import type { CalendarEvent, CalendarSource } from "@/lib/calendar/types.shared";

export const trainBoardingWindows = pgTable("train_boarding_windows", {
  recordId: text("record_id").primaryKey().references(() => trainConductorRecords.id, { onDelete: "cascade" }),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  lockAt: timestamp("lock_at", { withTimezone: true }).notNull(),
  status: text("status").notNull().default("pending"),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  basis: text("basis"),
  observedAt: timestamp("observed_at", { withTimezone: true }),
  remainingSeconds: integer("remaining_seconds"),
  version: integer("version").notNull().default(1),
  requestId: text("request_id"),
  requestHash: text("request_hash"),
  actorId: text("actor_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("train_boarding_alliance_idx").on(t.allianceId, t.status)]);

export const trainBoardingPrompts = pgTable("train_boarding_prompts", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  recordId: text("record_id").notNull().references(() => trainConductorRecords.id, { onDelete: "cascade" }),
  guildId: text("guild_id").notNull(),
  discordUserId: text("discord_user_id").notNull(),
  state: jsonb("state").$type<{ clockToken: string; version: number; serverNow: string; observedAt?: number; countdown?: string | null }>().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const calendarPreferences = pgTable("calendar_preferences", {
  hqUserId: text("hq_user_id").primaryKey().references(() => hqUsers.id, { onDelete: "cascade" }),
  alerts: jsonb("alerts").$type<number[]>().notNull().default([]),
  locale: text("locale").notNull().default("en-US"),
  timezone: text("timezone").notNull().default("UTC"),
  version: integer("version").notNull().default(1),
});

export const calendarAccounts = pgTable("calendar_accounts", {
  id: text("id").primaryKey(),
  hqUserId: text("hq_user_id").notNull().unique().references(() => hqUsers.id, { onDelete: "cascade" }),
  subject: text("subject").notNull(),
  email: text("email").notNull(),
  refreshToken: text("refresh_token"),
  accessToken: text("access_token"),
  refreshLeaseToken: text("refresh_lease_token"),
  refreshLeaseUntil: timestamp("refresh_lease_until", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  status: text("status").notNull().default("connected"),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const calendarOauthStates = pgTable("calendar_oauth_states", {
  hash: text("hash").primaryKey(),
  hqUserId: text("hq_user_id").notNull().references(() => hqUsers.id, { onDelete: "cascade" }),
  secret: text("secret").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const calendarTargets = pgTable("calendar_targets", {
  id: text("id").primaryKey(),
  hqUserId: text("hq_user_id").notNull().references(() => hqUsers.id, { onDelete: "cascade" }),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  sources: jsonb("sources").$type<CalendarSource[]>().notNull(),
  enabled: boolean("enabled").notNull().default(true),
  version: integer("version").notNull().default(1),
  generation: integer("generation").notNull().default(1),
  scanCursor: integer("scan_cursor").notNull().default(0),
  creationUncertain: boolean("creation_uncertain").notNull().default(false),
  feedHash: text("feed_hash").unique(),
  feedSecret: text("feed_secret"),
  remoteCalendarId: text("remote_calendar_id"),
  accountId: text("account_id").references(() => calendarAccounts.id, { onDelete: "set null" }),
  status: text("status").notNull().default("pending"),
  cleanup: boolean("cleanup").notNull().default(false),
  leaseToken: text("lease_token"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  nextSyncAt: timestamp("next_sync_at", { withTimezone: true }).notNull().defaultNow(),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastFetchAt: timestamp("last_fetch_at", { withTimezone: true }),
  failureCount: integer("failure_count").notNull().default(0),
}, (t) => [unique("calendar_target_owner_alliance_provider").on(t.hqUserId, t.allianceId, t.provider), index("calendar_target_due_idx").on(t.provider, t.nextSyncAt)]);

export const calendarEntries = pgTable("calendar_entries", {
  targetId: text("target_id").notNull().references(() => calendarTargets.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  uid: text("uid").notNull(),
  payload: jsonb("payload").$type<CalendarEvent>().notNull(),
  fingerprint: text("fingerprint").notNull(),
  revision: integer("revision").notNull().default(1),
  cancelled: boolean("cancelled").notNull().default(false),
  remoteId: text("remote_id"),
  remoteGeneration: integer("remote_generation").notNull().default(0),
  appliedRevision: integer("applied_revision").notNull().default(0),
  uncertain: boolean("uncertain").notNull().default(false),
  remoteConfirmed: boolean("remote_confirmed").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.targetId, t.key] }), index("calendar_entry_work_idx").on(t.targetId, t.cancelled, t.updatedAt)]);

export const plunderPlans = pgTable("plunder_plans", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  ownerId: text("owner_id").notNull(),
  memberId: text("member_id"),
  membershipKey: text("membership_key"),
  kind: text("kind").$type<"plan" | "suggestion">().notNull(),
  schedule: jsonb("schedule").$type<PlanSchedule>().notNull(),
  sourceId: text("source_id"),
  scheduleVersion: integer("schedule_version").notNull().default(1),
  version: integer("version").notNull().default(1),
  active: boolean("active").notNull().default(true),
  removed: boolean("removed").notNull().default(false),
  reminder: boolean("reminder").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("plunder_plans_alliance_idx").on(table.allianceId, table.removed)]);

export const plunderPlanExceptions = pgTable("plunder_plan_exceptions", {
  planId: text("plan_id").notNull().references(() => plunderPlans.id, { onDelete: "cascade" }),
  date: text("date").notNull(),
  scheduleVersion: integer("schedule_version").notNull(),
}, (table) => [primaryKey({ columns: [table.planId, table.date, table.scheduleVersion] })]);

export const plunderPlanColors = pgTable("plunder_plan_colors", {
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  principalId: text("principal_id").notNull(),
  color: text("color").notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.allianceId, table.principalId] })]);

export const plunderPlanState = pgTable("plunder_plan_state", {
  allianceId: text("alliance_id").primaryKey().references(() => alliances.id, { onDelete: "cascade" }),
  version: integer("version").notNull().default(0),
  nextTickAt: timestamp("next_tick_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("plunder_plan_tick_due_idx").on(table.nextTickAt)]);

export const plunderPlanIntents = pgTable("plunder_plan_intents", {
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  actorId: text("actor_id").notNull(),
  requestId: text("request_id").notNull(),
  requestHash: text("request_hash").notNull(),
  result: jsonb("result").$type<{ id?: string; version: number }>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.allianceId, table.actorId, table.requestId] })]);

export const plunderPlanInteractions = pgTable("plunder_plan_interactions", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  guildId: text("guild_id").notNull(),
  discordUserId: text("discord_user_id").notNull(),
  state: jsonb("state").$type<Record<string, unknown>>().notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const plunderPlanDigestSettings = pgTable("plunder_plan_digest_settings", {
  guildId: text("guild_id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  channelId: text("channel_id").notNull(),
  timeSt: text("time_st").notNull(),
  locale: text("locale").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  version: integer("version").notNull().default(1),
});

export const plunderPlanDeliveries = pgTable("plunder_plan_deliveries", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"reminder" | "digest">().notNull(),
  recipientId: text("recipient_id").notNull(),
  occurrenceKey: text("occurrence_key").notNull(),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  status: text("status").$type<"pending" | "leased" | "posting" | "sent" | "cancelled" | "uncertain">().notNull().default("pending"),
  leaseToken: text("lease_token"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  messageId: text("message_id"),
}, (table) => [unique("plunder_plan_delivery_unique").on(table.allianceId, table.kind, table.recipientId, table.occurrenceKey), index("plunder_plan_delivery_due_idx").on(table.status, table.dueAt)]);

export const teamWorkItems = pgTable("team_work_items", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  sourceKey: text("source_key").notNull(),
  sourceVersion: text("source_version").notNull(),
  kind: text("kind").$type<"time_off" | "coverage" | "vs">().notNull(),
  memberId: text("member_id").notNull(),
  stint: text("stint").notNull(),
  teamId: text("team_id"),
  assigneeId: text("assignee_id").references(() => hqUsers.id, { onDelete: "set null" }),
  requiredPermission: text("required_permission").notNull(),
  detail: jsonb("detail").$type<TeamWorkDetail>().notNull(),
  href: text("href").notNull(),
  version: integer("version").notNull().default(1),
  open: boolean("open").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("team_work_source_unique").on(table.allianceId, table.sourceKey), index("team_work_assignee_idx").on(table.allianceId, table.assigneeId, table.open)]);

export const teamWorkDigests = pgTable("team_work_digests", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  recipientId: text("recipient_id").notNull().references(() => hqUsers.id, { onDelete: "cascade" }),
  day: text("day").notNull(),
  status: text("status").$type<"pending" | "leased" | "posting" | "uncertain" | "sent" | "cancelled">().notNull().default("pending"),
  leaseToken: text("lease_token"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).defaultNow().notNull(),
  attempts: integer("attempts").notNull().default(0),
  discordUserId: text("discord_user_id"),
  channelId: text("channel_id"),
  messageId: text("message_id"),
  lastError: text("last_error"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("team_work_digest_day_unique").on(table.allianceId, table.recipientId, table.day), index("team_work_delivery_due_idx").on(table.status, table.nextAttemptAt)]);

export const teamWorkState = pgTable("team_work_state", {
  allianceId: text("alliance_id").primaryKey().references(() => alliances.id, { onDelete: "cascade" }),
  reconciledAt: timestamp("reconciled_at", { withTimezone: true }),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).defaultNow().notNull(),
  lastError: text("last_error"),
});

const vector1536 = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return "vector(1536)";
  },
  toDriver(value) {
    return `[${value.join(",")}]`;
  },
  fromDriver(value) {
    const raw = String(value).replace(/^\[/, "").replace(/\]$/, "");
    if (!raw) return [];
    return raw.split(",").map(Number);
  },
});

export const supportTeamBoards = pgTable("support_team_boards", {
  allianceId: text("alliance_id").primaryKey().references(() => alliances.id, { onDelete: "cascade" }),
  version: integer("version").notNull().default(0),
  published: boolean("published").notNull().default(false),
  construction: jsonb("construction").$type<SupportBoard["construction"]>(),
});

export const supportTeamFields = pgTable("support_team_fields", {
  allianceId: text("alliance_id").notNull().references(() => supportTeamBoards.allianceId, { onDelete: "cascade" }),
  key: text("key").notNull(),
  value: jsonb("value").$type<SupportValue>(),
  version: integer("version").notNull(),
  actionId: text("action_id").notNull(),
}, (table) => [primaryKey({ columns: [table.allianceId, table.key] })]);

export const supportTeamEvents = pgTable("support_team_events", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => supportTeamBoards.allianceId, { onDelete: "cascade" }),
  principalId: text("principal_id").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  requestHash: text("request_hash").notNull(),
  boardVersion: integer("board_version").notNull(),
  event: jsonb("event").$type<SupportEvent>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("support_team_events_intent_unique").on(table.allianceId, table.principalId, table.idempotencyKey),
  unique("support_team_events_version_unique").on(table.allianceId, table.boardVersion),
]);

export const supportTeamReversals = pgTable("support_team_reversals", {
  allianceId: text("alliance_id").notNull().references(() => supportTeamBoards.allianceId, { onDelete: "cascade" }),
  actionId: text("action_id").notNull().references(() => supportTeamEvents.id),
  reversalId: text("reversal_id").notNull().references(() => supportTeamEvents.id),
}, (table) => [primaryKey({ columns: [table.allianceId, table.actionId, table.reversalId] })]);

export const supportTeamPreferences = pgTable("support_team_preferences", {
  hqUserId: text("hq_user_id").primaryKey().references(() => hqUsers.id, { onDelete: "cascade" }),
  version: integer("version").notNull().default(0),
  display: jsonb("display").$type<SupportDisplayPreferences>().notNull(),
});

export const alliances = pgTable("alliances", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  /** In-game tag, e.g. LFgo */
  tag: text("tag"),
  name: text("name").notNull(),
  ashedAllianceId: text("ashed_alliance_id").unique(),
  /**
   * LastRank public alliance id (32-char hex). Stable across in-game tag renames.
   * LastRank sync prefers this pin over server+tag matching.
   */
  lastrankAllianceId: text("lastrank_alliance_id").unique(),
  ownerAshedUserId: text("owner_ashed_user_id"),
  ownerEmail: text("owner_email"),
  collaboratorsJson: jsonb("collaborators_json").$type<string[]>(),
  rolesSyncedAt: timestamp("roles_synced_at", { withTimezone: true }),
  /** Active game season key for VR tracking (e.g. "42"). */
  currentSeasonKey: text("current_season_key"),
  /** Last War state server number from Ashed Alliance.server_number (e.g. 1203). */
  gameServerNumber: integer("game_server_number").notNull(),
  /** FK to shared game_servers row (canonical server + season graph). */
  gameServerId: text("game_server_id").notNull(),
  /** Server open time (ms epoch) from cpt-hedge — used for age fallback. */
  gameServerOpenTimestamp: bigint("game_server_open_timestamp", {
    mode: "number",
  }),
  /** Owner manual season; when set, cron does not overwrite effective season. */
  seasonKeyOverride: text("season_key_override"),
  /** Last auto-synced season from cpt-hedge or age fallback. */
  seasonKeySynced: text("season_key_synced"),
  /** override | cpt-hedge | age-fallback | default */
  seasonKeySource: text("season_key_source"),
  seasonSyncedAt: timestamp("season_synced_at", { withTimezone: true }),
  seasonIsPostSeason: integer("season_is_post_season").notNull().default(0),
  seasonWeek: integer("season_week"),
  /** Minimum VS points in the evaluation window to qualify as train conductor (0 = off). */
  trainConductorMinVsPoints: integer("train_conductor_min_vs_points"),
  /** Minimum donation points in the evaluation window to qualify as train conductor (0 = off). */
  trainConductorMinDonationPoints: integer("train_conductor_min_donation_points"),
  /** Leeway % below minimums still counts as qualified (0–100). */
  trainConductorMinimumLeewayPct: integer("train_conductor_minimum_leeway_pct")
    .notNull()
    .default(0),
  /** daily | weekly — how donation/VS minimums are evaluated before a train day. */
  trainConductorMinimumsWindow: text("train_conductor_minimums_window")
    .notNull()
    .default("weekly"),
  /**
   * Max prior-day VS for Price Is Freight economy-band eligibility (before fudge).
   * Null = VS filtering off for non-raffle draws.
   * Default matches PRICE_IS_RIGHT_DEFAULT_ECONOMY_THRESHOLD_POINTS (8.5M).
   */
  trainEconomyThresholdPoints: integer("train_economy_threshold_points").default(
    8500000,
  ),
  /** Fudge % above economy threshold still eligible (default 1). */
  trainEconomyThresholdFudgePct: integer("train_economy_threshold_fudge_pct")
    .notNull()
    .default(1),
  trainPriceIsRightWeightingEnabled: integer(
    "train_price_is_right_weighting_enabled",
  )
    .notNull()
    .default(0),
  trainPriceIsRightHardCutoffEnabled: integer(
    "train_price_is_right_hard_cutoff_enabled",
  )
    .notNull()
    .default(0),
  trainPriceIsRightMaxTicketMemberIds: jsonb(
    "train_price_is_right_max_ticket_member_ids",
  ).$type<string[]>(),
  /** Train week start DOW in server calendar (0=Sun … 6=Sat; default Tue). */
  trainWeekStartDow: integer("train_week_start_dow").notNull().default(2),
  /** Track 1 departure, minutes after midnight in server time. Default 00:00. */
  trainTrack1DepartMinute: integer("train_track_1_depart_minute")
    .notNull()
    .default(0),
  /** Track 2 departure, minutes after midnight in server time. Default 12:00. */
  trainTrack2DepartMinute: integer("train_track_2_depart_minute")
    .notNull()
    .default(720),
  /**
   * Extra days between VS score day and train day (0 = T−1).
   * Clamped 0–7 in the settings API.
   */
  trainConductorLeadTimeDays: integer("train_conductor_lead_time_days")
    .notNull()
    .default(0),
  /**
   * Alliance season phase for `season_phase_branch` rules (Buster day etc.):
   * `season` | `off_season`. Officer-managed; not derived from game season.
   */
  trainSeasonPhase: text("train_season_phase").notNull().default("season"),
  /**
   * When 1, track 1 prefers alternating Save week ↔ Competition week
   * templates. Officers still apply the week; 0 leaves week choice manual.
   */
  trainTrack1SaveCompetitionAlternation: integer(
    "train_track_1_save_competition_alternation",
  )
    .notNull()
    .default(0),
  trainTopScoreMinRank: integer("train_top_score_min_rank").notNull().default(3),
  trainTopScoreIncludesR4Plus: integer("train_top_score_includes_r4_plus")
    .notNull()
    .default(1),
  /**
   * When 1, auto-nominate conductors and require R4 confirmation before lock.
   * Defaults off; settings may enable when lead time > 0.
   */
  trainConductorConfirmationEnabled: integer(
    "train_conductor_confirmation_enabled",
  )
    .notNull()
    .default(0),
  /** When 1, locked trains may post to configured Discord train channels. */
  trainDiscordAnnouncementsEnabled: integer("train_discord_announcements_enabled")
    .notNull()
    .default(0),
  /** When 1, regular-event start reminders may post to Discord + HQ inbox. */
  regularEventsDiscordAnnouncementsEnabled: integer(
    "regular_events_discord_announcements_enabled",
  )
    .notNull()
    .default(0),
  /**
   * When 1, Zombie Siege default start is 23:30 ST (Canyon Storm season);
   * otherwise 23:00 ST.
   */
  regularEventsCanyonStormActive: integer(
    "regular_events_canyon_storm_active",
  )
    .notNull()
    .default(0),
  /** When 1 and a VS announcements channel is set, nightly VS preview posts to Discord. */
  vsAnnouncementsEnabled: integer("vs_announcements_enabled").notNull().default(0),
  /** When 1, email + Discord daily VS report when that day’s scores are settled. */
  vsReportDailyEnabled: integer("vs_report_daily_enabled").notNull().default(0),
  /** When 1, email + Discord weekly VS report when the week’s scores are settled. */
  vsReportWeeklyEnabled: integer("vs_report_weekly_enabled").notNull().default(0),
  /**
   * Who may run Discord `/set-train-channel`.
   * `officer` (default) = R4+ linked officers; `owner` = R5 / alliance owner only.
   */
  trainChannelSetterMinRank: text("train_channel_setter_min_rank")
    .notNull()
    .default("officer"),
  /** When 1, video OCR for this alliance uses in-house Tesseract instead of Ashed. */
  videoHqOcrOnly: integer("video_hq_ocr_only").notNull().default(0),
  /** When 1, self-report VR uses an isolated sandbox season key (practice mode). */
  vrSandboxEnabled: integer("vr_sandbox_enabled").notNull().default(0),
  /** Season key for sandbox VR rows; wiped when sandbox mode ends. */
  vrSandboxSeasonKey: text("vr_sandbox_season_key"),
  /** ashed (default) — Base44 sync; native — HQ roster without Ashed seats. */
  operatingMode: text("operating_mode").notNull().default("ashed"),
  /** Native alliances: HQ user id for owner checks (Discord guild bind). */
  ownerHqUserId: text("owner_hq_user_id").references(() => hqUsers.id, {
    onDelete: "set null",
  }),
  /** Native alliances: game roster external id for the owner member row. */
  ownerMemberExternalId: text("owner_member_external_id"),
  /** When 1, invite/join-code members may self-link after UID verification. */
  selfServiceOnboardingEnabled: integer("self_service_onboarding_enabled")
    .notNull()
    .default(1),
  /** officer (default) | owner — minimum role for invites and link review. */
  inviteOnboardingMinRole: text("invite_onboarding_min_role")
    .notNull()
    .default("officer"),
  /** Minimum active Engineers per WL team before that WL is considered "covered". Officers may adjust. */
  wlMinEngsPerTeam: integer("wl_min_engs_per_team").notNull().default(2),
  /** From City List OCR: Bank Stronghold captures left today (remaining). */
  bankCapturesRemainingToday: integer("bank_captures_remaining_today"),
  /** From City List OCR: daily capture limit (denominator). */
  bankCapturesLimitToday: integer("bank_captures_limit_today"),
  /** Server Time footer from the last imported City List screenshot. */
  bankCityListServerTime: timestamp("bank_city_list_server_time", {
    withTimezone: true,
  }),
  /** Bank Strongholds captured: N from last City List import. */
  bankCityListCapturedCount: integer("bank_city_list_captured_count"),
  /** Bank Strongholds captured: M (slot cap) from last City List import. */
  bankCityListCapturedCap: integer("bank_city_list_captured_cap"),
  /** When the alliance last imported a City List Bank Stronghold screenshot. */
  bankCityListImportedAt: timestamp("bank_city_list_imported_at", {
    withTimezone: true,
  }),
  /** idle | running | failed — web roster Ashed pull progress for background sync. */
  rosterAshedSyncStatus: text("roster_ashed_sync_status")
    .notNull()
    .default("idle"),
  rosterAshedSyncStartedAt: timestamp("roster_ashed_sync_started_at", {
    withTimezone: true,
  }),
  rosterAshedSyncFinishedAt: timestamp("roster_ashed_sync_finished_at", {
    withTimezone: true,
  }),
  /** Stable machine code when status is failed (never raw driver/Ashed bodies). */
  rosterAshedSyncLastErrorCode: text("roster_ashed_sync_last_error_code"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Game season caps shared by all servers in that season. */
export const gameSeasons = pgTable("game_seasons", {
  id: text("id").primaryKey(),
  seasonNumber: integer("season_number").notNull().unique(),
  maxProfessionLevel: integer("max_profession_level"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Last War state server — one row per server number; season transitions update season_id. */
export const gameServers = pgTable(
  "game_servers",
  {
    id: text("id").primaryKey(),
    serverNumber: integer("server_number").notNull().unique(),
    seasonId: text("season_id")
      .notNull()
      .references(() => gameSeasons.id, { onDelete: "restrict" }),
    openTimestampMs: bigint("open_timestamp_ms", { mode: "number" }),
    /** Cached shiny spawn weekdays (0=Sun … 6=Sat) from server open time. */
    shinySpawnWeekdayA: integer("shiny_spawn_weekday_a"),
    shinySpawnWeekdayB: integer("shiny_spawn_weekday_b"),
    seasonKeyOverride: text("season_key_override"),
    seasonKeySynced: text("season_key_synced"),
    seasonKeySource: text("season_key_source"),
    seasonIsPostSeason: integer("season_is_post_season").notNull().default(0),
    seasonWeek: integer("season_week"),
    syncedAt: timestamp("synced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("game_servers_season_id_idx").on(table.seasonId)],
);

/** Idempotent record of VS daily Discord announcements per alliance + target date. */
export const vsAnnouncementPosts = pgTable(
  "vs_announcement_posts",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    /** Server calendar date (YYYY-MM-DD) being announced. */
    targetDate: text("target_date").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("vs_announcement_posts_alliance_target_date_unique").on(
      table.allianceId,
      table.targetDate,
    ),
    index("vs_announcement_posts_alliance_idx").on(table.allianceId),
  ],
);

export type VsAnnouncementPost = typeof vsAnnouncementPosts.$inferSelect;

/**
 * Idempotent VS performance report deliveries (email + Discord) per alliance
 * and settled scope (daily date or week-start).
 */
export const vsReportDeliveries = pgTable(
  "vs_report_deliveries",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    /** `daily` or `weekly`. */
    scopeKind: text("scope_kind").notNull(),
    /** Daily: score date. Weekly: Monday week-start. */
    scopeKey: text("scope_key").notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("vs_report_deliveries_alliance_scope_unique").on(
      table.allianceId,
      table.scopeKind,
      table.scopeKey,
    ),
    index("vs_report_deliveries_alliance_idx").on(table.allianceId),
  ],
);

export type VsReportDelivery = typeof vsReportDeliveries.$inferSelect;

/**
 * Idempotent Discord VR daily-report claims per guild + report date.
 * `guild_id` is an opaque Discord snowflake (no FK) so the legacy
 * env-only guild path can claim without a `discord_guild_alliances` row.
 * Rows start `in_flight` and become `posted` only after a definite or
 * ambiguous delivery; expired `in_flight` leases can be reclaimed.
 */
export const vrDailyReportPosts = pgTable(
  "vr_daily_report_posts",
  {
    id: text("id").primaryKey(),
    guildId: text("guild_id").notNull(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    /** Game-server calendar date (YYYY-MM-DD) for the report tick. */
    reportDate: text("report_date").notNull(),
    /** `in_flight` while delivery is underway; `posted` after success or ambiguous send. */
    status: text("status").notNull().default("in_flight"),
    claimedAt: timestamp("claimed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("vr_daily_report_posts_guild_report_date_unique").on(
      table.guildId,
      table.reportDate,
    ),
    index("vr_daily_report_posts_alliance_idx").on(table.allianceId),
    index("vr_daily_report_posts_status_claimed_idx").on(
      table.status,
      table.claimedAt,
    ),
  ],
);

export type VrDailyReportPost = typeof vrDailyReportPosts.$inferSelect;

export const vsInventoryItemDefs = pgTable(
  "vs_inventory_item_defs",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    displayName: text("display_name").notNull(),
    pointsByDay: jsonb("points_by_day")
      .$type<Record<string, number>>()
      .notNull(),
    status: text("status").notNull().default("active"),
    iconTemplateUrl: text("icon_template_url"),
    iconPhash: text("icon_phash"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("vs_inventory_item_defs_status_sort_idx").on(
      table.status,
      table.sortOrder,
    ),
  ],
);

export const commanderVsInventories = pgTable("commander_vs_inventories", {
  commanderId: text("commander_id")
    .primaryKey()
    .references(() => commanders.id, { onDelete: "cascade" }),
  quantities: jsonb("quantities").$type<Record<string, number>>().notNull(),
  reportedByHqUserId: text("reported_by_hq_user_id").references(
    () => hqUsers.id,
    { onDelete: "set null" },
  ),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const commanderVsInventoryEvents = pgTable(
  "commander_vs_inventory_events",
  {
    id: text("id").primaryKey(),
    commanderId: text("commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    itemSlug: text("item_slug").notNull(),
    delta: integer("delta").notNull(),
    qtyAfter: integer("qty_after").notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("commander_vs_inventory_events_commander_created_idx").on(
      table.commanderId,
      table.createdAt,
    ),
  ],
);

export type VsInventoryItemDef = typeof vsInventoryItemDefs.$inferSelect;

export const hqUsers = pgTable("hq_users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  displayName: text("display_name"),
  ashedUserId: text("ashed_user_id"),
  /** null = Server Time (UTC−02:00); otherwise an IANA zone id */
  timezone: text("timezone"),
  /** Trains calendar week start: 0 = Sunday, 1 = Monday */
  trainsDisplayWeekStartDow: integer("trains_display_week_start_dow")
    .notNull()
    .default(0),
  /** Trains conductor wheel animation speed preset */
  trainsWheelSpinSpeed: text("trains_wheel_spin_speed")
    .notNull()
    .default("slow"),
  /** Trains dashboard Simple Mode (guided conductor flow) preference */
  trainsSimpleModeEnabled: boolean("trains_simple_mode_enabled")
    .notNull()
    .default(true),
  /** Officer override of the conductor + VIP invite. Null uses the locale default. */
  trainsConductorInviteTemplate: text("trains_conductor_invite_template"),
  /** Offer to dual-write unmatched scoreboard OCR names as new roster members */
  offerScoreboardNewMembers: boolean("offer_scoreboard_new_members")
    .notNull()
    .default(true),
  /** Offer to dual-write OCR names onto manually matched roster members */
  offerScoreboardMemberNames: boolean("offer_scoreboard_member_names")
    .notNull()
    .default(true),
  /** Per-user customized hotkey bindings (JSON payload with overrides). */
  hotkeyBindings: jsonb("hotkey_bindings"),
  isPlatformMaintainer: integer("is_platform_maintainer").notNull().default(0),
  /** Set when an admin invite is accepted or access is provisioned; required in production. */
  accessGrantedAt: timestamp("access_granted_at", { withTimezone: true }),
  /** Magic link or OAuth email verification timestamp. */
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  /** bcrypt hash for password sign-in; null until the user sets a password. */
  passwordHash: text("password_hash"),
  /** Cached resolved profile image URL (OAuth or Last War). */
  avatarUrl: text("avatar_url"),
  /** google | discord | lastwar */
  avatarSource: text("avatar_source"),
  avatarRefreshedAt: timestamp("avatar_refreshed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** OAuth identity rows for HQ web SSO (Google, Discord). */
export const hqUserAuthProviders = pgTable(
  "hq_user_auth_providers",
  {
    id: text("id").primaryKey(),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerUserId: text("provider_user_id").notNull(),
    avatarUrl: text("avatar_url"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("hq_user_auth_providers_hq_user_provider_unique").on(
      table.hqUserId,
      table.provider,
    ),
  ],
);

export const roles = pgTable(
  "roles",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id"),
    name: text("name").notNull(),
    description: text("description"),
    isSystem: integer("is_system").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [unique("roles_alliance_name_unique").on(table.allianceId, table.name)],
);

export const permissions = pgTable("permissions", {
  id: text("id").primaryKey(),
  description: text("description"),
});

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: text("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.permissionId] })],
);

export const allianceMemberships = pgTable(
  "alliance_memberships",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    source: text("source").notNull().default("ashed"),
    status: text("status").notNull().default("active"),
    setupGuideDismissed: integer("setup_guide_dismissed").notNull().default(0),
    setupGuideShowOnDashboard: integer("setup_guide_show_on_dashboard")
      .notNull()
      .default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("alliance_memberships_alliance_user_unique").on(
      table.allianceId,
      table.hqUserId,
    ),
  ],
);

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userLabel: text("user_label"),
  allianceId: text("alliance_id"),
  /** In-game alliance tag, e.g. LFgo — resolves allianceId from global Alliance list */
  allianceTag: text("alliance_tag"),
  hqUserId: text("hq_user_id").references(() => hqUsers.id, {
    onDelete: "set null",
  }),
  /** HQ tenant row — distinct from Ashed alliance id on allianceId */
  currentAllianceId: text("current_alliance_id").references(() => alliances.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const credentialPairingCodes = pgTable("credential_pairing_codes", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  purpose: text("purpose").notNull(),
  sourceSessionId: text("source_session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  sourceHqUserId: text("source_hq_user_id").references(() => hqUsers.id, {
    onDelete: "set null",
  }),
  allianceId: text("alliance_id").references(() => alliances.id, {
    onDelete: "set null",
  }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  consumedBySessionId: text("consumed_by_session_id").references(
    () => sessions.id,
    { onDelete: "set null" },
  ),
  metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const linkedDevices = pgTable("linked_devices", {
  id: text("id").primaryKey(),
  hqUserId: text("hq_user_id")
    .notNull()
    .references(() => hqUsers.id, { onDelete: "cascade" }),
  sessionId: text("session_id")
    .notNull()
    .unique()
    .references(() => sessions.id, { onDelete: "cascade" }),
  pairingCodeId: text("pairing_code_id").references(
    () => credentialPairingCodes.id,
    { onDelete: "set null" },
  ),
  deviceName: text("device_name").notNull(),
  userAgent: text("user_agent"),
  osLabel: text("os_label"),
  linkedAt: timestamp("linked_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  lastAccessAt: timestamp("last_access_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const ashedCredentialShareStatuses = [
  "pending",
  "active",
  "rejected",
  "revoked",
  "expired",
] as const;

export type AshedCredentialShareStatus =
  (typeof ashedCredentialShareStatuses)[number];

export const ashedCredentialShareEndReasons = [
  "expired",
  "revoked",
  "rejected",
  "owner_token_expired",
  "membership_ended",
] as const;

export type AshedCredentialShareEndReason =
  (typeof ashedCredentialShareEndReasons)[number];

export const ashedCredentialShares = pgTable(
  "ashed_credential_shares",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    ownerHqUserId: text("owner_hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    delegateHqUserId: text("delegate_hq_user_id").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    invitedHqUserId: text("invited_hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    status: text("status").$type<AshedCredentialShareStatus>().notNull(),
    capabilities: jsonb("capabilities")
      .$type<string[]>()
      .notNull()
      .default([]),
    encryptedToken: text("encrypted_token"),
    appId: text("app_id"),
    originUrl: text("origin_url"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    ashedUserId: text("ashed_user_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    endReason: text("end_reason").$type<AshedCredentialShareEndReason | null>(),
    inviteTokenHash: text("invite_token_hash"),
    lastAccessedAt: timestamp("last_accessed_at", { withTimezone: true }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
);

export const ashedCredentials = pgTable("ashed_credentials", {
  id: text("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  /** Ashed User/me id — used to rebind duplicate HQ sessions to one canonical identity. */
  ashedUserId: text("ashed_user_id"),
  appId: text("app_id").notNull(),
  originUrl: text("origin_url").notNull(),
  encryptedToken: text("encrypted_token").notNull(),
  tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
  expiryReminderDays: integer("expiry_reminder_days").notNull().default(14),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const videoUploadGroups = pgTable("video_upload_groups", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull(),
  allianceId: text("alliance_id"),
  storageKey: text("storage_key"),
  fileName: text("file_name"),
  fileSizeBytes: bigint("file_size_bytes", { mode: "number" }),
  scoreTarget: text("score_target"),
  boardKey: text("board_key"),
  hqEventId: text("hq_event_id"),
  /** Typed event binding ({ eventId, boardId }) for event-evidence uploads. */
  eventContext: jsonb("event_context"),
  /** FK to video_jobs.id — not enforced by Drizzle to avoid circular dep */
  primaryJobId: text("primary_job_id"),
  selectedJobId: text("selected_job_id"),
  accuracyJobId: text("accuracy_job_id"),
  comparisonJson: jsonb("comparison_json"),
  /** Experiment platform: which campaign this group is assigned to */
  experimentCampaignId: text("experiment_campaign_id"),
  /** Experiment platform: which arm within the campaign */
  experimentArmId: text("experiment_arm_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

export const videoJobs = pgTable("video_jobs", {
  id: text("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  hqUserId: text("hq_user_id").references(() => hqUsers.id, {
    onDelete: "set null",
  }),
  status: text("status").notNull(),
  fileName: text("file_name"),
  fileSizeBytes: integer("file_size_bytes"),
  /** @deprecated use scoreTarget */
  category: text("category"),
  scoreTarget: text("score_target"),
  storageKey: text("storage_key"),
  allianceId: text("alliance_id"),
  /** Deposit Slip History uploads: bank the officer selected at upload/review. */
  bankId: text("bank_id").references(() => banks.id, { onDelete: "set null" }),
  parseSessionId: text("parse_session_id"),
  /** Multi-board seasonal: kills | resources | points */
  boardKey: text("board_key"),
  /** Desert Storm / Canyon Storm side: A | B */
  team: text("team"),
  /** Calendar date scores were recorded for (YYYY-MM-DD). */
  recordedDate: text("recorded_date"),
  /** Median-frame Daily Rank day probe for a week batch upload. */
  vsDayProbe: jsonb("vs_day_probe").$type<
    import("@/lib/video/vs-week-batch.shared").StoredVsDayProbe | null
  >(),
  /** Alliance Star commendation (when enabled) */
  commendationId: text("commendation_id"),
  /** HQ native event occurrence */
  hqEventId: text("hq_event_id"),
  ingestMethod: text("ingest_method").notNull().default("video"),
  /**
   * Typed event binding for event-evidence uploads
   * ({ eventId, boardId }) — validated for tenant ownership at enqueue and
   * carried to every pass so reprocessing cannot drift.
   */
  eventContext: jsonb("event_context"),
  frameCount: integer("frame_count"),
  uploadedFrameCount: integer("uploaded_frame_count"),
  errorMessage: text("error_message"),
  timingsJson: jsonb("timings_json").$type<Record<string, unknown>>(),
  totalFileSizeBytes: bigint("total_file_size_bytes", { mode: "number" }),
  rating: text("rating"),
  ratingAt: timestamp("rating_at", { withTimezone: true }),
  ratingReason: text("rating_reason"),
  /** HQ user who submitted the post-review OCR thumbs rating. */
  ratedByHqUserId: text("rated_by_hq_user_id").references(() => hqUsers.id, {
    onDelete: "set null",
  }),
  ocrFeedbackReceiptId: text("ocr_feedback_receipt_id"),
  /** First time an officer opened the review UI for this job (idempotent). */
  reviewOpenedAt: timestamp("review_opened_at", { withTimezone: true }),
  /** Officer review latency: submit/discard time − reviewOpenedAt (ms). */
  reviewDurationMs: integer("review_duration_ms"),
  /** Row correction counts stamped with quality at submit/discard. */
  reviewRowsSaved: integer("review_rows_saved"),
  reviewRowsEdited: integer("review_rows_edited"),
  reviewRowsDeleted: integer("review_rows_deleted"),
  reviewRowsAdded: integer("review_rows_added"),
  qualityScore: real("quality_score"),
  qualityBucket: text("quality_bucket"),
  qualityComputedAt: timestamp("quality_computed_at", { withTimezone: true }),
  /** Phase 6: upload group linkage */
  groupId: text("group_id"),
  passKey: text("pass_key"),
  passIndex: integer("pass_index"),
  passRole: text("pass_role"),
  extractionConfigJson: jsonb("extraction_config_json"),
  r2UploadId: text("r2_upload_id"),
  expectedFileSizeBytes: integer("expected_file_size_bytes"),
  archiveStorageKey: text("archive_storage_key"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  originalFileSizeBytes: bigint("original_file_size_bytes", { mode: "number" }),
  knowledgeImportId: text("knowledge_import_id").references(
    (): AnyPgColumn => knowledgeHistoryImports.id,
    { onDelete: "set null" },
  ),
  /** HQ user who enqueued the upload (officer/owner/maintainer). */
  enqueuedByHqUserId: text("enqueued_by_hq_user_id").references(
    () => hqUsers.id,
    { onDelete: "set null" },
  ),
  /** HQ user (video processor) who approved the job to run OCR. */
  approvedByHqUserId: text("approved_by_hq_user_id").references(
    () => hqUsers.id,
    { onDelete: "set null" },
  ),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  /** Session whose Ashed credential runs OCR — set on approve; falls back to sessionId for legacy jobs. */
  processingSessionId: text("processing_session_id").references(
    () => sessions.id,
    { onDelete: "set null" },
  ),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
}, (table) => [
  uniqueIndex("video_jobs_knowledge_import_unique").on(table.knowledgeImportId).where(sql`${table.knowledgeImportId} is not null`),
  index("video_jobs_knowledge_import_idx").on(table.knowledgeImportId),
]);

/**
 * Designated video processors per alliance (Ashed ToS: at most two members may
 * run OCR). Owner/maintainer can always process and do not occupy a slot — only
 * additional officers granted here count toward the cap.
 */
export const allianceVideoProcessors = pgTable(
  "alliance_video_processors",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    grantedByHqUserId: text("granted_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    grantedAt: timestamp("granted_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    viaCredentialShareId: text("via_credential_share_id").references(
      () => ashedCredentialShares.id,
      { onDelete: "set null" },
    ),
  },
  (table) => ({
    allianceUserUnique: uniqueIndex("alliance_video_processors_alliance_user_idx").on(
      table.allianceId,
      table.hqUserId,
    ),
  }),
);

export const videoVsEvidence = pgTable(
  "video_vs_evidence",
  {
    scopeKey: text("scope_key").primaryKey(),
    jobId: text("job_id")
      .notNull()
      .references(() => videoJobs.id, { onDelete: "cascade" }),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    recordedDate: text("recorded_date").notNull(),
    period: text("period").$type<"daily" | "weekly">().notNull().default("daily"),
    version: integer("version").notNull().default(1),
    imageVersion: integer("image_version").notNull().default(0),
    requestedKind: text("requested_kind")
      .$type<import("@/lib/vs-performance/video-evidence.shared").VsVideoRequestedKind>()
      .notNull()
      .default("auto"),
    status: text("status")
      .$type<import("@/lib/vs-performance/video-evidence.shared").VsVideoEvidenceStatus>()
      .notNull()
      .default("none"),
    fileName: text("file_name"),
    contentType: text("content_type"),
    fileSize: integer("file_size"),
    uploadKey: text("upload_key"),
    storageKey: text("storage_key"),
    imageSha256: text("image_sha256"),
    candidate: jsonb("candidate").$type<import("@/lib/vs-performance/vs-capture.shared").VsCaptureCandidate | null>(),
    draft: jsonb("draft").$type<import("@/lib/vs-performance/video-evidence.shared").VsVideoDraft | null>(),
    errorCode: text("error_code"),
    appliedImageVersion: integer("applied_image_version"),
    leaseToken: text("lease_token"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    uploadedByHqUserId: text("uploaded_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
    updatedByHqUserId: text("updated_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("video_vs_evidence_alliance_idx").on(table.allianceId),
    index("video_vs_evidence_pending_idx").on(table.status, table.leaseExpiresAt),
    unique("video_vs_evidence_scope_alliance_unique").on(table.scopeKey, table.allianceId),
    check("video_vs_evidence_period_check", sql`${table.period} in ('daily', 'weekly')`),
    check("video_vs_evidence_status_check", sql`${table.status} in ('none','uploading','queued','running','needs_type','ready','failed')`),
    check("video_vs_evidence_kind_check", sql`${table.requestedKind} in ('auto','daily_totals','weekly_overview')`),
    check("video_vs_evidence_versions_check", sql`${table.version} > 0 and ${table.imageVersion} >= 0`),
  ],
);

export const videoVsEvidenceReceipts = pgTable(
  "video_vs_evidence_receipts",
  {
    scopeKey: text("scope_key").notNull(),
    allianceId: text("alliance_id").notNull(),
    requestId: text("request_id").notNull(),
    digest: text("digest").notNull(),
    result: jsonb("result").$type<import("@/lib/vs-performance/video-evidence-submit.server").VsVideoMatchSaveResult>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.scopeKey, table.requestId] }),
    foreignKey({
      columns: [table.scopeKey, table.allianceId],
      foreignColumns: [videoVsEvidence.scopeKey, videoVsEvidence.allianceId],
    }).onDelete("cascade"),
  ],
);

export const videoFrames = pgTable("video_frames", {
  id: text("id").primaryKey(),
  jobId: text("job_id")
    .notNull()
    .references(() => videoJobs.id, { onDelete: "cascade" }),
  frameIndex: integer("frame_index").notNull(),
  storageKey: text("storage_key").notNull(),
  ssimScore: doublePrecision("ssim_score"),
  uploadMs: integer("upload_ms"),
  extractMs: integer("extract_ms"),
  ocrEntryCount: integer("ocr_entry_count"),
  ocrError: text("ocr_error"),
  ocrRawJson: jsonb("ocr_raw_json"),
  /** Seconds into the source upload video when this frame was captured. */
  videoTimestampSeconds: doublePrecision("video_timestamp_seconds"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const videoJobSurveys = pgTable(
  "video_job_surveys",
  {
    id: text("id").primaryKey(),
    jobId: text("job_id")
      .notNull()
      .references(() => videoJobs.id, { onDelete: "cascade" }),
    rowCountEstimate: integer("row_count_estimate"),
    scrollStyle: text("scroll_style"),
    aboveAverageScroll: boolean("above_average_scroll"),
    schoolingTuitionAnswer: text("schooling_tuition_answer"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [unique("video_job_surveys_job_id_unique").on(table.jobId)],
);

/**
 * Append-only coach/adapt decision events for the video hygiene learning loop.
 * Written by later slices; instrumentation lands the table for the admin dashboard.
 */
export const videoHygieneEvents = pgTable(
  "video_hygiene_events",
  {
    id: text("id").primaryKey(),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    scoreTarget: text("score_target").notNull(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    jobId: text("job_id").references(() => videoJobs.id, {
      onDelete: "set null",
    }),
    allianceId: text("alliance_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    userTargetCreatedIdx: index(
      "video_hygiene_events_user_target_created_idx",
    ).on(table.hqUserId, table.scoreTarget, table.createdAt),
    kindCreatedIdx: index("video_hygiene_events_kind_created_idx").on(
      table.kind,
      table.createdAt,
    ),
  }),
);

export const parseSessions = pgTable("parse_sessions", {
  id: text("id").primaryKey(),
  jobId: text("job_id")
    .notNull()
    .references(() => videoJobs.id, { onDelete: "cascade" }),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.id, { onDelete: "cascade" }),
  scoreTarget: text("score_target").notNull(),
  allianceId: text("alliance_id"),
  rowCount: integer("row_count").notNull().default(0),
  matchedCount: integer("matched_count").notNull().default(0),
  status: text("status").notNull().default("open"),
  rawExtractJson: jsonb("raw_extract_json"),
  /** Cross-frame dedupe report (auto-merged + flagged clusters). */
  dedupeReportJson: jsonb("dedupe_report_json"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const dataUploadBatchStatuses = ["active", "moved", "deleted"] as const;
export type DataUploadBatchStatus = (typeof dataUploadBatchStatuses)[number];

/** Ledger of score batches submitted from HQ video upload (and future ingest paths). */
export const dataUploadBatches = pgTable(
  "data_upload_batches",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    scoreTarget: text("score_target").notNull(),
    submitEntity: text("submit_entity").notNull(),
    recordedDate: text("recorded_date").notNull(),
    contextJson: jsonb("context_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    rowCount: integer("row_count").notNull().default(0),
    sourceJobId: text("source_job_id").references(() => videoJobs.id, {
      onDelete: "set null",
    }),
    parseSessionId: text("parse_session_id").references(() => parseSessions.id, {
      onDelete: "set null",
    }),
    createdByHqUserId: text("created_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    submittedAt: timestamp("submitted_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    status: text("status").notNull().default("active"),
    movedToDate: text("moved_to_date"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("idx_data_upload_batches_alliance_status").on(
      table.allianceId,
      table.status,
    ),
    index("idx_data_upload_batches_alliance_entity_date").on(
      table.allianceId,
      table.submitEntity,
      table.recordedDate,
    ),
  ],
);

export const parsedRows = pgTable("parsed_rows", {
  id: text("id").primaryKey(),
  parseSessionId: text("parse_session_id")
    .notNull()
    .references(() => parseSessions.id, { onDelete: "cascade" }),
  ocrName: text("ocr_name").notNull(),
  score: text("score"),
  rank: integer("rank"),
  frontlineStage: integer("frontline_stage"),
  rosterRankRaw: text("roster_rank_raw"),
  allianceRank: integer("alliance_rank"),
  allianceRankTitle: text("alliance_rank_title"),
  powerLevel: text("power_level"),
  memberLevel: integer("member_level"),
  profession: text("profession"),
  memberId: text("member_id"),
  memberName: text("member_name"),
  matchConfidence: doublePrecision("match_confidence"),
  matchMethod: text("match_method"),
  /** 1 when OCR produced multiple scores for the same sanitized name */
  scoreConflict: integer("score_conflict").notNull().default(0),
  frameIndex: integer("frame_index"),
  /** Flagged dedupe cluster id (null when not part of a flagged cluster). */
  dedupeClusterId: text("dedupe_cluster_id"),
  deleted: integer("deleted").notNull().default(0),
  edited: integer("edited").notNull().default(0),
  /** 1 when row was manually added by the user on the review page */
  manuallyAdded: integer("manually_added").notNull().default(0),
  /**
   * Warzone event-evidence review contract (`WarzoneReviewRow`): evidence
   * kind, detected poll option, crop region, source frame metadata.
   */
  eventEvidence: jsonb("event_evidence"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const scrollProfiles = pgTable("scroll_profiles", {
  sessionId: text("session_id")
    .primaryKey()
    .references(() => sessions.id, { onDelete: "cascade" }),
  sampleIntervalMs: integer("sample_interval_ms").notNull().default(500),
  rowsPerFrame: integer("rows_per_frame"),
  jobCount: integer("job_count").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const activityEvents = pgTable(
  "activity_events",
  {
    id: text("id").primaryKey(),
    schemaVersion: integer("schema_version").notNull().default(1),
    eventKey: text("event_key").notNull(),
    feature: text("feature").notNull(),
    kind: text("kind").notNull(),
    occurredAt: timestamp("occurred_at", {
      withTimezone: true,
      mode: "string",
    }).notNull(),
    recordedAt: timestamp("recorded_at", {
      withTimezone: true,
      mode: "string",
    })
      .notNull()
      .defaultNow(),
    allianceId: text("alliance_id"),
    actorKind: text("actor_kind").notNull(),
    originalHqUserId: text("original_hq_user_id"),
    originalDiscordUserId: text("original_discord_user_id"),
    personalOwnerHqUserId: text("personal_owner_hq_user_id"),
    actorCommanderId: text("actor_commander_id"),
    actorDisplayName: text("actor_display_name"),
    actorHqRole: text("actor_hq_role"),
    actorGameRank: text("actor_game_rank"),
    serverNumber: text("server_number"),
    allianceTag: text("alliance_tag"),
    allianceName: text("alliance_name"),
    channel: text("channel"),
    method: text("method"),
    severity: text("severity").notNull(),
    visibilityClass: text("visibility_class").notNull(),
    resourceKind: text("resource_kind"),
    resourceId: text("resource_id"),
    payload: jsonb("payload").$type<ActivityPayload>().notNull(),
    sourceNamespace: text("source_namespace").notNull(),
    sourceKey: text("source_key").notNull(),
    contentHash: text("content_hash").notNull(),
    historical: boolean("historical").notNull().default(false),
    historicalCurrentLabels: boolean("historical_current_labels")
      .notNull()
      .default(false),
  },
  (table) => [
    index("activity_global_order_idx").on(
      table.occurredAt.desc(),
      table.id.desc(),
    ),
    index("activity_alliance_order_idx").on(
      table.allianceId,
      table.occurredAt.desc(),
      table.id.desc(),
    ),
    index("activity_personal_order_idx").on(
      table.personalOwnerHqUserId,
      table.occurredAt.desc(),
      table.id.desc(),
    ),
    index("activity_discord_owner_idx").on(
      table.originalDiscordUserId,
      table.personalOwnerHqUserId,
    ),
    unique("activity_source_unique").on(
      table.sourceNamespace,
      table.sourceKey,
    ),
    check(
      "activity_events_schema_version_check",
      sql`${table.schemaVersion} = 1`,
    ),
    check("activity_events_kind_check", sql`${table.kind} in ('change', 'usage')`),
    check(
      "activity_events_visibility_check",
      sql`${table.visibilityClass} in ('alliance', 'private', 'platform')`,
    ),
    check(
      "activity_events_actor_kind_check",
      sql`${table.actorKind} in ('hq', 'discord', 'automation', 'unknown')`,
    ),
    check(
      "activity_events_channel_check",
      sql`${table.channel} is null or ${table.channel} in ('web', 'discord', 'integration', 'automation')`,
    ),
    check(
      "activity_events_method_check",
      sql`${table.method} is null or ${table.method} in ('manual', 'screenshot', 'video', 'import', 'sync', 'wheel')`,
    ),
    check(
      "activity_events_severity_check",
      sql`${table.severity} in ('routine', 'update', 'override')`,
    ),
    check(
      "activity_events_role_check",
      sql`${table.actorHqRole} is null or ${table.actorHqRole} in ('owner', 'maintainer', 'officer', 'data_entry', 'member', 'viewer')`,
    ),
    check(
      "activity_events_rank_check",
      sql`${table.actorGameRank} is null or ${table.actorGameRank} in ('R1', 'R2', 'R3', 'R4', 'R5')`,
    ),
    check(
      "activity_events_alliance_required_check",
      sql`${table.visibilityClass} <> 'alliance' or ${table.allianceId} is not null`,
    ),
    check(
      "activity_events_private_resource_check",
      sql`${table.visibilityClass} <> 'private' or ${table.resourceId} is null`,
    ),
  ],
);

export type ActivityEventRecord = typeof activityEvents.$inferSelect;

export const activityOwnershipAliases = pgTable(
  "activity_ownership_aliases",
  {
    originalHqUserId: text("original_hq_user_id").primaryKey(),
    personalOwnerHqUserId: text("personal_owner_hq_user_id").notNull(),
  },
  (table) => [
    index("activity_ownership_alias_owner_idx").on(
      table.personalOwnerHqUserId,
    ),
    check(
      "activity_ownership_alias_not_self",
      sql`${table.originalHqUserId} <> ${table.personalOwnerHqUserId}`,
    ),
  ],
);

export const activityUsageDedupe = pgTable("activity_usage_dedupe", {
  key: text("key").primaryKey(),
  lastEmittedAt: timestamp("last_emitted_at", {
    withTimezone: true,
    mode: "string",
  }).notNull(),
  eventId: text("event_id").notNull(),
});

export type ActivityUsageDedupeRecord = typeof activityUsageDedupe.$inferSelect;

export const auditLog = pgTable("audit_log", {
  id: text("id").primaryKey(),
  sessionId: text("session_id"),
  allianceId: text("alliance_id"),
  hqUserId: text("hq_user_id"),
  action: text("action").notNull(),
  resourceType: text("resource_type"),
  resourceName: text("resource_name"),
  resourceId: text("resource_id"),
  metadata: jsonb("metadata"),
  /** routine | update | override — officer-gated writes; default update for legacy rows */
  severity: text("severity").notNull().default("update"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const hqEventSeries = pgTable(
  "hq_event_series",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id").notNull(),
    scoreTarget: text("score_target").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    scoreType: text("score_type"),
    ashedSeriesId: text("ashed_series_id"),
    /** `EventTarget` — validated event family for evidence-backed boards. */
    eventFamily: text("event_family"),
    /** Typed per-series scoring policy override (never reinterprets history). */
    scoringPolicy: jsonb("scoring_policy"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("hq_event_series_alliance_id_unique").on(
      table.allianceId,
      table.id,
    ),
  ],
);

export const hqEvents = pgTable(
  "hq_events",
  {
    id: text("id").primaryKey(),
    seriesId: text("series_id").references(() => hqEventSeries.id, {
      onDelete: "set null",
    }),
    allianceId: text("alliance_id").notNull(),
    scoreTarget: text("score_target").notNull(),
    name: text("name").notNull(),
    startDate: text("start_date"),
    endDate: text("end_date"),
    status: text("status").notNull().default("active"),
    ashedEventId: text("ashed_event_id"),
    /** `EventTarget` — copied from the series at create/link time. */
    eventFamily: text("event_family"),
    /** `EVENT_POLICY_VERSION` snapshot — never reinterpreted by later series. */
    policyVersion: integer("policy_version"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("hq_events_alliance_id_unique").on(
      table.allianceId,
      table.id,
    ),
  ],
);

export const hqCommendations = pgTable("hq_commendations", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  label: text("label").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  active: integer("active").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const hqEventBoards = pgTable(
  "hq_event_boards",
  {
    id: text("id").primaryKey(),
    /** Canonical tenant — composite FKs keep boards bound to their event. */
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqEventId: text("hq_event_id")
      .notNull()
      .references(() => hqEvents.id, { onDelete: "cascade" }),
    boardKey: text("board_key").notNull(),
    name: text("name"),
    scoreType: text("score_type"),
    commendationId: text("commendation_id").references(
      () => hqCommendations.id,
      { onDelete: "set null" },
    ),
    ashedEventId: text("ashed_event_id"),
    /** Bumped on every committed evidence batch affecting this board. */
    evidenceVersion: integer("evidence_version").notNull().default(0),
    /** `evidenceVersion` an officer last marked ready; null = never ready. */
    readyVersion: integer("ready_version"),
    /** Selected evidence source batch ids included in the ready projection. */
    readySources: jsonb("ready_sources").$type<string[]>(),
    readyBy: text("ready_by").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    /** Officer explicitly confirmed the scored board is genuinely empty. */
    emptyConfirmed: integer("empty_confirmed").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("hq_event_boards_alliance_id_unique").on(
      table.allianceId,
      table.id,
    ),
  ],
);

/** Desert / Canyon Storm battle-results header per HQ event + team (A/B). */
export const hqEventStormTeamMatches = pgTable(
  "hq_event_storm_team_matches",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqEventId: text("hq_event_id").notNull(),
    team: text("team").notNull(),
    matchOutcome: text("match_outcome").notNull().default("pending"),
    opponentServer: text("opponent_server"),
    opponentTag: text("opponent_tag"),
    opponentName: text("opponent_name"),
    oursTotal: bigint("ours_total", { mode: "number" }),
    theirsTotal: bigint("theirs_total", { mode: "number" }),
    filledFromOcr: integer("filled_from_ocr").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("hq_event_storm_team_matches_event_team_unique").on(
      table.hqEventId,
      table.team,
    ),
    uniqueIndex("hq_event_storm_team_matches_alliance_id_unique").on(
      table.allianceId,
      table.id,
    ),
  ],
);

export const hqEventMembers = pgTable("hq_event_members", {
  id: text("id").primaryKey(),
  hqEventId: text("hq_event_id")
    .notNull()
    .references(() => hqEvents.id, { onDelete: "cascade" }),
  memberId: text("member_id").notNull(),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * One logical upload-group/import/manual evidence source. The
 * `(alliance_id, request_id)` receipt makes reviewed saves idempotent; a
 * different body under the same request id is a conflict, never a replay.
 */
export const hqEventEvidenceBatches = pgTable(
  "hq_event_evidence_batches",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqEventId: text("hq_event_id").notNull(),
    boardId: text("board_id"),
    sourceKind: text("source_kind")
      .$type<"manual" | "video" | "image" | "ashed_import" | "legacy_import">()
      .notNull(),
    sourceRef: text("source_ref"),
    parseRevision: integer("parse_revision"),
    reviewedRevision: integer("reviewed_revision"),
    status: text("status")
      .$type<"staged" | "committed" | "superseded" | "retracted">()
      .notNull()
      .default("committed"),
    requestId: text("request_id"),
    requestSignature: text("request_signature"),
    contentHash: text("content_hash"),
    /** Persisted source ids/hashes for Ashed imports. */
    importManifest: jsonb("import_manifest"),
    /** `complete | incomplete` — incomplete imports cannot be marked ready. */
    importStatus: text("import_status").$type<"complete" | "incomplete">(),
    legacyMappingConfirmed: integer("legacy_mapping_confirmed")
      .notNull()
      .default(0),
    createdBy: text("created_by").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    reviewedBy: text("reviewed_by").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "hq_event_batches_event_fk",
      columns: [table.allianceId, table.hqEventId],
      foreignColumns: [hqEvents.allianceId, hqEvents.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "hq_event_batches_board_fk",
      columns: [table.allianceId, table.boardId],
      foreignColumns: [hqEventBoards.allianceId, hqEventBoards.id],
    }).onDelete("cascade"),
    check(
      "hq_event_batches_source_kind_check",
      sql`${table.sourceKind} in ('manual','video','image','ashed_import','legacy_import')`,
    ),
    check(
      "hq_event_batches_status_check",
      sql`${table.status} in ('staged','committed','superseded','retracted')`,
    ),
    check(
      "hq_event_batches_import_status_check",
      sql`${table.importStatus} is null or ${table.importStatus} in ('complete','incomplete')`,
    ),
    uniqueIndex("hq_event_batches_alliance_id_unique").on(
      table.allianceId,
      table.id,
    ),
    uniqueIndex("hq_event_batches_request_unique")
      .on(table.allianceId, table.requestId)
      .where(sql`${table.requestId} is not null`),
    index("hq_event_batches_event_idx").on(table.allianceId, table.hqEventId),
  ],
);

/**
 * Append-only source facts. Retractions and corrections append a new revision
 * (never delete history); poll rows always carry a null real score.
 */
export const hqEventObservations = pgTable(
  "hq_event_observations",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqEventId: text("hq_event_id").notNull(),
    boardId: text("board_id").notNull(),
    batchId: text("batch_id").notNull(),
    revision: integer("revision").notNull().default(1),
    /** Stable source-row identity — identical replays collapse on it. */
    sourceRowKey: text("source_row_key"),
    /** Canonical member id (Ashed member id); no FK so departed members stay. */
    memberId: text("member_id").notNull(),
    memberName: text("member_name"),
    evidenceKind: text("evidence_kind")
      .$type<"leaderboard" | "poll_yes" | "poll_no" | "legacy_leaderboard">()
      .notNull(),
    realScore: numeric("real_score", { precision: 30, scale: 0 }),
    stage: integer("stage"),
    observedRank: integer("observed_rank"),
    pollOption: integer("poll_option"),
    provenance: text("provenance")
      .$type<"video" | "image" | "manual" | "ashed" | "legacy">()
      .notNull(),
    sourceFrame: text("source_frame"),
    sourceOffsetMs: integer("source_offset_ms"),
    supersedesObservationId: text("supersedes_observation_id"),
    supersededByObservationId: text("superseded_by_observation_id"),
    retracted: integer("retracted").notNull().default(0),
    correctionActor: text("correction_actor").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    correctionReason: text("correction_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "hq_event_observations_event_fk",
      columns: [table.allianceId, table.hqEventId],
      foreignColumns: [hqEvents.allianceId, hqEvents.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "hq_event_observations_board_fk",
      columns: [table.allianceId, table.boardId],
      foreignColumns: [hqEventBoards.allianceId, hqEventBoards.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "hq_event_observations_batch_fk",
      columns: [table.allianceId, table.batchId],
      foreignColumns: [hqEventEvidenceBatches.allianceId, hqEventEvidenceBatches.id],
    }).onDelete("cascade"),
    check(
      "hq_event_observations_kind_check",
      sql`${table.evidenceKind} in ('leaderboard','poll_yes','poll_no','legacy_leaderboard')`,
    ),
    check(
      "hq_event_observations_provenance_check",
      sql`${table.provenance} in ('video','image','manual','ashed','legacy')`,
    ),
    check(
      "hq_event_observations_poll_score_check",
      sql`${table.evidenceKind} not in ('poll_yes','poll_no') or ${table.realScore} is null`,
    ),
    uniqueIndex("hq_event_observations_row_revision_unique")
      .on(table.allianceId, table.batchId, table.revision, table.sourceRowKey)
      .where(sql`${table.sourceRowKey} is not null`),
    index("hq_event_observations_board_member_idx").on(
      table.allianceId,
      table.boardId,
      table.memberId,
    ),
  ],
);

/** Materialized event+board+member head produced by the canonical merge. */
export const hqEventMemberResults = pgTable(
  "hq_event_member_results",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqEventId: text("hq_event_id").notNull(),
    boardId: text("board_id").notNull(),
    memberId: text("member_id").notNull(),
    memberName: text("member_name"),
    realScore: numeric("real_score", { precision: 30, scale: 0 }),
    stage: integer("stage"),
    observedRank: integer("observed_rank"),
    evidenceClass: text("evidence_class")
      .$type<
        "none" | "explicit_no" | "yes_only" | "legacy_leaderboard" | "real" | "conflict"
      >()
      .notNull(),
    participation: text("participation"),
    conflictKind: text("conflict_kind"),
    contributingObservationIds: jsonb(
      "contributing_observation_ids",
    ).$type<string[]>(),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "hq_event_member_results_event_fk",
      columns: [table.allianceId, table.hqEventId],
      foreignColumns: [hqEvents.allianceId, hqEvents.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "hq_event_member_results_board_fk",
      columns: [table.allianceId, table.boardId],
      foreignColumns: [hqEventBoards.allianceId, hqEventBoards.id],
    }).onDelete("cascade"),
    check(
      "hq_event_member_results_class_check",
      sql`${table.evidenceClass} in ('none','explicit_no','yes_only','legacy_leaderboard','real','conflict')`,
    ),
    uniqueIndex("hq_event_member_results_unique").on(
      table.allianceId,
      table.hqEventId,
      table.boardId,
      table.memberId,
    ),
  ],
);

/**
 * Desired member-result sync state. Desired revision/payload hash only — no
 * network I/O happens while board locks are held.
 */
export const hqEventSyncItems = pgTable(
  "hq_event_sync_items",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqEventId: text("hq_event_id").notNull(),
    boardId: text("board_id"),
    /** alliance+entity+event+team/board+member logical remote identity. */
    remoteKey: text("remote_key").notNull(),
    memberId: text("member_id").notNull(),
    desiredRevision: integer("desired_revision").notNull(),
    desiredPayloadHash: text("desired_payload_hash"),
    lastSyncedRevision: integer("last_synced_revision"),
    lastSyncedValueHash: text("last_synced_value_hash"),
    status: text("status")
      .$type<
        "pending" | "synced" | "conflict" | "failed" | "unsupported" | "uncertain"
      >()
      .notNull()
      .default("pending"),
    /** Bound remote row id once a POST succeeded or a match was verified. */
    remoteRowId: text("remote_row_id"),
    leaseToken: text("lease_token"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    errorCode: text("error_code"),
    retryAt: timestamp("retry_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "hq_event_sync_items_event_fk",
      columns: [table.allianceId, table.hqEventId],
      foreignColumns: [hqEvents.allianceId, hqEvents.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "hq_event_sync_items_board_fk",
      columns: [table.allianceId, table.boardId],
      foreignColumns: [hqEventBoards.allianceId, hqEventBoards.id],
    }).onDelete("cascade"),
    check(
      "hq_event_sync_items_status_check",
      sql`${table.status} in ('pending','synced','conflict','failed','unsupported','uncertain')`,
    ),
    uniqueIndex("hq_event_sync_items_remote_key_unique").on(
      table.allianceId,
      table.remoteKey,
    ),
    index("hq_event_sync_items_pending_idx").on(
      table.status,
      table.leaseExpiresAt,
    ),
  ],
);

/**
 * Immutable event draw receipt. `candidates` holds the eligible-name/score/
 * evidence snapshot at spin time — never original media or poll
 * non-participants.
 */
export const trainEventDraws = pgTable(
  "train_event_draws",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    role: text("role").$type<"conductor" | "vip">().notNull(),
    requestId: text("request_id").notNull(),
    requestSignature: text("request_signature").notNull(),
    ruleIdentity: text("rule_identity").notNull(),
    rule: jsonb("rule"),
    hqEventId: text("hq_event_id").notNull(),
    /** `[{ boardId, evidenceVersion, readyVersion }]` bound at spin time. */
    boardRevisions: jsonb("board_revisions"),
    eligibilityFingerprint: text("eligibility_fingerprint").notNull(),
    candidates: jsonb("candidates"),
    candidatesHash: text("candidates_hash"),
    winnerMemberId: text("winner_member_id").notNull(),
    winnerMemberName: text("winner_member_name"),
    fallbackUsed: integer("fallback_used").notNull().default(0),
    fallbackAcknowledged: integer("fallback_acknowledged").notNull().default(0),
    actorHqUserId: text("actor_hq_user_id").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    /** 1 or 2. Existing draws stay on track 1. */
    track: integer("track").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "train_event_draws_event_fk",
      columns: [table.allianceId, table.hqEventId],
      foreignColumns: [hqEvents.allianceId, hqEvents.id],
    }),
    check(
      "train_event_draws_role_check",
      sql`${table.role} in ('conductor','vip')`,
    ),
    check("train_event_draws_track_check", sql`${table.track} in (1, 2)`),
    uniqueIndex("train_event_draws_request_unique").on(
      table.allianceId,
      table.requestId,
    ),
    index("train_event_draws_date_idx").on(table.allianceId, table.date),
  ],
);

/**
 * Unique external link for imported/linked series, occurrences and boards.
 * New links always land here; legacy `ashed_*` columns only gained in-place
 * uniqueness in the migration when no duplicates already existed.
 */
export const hqEventExternalLinks = pgTable(
  "hq_event_external_links",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    entityKind: text("entity_kind")
      .$type<"series" | "event" | "board">()
      .notNull(),
    hqSeriesId: text("hq_series_id"),
    hqEventId: text("hq_event_id"),
    hqBoardId: text("hq_board_id"),
    externalSource: text("external_source").notNull().default("ashed"),
    externalId: text("external_id").notNull(),
    createdBy: text("created_by").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "hq_event_external_links_series_fk",
      columns: [table.allianceId, table.hqSeriesId],
      foreignColumns: [hqEventSeries.allianceId, hqEventSeries.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "hq_event_external_links_event_fk",
      columns: [table.allianceId, table.hqEventId],
      foreignColumns: [hqEvents.allianceId, hqEvents.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "hq_event_external_links_board_fk",
      columns: [table.allianceId, table.hqBoardId],
      foreignColumns: [hqEventBoards.allianceId, hqEventBoards.id],
    }).onDelete("cascade"),
    check(
      "hq_event_external_links_kind_check",
      sql`${table.entityKind} in ('series','event','board')`,
    ),
    check(
      "hq_event_external_links_target_check",
      sql`(${table.entityKind} = 'series' and ${table.hqSeriesId} is not null and ${table.hqEventId} is null and ${table.hqBoardId} is null) or (${table.entityKind} = 'event' and ${table.hqEventId} is not null and ${table.hqSeriesId} is null and ${table.hqBoardId} is null) or (${table.entityKind} = 'board' and ${table.hqBoardId} is not null and ${table.hqSeriesId} is null and ${table.hqEventId} is null)`,
    ),
    uniqueIndex("hq_event_external_links_unique").on(
      table.allianceId,
      table.entityKind,
      table.externalSource,
      table.externalId,
    ),
  ],
);

/** Maps an HQ web user to an in-game roster member within an alliance. */
export const hqMemberLinks = pgTable(
  "hq_member_links",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    ashedMemberId: text("ashed_member_id").notNull(),
    memberDisplayName: text("member_display_name"),
    gameUid: text("game_uid").notNull(),
    linkedAt: timestamp("linked_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("hq_member_links_alliance_user_unique").on(
      table.allianceId,
      table.hqUserId,
    ),
    unique("hq_member_links_alliance_member_unique").on(
      table.allianceId,
      table.ashedMemberId,
    ),
    // One Last War UID → one HQ claim per alliance (closes TOCTOU dual-claim races).
    unique("hq_member_links_alliance_game_uid_unique").on(
      table.allianceId,
      table.gameUid,
    ),
  ],
);

/** Short-lived web member-link state (walkthrough, fuzzy pick). */
export const hqMemberLinkPending = pgTable(
  "hq_member_link_pending",
  {
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    pendingJson: jsonb("pending_json").$type<Record<string, unknown>>(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.allianceId, table.hqUserId],
      name: "hq_member_link_pending_alliance_user_pk",
    }),
  ],
);

/** Maps a Discord user to an Ashed member within an alliance. */
export const discordMemberLinks = pgTable(
  "discord_member_links",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    discordUserId: text("discord_user_id").notNull(),
    discordUsername: text("discord_username"),
    ashedMemberId: text("ashed_member_id").notNull(),
    memberDisplayName: text("member_display_name"),
    gameUid: text("game_uid").notNull(),
    linkedAt: timestamp("linked_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("discord_member_links_alliance_discord_member_unique").on(
      table.allianceId,
      table.discordUserId,
      table.ashedMemberId,
    ),
    unique("discord_member_links_alliance_member_unique").on(
      table.allianceId,
      table.ashedMemberId,
    ),
    // One Last War UID → one Discord claim per alliance (closes TOCTOU dual-claim races).
    unique("discord_member_links_alliance_game_uid_unique").on(
      table.allianceId,
      table.gameUid,
    ),
  ],
);

/** Highest self-reported base VR per member per game season. */
export const memberSeasonVr = pgTable(
  "member_season_vr",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    ashedMemberId: text("ashed_member_id").notNull(),
    seasonKey: text("season_key").notNull(),
    highestBaseVr: integer("highest_base_vr").notNull(),
    /** Season institute building level (source of truth for VR ladder). */
    instituteLevel: integer("institute_level"),
    flaggedAt: timestamp("flagged_at", { withTimezone: true }),
    flagReason: text("flag_reason"),
    updatedByDiscordUserId: text("updated_by_discord_user_id"),
    updatedByHqUserId: text("updated_by_hq_user_id").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("member_season_vr_alliance_member_season_unique").on(
      table.allianceId,
      table.ashedMemberId,
      table.seasonKey,
    ),
  ],
);

/** Timeline of VR level changes within a season (chart + history table). */
export const memberSeasonVrEvents = pgTable(
  "member_season_vr_events",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    seasonKey: text("season_key").notNull(),
    ashedMemberId: text("ashed_member_id").notNull(),
    baseVr: integer("base_vr").notNull(),
    instituteLevel: integer("institute_level"),
    previousBaseVr: integer("previous_base_vr"),
    source: text("source").notNull(),
    reportedByHqUserId: text("reported_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    reportedByDiscordUserId: text("reported_by_discord_user_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("member_season_vr_events_member_season_created_idx").on(
      table.allianceId,
      table.seasonKey,
      table.ashedMemberId,
      table.createdAt,
    ),
  ],
);

/** Highest self-reported base VR per commander per game season (portable across alliances). */
export const commanderSeasonVr = pgTable(
  "commander_season_vr",
  {
    id: text("id").primaryKey(),
    commanderId: text("commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    seasonKey: text("season_key").notNull(),
    highestBaseVr: integer("highest_base_vr").notNull(),
    instituteLevel: integer("institute_level"),
    flaggedAt: timestamp("flagged_at", { withTimezone: true }),
    flagReason: text("flag_reason"),
    updatedByDiscordUserId: text("updated_by_discord_user_id"),
    updatedByHqUserId: text("updated_by_hq_user_id").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("commander_season_vr_commander_season_unique").on(
      table.commanderId,
      table.seasonKey,
    ),
  ],
);

/** Commander-scoped VR event timeline (follows commander across alliance transfers). */
export const commanderSeasonVrEvents = pgTable(
  "commander_season_vr_events",
  {
    id: text("id").primaryKey(),
    commanderId: text("commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    seasonKey: text("season_key").notNull(),
    baseVr: integer("base_vr").notNull(),
    instituteLevel: integer("institute_level"),
    previousBaseVr: integer("previous_base_vr"),
    source: text("source").notNull(),
    allianceId: text("alliance_id").references(() => alliances.id, {
      onDelete: "set null",
    }),
    reportedByHqUserId: text("reported_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    reportedByDiscordUserId: text("reported_by_discord_user_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("commander_season_vr_events_commander_season_created_idx").on(
      table.commanderId,
      table.seasonKey,
      table.createdAt,
    ),
    index("commander_season_vr_events_alliance_season_idx").on(
      table.allianceId,
      table.seasonKey,
    ),
  ],
);

/** Commander-scoped total hero power event history (append-only). */
export const commanderThpEvents = pgTable(
  "commander_thp_events",
  {
    id: text("id").primaryKey(),
    commanderId: text("commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    total: doublePrecision("total").notNull(),
    breakdown: jsonb("breakdown"),
    previousTotal: doublePrecision("previous_total"),
    source: text("source").notNull(),
    allianceId: text("alliance_id").references(() => alliances.id, {
      onDelete: "set null",
    }),
    reportedByHqUserId: text("reported_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    reportedByDiscordUserId: text("reported_by_discord_user_id"),
    ashedSyncedAt: timestamp("ashed_synced_at", { withTimezone: true }),
    discardedAt: timestamp("discarded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("commander_thp_events_commander_created_idx").on(
      table.commanderId,
      table.createdAt,
    ),
    index("commander_thp_events_alliance_created_idx").on(
      table.allianceId,
      table.createdAt,
    ),
  ],
);

/** Commander-scoped total kills event history (append-only). */
export const commanderKillsEvents = pgTable(
  "commander_kills_events",
  {
    id: text("id").primaryKey(),
    commanderId: text("commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    total: doublePrecision("total").notNull(),
    previousTotal: doublePrecision("previous_total"),
    source: text("source").notNull(),
    allianceId: text("alliance_id").references(() => alliances.id, {
      onDelete: "set null",
    }),
    reportedByHqUserId: text("reported_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    reportedByDiscordUserId: text("reported_by_discord_user_id"),
    ashedSyncedAt: timestamp("ashed_synced_at", { withTimezone: true }),
    discardedAt: timestamp("discarded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("commander_kills_events_commander_created_idx").on(
      table.commanderId,
      table.createdAt,
    ),
    index("commander_kills_events_alliance_created_idx").on(
      table.allianceId,
      table.createdAt,
    ),
  ],
);

/** Commander-scoped HQ/base level event history (append-only, dual-write with Ashed). */
export const commanderLevelEvents = pgTable(
  "commander_level_events",
  {
    id: text("id").primaryKey(),
    commanderId: text("commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    total: integer("total").notNull(),
    previousTotal: integer("previous_total"),
    source: text("source").notNull(),
    allianceId: text("alliance_id").references(() => alliances.id, {
      onDelete: "set null",
    }),
    reportedByHqUserId: text("reported_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    reportedByDiscordUserId: text("reported_by_discord_user_id"),
    ashedSyncedAt: timestamp("ashed_synced_at", { withTimezone: true }),
    discardedAt: timestamp("discarded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("commander_level_events_commander_created_idx").on(
      table.commanderId,
      table.createdAt,
    ),
    index("commander_level_events_alliance_created_idx").on(
      table.allianceId,
      table.createdAt,
    ),
  ],
);

/** Commander-scoped power level history (append-only). */
export const commanderPowerLevelEvents = pgTable(
  "commander_power_level_events",
  {
    id: text("id").primaryKey(),
    commanderId: text("commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    value: text("value").notNull(),
    recordedDate: text("recorded_date").notNull(),
    source: text("source").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    recordedByHqUserId: text("recorded_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
  },
  (table) => [
    index("commander_power_level_events_commander_date_idx").on(
      table.commanderId,
      table.recordedDate,
    ),
    index("commander_power_level_events_alliance_date_idx").on(
      table.allianceId,
      table.recordedDate,
    ),
  ],
);

/**
 * Tracks which Friday/Sunday roster + kills video jobs count as pre/post
 * snapshots for a VS week’s Buster Day efficiency report. Power/kills values
 * stay in existing event tables; Saturday VS scores are read live from Ashed.
 */
export const busterDayReports = pgTable(
  "buster_day_reports",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    /** Monday YYYY-MM-DD of the VS week (server calendar). */
    vsWeekMonday: text("vs_week_monday").notNull(),
    preSnapshotDate: text("pre_snapshot_date"),
    preRosterJobId: text("pre_roster_job_id"),
    preKillsJobId: text("pre_kills_job_id"),
    preCompletedAt: timestamp("pre_completed_at", { withTimezone: true }),
    postSnapshotDate: text("post_snapshot_date"),
    postRosterJobId: text("post_roster_job_id"),
    postKillsJobId: text("post_kills_job_id"),
    postCompletedAt: timestamp("post_completed_at", { withTimezone: true }),
    preReminderSentAt: timestamp("pre_reminder_sent_at", { withTimezone: true }),
    postReminderSentAt: timestamp("post_reminder_sent_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("buster_day_reports_alliance_week_unique").on(
      table.allianceId,
      table.vsWeekMonday,
    ),
    index("buster_day_reports_alliance_updated_idx").on(
      table.allianceId,
      table.updatedAt,
    ),
  ],
);

/** Web THP anomaly / OCR confirm pending (parallel to discord_bot_pending). */
export const hqThpPending = pgTable(
  "hq_thp_pending",
  {
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    pendingJson: jsonb("pending_json").$type<Record<string, unknown>>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.allianceId, table.hqUserId],
      name: "hq_thp_pending_alliance_hq_user_pk",
    }),
  ],
);

/** Web kills anomaly confirm pending. */
export const hqKillsPending = pgTable(
  "hq_kills_pending",
  {
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    pendingJson: jsonb("pending_json").$type<Record<string, unknown>>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.allianceId, table.hqUserId],
      name: "hq_kills_pending_alliance_hq_user_pk",
    }),
  ],
);

/**
 * Officer-review queue when Ashed inbound sync would regress a protected HQ
 * self-report (or other ambiguous lower remote). Cleared on Keep HQ / Keep Ashed / Discard.
 */
export const hqAshedStatSyncConflicts = pgTable(
  "hq_ashed_stat_sync_conflicts",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    /** thp | kills */
    stat: text("stat").notNull(),
    commanderId: text("commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    ashedMemberId: text("ashed_member_id").notNull(),
    memberName: text("member_name").notNull(),
    hqTotal: doublePrecision("hq_total").notNull(),
    ashedTotal: doublePrecision("ashed_total").notNull(),
    hqSource: text("hq_source"),
    hqEventId: text("hq_event_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("hq_ashed_stat_sync_conflicts_alliance_stat_commander_unique").on(
      table.allianceId,
      table.stat,
      table.commanderId,
    ),
    index("hq_ashed_stat_sync_conflicts_alliance_stat_idx").on(
      table.allianceId,
      table.stat,
    ),
  ],
);

/** Web VR anomaly confirm pending (parallel to discord_bot_pending). */
export const hqVrPending = pgTable(
  "hq_vr_pending",
  {
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    pendingJson: jsonb("pending_json").$type<Record<string, unknown>>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.allianceId, table.hqUserId],
      name: "hq_vr_pending_alliance_hq_user_pk",
    }),
  ],
);

/** Short-lived Discord bot state (/link walkthrough, anomaly confirm, char picker). */
export const discordBotPending = pgTable("discord_bot_pending", {
  discordUserId: text("discord_user_id").primaryKey(),
  allianceId: text("alliance_id")
    .notNull()
    .references(() => alliances.id, { onDelete: "cascade" }),
  pendingJson: jsonb("pending_json").$type<Record<string, unknown>>(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Maps a Discord server to an HQ alliance (multi-tenant bot). */
export const discordGuildAlliances = pgTable("discord_guild_alliances", {
  guildId: text("guild_id").primaryKey(),
  allianceId: text("alliance_id")
    .notNull()
    .references(() => alliances.id, { onDelete: "cascade" }),
  vrReportChannelId: text("vr_report_channel_id"),
  trainChannelId: text("train_channel_id"),
  seasonalEventsChannelId: text("seasonal_events_channel_id"),
  regularEventsChannelId: text("regular_events_channel_id"),
  r4ChannelId: text("r4_channel_id"),
  vsAnnouncementsChannelId: text("vs_announcements_channel_id"),
  bankingChannelId: text("banking_channel_id"),
  /** Message context-menu translation (Apps → Translate) for this guild. */
  translationEnabled: boolean("translation_enabled").notNull().default(true),
  registeredAt: timestamp("registered_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Per-alliance Ashed connection for bot roster sync (encrypted token). */
export const allianceAshedCredentials = pgTable("alliance_ashed_credentials", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id")
    .notNull()
    .unique()
    .references(() => alliances.id, { onDelete: "cascade" }),
  appId: text("app_id").notNull(),
  originUrl: text("origin_url").notNull(),
  encryptedToken: text("encrypted_token").notNull(),
  tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
  /** Last expiry notice sent for this token: `upcoming` | `expired`. Cleared on upsert. */
  expiryNoticeStage: text("expiry_notice_stage").$type<"upcoming" | "expired">(),
  expiryNoticeSentAt: timestamp("expiry_notice_sent_at", { withTimezone: true }),
  registeredByDiscordUserId: text("registered_by_discord_user_id"),
  registeredByHqUserId: text("registered_by_hq_user_id").references(
    () => hqUsers.id,
    { onDelete: "set null" },
  ),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Per-Discord-user bot preferences (locale). */
export const discordUserPrefs = pgTable("discord_user_prefs", {
  discordUserId: text("discord_user_id").primaryKey(),
  locale: text("locale").notNull().default("en-US"),
  /** Preferred target language for message translation (Google v2 code, e.g. `pt`). */
  translationLanguage: text("translation_language"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Short-lived cache for Apps → Translate so repeat lookups skip the provider. */
export const discordMessageTranslations = pgTable(
  "discord_message_translations",
  {
    messageId: text("message_id").notNull(),
    targetLanguage: text("target_language").notNull(),
    /** SHA-256 of the source content — invalidates the cache when a message is edited. */
    contentHash: text("content_hash").notNull(),
    translatedText: text("translated_text").notNull(),
    detectedSourceLanguage: text("detected_source_language"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.messageId, table.targetLanguage] }),
  ],
);

/** Short-lived one-time nonces for the /discord/authorize HQ web redirect. */
export const discordAuthNonces = pgTable("discord_auth_nonces", {
  id: text("id").primaryKey(),
  nonce: text("nonce").notNull().unique(),
  discordUserId: text("discord_user_id").notNull(),
  /** Discord guild that initiated the setup flow. */
  guildId: text("guild_id"),
  /** Normalized lowercase alliance tag; sentinel `_user_link` for Discord↔HQ auth. */
  tag: text("tag").notNull(),
  /** `alliance_credentials` (owner seat) or `user_link` (Discord↔HQ). */
  purpose: text("purpose").notNull().default("alliance_credentials"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Maps a Discord user to an HQ web user (bot auth layer, not in-game commander). */
export const discordHqLinks = pgTable(
  "discord_hq_links",
  {
    discordUserId: text("discord_user_id").primaryKey(),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    linkedAt: timestamp("linked_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [unique("discord_hq_links_hq_user_id_unique").on(table.hqUserId)],
);

/** Audit trail for all Discord bot interactions. */
export const discordBotAudit = pgTable("discord_bot_audit", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id")
    .notNull()
    .references(() => alliances.id, { onDelete: "cascade" }),
  discordUserId: text("discord_user_id"),
  command: text("command").notNull(),
  payloadJson: jsonb("payload_json"),
  resultJson: jsonb("result_json"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type Session = typeof sessions.$inferSelect;
export type Alliance = typeof alliances.$inferSelect;
export type HqUser = typeof hqUsers.$inferSelect;
export type HqUserAuthProvider = typeof hqUserAuthProviders.$inferSelect;
export type AllianceMembership = typeof allianceMemberships.$inferSelect;
export type Role = typeof roles.$inferSelect;
export type Permission = typeof permissions.$inferSelect;
export type CredentialPairingCode = typeof credentialPairingCodes.$inferSelect;
export type LinkedDevice = typeof linkedDevices.$inferSelect;
export type AshedCredentialShare = typeof ashedCredentialShares.$inferSelect;
export type AshedCredential = typeof ashedCredentials.$inferSelect;
export type VideoUploadGroup = typeof videoUploadGroups.$inferSelect;
export type VideoJob = typeof videoJobs.$inferSelect;
export type AllianceVideoProcessor =
  typeof allianceVideoProcessors.$inferSelect;
export type VideoFrame = typeof videoFrames.$inferSelect;
export type ParseSession = typeof parseSessions.$inferSelect;
export type DataUploadBatch = typeof dataUploadBatches.$inferSelect;
export type ParsedRow = typeof parsedRows.$inferSelect;
export type AuditLogEntry = typeof auditLog.$inferInsert;
export type DiscordAuthNonce = typeof discordAuthNonces.$inferSelect;

/** One-time state for the web Discord bot install wizard OAuth callback. */
export const discordBotInstallSessions = pgTable("discord_bot_install_sessions", {
  id: text("id").primaryKey(),
  nonce: text("nonce").notNull().unique(),
  hqUserId: text("hq_user_id")
    .notNull()
    .references(() => hqUsers.id, { onDelete: "cascade" }),
  discordUserId: text("discord_user_id").notNull(),
  allianceTag: text("alliance_tag").notNull(),
  allianceId: text("alliance_id").references(() => alliances.id, {
    onDelete: "set null",
  }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type DiscordBotInstallSession =
  typeof discordBotInstallSessions.$inferSelect;

export type DiscordHqLink = typeof discordHqLinks.$inferSelect;
export type HqEventSeries = typeof hqEventSeries.$inferSelect;
export type HqEvent = typeof hqEvents.$inferSelect;
export type HqEventBoard = typeof hqEventBoards.$inferSelect;
export type HqCommendation = typeof hqCommendations.$inferSelect;
export type HqEventMember = typeof hqEventMembers.$inferSelect;
export type HqEventEvidenceBatch =
  typeof hqEventEvidenceBatches.$inferSelect;
export type HqEventObservation = typeof hqEventObservations.$inferSelect;
export type HqEventMemberResult = typeof hqEventMemberResults.$inferSelect;
export type HqEventSyncItem = typeof hqEventSyncItems.$inferSelect;
export type TrainEventDraw = typeof trainEventDraws.$inferSelect;
export type HqEventExternalLink = typeof hqEventExternalLinks.$inferSelect;

export const surveyFeedback = pgTable("survey_feedback", {
  id: text("id").primaryKey(),
  hqUserId: text("hq_user_id").references(() => hqUsers.id, {
    onDelete: "set null",
  }),
  allianceId: text("alliance_id"),
  videoJobId: text("video_job_id").references(() => videoJobs.id, {
    onDelete: "set null",
  }),
  source: text("source").notNull(),
  positiveExperience: integer("positive_experience"),
  feedback: text("feedback"),
  outreachConsent: integer("outreach_consent"),
  isComplete: integer("is_complete").notNull().default(0),
  dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
  locale: text("locale"),
  pagePath: text("page_path"),
  appVersion: text("app_version"),
  browserVersion: text("browser_version"),
  osVersion: text("os_version"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const userFeedbackReport = pgTable("user_feedback_report", {
  id: text("id").primaryKey(),
  type: text("type").notNull().default("bug"),
  status: text("status").notNull().default("open"),
  hqUserId: text("hq_user_id").references(() => hqUsers.id, {
    onDelete: "set null",
  }),
  allianceId: text("alliance_id"),
  subject: text("subject"),
  description: text("description").notNull(),
  area: text("area"),
  severity: integer("severity"),
  pageUrl: text("page_url"),
  locale: text("locale"),
  appVersion: text("app_version"),
  browserVersion: text("browser_version"),
  osVersion: text("os_version"),
  consoleLogs: text("console_logs"),
  /** Browser-local Ashed network transaction log attached by the reporter. */
  ashedNetworkLogs: text("ashed_network_logs"),
  captureSessionId: text("capture_session_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const bugReportScreenshot = pgTable("bug_report_screenshot", {
  id: text("id").primaryKey(),
  reportId: text("report_id")
    .notNull()
    .references(() => userFeedbackReport.id, { onDelete: "cascade" }),
  storageKey: text("storage_key").notNull(),
  width: integer("width"),
  height: integer("height"),
  capturedAt: timestamp("captured_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const translationCorrectionReports = pgTable(
  "translation_correction_reports",
  {
    id: text("id").primaryKey(),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    allianceId: text("alliance_id"),
    locale: text("locale").notNull(),
    i18nKey: text("i18n_key"),
    candidateKeys: jsonb("candidate_keys").$type<string[]>(),
    displayedText: text("displayed_text").notNull(),
    suggestedTranslation: text("suggested_translation").notNull(),
    pagePath: text("page_path"),
    status: text("status").notNull().default("pending"),
    reviewedBy: text("reviewed_by").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    adminNotes: text("admin_notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
);

export const hqPlatformCommendations = pgTable("hq_platform_commendations", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  label: text("label").notNull(),
  description: text("description"),
  category: text("category").notNull().default("translation"),
  thresholdType: text("threshold_type").notNull(),
  thresholdValue: integer("threshold_value").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  active: integer("active").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const hqUserPlatformCommendations = pgTable(
  "hq_user_platform_commendations",
  {
    id: text("id").primaryKey(),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    commendationId: text("commendation_id")
      .notNull()
      .references(() => hqPlatformCommendations.id, { onDelete: "cascade" }),
    awardedAt: timestamp("awarded_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    metadata: jsonb("metadata"),
  },
  (table) => [
    unique("hq_user_platform_commendations_user_slug_unique").on(
      table.hqUserId,
      table.commendationId,
    ),
  ],
);

export type SurveyFeedback = typeof surveyFeedback.$inferSelect;
export type UserFeedbackReport = typeof userFeedbackReport.$inferSelect;
export type BugReportScreenshot = typeof bugReportScreenshot.$inferSelect;
export type TranslationCorrectionReport =
  typeof translationCorrectionReports.$inferSelect;
export type HqPlatformCommendation = typeof hqPlatformCommendations.$inferSelect;
export type HqUserPlatformCommendation =
  typeof hqUserPlatformCommendations.$inferSelect;
export type HqMemberLink = typeof hqMemberLinks.$inferSelect;
export type HqMemberLinkPending = typeof hqMemberLinkPending.$inferSelect;
export type DiscordMemberLink = typeof discordMemberLinks.$inferSelect;
export type MemberSeasonVr = typeof memberSeasonVr.$inferSelect;
export type MemberSeasonVrEvent = typeof memberSeasonVrEvents.$inferSelect;
export type CommanderSeasonVr = typeof commanderSeasonVr.$inferSelect;
export type CommanderSeasonVrEvent = typeof commanderSeasonVrEvents.$inferSelect;
export type HqVrPending = typeof hqVrPending.$inferSelect;
export type DiscordBotPending = typeof discordBotPending.$inferSelect;
export type DiscordBotAudit = typeof discordBotAudit.$inferSelect;
export type DiscordGuildAlliance = typeof discordGuildAlliances.$inferSelect;
export type AllianceAshedCredential = typeof allianceAshedCredentials.$inferSelect;
export type DiscordUserPref = typeof discordUserPrefs.$inferSelect;
export type DiscordMessageTranslation =
  typeof discordMessageTranslations.$inferSelect;
export type VideoJobSurvey = typeof videoJobSurveys.$inferSelect;
export type VideoHygieneEvent = typeof videoHygieneEvents.$inferSelect;

/** Locally synced Ashed roster — normalized ranks for trains and Members UI. */
export const allianceMembers = pgTable(
  "alliance_members",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    ashedMemberId: text("ashed_member_id").notNull(),
    ashedAllianceId: text("ashed_alliance_id").notNull(),
    currentName: text("current_name").notNull(),
    previousNamesJson: jsonb("previous_names_json").$type<string[]>(),
    status: text("status").notNull().default("active"),
    /** Normalized in-game rank (1–5) parsed at sync or rank confirm. */
    allianceRank: integer("alliance_rank"),
    allianceRankTitle: text("alliance_rank_title"),
    /** Raw Ashed Member.rank string for display / round-trip. */
    ashedRankRaw: text("ashed_rank_raw"),
    joinDate: text("join_date"),
    /** Primary squad type for team analysis — aircraft | tank | missile. */
    mainSquad: text("main_squad").$type<
      "aircraft" | "tank" | "missile" | null
    >(),
    notes: text("notes"),
    timezone: text("timezone"),
    recordedDate: text("recorded_date"),
    ashedCreatedAt: timestamp("ashed_created_at", { withTimezone: true }),
    ashedUpdatedAt: timestamp("ashed_updated_at", { withTimezone: true }),
    squadPowerSnapshotsJson: jsonb("squad_power_snapshots_json"),
    isSample: boolean("is_sample"),
    /** Denormalized game UID from member links when known. */
    gameUid: text("game_uid"),
    /** Commander mirror state — see commander-identity-conflicts.shared.ts */
    commanderSyncStatus: text("commander_sync_status")
      .notNull()
      .default("pending"),
    commanderConflictJson: jsonb("commander_conflict_json").$type<
      Record<string, unknown>
    >(),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("alliance_members_alliance_ashed_member_unique").on(
      table.allianceId,
      table.ashedMemberId,
    ),
  ],
);

/** Cross-alliance career history keyed by game UID. */
export const memberAllianceTenure = pgTable(
  "member_alliance_tenure",
  {
    id: text("id").primaryKey(),
    gameUid: text("game_uid").notNull(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    ashedMemberId: text("ashed_member_id").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    leftAt: timestamp("left_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("member_alliance_tenure_game_uid_idx").on(table.gameUid),
    index("member_alliance_tenure_game_uid_alliance_idx").on(
      table.gameUid,
      table.allianceId,
    ),
  ],
);

/** UID-keyed in-game Commander identity (lifetime stats, cross-alliance). */
export const commanders = pgTable(
  "commanders",
  {
    id: text("id").primaryKey(),
    gameUid: text("game_uid"),
    gameServerNumber: integer("game_server_number"),
    primaryName: text("primary_name"),
    /** Lowercase trimmed name for orphan identity (partial unique with server). */
    primaryNameNormalized: text("primary_name_normalized"),
    /**
     * Last War / LastRank canonical display name (exact match to Last War
     * lookup-by-UID `gameUserName` when set).
     */
    canonicalName: text("canonical_name"),
    /** LastRank catalog id (public_id) — stable cross-rename match key. */
    lastrankPublicId: integer("lastrank_public_id"),
    /** ISO-ish country code from LastRank roster row. */
    lastrankCountry: text("lastrank_country"),
    /** Avatar/image URL from LastRank when available. */
    lastrankProfileImageUrl: text("lastrank_profile_image_url"),
    /** e.g. https://lastrank.fun/p/1314754 */
    lastrankProfileUrl: text("lastrank_profile_url"),
    /** Last War in-game portrait URL from UID lookup. */
    gameAvatarUrl: text("game_avatar_url"),
    /** When gameAvatarUrl was last refreshed (including failed lookups). */
    gameAvatarRefreshedAt: timestamp("game_avatar_refreshed_at", {
      withTimezone: true,
    }),
    profession: text("profession"),
    professionalLevel: integer("professional_level"),
    memberLevel: integer("member_level"),
    /** Troop-inclusive power string from Ashed or roster OCR, e.g. "162.8M". */
    powerLevel: text("power_level"),
    currentKills: doublePrecision("current_kills"),
    /** Total Hero Power — deployment power independent of troop count. */
    currentTotalHeroPower: doublePrecision("current_total_hero_power"),
    /** Latest self-reported or synced THP component breakdown. */
    currentThpBreakdown: jsonb("current_thp_breakdown"),
    thpUpdatedAt: timestamp("thp_updated_at", { withTimezone: true }),
    killsUpdatedAt: timestamp("kills_updated_at", { withTimezone: true }),
    levelUpdatedAt: timestamp("level_updated_at", { withTimezone: true }),
    currentSquadPowerJson: jsonb("current_squad_power_json"),
    mainSquad: text("main_squad").$type<
      "aircraft" | "tank" | "missile" | null
    >(),
    mainSquadSource: text("main_squad_source").$type<
      "self_report" | "officer_override" | null
    >(),
    mainSquadUpdatedAt: timestamp("main_squad_updated_at", {
      withTimezone: true,
    }),
    weeklyPassActive: boolean("weekly_pass_active").notNull().default(false),
    weeklyPassSource: text("weekly_pass_source").$type<
      "self" | "officer" | null
    >(),
    weeklyPassUpdatedAt: timestamp("weekly_pass_updated_at", {
      withTimezone: true,
    }),
    currentAllianceId: text("current_alliance_id").references(
      () => alliances.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("commanders_game_uid_idx").on(table.gameUid),
    index("commanders_lastrank_public_id_idx").on(table.lastrankPublicId),
    index("commanders_orphan_name_server_idx").on(
      table.primaryNameNormalized,
      table.gameServerNumber,
    ),
    index("commanders_current_alliance_idx").on(table.currentAllianceId),
  ],
);

/** HQ user ownership of one or more Commanders. */
export const hqUserCommanders = pgTable(
  "hq_user_commanders",
  {
    id: text("id").primaryKey(),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    commanderId: text("commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    isPrimary: boolean("is_primary").notNull().default(false),
    linkedAt: timestamp("linked_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("hq_user_commanders_user_commander_unique").on(
      table.hqUserId,
      table.commanderId,
    ),
    index("hq_user_commanders_commander_idx").on(table.commanderId),
  ],
);

/** Commander roster membership within one alliance (0–1 active per alliance). */
export const commanderAllianceMemberships = pgTable(
  "commander_alliance_memberships",
  {
    id: text("id").primaryKey(),
    commanderId: text("commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    ashedMemberId: text("ashed_member_id").notNull(),
    ashedAllianceId: text("ashed_alliance_id"),
    status: text("status").notNull().default("active"),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    leftAt: timestamp("left_at", { withTimezone: true }),
    allianceRank: integer("alliance_rank"),
    allianceRankTitle: text("alliance_rank_title"),
    rosterNameAtMembership: text("roster_name_at_membership"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("commander_alliance_memberships_alliance_member_unique").on(
      table.allianceId,
      table.ashedMemberId,
    ),
    index("commander_alliance_memberships_commander_idx").on(table.commanderId),
    index("commander_alliance_memberships_alliance_idx").on(table.allianceId),
  ],
);

export const authVerificationTokens = pgTable(
  "auth_verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.identifier, table.token],
    }),
  ],
);

/** Rate-limit audit rows for POST /api/auth/send-code (IP + global caps). */
export const authSendCodeAttempts = pgTable(
  "auth_send_code_attempts",
  {
    id: text("id").primaryKey(),
    clientIp: text("client_ip").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("auth_send_code_attempts_created_at_idx").on(table.createdAt),
    index("auth_send_code_attempts_ip_created_at_idx").on(
      table.clientIp,
      table.createdAt,
    ),
  ],
);

/** Dedup keys for one-shot maintainer ops alerts (e.g. global send-code cap). */
export const authOpsAlertFingerprints = pgTable("auth_ops_alert_fingerprints", {
  fingerprint: text("fingerprint").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});

/** Short-lived 6-digit codes for email verification (account creation). */
export const authEmailCodes = pgTable(
  "auth_email_codes",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    code: text("code").notNull(),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("auth_email_codes_email_created_at_idx").on(
      table.email,
      table.createdAt,
    ),
  ],
);

/** Pending OTP proof before merging a source HQ user into the signed-in account. */
export const hqAccountMergePending = pgTable(
  "hq_account_merge_pending",
  {
    id: text("id").primaryKey(),
    canonicalHqUserId: text("canonical_hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    sourceHqUserId: text("source_hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("hq_account_merge_pending_canonical_idx").on(table.canonicalHqUserId),
  ],
);

/** Pending OTP verification before updating hq_users.email in place. */
export const hqEmailChangePending = pgTable(
  "hq_email_change_pending",
  {
    id: text("id").primaryKey(),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    newEmail: text("new_email").notNull(),
    codeHash: text("code_hash").notNull(),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("hq_email_change_pending_hq_user_id_idx").on(table.hqUserId),
  ],
);

/** OAuth / WebAuthn provider links for HQ users (Auth.js adapter). */
export const hqAuthAccounts = pgTable(
  "hq_auth_accounts",
  {
    id: text("id").primaryKey(),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    /** Email returned by the provider at link/sign-in time (may differ from hq_users.email). */
    providerEmail: text("provider_email"),
  },
  (table) => [
    unique("hq_auth_accounts_provider_account_unique").on(
      table.provider,
      table.providerAccountId,
    ),
    unique("hq_auth_accounts_hq_user_provider_unique").on(
      table.hqUserId,
      table.provider,
    ),
  ],
);

/** WebAuthn / passkey credentials for HQ users (Auth.js adapter). */
export const hqAuthenticators = pgTable(
  "hq_authenticators",
  {
    credentialID: text("credential_id").notNull(),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    providerAccountId: text("provider_account_id").notNull(),
    credentialPublicKey: text("credential_public_key").notNull(),
    counter: integer("counter").notNull(),
    credentialDeviceType: text("credential_device_type").notNull(),
    credentialBackedUp: boolean("credential_backed_up").notNull(),
    transports: text("transports"),
  },
  (table) => [
    primaryKey({
      columns: [table.hqUserId, table.credentialID],
    }),
    unique("hq_authenticators_credential_id_unique").on(table.credentialID),
  ],
);

export const hqInvites = pgTable("hq_invites", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id")
    .notNull()
    .references(() => alliances.id, { onDelete: "cascade" }),
  /** email | protected_link | discord_officer */
  kind: text("kind").notNull().default("email"),
  email: text("email"),
  roleId: text("role_id")
    .notNull()
    .references(() => roles.id, { onDelete: "restrict" }),
  tokenHash: text("token_hash").notNull().unique(),
  passphraseHash: text("passphrase_hash"),
  passphraseConsumedAt: timestamp("passphrase_consumed_at", {
    withTimezone: true,
  }),
  adminLabel: text("admin_label"),
  targetDiscordUserId: text("target_discord_user_id"),
  /**
   * Commander claim invites: binds acceptance to a specific roster member
   * (alliance_members.ashed_member_id). The recipient confirms ownership with
   * their UID; the bound commander record is then populated and linked.
   */
  targetAshedMemberId: text("target_ashed_member_id"),
  requireMemberLink: integer("require_member_link").notNull().default(0),
  invitedByHqUserId: text("invited_by_hq_user_id").references(
    () => hqUsers.id,
    { onDelete: "set null" },
  ),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  acceptedByHqUserId: text("accepted_by_hq_user_id").references(
    () => hqUsers.id,
    { onDelete: "set null" },
  ),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  redirectPath: text("redirect_path"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const hqRosterLinkRequests = pgTable(
  "hq_roster_link_requests",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    // Nullable: Discord-origin roster-miss requests can exist before the
    // Discord user links an HQ account. Officers resolve them by binding the
    // Discord member to a roster member; no HQ user is required.
    hqUserId: text("hq_user_id").references(() => hqUsers.id, {
      onDelete: "cascade",
    }),
    inviteId: text("invite_id").references(() => hqInvites.id, {
      onDelete: "set null",
    }),
    /** web | discord */
    origin: text("origin").notNull().default("web"),
    discordUserId: text("discord_user_id"),
    discordUsername: text("discord_username"),
    reportedName: text("reported_name").notNull(),
    gameUid: text("game_uid").notNull(),
    gameUserName: text("game_user_name").notNull(),
    gameServerNumber: integer("game_server_number"),
    gameUserLevel: integer("game_user_level"),
    /** pending | accepted | rejected | superseded */
    status: text("status").notNull().default("pending"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedByHqUserId: text("resolved_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    targetAshedMemberId: text("target_ashed_member_id"),
    /** Officer-confirmable hint only; never an accepted resolution. */
    suggestedTargetAshedMemberId: text("suggested_target_ashed_member_id"),
    /** How the suggestion was derived, e.g. "substring". */
    suggestionMethod: text("suggestion_method"),
    /** The roster name that produced the suggestion (may be a previous name). */
    suggestedMatchedRosterName: text("suggested_matched_roster_name"),
    createdMemberId: text("created_member_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("hq_roster_link_requests_alliance_id_idx").on(table.allianceId),
    index("hq_roster_link_requests_hq_user_id_idx").on(table.hqUserId),
  ],
);

/** Post-link officer review for self-service invite/join-code onboarding. */
export const hqMemberOnboardingReviews = pgTable(
  "hq_member_onboarding_reviews",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqUserId: text("hq_user_id").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    inviteId: text("invite_id").references(() => hqInvites.id, {
      onDelete: "set null",
    }),
    joinCodeId: text("join_code_id").references(() => hqAllianceJoinCodes.id, {
      onDelete: "set null",
    }),
    /** web | discord */
    origin: text("origin").notNull().default("web"),
    discordUserId: text("discord_user_id"),
    discordUsername: text("discord_username"),
    linkedAshedMemberId: text("linked_ashed_member_id").notNull(),
    gameUid: text("game_uid").notNull(),
    gameUserName: text("game_user_name").notNull(),
    gameServerNumber: integer("game_server_number"),
    gameUserLevel: integer("game_user_level"),
    /** pending | approved | merged | dismissed */
    status: text("status").notNull().default("pending"),
    suggestedTargetAshedMemberId: text("suggested_target_ashed_member_id"),
    suggestionMethod: text("suggestion_method"),
    suggestedMatchedRosterName: text("suggested_matched_roster_name"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedByHqUserId: text("resolved_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    mergedIntoAshedMemberId: text("merged_into_ashed_member_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("hq_member_onboarding_reviews_alliance_id_idx").on(table.allianceId),
    index("hq_member_onboarding_reviews_status_idx").on(
      table.allianceId,
      table.status,
    ),
  ],
);

/** Member-initiated "Ask an officer" help during onboarding / Discord link flows. */
export const hqMemberLinkHelpRequests = pgTable(
  "hq_member_link_help_requests",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqUserId: text("hq_user_id").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    /** web | discord */
    origin: text("origin").notNull(),
    discordUserId: text("discord_user_id"),
    discordUsername: text("discord_username"),
    /** onboarding_form | walkthrough | roster_miss | discord_button | claim_conflict */
    context: text("context").notNull(),
    reportedName: text("reported_name"),
    /** Stored for maintainer ops; never expose full value in UI — use last4 only. */
    gameUid: text("game_uid"),
    gameUserName: text("game_user_name"),
    requesterHandle: text("requester_handle").notNull(),
    /** open | resolved | dismissed */
    status: text("status").notNull().default("open"),
    resolutionNote: text("resolution_note"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedByHqUserId: text("resolved_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    linkedAshedMemberId: text("linked_ashed_member_id"),
    /** name_collision | commander_taken | server_mismatch | target_mismatch */
    claimConflictReason: text("claim_conflict_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("hq_member_link_help_requests_alliance_id_idx").on(table.allianceId),
    index("hq_member_link_help_requests_status_idx").on(
      table.allianceId,
      table.status,
    ),
  ],
);

/** Discord install wizard: officer requests HQ alliance creation when tag is not on HQ yet. */
export const hqAllianceSetupRequests = pgTable(
  "hq_alliance_setup_requests",
  {
    id: text("id").primaryKey(),
    tag: text("tag").notNull(),
    allianceName: text("alliance_name").notNull(),
    gameServerNumber: integer("game_server_number").notNull(),
    requesterHqUserId: text("requester_hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    requesterEmail: text("requester_email"),
    discordUserId: text("discord_user_id"),
    /** open | fulfilled | dismissed */
    status: text("status").notNull().default("open"),
    fulfilledAllianceId: text("fulfilled_alliance_id").references(
      () => alliances.id,
      { onDelete: "set null" },
    ),
    fulfilledByHqUserId: text("fulfilled_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    fulfilledAt: timestamp("fulfilled_at", { withTimezone: true }),
    resolutionNote: text("resolution_note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("hq_alliance_setup_requests_status_idx").on(table.status),
    index("hq_alliance_setup_requests_tag_status_idx").on(
      table.tag,
      table.status,
    ),
    index("hq_alliance_setup_requests_requester_tag_status_idx").on(
      table.requesterHqUserId,
      table.tag,
      table.status,
    ),
  ],
);

export const hqRosterLinkActionTokens = pgTable(
  "hq_roster_link_action_tokens",
  {
    id: text("id").primaryKey(),
    requestId: text("request_id")
      .notNull()
      .references(() => hqRosterLinkRequests.id, { onDelete: "cascade" }),
    /** accept | reject */
    action: text("action").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("hq_roster_link_action_tokens_token_hash_unique").on(
      table.tokenHash,
    ),
    index("hq_roster_link_action_tokens_request_id_idx").on(table.requestId),
  ],
);

export const hqAllianceJoinCodes = pgTable("hq_alliance_join_codes", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id")
    .notNull()
    .references(() => alliances.id, { onDelete: "cascade" }),
  roleId: text("role_id")
    .notNull()
    .references(() => roles.id, { onDelete: "restrict" }),
  codeHash: text("code_hash").notNull().unique(),
  codeHint: text("code_hint").notNull(),
  maxRedemptions: integer("max_redemptions").notNull(),
  redemptionCount: integer("redemption_count").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  adminLabel: text("admin_label"),
  /** When set, redeeming binds the user to claim this roster commander (UID step). */
  targetAshedMemberId: text("target_ashed_member_id"),
  createdByHqUserId: text("created_by_hq_user_id").references(
    () => hqUsers.id,
    { onDelete: "set null" },
  ),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const hqAllianceJoinCodeRedemptions = pgTable(
  "hq_alliance_join_code_redemptions",
  {
    id: text("id").primaryKey(),
    joinCodeId: text("join_code_id")
      .notNull()
      .references(() => hqAllianceJoinCodes.id, { onDelete: "cascade" }),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("hq_alliance_join_code_redemptions_join_user_unique").on(
      table.joinCodeId,
      table.hqUserId,
    ),
  ],
);

/** Immutable alliance rank history (R1–R5). Append-only. */
export const memberAllianceRankEvents = pgTable(
  "member_alliance_rank_events",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    ashedMemberId: text("ashed_member_id").notNull(),
    memberName: text("member_name").notNull(),
    allianceRank: integer("alliance_rank").notNull(),
    allianceRankTitle: text("alliance_rank_title"),
    effectiveDate: text("effective_date").notNull(),
    source: text("source").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    recordedByHqUserId: text("recorded_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    ashedSyncedAt: timestamp("ashed_synced_at", { withTimezone: true }),
  },
);

/**
 * Rejectable prompts when in-game rank crosses into/out of R4 vs HQ officer role.
 * One open nudge per (alliance, member, kind).
 */
export const memberRoleNudges = pgTable(
  "member_role_nudges",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    ashedMemberId: text("ashed_member_id").notNull(),
    hqUserId: text("hq_user_id").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    kind: text("kind").notNull(),
    fromRank: integer("from_rank"),
    toRank: integer("to_rank"),
    rankEventId: text("rank_event_id").references(
      () => memberAllianceRankEvents.id,
      { onDelete: "set null" },
    ),
    status: text("status").notNull().default("open"),
    resolvedByHqUserId: text("resolved_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("member_role_nudges_open_unique")
      .on(table.allianceId, table.ashedMemberId, table.kind)
      .where(sql`${table.status} = 'open'`),
    index("member_role_nudges_alliance_created_idx").on(
      table.allianceId,
      table.createdAt,
    ),
  ],
);

/** Append-only HQ RBAC role change history for an alliance membership. */
export const allianceMembershipRoleEvents = pgTable(
  "alliance_membership_role_events",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    fromRoleId: text("from_role_id").references(() => roles.id, {
      onDelete: "set null",
    }),
    toRoleId: text("to_role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    source: text("source").notNull(),
    actorHqUserId: text("actor_hq_user_id").references(() => hqUsers.id, {
      onDelete: "set null",
    }),
    nudgeId: text("nudge_id").references(() => memberRoleNudges.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("alliance_membership_role_events_alliance_created_idx").on(
      table.allianceId,
      table.createdAt,
    ),
  ],
);

const memberStatEventColumns = {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id")
    .notNull()
    .references(() => alliances.id, { onDelete: "cascade" }),
  ashedMemberId: text("ashed_member_id").notNull(),
  memberName: text("member_name").notNull(),
  recordedDate: text("recorded_date").notNull(),
  source: text("source").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  recordedByHqUserId: text("recorded_by_hq_user_id").references(
    () => hqUsers.id,
    { onDelete: "set null" },
  ),
};

/** Immutable profession level history (append-only). */
export const memberProfessionLevelEvents = pgTable(
  "member_profession_level_events",
  {
    ...memberStatEventColumns,
    value: integer("value").notNull(),
  },
);

/** Immutable in-game HQ level history (append-only). */
export const memberGameLevelEvents = pgTable("member_game_level_events", {
  ...memberStatEventColumns,
  value: integer("value").notNull(),
});

/** Immutable base power level history (append-only). */
export const memberPowerLevelEvents = pgTable("member_power_level_events", {
  ...memberStatEventColumns,
  value: text("value").notNull(),
});

/** Immutable total hero power history (append-only). */
export const memberTotalHeroPowerEvents = pgTable(
  "member_total_hero_power_events",
  {
    ...memberStatEventColumns,
    value: doublePrecision("value").notNull(),
  },
);

/** Immutable kills history (append-only). */
export const memberKillsEvents = pgTable("member_kills_events", {
  ...memberStatEventColumns,
  value: doublePrecision("value").notNull(),
});

/** Per-member commendations (mirrors Ashed Commendation entity). */
export const memberCommendations = pgTable("member_commendations", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id")
    .notNull()
    .references(() => alliances.id, { onDelete: "cascade" }),
  ashedMemberId: text("ashed_member_id").notNull(),
  memberName: text("member_name").notNull(),
  commendationType: text("commendation_type"),
  notes: text("notes"),
  recordedDate: text("recorded_date"),
  ashedCommendationId: text("ashed_commendation_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Per-member violations — expunge only, never delete. */
export const memberViolations = pgTable("member_violations", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id")
    .notNull()
    .references(() => alliances.id, { onDelete: "cascade" }),
  ashedMemberId: text("ashed_member_id").notNull(),
  memberName: text("member_name").notNull(),
  violationType: text("violation_type"),
  notes: text("notes"),
  recordedDate: text("recorded_date"),
  ashedViolationId: text("ashed_violation_id"),
  complianceEventId: text("compliance_event_id").unique(),
  expungedAt: timestamp("expunged_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * Reusable week templates: seven calendar-weekday slots, each a day rule.
 *
 * `alliance_id IS NULL` is an HQ preset — shared by every alliance, never
 * deleted, hidden per alliance through `train_rule_template_archives`.
 * Alliance-authored rows soft-delete with `archived_at` so days already
 * painted from them keep resolving.
 */
export const trainRuleTemplates = pgTable(
  "train_rule_templates",
  {
    id: text("id").primaryKey(),
    /** Null for HQ presets. */
    allianceId: text("alliance_id").references(() => alliances.id, {
      onDelete: "cascade",
    }),
    /** Set for HQ presets only; the i18n key for name and description. */
    presetKey: text("preset_key").unique(),
    name: text("name").notNull(),
    description: text("description"),
    /** `Record<WeekdayKey, DayRules>` — exactly seven Mon–Sun slots. */
    days: jsonb("days").notNull(),
    createdByHqUserId: text("created_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    /** Set when this row was copied from another alliance's shared template. */
    sourceTemplateId: text("source_template_id"),
    /** sha256 of the normalized share code. Null when not shared. */
    shareCodeHash: text("share_code_hash").unique(),
    /** Last four characters, so officers can recognize a code they sent. */
    shareCodeHint: text("share_code_hint"),
    sharedAt: timestamp("shared_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("train_rule_templates_alliance_name_unique")
      .on(table.allianceId, table.name)
      .where(isNull(table.archivedAt)),
  ],
);

/** Per-alliance hide of an HQ preset. Presets themselves are never deleted. */
export const trainRuleTemplateArchives = pgTable(
  "train_rule_template_archives",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    templateId: text("template_id")
      .notNull()
      .references(() => trainRuleTemplates.id, { onDelete: "cascade" }),
    archivedByHqUserId: text("archived_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("train_rule_template_archives_unique").on(
      table.allianceId,
      table.templateId,
    ),
  ],
);

export const trainWeekSchedules = pgTable(
  "train_week_schedules",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    /**
     * Monday of the calendar week. Normalized in the repository so an
     * alliance's display week-start preference can never repoint a schedule.
     */
    weekStart: text("week_start").notNull(),
    seasonKey: text("season_key"),
    /** Week preset applied to this week; null when days were painted ad hoc. */
    templateId: text("template_id").references(() => trainRuleTemplates.id, {
      onDelete: "set null",
    }),
    notes: text("notes"),
    isPivot: integer("is_pivot").notNull().default(0),
    /**
     * Week role stamped when a preset is applied: `push` (VS push /
     * competition) or `economy` (save / economy). Null when unmarked.
     * Read by `week_role_branch` rules on the following week.
     */
    weekRole: text("week_role").$type<"push" | "economy" | null>(),
    /** 1 or 2. Each track keeps its own week template. */
    track: integer("track").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("train_week_schedules_alliance_week_track_unique").on(
      table.allianceId,
      table.weekStart,
      table.track,
    ),
    check(
      "train_week_schedules_track_check",
      sql`${table.track} in (1, 2)`,
    ),
    check(
      "train_week_schedules_week_role_check",
      sql`${table.weekRole} is null or ${table.weekRole} in ('push', 'economy')`,
    ),
  ],
);

export const trainDayConfigs = pgTable(
  "train_day_configs",
  {
    id: text("id").primaryKey(),
    weekScheduleId: text("week_schedule_id").references(
      () => trainWeekSchedules.id,
      { onDelete: "cascade" },
    ),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    /** `ConductorRule | null` — null is free choice, not "unset". */
    conductorRule: jsonb("conductor_rule"),
    /** `VipRule | null` — null is the conductor's free pick. */
    vipRule: jsonb("vip_rule"),
    /** Which template painted this day. Provenance only — never a draw input. */
    sourceTemplateId: text("source_template_id").references(
      () => trainRuleTemplates.id,
      { onDelete: "set null" },
    ),
    isOverride: integer("is_override").notNull().default(0),
    /** 1 or 2. Existing rows stay on track 1. */
    track: integer("track").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("train_day_configs_alliance_date_track_unique").on(
      table.allianceId,
      table.date,
      table.track,
    ),
    check("train_day_configs_track_check", sql`${table.track} in (1, 2)`),
  ],
);

export const trainConductorRecords = pgTable(
  "train_conductor_records",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    /** 1 or 2. One conductor ritual per track per day. */
    track: integer("track").notNull().default(1),
    seasonKey: text("season_key"),
    conductorMemberId: text("conductor_member_id"),
    conductorMemberName: text("conductor_member_name"),
    conductorRankEventId: text("conductor_rank_event_id").references(
      () => memberAllianceRankEvents.id,
      { onDelete: "set null" },
    ),
    vipMemberId: text("vip_member_id"),
    vipMemberName: text("vip_member_name"),
    /**
     * 1..N rank drawn via numbered-spin fallback when scores were not yet
     * uploaded. Auto-backfilled once scores arrive if the slot is still null.
     */
    conductorNumberedRank: integer("conductor_numbered_rank"),
    conductorNumberedPoolSize: integer("conductor_numbered_pool_size"),
    vipNumberedRank: integer("vip_numbered_rank"),
    vipNumberedPoolSize: integer("vip_numbered_pool_size"),
    /**
     * 1 when officers recorded that this train departed with no VIP.
     * Distinct from a VIP selection rule: the seat is always recorded,
     * either as a member or as this explicit absence.
     */
    noVip: integer("no_vip").notNull().default(0),
    vipRankEventId: text("vip_rank_event_id").references(
      () => memberAllianceRankEvents.id,
      { onDelete: "set null" },
    ),
    guardianIsVip: integer("guardian_is_vip").notNull().default(0),
    /**
     * Permanent history of the mechanism strings this ritual ran under.
     * Retained after the rule migration — new code reads `conductorRule` /
     * `vipRule`, but past conductors must stay auditable as recorded.
     */
    conductorMechanism: text("conductor_mechanism"),
    vipMechanism: text("vip_mechanism"),
    conductorRule: jsonb("conductor_rule"),
    vipRule: jsonb("vip_rule"),
    dayConfigId: text("day_config_id").references(() => trainDayConfigs.id, {
      onDelete: "set null",
    }),
    /** Immutable `train_event_draws` receipts when the draw used event scores. */
    conductorEventDrawId: text("conductor_event_draw_id").references(
      () => trainEventDraws.id,
      { onDelete: "set null" },
    ),
    vipEventDrawId: text("vip_event_draw_id").references(
      () => trainEventDraws.id,
      { onDelete: "set null" },
    ),
    substituteForMemberId: text("substitute_for_member_id"),
    substituteForMemberName: text("substitute_for_member_name"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedByHqUserId: text("locked_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    /**
     * 1 when an officer confirmed a manual-pick eligibility override
     * (already awarded this generation, not in pool, or rank-ineligible).
     */
    conductorEligibilityOverridden: integer(
      "conductor_eligibility_overridden",
    )
      .notNull()
      .default(0),
    conductorEligibilityOverriddenAt: timestamp(
      "conductor_eligibility_overridden_at",
      { withTimezone: true },
    ),
    conductorEligibilityOverriddenByHqUserId: text(
      "conductor_eligibility_overridden_by_hq_user_id",
    ).references(() => hqUsers.id, { onDelete: "set null" }),
    /**
     * awaiting_scores | pending_confirmation | confirmed | forfeited | fallback_r4
     */
    conductorNominationStatus: text("conductor_nomination_status"),
    /** score_upload | scheduled_reset | manual */
    nominationTrigger: text("nomination_trigger"),
    nominatedAt: timestamp("nominated_at", { withTimezone: true }),
    conductorConfirmedAt: timestamp("conductor_confirmed_at", {
      withTimezone: true,
    }),
    conductorConfirmedByHqUserId: text(
      "conductor_confirmed_by_hq_user_id",
    ).references(() => hqUsers.id, { onDelete: "set null" }),
    confirmationDeadlineAt: timestamp("confirmation_deadline_at", {
      withTimezone: true,
    }),
    /** 0 = primary nominee; 1–3 = successors. */
    successorAttempt: integer("successor_attempt").notNull().default(0),
    successionSnapshot: jsonb("succession_snapshot").$type<
      Array<{ memberId: string; memberName: string; rank?: number | null }>
    >(),
    discordNominationMentionedAt: timestamp(
      "discord_nomination_mentioned_at",
      { withTimezone: true },
    ),
    discordDepartingSoonAt: timestamp("discord_departing_soon_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("train_conductor_records_alliance_date_track_unique").on(
      table.allianceId,
      table.date,
      table.track,
    ),
    check(
      "train_conductor_records_track_check",
      sql`${table.track} in (1, 2)`,
    ),
  ],
);

export const conductorPoolEntries = pgTable(
  "conductor_pool_entries",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    poolType: text("pool_type").notNull(),
    generation: integer("generation").notNull().default(1),
    memberId: text("member_id").notNull(),
    memberName: text("member_name").notNull(),
    allianceRank: integer("alliance_rank"),
    sequencePosition: integer("sequence_position"),
    ticketCount: integer("ticket_count"),
    priorDayVsScore: integer("prior_day_vs_score"),
    selectedAt: timestamp("selected_at", { withTimezone: true }),
    selectedForDate: text("selected_for_date"),
    /** Which train track consumed this generation slot. Null until claimed. */
    selectedForTrack: integer("selected_for_track"),
    /**
     * Set when an officer forfeits this generation slot. The member stays
     * out of the draw until unskipped or the next generation.
     */
    skippedAt: timestamp("skipped_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("conductor_pool_entries_unique").on(
      table.allianceId,
      table.poolType,
      table.generation,
      table.memberId,
    ),
  ],
);

/**
 * Members kept out of a depleting pool until an officer releases the skip.
 * Survives generation reseeds. Scoped to one pool type, not every train rule.
 */
export const conductorPoolPermanentSkips = pgTable(
  "conductor_pool_permanent_skips",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    poolType: text("pool_type").notNull(),
    memberId: text("member_id").notNull(),
    memberName: text("member_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdByHqUserId: text("created_by_hq_user_id"),
  },
  (table) => [
    unique("conductor_pool_permanent_skips_unique").on(
      table.allianceId,
      table.poolType,
      table.memberId,
    ),
  ],
);

/**
 * Day-scoped exclusions for non-deterministic conductor spins (Top VS/VR N>1,
 * R3 / heavy-hitter lottery, Price Is Freight). Keyed by calendar date so
 * eligibility resets at the next server day — not part of long-running
 * R3 / R4+ depleting generations.
 */
export const trainDaySpinExclusions = pgTable(
  "train_day_spin_exclusions",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    /** 1 or 2. A wheel exclusion on one train does not exclude the other. */
    track: integer("track").notNull().default(1),
    memberId: text("member_id").notNull(),
    memberName: text("member_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("train_day_spin_exclusions_unique").on(
      table.allianceId,
      table.date,
      table.track,
      table.memberId,
    ),
    index("train_day_spin_exclusions_alliance_date_idx").on(
      table.allianceId,
      table.date,
      table.track,
    ),
    check(
      "train_day_spin_exclusions_track_check",
      sql`${table.track} in (1, 2)`,
    ),
  ],
);

export const inventoryItems = pgTable("inventory_item", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  imageUrl: text("image_url"),
  trainValue: integer("train_value").notNull().default(0),
});

export const trains = pgTable(
  "train",
  {
    id: text("id").primaryKey(),
    conductorRecordId: text("conductor_record_id")
      .notNull()
      .references(() => trainConductorRecords.id, { onDelete: "cascade" }),
    cargoValueScore: integer("cargo_value_score").notNull().default(0),
    tradeContractsSpent: integer("trade_contracts_spent").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("train_conductor_record_unique").on(table.conductorRecordId),
  ],
);

export const trainCars = pgTable(
  "train_car",
  {
    id: text("id").primaryKey(),
    trainId: text("train_id")
      .notNull()
      .references(() => trains.id, { onDelete: "cascade" }),
    carNumber: integer("car_number").notNull(),
  },
  (table) => [
    unique("train_car_train_number_unique").on(table.trainId, table.carNumber),
  ],
);

export const trainCarCargoItems = pgTable(
  "train_car_cargo_item",
  {
    id: text("id").primaryKey(),
    trainCarId: text("train_car_id")
      .notNull()
      .references(() => trainCars.id, { onDelete: "cascade" }),
    slotNumber: integer("slot_number").notNull(),
    inventoryItemId: text("inventory_item_id").references(
      () => inventoryItems.id,
      { onDelete: "set null" },
    ),
    quantity: integer("quantity").notNull().default(0),
  },
  (table) => [
    unique("train_car_cargo_item_slot_unique").on(
      table.trainCarId,
      table.slotNumber,
    ),
  ],
);

export const trainCargoSnapshots = pgTable("train_cargo_snapshot", {
  id: text("id").primaryKey(),
  conductorRecordId: text("conductor_record_id")
    .notNull()
    .references(() => trainConductorRecords.id, { onDelete: "cascade" }),
  snapshotIndex: integer("snapshot_index").notNull(),
  cargoValueScore: integer("cargo_value_score").notNull().default(0),
  tradeContractsSpentCumulative: integer("trade_contracts_spent_cumulative")
    .notNull()
    .default(0),
  capturedAt: timestamp("captured_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const trainCargoSnapshotCars = pgTable(
  "train_cargo_snapshot_car",
  {
    id: text("id").primaryKey(),
    snapshotId: text("snapshot_id")
      .notNull()
      .references(() => trainCargoSnapshots.id, { onDelete: "cascade" }),
    carNumber: integer("car_number").notNull(),
  },
  (table) => [
    unique("train_cargo_snapshot_car_unique").on(
      table.snapshotId,
      table.carNumber,
    ),
  ],
);

export const trainCargoSnapshotCarItems = pgTable(
  "train_cargo_snapshot_car_item",
  {
    id: text("id").primaryKey(),
    snapshotCarId: text("snapshot_car_id")
      .notNull()
      .references(() => trainCargoSnapshotCars.id, { onDelete: "cascade" }),
    slotNumber: integer("slot_number").notNull(),
    inventoryItemId: text("inventory_item_id").references(
      () => inventoryItems.id,
      { onDelete: "set null" },
    ),
    quantity: integer("quantity").notNull().default(0),
  },
  (table) => [
    unique("train_cargo_snapshot_car_item_slot_unique").on(
      table.snapshotCarId,
      table.slotNumber,
    ),
  ],
);

export const trainPlunderEvents = pgTable("train_plunder_event", {
  id: text("id").primaryKey(),
  conductorRecordId: text("conductor_record_id")
    .notNull()
    .references(() => trainConductorRecords.id, { onDelete: "cascade" }),
  plunderNumber: integer("plunder_number").notNull(),
  plunderedAt: timestamp("plundered_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const trainPlunderEventItems = pgTable("train_plunder_event_item", {
  id: text("id").primaryKey(),
  plunderEventId: text("plunder_event_id")
    .notNull()
    .references(() => trainPlunderEvents.id, { onDelete: "cascade" }),
  inventoryItemId: text("inventory_item_id")
    .notNull()
    .references(() => inventoryItems.id, { onDelete: "restrict" }),
  quantity: integer("quantity").notNull(),
  trainCarNumber: integer("train_car_number"),
});

export const trainRiders = pgTable("train_rider", {
  id: text("id").primaryKey(),
  conductorRecordId: text("conductor_record_id")
    .notNull()
    .references(() => trainConductorRecords.id, { onDelete: "cascade" }),
  memberId: text("member_id").notNull(),
  memberName: text("member_name").notNull(),
  carNumber: integer("car_number").notNull(),
  boardingResult: text("boarding_result"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const trainRiderCargoItems = pgTable("train_rider_cargo_item", {
  id: text("id").primaryKey(),
  riderId: text("rider_id")
    .notNull()
    .references(() => trainRiders.id, { onDelete: "cascade" }),
  inventoryItemId: text("inventory_item_id")
    .notNull()
    .references(() => inventoryItems.id, { onDelete: "restrict" }),
  quantity: integer("quantity").notNull(),
  wasPlundered: integer("was_plundered").notNull().default(0),
});

export type AllianceMember = typeof allianceMembers.$inferSelect;
export type MemberAllianceTenure = typeof memberAllianceTenure.$inferSelect;
export type Commander = typeof commanders.$inferSelect;
export type HqUserCommander = typeof hqUserCommanders.$inferSelect;
export type CommanderAllianceMembership =
  typeof commanderAllianceMemberships.$inferSelect;
export type HqInvite = typeof hqInvites.$inferSelect;
export type HqRosterLinkRequest = typeof hqRosterLinkRequests.$inferSelect;
export type HqMemberOnboardingReview =
  typeof hqMemberOnboardingReviews.$inferSelect;
export type HqRosterLinkActionToken =
  typeof hqRosterLinkActionTokens.$inferSelect;
export type HqAllianceJoinCode = typeof hqAllianceJoinCodes.$inferSelect;
export type HqAllianceJoinCodeRedemption =
  typeof hqAllianceJoinCodeRedemptions.$inferSelect;
export type MemberAllianceRankEvent =
  typeof memberAllianceRankEvents.$inferSelect;
export type MemberRoleNudge = typeof memberRoleNudges.$inferSelect;
export type AllianceMembershipRoleEvent =
  typeof allianceMembershipRoleEvents.$inferSelect;
export type TrainWeekSchedule = typeof trainWeekSchedules.$inferSelect;
export type TrainDayConfig = typeof trainDayConfigs.$inferSelect;
export type TrainConductorRecord = typeof trainConductorRecords.$inferSelect;
export type ConductorPoolEntry = typeof conductorPoolEntries.$inferSelect;
export type TrainDaySpinExclusion = typeof trainDaySpinExclusions.$inferSelect;
export type InventoryItem = typeof inventoryItems.$inferSelect;
export type Train = typeof trains.$inferSelect;
export type TrainCar = typeof trainCars.$inferSelect;
export type TrainCarCargoItem = typeof trainCarCargoItems.$inferSelect;
export type TrainCargoSnapshot = typeof trainCargoSnapshots.$inferSelect;
export type TrainPlunderEvent = typeof trainPlunderEvents.$inferSelect;
export type TrainRider = typeof trainRiders.$inferSelect;

// ---------------------------------------------------------------------------
// Experiment platform
// ---------------------------------------------------------------------------

export type ExtractionConfig = {
  mode: "scene" | "fps";
  sceneThreshold?: number;
  sampleFps?: number;
};

export const parseConfigs = pgTable("parse_configs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** Machine key used in analytics grouping, e.g. "scene_0.33" */
  passKey: text("pass_key").notNull(),
  description: text("description"),
  configJson: jsonb("config_json").$type<ExtractionConfig>().notNull(),
  /** draft | active | archived */
  status: text("status").notNull().default("draft"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  createdByUserId: text("created_by_user_id").references(() => hqUsers.id, {
    onDelete: "set null",
  }),
});

export const experimentCampaigns = pgTable("experiment_campaigns", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  hypothesis: text("hypothesis"),
  /** Required. Must match a known hqEvents.scoreTarget value. */
  scoreTarget: text("score_target").notNull(),
  /** null = all boards within the scoreTarget */
  boardKey: text("board_key"),
  /** draft | active | paused | concluded */
  status: text("status").notNull().default("draft"),
  /** 1–100: % of eligible uploads that enter this experiment */
  trafficPercent: integer("traffic_percent").notNull().default(100),
  startedAt: timestamp("started_at", { withTimezone: true }),
  concludedAt: timestamp("concluded_at", { withTimezone: true }),
  conclusion: text("conclusion"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  createdByUserId: text("created_by_user_id").references(() => hqUsers.id, {
    onDelete: "set null",
  }),
});

export const experimentArms = pgTable("experiment_arms", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => experimentCampaigns.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  isControl: boolean("is_control").notNull().default(false),
  /** null = control arm uses standing production primary (assignment / default) */
  configId: text("config_id").references(() => parseConfigs.id, {
    onDelete: "set null",
  }),
  /** Relative weight for arm assignment within the campaign */
  trafficWeight: integer("traffic_weight").notNull().default(50),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * Production primary-pass overrides. Maps (scoreTarget, boardKey) → parseConfig.
 * Unique constraint enforced at the DB level. Null scoreTarget = global default.
 */
export const configAssignments = pgTable("config_assignments", {
  id: text("id").primaryKey(),
  scoreTarget: text("score_target"),
  boardKey: text("board_key"),
  configId: text("config_id")
    .notNull()
    .references(() => parseConfigs.id, { onDelete: "restrict" }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  createdByUserId: text("created_by_user_id").references(() => hqUsers.id, {
    onDelete: "set null",
  }),
});

export type ParseConfig = typeof parseConfigs.$inferSelect;
export type ExperimentCampaign = typeof experimentCampaigns.$inferSelect;
export type ExperimentArm = typeof experimentArms.$inferSelect;
export type ConfigAssignment = typeof configAssignments.$inferSelect;

/** Append-only tandem OCR eval rows (Ashed primary vs native shadow). */
export const ocrEvalSnapshots = pgTable("ocr_eval_snapshots", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  primaryJobId: text("primary_job_id").notNull(),
  shadowJobId: text("shadow_job_id").notNull(),
  scoreTarget: text("score_target"),
  boardKey: text("board_key"),
  hqEventId: text("hq_event_id"),
  primaryEngine: text("primary_engine").notNull(),
  shadowEngine: text("shadow_engine").notNull(),
  nativePassKey: text("native_pass_key"),
  experimentCampaignId: text("experiment_campaign_id"),
  experimentArmId: text("experiment_arm_id"),
  metricsJson: jsonb("metrics_json").notNull(),
  shadowTotalMs: integer("shadow_total_ms"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type OcrEvalSnapshot = typeof ocrEvalSnapshots.$inferSelect;

/** Alliance event upload reminder schedule (EUR). */
export const eurScheduleRules = pgTable(
  "eur_schedule_rules",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    scoreTarget: text("score_target"),
    customLabel: text("custom_label"),
    scheduleKind: text("schedule_kind").notNull(),
    weeklySlots: jsonb("weekly_slots"),
    intervalDays: integer("interval_days"),
    anchorTimeSt: text("anchor_time_st"),
    reminderDelayMinutes: integer("reminder_delay_minutes").notNull().default(60),
    active: integer("active").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
);

export const eurOccurrences = pgTable(
  "eur_occurrences",
  {
    id: text("id").primaryKey(),
    scheduleRuleId: text("schedule_rule_id")
      .notNull()
      .references(() => eurScheduleRules.id, { onDelete: "cascade" }),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    scoreTarget: text("score_target"),
    customLabel: text("custom_label"),
    occurrenceDate: text("occurrence_date").notNull(),
    scheduledStartAt: timestamp("scheduled_start_at", { withTimezone: true })
      .notNull(),
    reminderAt: timestamp("reminder_at", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("open"),
    satisfiedAt: timestamp("satisfied_at", { withTimezone: true }),
    satisfiedByJobId: text("satisfied_by_job_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("eur_occurrences_rule_start_unique").on(
      table.scheduleRuleId,
      table.scheduledStartAt,
    ),
  ],
);

export const eurUserSubscriptions = pgTable(
  "eur_user_subscriptions",
  {
    id: text("id").primaryKey(),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    scoreTarget: text("score_target").notNull(),
    cadence: text("cadence").notNull(),
    cadenceConfig: jsonb("cadence_config"),
    reminderDelayMinutes: integer("reminder_delay_minutes").notNull().default(0),
    nextDueAt: timestamp("next_due_at", { withTimezone: true }),
    active: integer("active").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("eur_user_subscriptions_user_alliance_target").on(
      table.hqUserId,
      table.allianceId,
      table.scoreTarget,
    ),
  ],
);

export const inboxReminderItems = pgTable("inbox_reminder_items", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id")
    .notNull()
    .references(() => alliances.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  body: text("body"),
  href: text("href"),
  scoreTarget: text("score_target"),
  resourceId: text("resource_id"),
  eurOccurrenceId: text("eur_occurrence_id").references(
    () => eurOccurrences.id,
    { onDelete: "cascade" },
  ),
  eurSubscriptionId: text("eur_subscription_id").references(
    () => eurUserSubscriptions.id,
    { onDelete: "cascade" },
  ),
  captureEventId: text("capture_event_id"),
  /** When set, item is only visible after this timestamp. */
  visibleAfter: timestamp("visible_after", { withTimezone: true }),
  /** When set, item is only visible to sessions with this permission. */
  requiredPermission: text("required_permission"),
  active: integer("active").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Daily alliance analytics snapshots (link progress, THP, donations). */
export const allianceDailySnapshots = pgTable(
  "alliance_daily_snapshots",
  {
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    recordedDate: text("recorded_date").notNull(),
    activeMemberCount: integer("active_member_count").notNull().default(0),
    linkedCount: integer("linked_count").notNull().default(0),
    unlinkedCount: integer("unlinked_count").notNull().default(0),
    thpTotal: doublePrecision("thp_total"),
    thpP50: doublePrecision("thp_p50"),
    thpP90: doublePrecision("thp_p90"),
    thpP99: doublePrecision("thp_p99"),
    donationTotal: doublePrecision("donation_total"),
    donationP50: doublePrecision("donation_p50"),
    donationP90: doublePrecision("donation_p90"),
    donationP99: doublePrecision("donation_p99"),
    computedAt: timestamp("computed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.allianceId, table.recordedDate] }),
  ],
);

export const inboxReminderDismissals = pgTable(
  "inbox_reminder_dismissals",
  {
    id: text("id").primaryKey(),
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    itemId: text("item_id")
      .notNull()
      .references(() => inboxReminderItems.id, { onDelete: "cascade" }),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("inbox_reminder_dismissals_user_item").on(
      table.hqUserId,
      table.itemId,
    ),
  ],
);

export type EurScheduleRule = typeof eurScheduleRules.$inferSelect;
export type EurOccurrence = typeof eurOccurrences.$inferSelect;
export type EurUserSubscription = typeof eurUserSubscriptions.$inferSelect;
export type InboxReminderItem = typeof inboxReminderItems.$inferSelect;

// ---------------------------------------------------------------------------
// Regular events — Discord / HQ start reminders (not EUR upload reminders)
// ---------------------------------------------------------------------------

export const regularEventScheduleRules = pgTable(
  "regular_event_schedule_rules",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    eventKey: text("event_key").notNull(),
    scheduleKind: text("schedule_kind").notNull(),
    weeklySlots: jsonb("weekly_slots"),
    oneShotDates: jsonb("one_shot_dates"),
    biweeklyPhaseMonday: text("biweekly_phase_monday"),
    intervalDays: integer("interval_days"),
    anchorTimeSt: text("anchor_time_st"),
    announceLeadMinutes: integer("announce_lead_minutes")
      .notNull()
      .default(60),
    active: integer("active").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("regular_event_schedule_rules_alliance_event_unique").on(
      table.allianceId,
      table.eventKey,
    ),
  ],
);

export const regularEventOccurrences = pgTable(
  "regular_event_occurrences",
  {
    id: text("id").primaryKey(),
    scheduleRuleId: text("schedule_rule_id")
      .notNull()
      .references(() => regularEventScheduleRules.id, { onDelete: "cascade" }),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    eventKey: text("event_key").notNull(),
    occurrenceDate: text("occurrence_date").notNull(),
    scheduledStartAt: timestamp("scheduled_start_at", { withTimezone: true })
      .notNull(),
    announceAt: timestamp("announce_at", { withTimezone: true }).notNull(),
    discordAnnouncedAt: timestamp("discord_announced_at", {
      withTimezone: true,
    }),
    uploadRemindedAt: timestamp("upload_reminded_at", {
      withTimezone: true,
    }),
    scheduleRemindedAt: timestamp("schedule_reminded_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("regular_event_occurrences_alliance_event_date_unique").on(
      table.allianceId,
      table.eventKey,
      table.occurrenceDate,
    ),
  ],
);

export type RegularEventScheduleRule =
  typeof regularEventScheduleRules.$inferSelect;
export type RegularEventOccurrence =
  typeof regularEventOccurrences.$inferSelect;

// ---------------------------------------------------------------------------
// Battle plan — territory capture scheduling
// ---------------------------------------------------------------------------

export const battlePlanSettings = pgTable("battle_plan_settings", {
  allianceId: text("alliance_id")
    .primaryKey()
    .references(() => alliances.id, { onDelete: "cascade" }),
  defaultCapturePolicy: text("default_capture_policy")
    .notNull()
    .default("peace"),
  planRevision: integer("plan_revision").notNull().default(0),
  discordReportsEnabled: integer("discord_reports_enabled").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const battlePlanCaptureEvents = pgTable(
  "battle_plan_capture_events",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    /** Discriminator: capture (default) or bank drop. */
    eventType: text("event_type").notNull().default("capture"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    serverCalendarDate: text("server_calendar_date").notNull(),
    territoryType: text("territory_type").notNull(),
    iconPreset: text("icon_preset"),
    capturePolicy: text("capture_policy"),
    notes: text("notes"),
    status: text("status").notNull().default("scheduled"),
    /** Optional FK when event_type is drop. */
    bankId: text("bank_id"),
    /** Optional target stronghold coordinates for auto-bank creation. */
    gameServerNumber: integer("game_server_number"),
    coordX: integer("coord_x"),
    coordY: integer("coord_y"),
    level: integer("level"),
    /** Set when the pre-capture Discord announcement was sent. */
    discordAnnouncedAt: timestamp("discord_announced_at", {
      withTimezone: true,
    }),
    createdByHqUserId: text("created_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("battle_plan_capture_events_alliance_date_idx").on(
      table.allianceId,
      table.serverCalendarDate,
    ),
    index("battle_plan_capture_events_alliance_scheduled_idx").on(
      table.allianceId,
      table.scheduledAt,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Bank management — Season 5 Bank Strongholds + deposit slips
// ---------------------------------------------------------------------------

export const banks = pgTable(
  "banks",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    gameServerNumber: integer("game_server_number").notNull(),
    coordX: integer("coord_x").notNull(),
    coordY: integer("coord_y").notNull(),
    level: integer("level").notNull(),
    capturedAt: timestamp("captured_at", { withTimezone: true }),
    protectionExpiresAt: timestamp("protection_expires_at", {
      withTimezone: true,
    }),
    /** Last protection milestone (hours remaining) announced to Discord. */
    discordProtectionLastMilestone: integer(
      "discord_protection_last_milestone",
    ),
    dropByAt: timestamp("drop_by_at", { withTimezone: true }),
    /** When HQ marked this bank abandoned (City List archive-missing or officer action). */
    abandonedAt: timestamp("abandoned_at", { withTimezone: true }),
    depositPolicy: text("deposit_policy"),
    priorCaptureCount: integer("prior_capture_count").notNull().default(0),
    currentDepositCount: integer("current_deposit_count"),
    currentDepositValue: doublePrecision("current_deposit_value"),
    /** When this bank's City List deposit count/value was last imported. */
    cityListSnapshotAt: timestamp("city_list_snapshot_at", {
      withTimezone: true,
    }),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("banks_alliance_server_coords_unique").on(
      table.allianceId,
      table.gameServerNumber,
      table.coordX,
      table.coordY,
    ),
    index("banks_alliance_id_idx").on(table.allianceId),
  ],
);

export const bankDepositSlips = pgTable(
  "bank_deposit_slips",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    bankId: text("bank_id")
      .notNull()
      .references(() => banks.id, { onDelete: "cascade" }),
    depositAt: timestamp("deposit_at", { withTimezone: true }).notNull(),
    termDays: integer("term_days").notNull(),
    maturesAt: timestamp("matures_at", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("locked"),
    outcomeAt: timestamp("outcome_at", { withTimezone: true }),
    amount: integer("amount").notNull(),
    outcomeAmount: integer("outcome_amount"),
    depositAllianceTag: text("deposit_alliance_tag"),
    depositAllianceId: text("deposit_alliance_id").references(
      () => alliances.id,
      { onDelete: "set null" },
    ),
    commanderName: text("commander_name").notNull(),
    commanderId: text("commander_id").references(() => commanders.id, {
      onDelete: "set null",
    }),
    /**
     * Roster row for the depositor when OCR identity resolves to a known
     * alliance member. Enables filtered "my deposits" queries later.
     */
    allianceMemberId: text("alliance_member_id").references(
      () => allianceMembers.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("bank_deposit_slips_bank_status_idx").on(table.bankId, table.status),
    index("bank_deposit_slips_alliance_matures_idx").on(
      table.allianceId,
      table.maturesAt,
    ),
    index("bank_deposit_slips_alliance_member_id_idx").on(
      table.allianceMemberId,
    ),
  ],
);

export type BattlePlanSettings = typeof battlePlanSettings.$inferSelect;
export type BattlePlanCaptureEvent =
  typeof battlePlanCaptureEvents.$inferSelect;
export type Bank = typeof banks.$inferSelect;
export type BankDepositSlip = typeof bankDepositSlips.$inferSelect;

// ---------------------------------------------------------------------------
// War Leader Support — profession pairing system
// ---------------------------------------------------------------------------

/** One WL team per (alliance, WL commander). Created on first Eng assignment. */
export const wlTeams = pgTable(
  "wl_teams",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    wlCommanderId: text("wl_commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("wl_teams_alliance_wl_unique").on(table.allianceId, table.wlCommanderId),
  ],
);

/** Engineer assignments to a WL team, including optional UTC coverage window. */
export const wlEngAssignments = pgTable(
  "wl_eng_assignments",
  {
    id: text("id").primaryKey(),
    wlTeamId: text("wl_team_id")
      .notNull()
      .references(() => wlTeams.id, { onDelete: "cascade" }),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    engCommanderId: text("eng_commander_id")
      .notNull()
      .references(() => commanders.id, { onDelete: "cascade" }),
    /** active | dismissed | self_removed */
    status: text("status").notNull().default("active"),
    /** UTC hour (0–23) when this Eng starts their Win-Win coverage shift. */
    coverageStartHour: integer("coverage_start_hour"),
    /** UTC hour (0–23) when this Eng ends their Win-Win coverage shift. */
    coverageEndHour: integer("coverage_end_hour"),
    assignedAt: timestamp("assigned_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    dismissedByCommanderId: text("dismissed_by_commander_id").references(
      () => commanders.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("wl_eng_assignments_team_eng_unique").on(
      table.wlTeamId,
      table.engCommanderId,
    ),
    index("wl_eng_assignments_alliance_idx").on(table.allianceId),
    index("wl_eng_assignments_eng_idx").on(table.engCommanderId),
  ],
);

/** Append-only activity log powering the officer profession feed. */
export const wlTeamEvents = pgTable(
  "wl_team_events",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    wlTeamId: text("wl_team_id").references(() => wlTeams.id, {
      onDelete: "set null",
    }),
    /** eng_assigned | eng_dismissed | eng_self_removed | more_engs_requested | profession_switched */
    eventKind: text("event_kind").notNull(),
    actorCommanderId: text("actor_commander_id").references(
      () => commanders.id,
      { onDelete: "set null" },
    ),
    subjectCommanderId: text("subject_commander_id").references(
      () => commanders.id,
      { onDelete: "set null" },
    ),
    detailsJson: jsonb("details_json").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("wl_team_events_alliance_created_idx").on(
      table.allianceId,
      table.createdAt,
    ),
  ],
);

/** Discord channels registered by officers for live profession table announcements. */
export const professionChannels = pgTable(
  "profession_channels",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    guildId: text("guild_id").notNull(),
    channelId: text("channel_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("profession_channels_alliance_guild_unique").on(
      table.allianceId,
      table.guildId,
    ),
  ],
);

export type WlTeam = typeof wlTeams.$inferSelect;
export type WlEngAssignment = typeof wlEngAssignments.$inferSelect;
export type WlTeamEvent = typeof wlTeamEvents.$inferSelect;
export type ProfessionChannel = typeof professionChannels.$inferSelect;

export const bankDepositProjections = pgTable(
  "bank_deposit_projections",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    bankId: text("bank_id").references(() => banks.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    notes: text("notes"),
    asOf: timestamp("as_of", { withTimezone: true }).notNull(),
    horizonHours: integer("horizon_hours").notNull(),
    stepHours: integer("step_hours").notNull().default(1),
    createdByHqUserId: text("created_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    assumptionsJson: jsonb("assumptions_json").$type<Record<string, unknown>>(),
    pointsJson: jsonb("points_json").$type<unknown>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("bank_deposit_projections_alliance_created_idx").on(
      table.allianceId,
      table.createdAt,
    ),
    index("bank_deposit_projections_bank_created_idx").on(
      table.bankId,
      table.createdAt,
    ),
  ],
);

export type BankDepositProjection = typeof bankDepositProjections.$inferSelect;

/** Self-reported Last War store gold-brick gift receipts (prize spend ledger). */
export const commanderStoreDonationReceipts = pgTable(
  "commander_store_donation_receipts",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    donorHqUserId: text("donor_hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    recipientAshedMemberId: text("recipient_ashed_member_id").notNull(),
    recipientDisplayName: text("recipient_display_name"),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    purchasedAt: timestamp("purchased_at", { withTimezone: true }).notNull(),
    note: text("note"),
    tipLinkId: text("tip_link_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("csdr_alliance_purchased_idx").on(table.allianceId, table.purchasedAt),
    index("csdr_alliance_donor_purchased_idx").on(
      table.allianceId,
      table.donorHqUserId,
      table.purchasedAt,
    ),
  ],
);

/** Shareable tip-jar short codes → Last War store launch for the owner commander. */
export const commanderStoreTipLinks = pgTable(
  "commander_store_tip_links",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    ashedMemberId: text("ashed_member_id").notNull(),
    ownerHqUserId: text("owner_hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    codeHint: text("code_hint").notNull(),
    displayNameSnapshot: text("display_name_snapshot"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("cstl_code_unique").on(table.code),
    index("cstl_alliance_member_idx").on(table.allianceId, table.ashedMemberId),
  ],
);

export type CommanderStoreDonationReceipt =
  typeof commanderStoreDonationReceipts.$inferSelect;
export type CommanderStoreTipLink = typeof commanderStoreTipLinks.$inferSelect;

// ---------------------------------------------------------------------------
// Member time-off calendar
// ---------------------------------------------------------------------------

export const memberTimeOff = pgTable(
  "member_time_off",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    ashedMemberId: text("ashed_member_id").notNull(),
    memberName: text("member_name").notNull(),
    /** Inclusive server calendar dates (YYYY-MM-DD). */
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    notes: text("notes"),
    /** full_away | limited | minimums | hit_and_miss */
    availability: text("availability").notNull().default("full_away"),
    /** planned | officer_marked | unexpected */
    entryKind: text("entry_kind").notNull().default("planned"),
    /** discord | web | officer */
    source: text("source").notNull(),
    createdByHqUserId: text("created_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    createdByDiscordUserId: text("created_by_discord_user_id"),
    version: integer("version").notNull().default(0),
    globalAbsence: boolean("global_absence").notNull().default(false),
    activityScope: text("activity_scope").notNull().default("all"),
    syncStatus: text("sync_status").notNull().default("local"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    noticeVerified: boolean("notice_verified").notNull().default(true),
    privateNotesOwned: boolean("private_notes_owned").notNull().default(false),
    requestKey: text("request_key").unique(),
    requestHash: text("request_hash"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("member_time_off_alliance_start_idx").on(
      table.allianceId,
      table.startDate,
    ),
    index("member_time_off_alliance_member_idx").on(
      table.allianceId,
      table.ashedMemberId,
    ),
  ],
);

export const memberTimeOffRevisions = pgTable(
  "member_time_off_revisions",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id").notNull().references(() => memberTimeOff.id, { onDelete: "restrict" }),
    allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    snapshot: jsonb("snapshot").$type<{
      startDate: string;
      endDate: string;
      entryKind: "planned" | "officer_marked" | "unexpected";
      globalAbsence: boolean;
      cancelled: boolean;
      activityScope?: "vs" | "donation" | "all";
    }>().notNull(),
    recordedByHqUserId: text("recorded_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
    recordedByDiscordUserId: text("recorded_by_discord_user_id"),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("member_time_off_revisions_entry_version_unique").on(table.entryId, table.version),
    index("member_time_off_revisions_alliance_entry_idx").on(table.allianceId, table.entryId),
  ],
);

export const timeOffDiscordInteractions = pgTable("time_off_discord_interactions", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  guildId: text("guild_id").notNull(),
  discordUserId: text("discord_user_id").notNull(),
  state: jsonb("state").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (table) => [index("time_off_discord_interactions_expires_idx").on(table.expiresAt)]);

export const timeOffSyncBindings = pgTable("time_off_sync_bindings", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  entryId: text("entry_id").notNull().references(() => memberTimeOff.id, { onDelete: "restrict" }),
  recordType: text("record_type").$type<"vs" | "donation">().notNull(),
  origin: text("origin").$type<"hq" | "ashed">().notNull(),
  remoteId: text("remote_id"),
  appId: text("app_id"),
  upstreamAllianceId: text("upstream_alliance_id"),
  remoteSnapshot: jsonb("remote_snapshot").$type<import("../time-off/excused-sync.shared").ExcusedRecord>(),
  status: text("status").notNull().default("pending"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
}, (table) => [
  unique("time_off_sync_bindings_entry_type_unique").on(table.entryId, table.recordType),
  unique("time_off_sync_bindings_remote_unique").on(table.allianceId, table.remoteId),
]);

export const timeOffSyncJobs = pgTable("time_off_sync_jobs", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  bindingId: text("binding_id").notNull().references(() => timeOffSyncBindings.id, { onDelete: "restrict" }),
  entryVersion: integer("entry_version").notNull(),
  desired: jsonb("desired").$type<import("../time-off/excused-sync.shared").DesiredExcusedRecord | null>(),
  state: text("state").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  createdRemoteId: text("created_remote_id"),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("time_off_sync_jobs_version_unique").on(table.bindingId, table.entryVersion)]);

export const timeOffSyncTombstones = pgTable("time_off_sync_tombstones", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  appId: text("app_id").notNull(),
  remoteId: text("remote_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("time_off_sync_tombstones_remote_unique").on(table.allianceId, table.appId, table.remoteId)]);

export const timeOffSyncState = pgTable("time_off_sync_state", {
  allianceId: text("alliance_id").primaryKey().references(() => alliances.id, { onDelete: "cascade" }),
  requestedSeq: integer("requested_seq").notNull().default(0),
  processedSeq: integer("processed_seq").notNull().default(0),
  leaseToken: text("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  nextPollAt: timestamp("next_poll_at", { withTimezone: true }).defaultNow().notNull(),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastError: text("last_error"),
  snapshot: jsonb("snapshot").$type<import("../time-off/excused-sync.shared").ExcusedRecord[]>().notNull().default([]),
});

export type MemberTimeOff = typeof memberTimeOff.$inferSelect;

export const vsScoreHeads = pgTable("vs_score_heads", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  memberId: text("member_id").notNull(),
  memberName: text("member_name").notNull(),
  recordedDate: text("recorded_date").notNull(),
  period: text("period").$type<"daily" | "weekly">().notNull(),
  score: bigint("score", { mode: "number" }),
  origin: text("origin").$type<"hq" | "derived" | "ashed">().notNull(),
  version: integer("version").notNull().default(0),
  batchId: text("batch_id"),
  sourceJobId: text("source_job_id"),
  basis: jsonb("basis").$type<Array<{ id: string; version: number }>>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("vs_score_heads_key_unique").on(table.allianceId, table.memberId, table.period, table.recordedDate),
  index("vs_score_heads_scope_idx").on(table.allianceId, table.period, table.recordedDate),
  index("vs_score_heads_batch_idx").on(table.batchId),
]);

export const vsScoreRevisions = pgTable("vs_score_revisions", {
  id: text("id").primaryKey(),
  headId: text("head_id").notNull().references(() => vsScoreHeads.id, { onDelete: "cascade" }),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  score: bigint("score", { mode: "number" }),
  origin: text("origin").$type<"hq" | "derived" | "ashed">().notNull(),
  batchId: text("batch_id"),
  sourceJobId: text("source_job_id"),
  basis: jsonb("basis").$type<Array<{ id: string; version: number }>>().notNull().default([]),
  recordedByHqUserId: text("recorded_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("vs_score_revisions_version_unique").on(table.headId, table.version)]);

export const vsScoreSubmissions = pgTable("vs_score_submissions", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  sourceJobId: text("source_job_id").notNull(),
  requestId: text("request_id").notNull(),
  digest: text("digest").notNull(),
  batchId: text("batch_id").notNull(),
  revision: integer("revision").notNull(),
  rowCount: integer("row_count").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("vs_score_submissions_request_unique").on(table.allianceId, table.sourceJobId, table.requestId)]);

export const vsScoreManualEdits = pgTable("vs_score_manual_edits", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  actorId: text("actor_id").notNull(),
  memberId: text("member_id").notNull(),
  weekEnding: text("week_ending").notNull(),
  requestId: text("request_id").notNull(),
  requestDigest: text("request_digest").notNull(),
  reason: text("reason"),
  resultJson: jsonb("result_json").$type<{ changed: number; syncStatus: "local" | "pending" }>().notNull().default({ changed: 0, syncStatus: "local" }),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("vs_score_manual_edits_request_unique").on(table.allianceId, table.actorId, table.requestId),
  index("vs_score_manual_edits_member_week_idx").on(table.allianceId, table.memberId, table.weekEnding, table.recordedAt.desc()),
]);

export const vsScoreManualEditBatches = pgTable("vs_score_manual_edit_batches", {
  batchId: text("batch_id").primaryKey().references(() => dataUploadBatches.id, { onDelete: "cascade" }),
  editId: text("edit_id").notNull().references(() => vsScoreManualEdits.id, { onDelete: "cascade" }),
  recordedDate: text("recorded_date").notNull(),
  period: text("period").$type<"daily" | "weekly">().notNull(),
}, (table) => [index("vs_score_manual_edit_batches_edit_idx").on(table.editId)]);

export const vsScoreSyncScopes = pgTable("vs_score_sync_scopes", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  recordedDate: text("recorded_date").notNull(),
  period: text("period").$type<"daily" | "weekly">().notNull(),
  requestedVersion: integer("requested_version").notNull().default(1),
  processedVersion: integer("processed_version").notNull().default(0),
  status: text("status").notNull().default("pending"),
  leaseToken: text("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).defaultNow().notNull(),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  managedMemberIds: jsonb("managed_member_ids").$type<string[]>().notNull().default([]),
  managedScores: jsonb("managed_scores").$type<Record<string, { previous: number | null; desired: number | null }>>().notNull().default({}),
}, (table) => [unique("vs_score_sync_scopes_key_unique").on(table.allianceId, table.period, table.recordedDate)]);

export const inboundScoreSyncState = pgTable("inbound_score_sync_state", {
  allianceId: text("alliance_id").primaryKey().references(() => alliances.id, { onDelete: "cascade" }),
  status: text("status").$type<"synced" | "skipped" | "credentials_required" | "failed">().notNull(),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check(
    "inbound_score_sync_state_status_check",
    sql`${table.status} in ('synced', 'skipped', 'credentials_required', 'failed')`,
  ),
]);

export const donationScoreHeads = pgTable("donation_score_heads", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  memberId: text("member_id").notNull(),
  memberName: text("member_name").notNull(),
  recordedDate: text("recorded_date").notNull(),
  amount: bigint("amount", { mode: "number" }),
  origin: text("origin").$type<"hq" | "ashed">().notNull(),
  version: integer("version").notNull().default(0),
  batchId: text("batch_id"),
  sourceJobId: text("source_job_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("donation_score_heads_key_unique").on(table.allianceId, table.memberId, table.recordedDate),
  index("donation_score_heads_scope_idx").on(table.allianceId, table.recordedDate),
]);

export const vsCompliancePolicies = pgTable("vs_compliance_policies", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  effectiveWeek: text("effective_week").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  dailyTarget: bigint("daily_target", { mode: "number" }).notNull().default(7_200_000),
  weeklyMinimum: bigint("weekly_minimum", { mode: "number" }),
  leewayPct: integer("leeway_pct").notNull().default(0),
  preset: text("preset").$type<"rank_aware" | "consecutive">().notNull().default("rank_aware"),
  removalThreshold: integer("removal_threshold").notNull().default(3),
  modelVersion: integer("model_version").notNull().default(1),
  allowedMissedDays: integer("allowed_missed_days"),
  demotionUnit: text("demotion_unit").$type<"days" | "weeks">(),
  demotionLength: integer("demotion_length"),
  promotionUnit: text("promotion_unit").$type<"days" | "weeks">(),
  promotionLength: integer("promotion_length"),
  createdByHqUserId: text("created_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("vs_compliance_policies_alliance_version_unique").on(table.allianceId, table.version),
  index("vs_compliance_policies_alliance_week_idx").on(table.allianceId, table.effectiveWeek),
]);

export const vsComplianceState = pgTable("vs_compliance_state", {
  allianceId: text("alliance_id").primaryKey().references(() => alliances.id, { onDelete: "cascade" }),
  inputVersion: bigint("input_version", { mode: "number" }).notNull().default(0),
  requestedFrom: text("requested_from"),
  processedThrough: text("processed_through"),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  lastError: text("last_error"),
});

export const vsComplianceEvaluations = pgTable("vs_compliance_evaluations", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  memberId: text("member_id").notNull(),
  memberName: text("member_name").notNull(),
  weekEnding: text("week_ending").notNull(),
  input: jsonb("input").$type<import("../vs-compliance/types.shared").VsComplianceWeek>().notNull(),
  evaluation: jsonb("evaluation").$type<import("../vs-compliance/types.shared").VsComplianceEvaluation>().notNull(),
  memberSnapshot: jsonb("member_snapshot").$type<import("../vs-compliance/types.shared").VsComplianceMember>().notNull(),
  remoteEvidence: jsonb("remote_evidence").$type<import("../vs-scores/evidence.shared").VsEvidence[]>().notNull().default([]),
  remoteVerifiedAt: timestamp("remote_verified_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [unique("vs_compliance_evaluations_member_week_unique").on(table.allianceId, table.memberId, table.weekEnding)]);

export const vsComplianceActions = pgTable("vs_compliance_actions", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  eventId: text("event_id").notNull().references(() => vsComplianceEvaluations.id, { onDelete: "restrict" }),
  memberId: text("member_id").notNull(),
  actorId: text("actor_id").notNull(),
  requestId: text("request_id").notNull(),
  requestDigest: text("request_digest").notNull(),
  kind: text("kind").$type<"waive" | "demote" | "remove">().notNull(),
  expectedRank: integer("expected_rank"),
  targetRank: integer("target_rank"),
  evaluationBasis: text("evaluation_basis").notNull(),
  memberSnapshot: jsonb("member_snapshot").$type<import("../vs-compliance/types.shared").VsComplianceMember>().notNull(),
  reason: text("reason"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [unique("vs_compliance_actions_request_unique").on(table.allianceId, table.actorId, table.requestId)]);

export const vsComplianceSyncJobs = pgTable("vs_compliance_sync_jobs", {
  actionId: text("action_id").primaryKey().references(() => vsComplianceActions.id, { onDelete: "restrict" }),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  memberId: text("member_id").notNull(),
  status: text("status").$type<"local" | "pending" | "synced" | "failed" | "credentials_required">().notNull(),
  attempts: integer("attempts").notNull().default(0),
  leaseToken: text("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  supersededAt: timestamp("superseded_at", { withTimezone: true }),
  supersededBy: text("superseded_by"),
});

export const vsComplianceRosterGuards = pgTable("vs_compliance_roster_guards", {
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  memberId: text("member_id").notNull(),
  actionId: text("action_id").notNull().references(() => vsComplianceActions.id, { onDelete: "restrict" }),
  rank: integer("rank"),
  status: text("status").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.allianceId, table.memberId] })]);

export const vsComplianceReviews = pgTable("vs_compliance_reviews", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  actionId: text("action_id").notNull().references(() => vsComplianceActions.id, { onDelete: "restrict" }),
  evaluationBasis: text("evaluation_basis").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [unique("vs_compliance_reviews_basis_unique").on(table.actionId, table.evaluationBasis)]);

// ---------------------------------------------------------------------------
// Officer intelligence — chat ingestion
// ---------------------------------------------------------------------------

export const officerChatSessions = pgTable(
  "officer_chat_sessions",
  {
    id: text("id").primaryKey(),
    resourceId: text("resource_id").notNull().default(sql`NULL`),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    channelLabel: text("channel_label"),
    sessionAt: timestamp("session_at", { withTimezone: true }),
    /** draft | imported */
    status: text("status").notNull().default("draft"),
    createdByHqUserId: text("created_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("officer_chat_sessions_resource_unique").on(table.resourceId),
    unique("officer_chat_sessions_id_alliance_unique").on(table.id, table.allianceId),
    unique("officer_chat_sessions_source_identity_unique").on(table.id, table.allianceId, table.resourceId),
    foreignKey({ name: "officer_chat_sessions_resource_alliance_fk", columns: [table.resourceId, table.allianceId], foreignColumns: [knowledgeResources.id, knowledgeResources.allianceId] }).onDelete("restrict"),
    index("officer_chat_sessions_alliance_updated_idx").on(
      table.allianceId,
      table.updatedAt,
    ),
  ],
);

export const officerChatSessionImages = pgTable(
  "officer_chat_session_images",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => officerChatSessions.id, { onDelete: "cascade" }),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    sequenceOrder: integer("sequence_order").notNull(),
    width: integer("width"),
    height: integer("height"),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("officer_chat_session_images_session_idx").on(
      table.sessionId,
      table.sequenceOrder,
    ),
  ],
);

export const officerChatMessages = pgTable(
  "officer_chat_messages",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => officerChatSessions.id, { onDelete: "cascade" }),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    senderAllianceTag: text("sender_alliance_tag"),
    senderName: text("sender_name"),
    senderLevel: integer("sender_level"),
    senderVipLevel: integer("sender_vip_level"),
    originalText: text("original_text").notNull(),
    inGameTranslatedText: text("in_game_translated_text"),
    localeText: text("locale_text").notNull(),
    localeCode: text("locale_code").notNull(),
    isReply: boolean("is_reply").notNull().default(false),
    replyToName: text("reply_to_name"),
    replyToMessageId: text("reply_to_message_id"),
    replyMatchConfidence: real("reply_match_confidence"),
    coordinates: jsonb("coordinates").$type<{
      server: number | null;
      x: number;
      y: number;
      label: string | null;
    }>(),
    extractionConfidence: real("extraction_confidence"),
    reviewReasons: jsonb("review_reasons").$type<string[]>().notNull().default([]),
    parserProvenance: jsonb("parser_provenance").$type<{
      provider: string;
      model: string | null;
      configVersion: string;
      frameHash: string | null;
    }>(),
    sequenceOrder: integer("sequence_order").notNull(),
    sourceImageIndex: integer("source_image_index"),
    sourceLocator: text("source_locator"),
    externalMessageId: text("external_message_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    historyIncluded: boolean("history_included").notNull().default(true),
    historyReviewed: boolean("history_reviewed").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("officer_chat_messages_source_locator_unique").on(table.sessionId, table.sourceLocator),
    unique("officer_chat_messages_id_session_alliance_unique").on(table.id, table.sessionId, table.allianceId),
    index("officer_chat_messages_search_idx").using("gin", sql`notes_search_vector(${table.originalText})`),
    index("officer_chat_messages_session_order_idx").on(
      table.sessionId,
      table.sequenceOrder,
    ),
    index("officer_chat_messages_reply_idx").on(table.sessionId, table.replyToMessageId),
    foreignKey({ name: "officer_chat_messages_reply_fk", columns: [table.replyToMessageId, table.sessionId, table.allianceId], foreignColumns: [table.id, table.sessionId, table.allianceId] }).onDelete("no action"),
    check("officer_chat_messages_reply_confidence_check", sql`${table.replyMatchConfidence} is null or (${table.replyMatchConfidence} >= 0 and ${table.replyMatchConfidence} <= 1)`),
    check("officer_chat_messages_extraction_confidence_check", sql`${table.extractionConfidence} is null or (${table.extractionConfidence} >= 0 and ${table.extractionConfidence} <= 1)`),
    check("officer_chat_messages_review_reasons_check", sql`jsonb_typeof(${table.reviewReasons}) = 'array'`),
    check("officer_chat_messages_coordinates_check", sql`${table.coordinates} is null or (jsonb_typeof(${table.coordinates}) = 'object' and (${table.coordinates} -> 'server' is null or jsonb_typeof(${table.coordinates} -> 'server') in ('number', 'null')) and jsonb_typeof(${table.coordinates} -> 'x') = 'number' and jsonb_typeof(${table.coordinates} -> 'y') = 'number' and (${table.coordinates} -> 'label' is null or jsonb_typeof(${table.coordinates} -> 'label') in ('null', 'string')))`),
  ],
);

export const officerChatMessageMedia = pgTable(
  "officer_chat_message_media",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    allianceId: text("alliance_id").notNull(),
    messageId: text("message_id"),
    kind: text("kind").$type<"embedded" | "fullscreen">().notNull(),
    storageKey: text("storage_key").notNull(),
    thumbnailStorageKey: text("thumbnail_storage_key"),
    contentType: text("content_type").notNull(),
    sha256: text("sha256").notNull(),
    width: integer("width"),
    height: integer("height"),
    sourceFrameIndex: integer("source_frame_index"),
    sourceTimestampMs: bigint("source_timestamp_ms", { mode: "number" }),
    sequenceOrder: integer("sequence_order").notNull(),
    reviewed: boolean("reviewed").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("officer_chat_message_media_sha_unique").on(table.sessionId, table.sha256, table.kind),
    index("officer_chat_message_media_session_idx").on(table.sessionId, table.sequenceOrder),
    index("officer_chat_message_media_message_idx").on(table.messageId),
    foreignKey({ name: "officer_chat_message_media_session_fk", columns: [table.sessionId, table.allianceId], foreignColumns: [officerChatSessions.id, officerChatSessions.allianceId] }).onDelete("cascade"),
    foreignKey({ name: "officer_chat_message_media_message_fk", columns: [table.messageId, table.sessionId, table.allianceId], foreignColumns: [officerChatMessages.id, officerChatMessages.sessionId, officerChatMessages.allianceId] }).onDelete("cascade"),
    check("officer_chat_message_media_kind_check", sql`${table.kind} in ('embedded', 'fullscreen')`),
  ],
);

export const officerChatTranslations = pgTable(
  "officer_chat_translations",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    contentHash: text("content_hash").notNull(),
    targetLanguage: text("target_language").notNull(),
    translatedText: text("translated_text").notNull(),
    detectedSourceLanguage: text("detected_source_language"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("officer_chat_translations_alliance_hash_lang_idx").on(
      table.allianceId,
      table.contentHash,
      table.targetLanguage,
    ),
  ],
);

export const officerMeetingNotes = pgTable(
  "officer_meeting_notes",
  {
    id: text("id").primaryKey(),
    canonicalNoteId: text("canonical_note_id").notNull().default(sql`NULL`),
    resourceId: text("resource_id").notNull().default(sql`NULL`),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => officerChatSessions.id, { onDelete: "cascade" }),
    summary: text("summary").notNull(),
    keyDecisions: jsonb("key_decisions")
      .$type<string[]>()
      .notNull()
      .default([]),
    openQuestions: jsonb("open_questions")
      .$type<string[]>()
      .notNull()
      .default([]),
    /** draft | approved */
    status: text("status").notNull().default("draft"),
    synthesizedByHqUserId: text("synthesized_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    approvedByHqUserId: text("approved_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    modelId: text("model_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("officer_meeting_notes_resource_unique").on(table.resourceId),
    uniqueIndex("officer_meeting_notes_canonical_unique").on(table.canonicalNoteId),
    foreignKey({ name: "officer_meeting_notes_canonical_fk", columns: [table.canonicalNoteId, table.allianceId, table.resourceId], foreignColumns: [performanceNotes.id, performanceNotes.allianceId, performanceNotes.resourceId] }).onDelete("restrict"),
    foreignKey({ name: "officer_meeting_notes_resource_alliance_fk", columns: [table.resourceId, table.allianceId], foreignColumns: [knowledgeResources.id, knowledgeResources.allianceId] }).onDelete("restrict"),
    uniqueIndex("officer_meeting_notes_session_idx").on(table.sessionId),
    index("officer_meeting_notes_alliance_updated_idx").on(
      table.allianceId,
      table.updatedAt,
    ),
  ],
);

export const officerActionItems = pgTable(
  "officer_action_items",
  {
    id: text("id").primaryKey(),
    resourceId: text("resource_id").notNull().default(sql`NULL`),
    sourceNoteId: text("source_note_id"),
    assigneeHqUserId: text("assignee_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
    labels: jsonb("labels").$type<string[]>().notNull().default([]),
    intakeProvenance: jsonb("intake_provenance").$type<CaptureProvenance>(),
    captureKey: text("capture_key"),
    actionKey: text("action_key"),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    noteId: text("note_id")
      .references(() => officerMeetingNotes.id, { onDelete: "set null" }),
    sessionId: text("session_id")
      .references(() => officerChatSessions.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description"),
    /** open | in_progress | done | cancelled */
    status: text("status").notNull().default("open"),
    /** low | normal | high */
    priority: text("priority").$type<"low" | "medium" | "high" | "urgent" | null>(),
    assigneeAllianceMemberId: text("assignee_alliance_member_id").references(
      () => allianceMembers.id,
      { onDelete: "set null" },
    ),
    assigneeNameRaw: text("assignee_name_raw"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    dueHint: text("due_hint"),
    createdByHqUserId: text("created_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("officer_action_items_alliance_status_due_idx").on(
      table.allianceId,
      table.status,
      table.dueAt,
    ),
    index("officer_action_items_note_idx").on(table.noteId),
    index("officer_action_items_source_idx").on(table.sourceNoteId),
    index("officer_action_items_search_idx").using("gin", sql`notes_search_vector(${table.title} || E'\n' || coalesce(${table.description}, ''))`),
    unique("officer_action_items_resource_unique").on(table.resourceId),
    unique("officer_action_items_id_alliance_unique").on(table.id, table.allianceId),
    unique("officer_action_items_capture_unique").on(table.captureKey, table.actionKey),
    foreignKey({ name: "officer_action_items_source_alliance_fk", columns: [table.sourceNoteId, table.allianceId], foreignColumns: [performanceNotes.id, performanceNotes.allianceId] }).onDelete("restrict"),
    check("officer_action_items_priority_check", sql`${table.priority} is null or ${table.priority} in ('low', 'medium', 'high', 'urgent')`),
    foreignKey({ name: "officer_action_items_resource_alliance_fk", columns: [table.resourceId, table.allianceId], foreignColumns: [knowledgeResources.id, knowledgeResources.allianceId] }).onDelete("restrict"),
  ],
);

export const officerIntelChunks = pgTable(
  "officer_intel_chunks",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    /** approved_note | action_item */
    sourceType: text("source_type").notNull(),
    sourceId: text("source_id").notNull(),
    sessionId: text("session_id").references(() => officerChatSessions.id, {
      onDelete: "cascade",
    }),
    localeCode: text("locale_code").notNull(),
    chunkText: text("chunk_text").notNull(),
    resourceId: text("resource_id"), indexJobId: text("index_job_id"), chunkIndex: integer("chunk_index"),
    contentVersion: integer("content_version"), accessVersion: integer("access_version"), approvalVersion: integer("approval_version"), consentVersion: integer("consent_version"),
    contentHash: text("content_hash"), embeddingModel: text("embedding_model"), embeddingDimensions: integer("embedding_dimensions"), formatVersion: integer("format_version"),
    evidence: jsonb("evidence").$type<import("@/lib/notes/knowledge.shared").KnowledgeReference[]>(),
    embedding: vector1536("embedding"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("officer_intel_chunks_job_chunk_unique").on(table.indexJobId, table.chunkIndex),
    foreignKey({ name: "officer_intel_chunks_index_job_fk", columns: [table.indexJobId, table.allianceId, table.resourceId], foreignColumns: [knowledgeIndexJobs.id, knowledgeIndexJobs.allianceId, knowledgeIndexJobs.resourceId] }).onDelete("restrict"),
    index("officer_intel_chunks_alliance_source_idx").on(
      table.allianceId,
      table.sourceType,
      table.sourceId,
    ),
  ],
);

export const officerIntelThreads = pgTable(
  "officer_intel_threads",
  {
    id: text("id").primaryKey(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    createdByHqUserId: text("created_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    knowledgeVersion: integer("knowledge_version").notNull().default(0),
    version: integer("version").notNull().default(1), activeJobId: text("active_job_id"),
    runningSummary: text("running_summary"),
    turnCount: integer("turn_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("officer_intel_threads_alliance_updated_idx").on(
      table.allianceId,
      table.updatedAt,
    ),
  ],
);

export const officerIntelThreadMessages = pgTable(
  "officer_intel_thread_messages",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => officerIntelThreads.id, { onDelete: "cascade" }),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    /** user | assistant */
    role: text("role").notNull(),
    content: text("content").notNull(),
    citationsJson: jsonb("citations_json").$type<unknown>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("officer_intel_thread_messages_thread_idx").on(
      table.threadId,
      table.createdAt,
    ),
  ],
);

export type OfficerChatSession = typeof officerChatSessions.$inferSelect;
export type OfficerChatSessionImage =
  typeof officerChatSessionImages.$inferSelect;
export type OfficerChatMessage = typeof officerChatMessages.$inferSelect;
export type OfficerChatTranslation = typeof officerChatTranslations.$inferSelect;
export type OfficerMeetingNote = typeof officerMeetingNotes.$inferSelect;
export type OfficerActionItem = typeof officerActionItems.$inferSelect;
export type OfficerIntelChunk = typeof officerIntelChunks.$inferSelect;
export type OfficerIntelThread = typeof officerIntelThreads.$inferSelect;
export type OfficerIntelThreadMessage =
  typeof officerIntelThreadMessages.$inferSelect;

export const knowledgeResources = pgTable("knowledge_resources", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  kind: text("kind").$type<KnowledgeResourceKind>().notNull(),
  entityId: text("entity_id").notNull(),
  ownershipState: text("ownership_state").$type<KnowledgeOwnershipState>().notNull().default("unresolved"),
  ownerHqUserId: text("owner_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  ownerDiscordUserId: text("owner_discord_user_id"),
  ownerBoundAt: timestamp("owner_bound_at", { withTimezone: true }),
  version: integer("version").notNull().default(1),
  accessVersion: integer("access_version").notNull().default(1),
  intakeAiAllowed: boolean("intake_ai_allowed").notNull().default(false),
  knowledgeAiAllowed: boolean("knowledge_ai_allowed").notNull().default(false),
  contentVersion: integer("content_version").notNull().default(1),
  knowledgeApprovedVersion: integer("knowledge_approved_version"),
  knowledgeApprovalVersion: integer("knowledge_approval_version").notNull().default(0),
  knowledgeConsentVersion: integer("knowledge_consent_version").notNull().default(0),
  knowledgeApprovedAt: timestamp("knowledge_approved_at", { withTimezone: true }),
  knowledgeApprovedByHqUserId: text("knowledge_approved_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("knowledge_resources_id_alliance_unique").on(table.id, table.allianceId),
  unique("knowledge_resources_entity_unique").on(table.allianceId, table.kind, table.entityId),
  index("knowledge_resources_owner_idx").on(table.allianceId, table.ownerHqUserId),
  index("knowledge_resources_discord_owner_idx").on(table.ownerDiscordUserId, table.ownershipState),
  check("knowledge_resources_kind_check", sql`${table.kind} in ('note', 'task', 'source', 'collection', 'board', 'draft')`),
  check("knowledge_resources_ownership_check", sql`${table.ownershipState} in ('hq', 'discord', 'unresolved')`),
  check("knowledge_resources_version_check", sql`${table.version} > 0 and ${table.accessVersion} > 0`),
]);

export const knowledgeResourceGrants = pgTable("knowledge_resource_grants", {
  id: text("id").primaryKey(),
  resourceId: text("resource_id").notNull(),
  allianceId: text("alliance_id").notNull(),
  subjectKind: text("subject_kind").$type<KnowledgeGrant["subjectKind"]>().notNull(),
  subjectId: text("subject_id").notNull(),
  role: text("role").$type<KnowledgeGrant["role"]>().notNull(),
  createdByHqUserId: text("created_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  foreignKey({ name: "knowledge_resource_grants_resource_alliance_fk", columns: [table.resourceId, table.allianceId], foreignColumns: [knowledgeResources.id, knowledgeResources.allianceId] }).onDelete("cascade"),
  unique("knowledge_resource_grants_subject_unique").on(table.resourceId, table.subjectKind, table.subjectId),
  index("knowledge_resource_grants_subject_idx").on(table.allianceId, table.subjectKind, table.subjectId),
  check("knowledge_resource_grants_subject_check", sql`${table.subjectKind} in ('user', 'officers', 'board')`),
  check("knowledge_resource_grants_role_check", sql`${table.role} in ('read', 'edit')`),
]);

/** HQ-native officer notes — not Ashed member_commendations / hq_commendations. */
export const performanceNotes = pgTable(
  "performance_notes",
  {
    id: text("id").primaryKey(),
    resourceId: text("resource_id").notNull(),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    /** commendation | violation | note */
    kind: text("kind").notNull(),
    /** batch | thought */
    intakeMode: text("intake_mode").notNull(),
    title: text("title").notNull().default(""),
    priorityMode: text("priority_mode").$type<"manual" | "auto">().notNull().default("manual"),
    intakeProvenance: jsonb("intake_provenance").$type<CaptureProvenance>(),
    priority: text("priority").$type<"low" | "medium" | "high" | "urgent" | null>(),
    labels: jsonb("labels").$type<string[]>().notNull().default([]),
    notebook: text("notebook"),
    journalDate: text("journal_date"),
    inbox: boolean("inbox").notNull().default(true),
    excludedMemberIds: jsonb("excluded_member_ids").$type<string[]>().notNull().default([]),
    body: text("body").notNull(),
    documentType: text("document_type").$type<import("@/lib/notes/workspace.shared").NoteDocumentType>().notNull().default("note"),
    keyDecisions: jsonb("key_decisions").$type<string[]>().notNull().default([]),
    openQuestions: jsonb("open_questions").$type<string[]>().notNull().default([]),
    /** discord | web */
    source: text("source").notNull(),
    createdByDiscordUserId: text("created_by_discord_user_id"),
    createdByHqUserId: text("created_by_hq_user_id").references(
      () => hqUsers.id,
      { onDelete: "set null" },
    ),
    expungedAt: timestamp("expunged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("performance_notes_alliance_created_idx").on(
      table.allianceId,
      table.createdAt,
    ),
    index("performance_notes_alliance_kind_idx").on(table.allianceId, table.kind),
    uniqueIndex("performance_notes_resource_unique").on(table.resourceId),
    uniqueIndex("performance_notes_identity_unique").on(table.id, table.allianceId, table.resourceId),
    index("performance_notes_search_idx").using("gin", sql`notes_search_vector(notes_document_text(${table.title}, ${table.body}, ${table.keyDecisions}, ${table.openQuestions}))`),
    check("performance_notes_document_type_check", sql`${table.documentType} in ('note', 'journal', 'meeting', 'reference')`),
    unique("performance_notes_id_alliance_unique").on(table.id, table.allianceId),
    check("performance_notes_priority_check", sql`${table.priority} is null or ${table.priority} in ('low', 'medium', 'high', 'urgent')`),
    foreignKey({ name: "performance_notes_resource_alliance_fk", columns: [table.resourceId, table.allianceId], foreignColumns: [knowledgeResources.id, knowledgeResources.allianceId] }).onDelete("cascade"),
  ],
);

export const performanceNoteMembers = pgTable(
  "performance_note_members",
  {
    id: text("id").primaryKey(),
    noteId: text("note_id")
      .notNull()
      .references(() => performanceNotes.id, { onDelete: "cascade" }),
    allianceId: text("alliance_id")
      .notNull()
      .references(() => alliances.id, { onDelete: "cascade" }),
    allianceMemberId: text("alliance_member_id").references(
      () => allianceMembers.id,
      { onDelete: "set null" },
    ),
    ashedMemberId: text("ashed_member_id").notNull(),
    memberNameRaw: text("member_name_raw").notNull(),
    origin: text("origin").$type<"manual" | "detected">().notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("performance_note_members_note_idx").on(table.noteId),
    index("performance_note_members_alliance_ashed_idx").on(
      table.allianceId,
      table.ashedMemberId,
    ),
    uniqueIndex("performance_note_members_note_ashed_unique").on(
      table.noteId,
      table.ashedMemberId,
    ),
  ],
);

export const knowledgeNoteRevisions = pgTable("knowledge_note_revisions", {
  id: text("id").primaryKey(),
  noteId: text("note_id").notNull().references(() => performanceNotes.id, { onDelete: "cascade" }),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  snapshot: jsonb("snapshot").$type<NoteFields & { archived: boolean; intakeProvenance?: CaptureProvenance | null }>().notNull(),
  editedByHqUserId: text("edited_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  editedAt: timestamp("edited_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("knowledge_note_revisions_version_unique").on(table.noteId, table.version)]);

export const knowledgeBoards = pgTable("knowledge_boards", {
  id: text("id").primaryKey(), allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  resourceId: text("resource_id").notNull(), name: text("name").notNull(), version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("knowledge_boards_id_alliance_unique").on(table.id, table.allianceId), unique("knowledge_boards_resource_unique").on(table.resourceId),
  foreignKey({ name: "knowledge_boards_resource_alliance_fk", columns: [table.resourceId, table.allianceId], foreignColumns: [knowledgeResources.id, knowledgeResources.allianceId] }).onDelete("restrict"),
]);

export const knowledgeBoardItems = pgTable("knowledge_board_items", {
  boardId: text("board_id").notNull(), taskId: text("task_id").notNull(), allianceId: text("alliance_id").notNull(),
  grantId: text("grant_id").notNull().references(() => knowledgeResourceGrants.id, { onDelete: "cascade" }),
  position: integer("position").notNull(), sharedByHqUserId: text("shared_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.boardId, table.taskId] }), index("knowledge_board_items_task_idx").on(table.taskId),
  unique("knowledge_board_items_grant_unique").on(table.grantId),
  foreignKey({ name: "knowledge_board_items_board_alliance_fk", columns: [table.boardId, table.allianceId], foreignColumns: [knowledgeBoards.id, knowledgeBoards.allianceId] }).onDelete("cascade"),
  foreignKey({ name: "knowledge_board_items_task_alliance_fk", columns: [table.taskId, table.allianceId], foreignColumns: [officerActionItems.id, officerActionItems.allianceId] }).onDelete("cascade"),
]);

export const knowledgeMutationReceipts = pgTable("knowledge_mutation_receipts", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  principalKey: text("principal_key").notNull(), requestId: text("request_id").notNull(), requestHash: text("request_hash").notNull(),
  result: jsonb("result").$type<{ noteId?: string; taskIds?: string[]; taskId?: string; boardId?: string; importId?: string; resourceId?: string; jobId?: string; publicationId?: string; version?: number }>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("knowledge_mutation_receipts_request_unique").on(table.allianceId, table.principalKey, table.requestId)]);

export const knowledgeHistoryImports = pgTable("knowledge_history_imports", {
  id: text("id").primaryKey().references(() => officerChatSessions.id, { onDelete: "restrict" }), allianceId: text("alliance_id").notNull(), resourceId: text("resource_id").notNull(),
  kind: text("kind").$type<import("@/lib/notes/imports.shared").HistoryImportKind>().notNull(),
  state: text("state").$type<import("@/lib/notes/imports.shared").HistoryImportState>().notNull().default("uploading"),
  sourceHash: text("source_hash").notNull(), formatVersion: integer("format_version").notNull().default(1), locale: text("locale").notNull(),
  audience: text("audience").$type<"private" | "officers_read">().notNull().default("private"),
  sourceVideoJobId: text("source_video_job_id"),
  sourceDeleteAfter: timestamp("source_delete_after", { withTimezone: true }),
  sourceDeletedAt: timestamp("source_deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("knowledge_history_imports_id_alliance_unique").on(table.id, table.allianceId), unique("knowledge_history_imports_resource_unique").on(table.resourceId),
  foreignKey({ name: "knowledge_history_imports_resource_fk", columns: [table.resourceId, table.allianceId], foreignColumns: [knowledgeResources.id, knowledgeResources.allianceId] }).onDelete("restrict"),
  foreignKey({ name: "knowledge_history_imports_source_fk", columns: [table.id, table.allianceId, table.resourceId], foreignColumns: [officerChatSessions.id, officerChatSessions.allianceId, officerChatSessions.resourceId] }).onDelete("restrict"),
  index("knowledge_history_imports_hash_idx").on(table.allianceId, table.sourceHash),
  index("knowledge_history_imports_page_idx").on(table.allianceId, table.updatedAt.desc(), table.id.desc()),
  index("knowledge_history_imports_source_cleanup_idx").on(table.sourceDeleteAfter, table.id).where(sql`${table.kind} = 'video' and ${table.state} = 'committed' and ${table.sourceDeletedAt} is null`),
  uniqueIndex("knowledge_history_imports_source_video_job_unique").on(table.sourceVideoJobId).where(sql`${table.sourceVideoJobId} is not null`),
  foreignKey({ name: "knowledge_history_imports_source_video_job_fk", columns: [table.sourceVideoJobId], foreignColumns: [videoJobs.id] }).onDelete("set null"),
  check("knowledge_history_imports_audience_check", sql`${table.audience} in ('private', 'officers_read')`),
  check("knowledge_history_imports_kind_check", sql`${table.kind} in ('text', 'markdown', 'discord_json', 'screenshots', 'video')`),
  check("knowledge_history_imports_state_check", sql`${table.state} in ('uploading', 'queued', 'processing', 'pending_approval', 'review', 'committed', 'cancelled', 'failed')`),
  check("knowledge_history_imports_format_version_check", sql`${table.formatVersion} = 1`),
]);

export const knowledgeHistoryAssets = pgTable("knowledge_history_assets", {
  id: text("id").primaryKey(), importId: text("import_id").notNull(), allianceId: text("alliance_id").notNull(),
  name: text("name").notNull(), contentType: text("content_type").notNull(), size: integer("size").notNull(), sha256: text("sha256").notNull(), position: integer("position").notNull(),
  stagingKey: text("staging_key").notNull(), sealedKey: text("sealed_key"), sealedAt: timestamp("sealed_at", { withTimezone: true }),
  r2UploadId: text("r2_upload_id"),
}, (table) => [unique("knowledge_history_assets_position_unique").on(table.importId, table.position),
  foreignKey({ name: "knowledge_history_assets_import_fk", columns: [table.importId, table.allianceId], foreignColumns: [knowledgeHistoryImports.id, knowledgeHistoryImports.allianceId] }).onDelete("restrict"),
  check("knowledge_history_assets_size_check", sql`${table.size} > 0 and ${table.size} <= 536870912`),
  check("knowledge_history_assets_position_check", sql`${table.position} >= 0 and ${table.position} < 12`),
]);

export const knowledgeProcessingJobs = pgTable("knowledge_processing_jobs", {
  id: text("id").primaryKey(), importId: text("import_id").notNull(), allianceId: text("alliance_id").notNull(), ownerHqUserId: text("owner_hq_user_id").notNull(),
  sourceVersion: integer("source_version").notNull(), accessVersion: integer("access_version").notNull(),
  state: text("state").$type<import("@/lib/notes/imports.shared").HistoryJobState>().notNull().default("pending"),
  cursor: integer("cursor").notNull().default(0), attempts: integer("attempts").notNull().default(0), errorCode: text("error_code"),
  leaseToken: text("lease_token"), leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  availableAt: timestamp("available_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("knowledge_processing_jobs_import_unique").on(table.importId), index("knowledge_processing_jobs_claim_idx").on(table.state, table.availableAt),
  foreignKey({ name: "knowledge_processing_jobs_import_fk", columns: [table.importId, table.allianceId], foreignColumns: [knowledgeHistoryImports.id, knowledgeHistoryImports.allianceId] }).onDelete("restrict"),
]);

export const knowledgeIndexJobs = pgTable("knowledge_index_jobs", {
  id: text("id").primaryKey(), allianceId: text("alliance_id").notNull(), resourceId: text("resource_id").notNull(), ownerHqUserId: text("owner_hq_user_id").notNull(),
  contentVersion: integer("content_version").notNull(), accessVersion: integer("access_version").notNull(), approvalVersion: integer("approval_version").notNull(), consentVersion: integer("consent_version").notNull(),
  model: text("model").notNull(), dimensions: integer("dimensions").notNull().default(1536), formatVersion: integer("format_version").notNull().default(1),
  state: text("state").$type<import("@/lib/notes/knowledge.shared").KnowledgeJobState>().notNull().default("pending"), cursor: integer("cursor").notNull().default(0), totalChunks: integer("total_chunks"), manifestHash: text("manifest_hash"),
  attempts: integer("attempts").notNull().default(0), errorCode: text("error_code"), leaseToken: text("lease_token"), leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  availableAt: timestamp("available_at", { withTimezone: true }).defaultNow().notNull(), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("knowledge_index_jobs_identity_unique").on(table.id, table.allianceId, table.resourceId),
  unique("knowledge_index_jobs_generation_unique").on(table.resourceId, table.contentVersion, table.accessVersion, table.approvalVersion, table.consentVersion, table.model, table.formatVersion),
  foreignKey({ name: "knowledge_index_jobs_resource_fk", columns: [table.resourceId, table.allianceId], foreignColumns: [knowledgeResources.id, knowledgeResources.allianceId] }).onDelete("restrict"),
  index("knowledge_index_jobs_claim_idx").on(table.state, table.availableAt),
]);

export const knowledgeAiUsage = pgTable("knowledge_ai_usage", {
  id: text("id").primaryKey(), allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }), principalKey: text("principal_key").notNull(),
  operation: text("operation").$type<"index" | "query" | "generate">().notNull(), inputChars: integer("input_chars").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [index("knowledge_ai_usage_principal_idx").on(table.principalKey, table.createdAt)]);

export const knowledgePublications = pgTable("knowledge_publications", {
  id: text("id").primaryKey(), allianceId: text("alliance_id").notNull(), noteId: text("note_id").notNull(), resourceId: text("resource_id").notNull(), ownerHqUserId: text("owner_hq_user_id").notNull(),
  sourceVersion: integer("source_version").notNull(), snapshotVersion: integer("snapshot_version").notNull(), version: integer("version").notNull().default(1),
  title: text("title").notNull(), body: text("body").notNull(), locale: text("locale").notNull(), state: text("state").$type<"draft" | "published" | "revoked">().notNull().default("draft"),
  tokenHash: text("token_hash"), tokenCipher: text("token_cipher"), expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), publishedAt: timestamp("published_at", { withTimezone: true }), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("knowledge_publications_snapshot_unique").on(table.resourceId, table.snapshotVersion), uniqueIndex("knowledge_publications_token_unique").on(table.tokenHash),
  foreignKey({ name: "knowledge_publications_note_fk", columns: [table.noteId, table.allianceId, table.resourceId], foreignColumns: [performanceNotes.id, performanceNotes.allianceId, performanceNotes.resourceId] }).onDelete("restrict"),
]);

export const knowledgeGenerationJobs = pgTable("knowledge_generation_jobs", {
  id: text("id").primaryKey(), allianceId: text("alliance_id").notNull(), resourceId: text("resource_id").notNull(), requesterId: text("requester_id").notNull(), sessionId: text("session_id").notNull(),
  kind: text("kind").$type<import("@/lib/notes/generation.shared").GenerationKind>().notNull(), locale: text("locale").notNull(), model: text("model").notNull(), question: text("question").notNull().default(""),
  evidence: jsonb("evidence").$type<import("@/lib/notes/knowledge.shared").KnowledgeEvidence[]>().notNull(), inputIds: jsonb("input_ids").$type<string[]>().notNull(), context: jsonb("context").$type<Array<{ question: string; answer: string }>>().notNull().default([]),
  review: jsonb("review").$type<import("@/lib/notes/generation.shared").GenerationReview>(),
  parts: jsonb("parts").$type<import("@/lib/notes/generation.shared").GenerationPart[]>().notNull().default([]), state: text("state").$type<"pending" | "running" | "ready" | "accepted" | "cancelled" | "failed">().notNull().default("pending"),
  version: integer("version").notNull().default(1), cursor: integer("cursor").notNull().default(0), attempts: integer("attempts").notNull().default(0), errorCode: text("error_code"), leaseToken: text("lease_token"), leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  threadId: text("thread_id"), threadVersion: integer("thread_version"), noteId: text("note_id"),
  availableAt: timestamp("available_at", { withTimezone: true }).defaultNow().notNull(), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("knowledge_generation_resource_unique").on(table.resourceId), unique("knowledge_generation_identity_unique").on(table.id, table.allianceId),
  foreignKey({ name: "knowledge_generation_resource_fk", columns: [table.resourceId, table.allianceId], foreignColumns: [knowledgeResources.id, knowledgeResources.allianceId] }).onDelete("restrict"),
  foreignKey({ name: "knowledge_generation_note_fk", columns: [table.noteId, table.allianceId], foreignColumns: [performanceNotes.id, performanceNotes.allianceId] }).onDelete("restrict"),
]);
export const knowledgeGeneratedDocuments = pgTable("knowledge_generated_documents", {
  noteId: text("note_id").primaryKey(), allianceId: text("alliance_id").notNull(), jobId: text("job_id").notNull().unique(), kind: text("kind").notNull(), locale: text("locale").notNull(), evidence: jsonb("evidence").$type<import("@/lib/notes/knowledge.shared").KnowledgeEvidence[]>().notNull(),
}, (table) => [foreignKey({ name: "knowledge_generated_document_note_fk", columns: [table.noteId, table.allianceId], foreignColumns: [performanceNotes.id, performanceNotes.allianceId] }).onDelete("restrict"), foreignKey({ name: "knowledge_generated_document_job_fk", columns: [table.jobId, table.allianceId], foreignColumns: [knowledgeGenerationJobs.id, knowledgeGenerationJobs.allianceId] }).onDelete("restrict")]);

export const knowledgeCaptureDrafts = pgTable("knowledge_capture_drafts", {
  id: text("id").primaryKey(), allianceId: text("alliance_id").notNull(), resourceId: text("resource_id").notNull(),
  source: text("source").$type<"web" | "discord">().notNull(),
  sourceNoteId: text("source_note_id"), sourceVersion: integer("source_version"),
  state: jsonb("state").$type<CaptureDraftState>(), stateHash: text("state_hash").notNull(),
  status: text("status").$type<"open" | "committed">().notNull().default("open"),
  noteId: text("note_id").references(() => performanceNotes.id, { onDelete: "restrict" }),
  taskIds: jsonb("task_ids").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique("knowledge_capture_drafts_resource_unique").on(table.resourceId),
  foreignKey({ name: "knowledge_capture_drafts_resource_alliance_fk", columns: [table.resourceId, table.allianceId], foreignColumns: [knowledgeResources.id, knowledgeResources.allianceId] }).onDelete("restrict"),
  foreignKey({ name: "knowledge_capture_drafts_source_alliance_fk", columns: [table.sourceNoteId, table.allianceId], foreignColumns: [performanceNotes.id, performanceNotes.allianceId] }).onDelete("restrict"),
  foreignKey({ name: "knowledge_capture_drafts_note_alliance_fk", columns: [table.noteId, table.allianceId], foreignColumns: [performanceNotes.id, performanceNotes.allianceId] }).onDelete("restrict"),
  index("knowledge_capture_drafts_alliance_updated_idx").on(table.allianceId, table.updatedAt),
]);

export const knowledgeWorkspacePreferences = pgTable("knowledge_workspace_preferences", {
  hqUserId: text("hq_user_id").notNull().references(() => hqUsers.id, { onDelete: "cascade" }),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  state: jsonb("state").$type<import("@/lib/notes/workspace.shared").NoteWorkspaceState>().notNull(),
  version: integer("version").notNull().default(0), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [primaryKey({ columns: [table.hqUserId, table.allianceId] }), check("knowledge_workspace_preferences_version_check", sql`${table.version} >= 0`)]);

export const knowledgeIntakePreferences = pgTable("knowledge_intake_preferences", {
  principalKey: text("principal_key").primaryKey(), enabled: boolean("enabled").notNull().default(false),
  version: integer("version").notNull().default(1), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const knowledgeIntakeAnalyses = pgTable("knowledge_intake_analyses", {
  id: text("id").primaryKey(), allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  principalKey: text("principal_key").notNull(), requestHash: text("request_hash").notNull(),
  state: text("state").$type<"pending" | "complete" | "failed">().notNull(),
  result: jsonb("result").$type<IntakeResult>(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (table) => [index("knowledge_intake_analyses_rate_idx").on(table.principalKey, table.createdAt)]);

export const vsWeekPlans = pgTable("vs_week_plans", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  weekStart: text("week_start").notNull(),
  platform: text("platform").$type<import("@/lib/vs-performance/weekly-plan.shared").VsPlatform>().notNull(),
  days: jsonb("days").$type<import("@/lib/vs-performance/weekly-plan.shared").VsPlanDay[]>().notNull(),
  leadDays: integer("lead_days").notNull().default(0),
  appliedMeta: jsonb("applied_meta").$type<{
    appliedAt: string | null;
    leadDays: number;
    rules: Record<string, import("@/lib/trains/rules/catalog.shared").ConductorRule | null>;
  }>(),
  version: integer("version").notNull().default(1),
  createdByHqUserId: text("created_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  updatedByHqUserId: text("updated_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("vs_week_plans_alliance_week_unique").on(table.allianceId, table.weekStart),
  check("vs_week_plans_lead_days_check", sql`${table.leadDays} between 0 and 7`),
  check("vs_week_plans_version_check", sql`${table.version} > 0`),
  check("vs_week_plans_week_start_monday_check", sql`extract(isodow from ${table.weekStart}::date) = 1`),
]);

export const vsStrategyPreferences = pgTable("vs_strategy_preferences", {
  allianceId: text("alliance_id").primaryKey().references(() => alliances.id, { onDelete: "cascade" }),
  pushDefaults: jsonb("push_defaults").$type<import("@/lib/vs-performance/weekly-plan.shared").VsPushDefaults>().notNull(),
  version: integer("version").notNull().default(1),
  updatedByHqUserId: text("updated_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check("vs_strategy_preferences_version_check", sql`${table.version} > 0`),
]);

export const vsMatchups = pgTable("vs_matchups", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  weekStart: text("week_start").notNull(),
  opponentName: text("opponent_name"),
  opponentTag: text("opponent_tag"),
  externalOpponentId: text("external_opponent_id"),
  externalCompetitionId: text("external_competition_id"),
  opponentServer: integer("opponent_server"),
  opponentDailyScores: jsonb("opponent_daily_scores").$type<import("@/lib/vs-performance/opponent-info.shared").VsOpponentScores>().notNull().default([null, null, null, null, null, null]),
  weekOutcome: text("week_outcome").$type<import("@/lib/vs-performance/opponent-info.shared").VsWeekOutcome>().notNull().default("pending"),
  opponentInfoOwnedFields: jsonb("opponent_info_owned_fields").$type<import("@/lib/vs-performance/opponent-info.shared").VsOpponentField[]>().notNull().default([]),
  reportedOurPoints: integer("reported_our_points"),
  reportedOpponentPoints: integer("reported_opponent_points"),
  reportedPointsAt: timestamp("reported_points_at", { withTimezone: true }),
  identitySource: text("identity_source").$type<"hq_manual" | "ashed_import">().notNull().default("hq_manual"),
  version: integer("version").notNull().default(1),
  createdByHqUserId: text("created_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  updatedByHqUserId: text("updated_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("vs_matchups_alliance_week_unique").on(table.allianceId, table.weekStart),
  unique("vs_matchups_id_alliance_unique").on(table.id, table.allianceId),
  check("vs_matchups_week_start_monday_check", sql`extract(isodow from ${table.weekStart}::date) = 1`),
  check("vs_matchups_version_check", sql`${table.version} > 0`),
  check("vs_matchups_identity_source_check", sql`${table.identitySource} in ('hq_manual', 'ashed_import')`),
  check("vs_matchups_week_outcome_check", sql`${table.weekOutcome} in ('pending', 'win', 'loss')`),
  check("vs_matchups_opponent_scores_check", sql`jsonb_typeof(${table.opponentDailyScores}) = 'array' and jsonb_array_length(${table.opponentDailyScores}) = 6 and (${table.opponentDailyScores}->0 is null or jsonb_typeof(${table.opponentDailyScores}->0) = 'null' or (jsonb_typeof(${table.opponentDailyScores}->0) = 'string' and (${table.opponentDailyScores}->>0) ~ '^(0|[1-9][0-9]{0,29})$')) and (${table.opponentDailyScores}->1 is null or jsonb_typeof(${table.opponentDailyScores}->1) = 'null' or (jsonb_typeof(${table.opponentDailyScores}->1) = 'string' and (${table.opponentDailyScores}->>1) ~ '^(0|[1-9][0-9]{0,29})$')) and (${table.opponentDailyScores}->2 is null or jsonb_typeof(${table.opponentDailyScores}->2) = 'null' or (jsonb_typeof(${table.opponentDailyScores}->2) = 'string' and (${table.opponentDailyScores}->>2) ~ '^(0|[1-9][0-9]{0,29})$')) and (${table.opponentDailyScores}->3 is null or jsonb_typeof(${table.opponentDailyScores}->3) = 'null' or (jsonb_typeof(${table.opponentDailyScores}->3) = 'string' and (${table.opponentDailyScores}->>3) ~ '^(0|[1-9][0-9]{0,29})$')) and (${table.opponentDailyScores}->4 is null or jsonb_typeof(${table.opponentDailyScores}->4) = 'null' or (jsonb_typeof(${table.opponentDailyScores}->4) = 'string' and (${table.opponentDailyScores}->>4) ~ '^(0|[1-9][0-9]{0,29})$')) and (${table.opponentDailyScores}->5 is null or jsonb_typeof(${table.opponentDailyScores}->5) = 'null' or (jsonb_typeof(${table.opponentDailyScores}->5) = 'string' and (${table.opponentDailyScores}->>5) ~ '^(0|[1-9][0-9]{0,29})$'))`),
  check("vs_matchups_reported_points_check", sql`(${table.reportedOurPoints} is null) = (${table.reportedOpponentPoints} is null) and (${table.reportedOurPoints} is null or (${table.reportedOurPoints} between 0 and 13 and ${table.reportedOpponentPoints} between 0 and 13 and ${table.reportedOurPoints} + ${table.reportedOpponentPoints} <= 13))`),
  check("vs_matchups_owned_fields_check", sql`jsonb_typeof(${table.opponentInfoOwnedFields}) = 'array' and ${table.opponentInfoOwnedFields} <@ '["day:1","day:2","day:3","day:4","day:5","day:6","opponentName","opponentServer","opponentTag","weekOutcome"]'::jsonb`),
]);

export const vsMatchDayResults = pgTable("vs_match_day_results", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  matchupId: text("matchup_id").notNull(),
  recordedDate: text("recorded_date").notNull(),
  ourScore: numeric("our_score", { precision: 30, scale: 0 }),
  opponentScore: numeric("opponent_score", { precision: 30, scale: 0 }),
  outcome: text("outcome").$type<import("@/lib/vs-performance/match-results.shared").VsOutcome>().notNull().default("pending"),
  finality: text("finality").$type<import("@/lib/vs-performance/match-results.shared").VsFinality>().notNull().default("unconfirmed"),
  source: text("source").$type<import("@/lib/vs-performance/match-results.shared").VsResultSource>().notNull().default("hq_manual"),
  sourceRef: text("source_ref"),
  sourceRevision: text("source_revision"),
  hqConfirmed: integer("hq_confirmed").notNull().default(0),
  version: integer("version").notNull().default(1),
  recordedByHqUserId: text("recorded_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  foreignKey({
    columns: [table.matchupId, table.allianceId],
    foreignColumns: [vsMatchups.id, vsMatchups.allianceId],
    name: "vs_match_day_results_matchup_alliance_fk",
  }).onDelete("cascade"),
  unique("vs_match_day_results_matchup_date_unique").on(table.matchupId, table.recordedDate),
  index("vs_match_day_results_alliance_idx").on(table.allianceId, table.recordedDate),
  check("vs_match_day_results_scores_paired_check", sql`(${table.ourScore} is null) = (${table.opponentScore} is null)`),
  check("vs_match_day_results_scores_nonnegative_check", sql`${table.ourScore} >= 0 and ${table.opponentScore} >= 0`),
  check("vs_match_day_results_outcome_check", sql`${table.outcome} in ('pending', 'won', 'lost')`),
  check("vs_match_day_results_finality_check", sql`${table.finality} in ('unconfirmed', 'final')`),
  check("vs_match_day_results_source_check", sql`${table.source} in ('hq_manual', 'ashed_import', 'reviewed_upload')`),
  check("vs_match_day_results_version_check", sql`${table.version} > 0`),
  check("vs_match_day_results_recorded_weekday_check", sql`extract(isodow from ${table.recordedDate}::date) between 1 and 6`),
]);

export const vsMatchObservations = pgTable("vs_match_observations", {
  id: text("id").primaryKey(),
  sequence: bigserial("sequence", { mode: "bigint" }).notNull(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  matchupId: text("matchup_id").notNull(),
  recordedDate: text("recorded_date"),
  source: text("source").$type<import("@/lib/vs-performance/match-results.shared").VsResultSource>().notNull(),
  sourceRef: text("source_ref"),
  sourceRevision: text("source_revision"),
  requestId: text("request_id").notNull(),
  contentHash: text("content_hash").notNull(),
  snapshot: jsonb("snapshot").$type<import("@/lib/vs-performance/match-results.shared").VsNormalizedResult | import("@/lib/vs-performance/match-results.shared").VsIdentitySnapshot>().notNull(),
  nativeVersion: integer("native_version").notNull().default(0),
  disposition: text("disposition").$type<"applied" | "conflict" | "reviewed_keep_hq" | "reviewed_use_ashed" | "superseded">().notNull().default("applied"),
  observedAt: timestamp("observed_at", { withTimezone: true }).defaultNow().notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
  actorHqUserId: text("actor_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
}, (table) => [
  foreignKey({
    columns: [table.matchupId, table.allianceId],
    foreignColumns: [vsMatchups.id, vsMatchups.allianceId],
    name: "vs_match_observations_matchup_alliance_fk",
  }).onDelete("cascade"),
  unique("vs_match_observations_request_unique").on(table.matchupId, table.recordedDate, table.requestId),
  uniqueIndex("vs_match_observations_sequence_unique").on(table.sequence),
  index("vs_match_observations_matchup_idx").on(table.matchupId, table.recordedDate),
  check("vs_match_observations_source_check", sql`${table.source} in ('hq_manual', 'ashed_import', 'reviewed_upload')`),
  check("vs_match_observations_disposition_check", sql`${table.disposition} in ('applied', 'conflict', 'reviewed_keep_hq', 'reviewed_use_ashed', 'superseded')`),
  check("vs_match_observations_recorded_weekday_check", sql`${table.recordedDate} is null or extract(isodow from ${table.recordedDate}::date) between 1 and 6`),
]);

export const vsMatchupAshedSync = pgTable("vs_matchup_ashed_sync", {
  matchupId: text("matchup_id").notNull(),
  allianceId: text("alliance_id").notNull(),
  baselineSnapshot: jsonb("baseline_snapshot").$type<import("@/lib/vs-performance/opponent-info.shared").AshedOpponentSnapshot | null>(),
  observedSnapshot: jsonb("observed_snapshot").$type<import("@/lib/vs-performance/opponent-info.shared").AshedOpponentSnapshot | null>(),
  dirtyFields: jsonb("dirty_fields").$type<import("@/lib/vs-performance/opponent-info.shared").VsOpponentField[]>().notNull().default([]),
  conflictFields: jsonb("conflict_fields").$type<import("@/lib/vs-performance/opponent-info.shared").VsOpponentField[]>().notNull().default([]),
  requestedVersion: integer("requested_version").notNull().default(0),
  processedVersion: integer("processed_version").notNull().default(0),
  status: text("status").$type<import("@/lib/vs-performance/weekly-view.shared").VsMatchupSyncStatus>().notNull().default("idle"),
  errorCode: text("error_code"),
  leaseToken: text("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.matchupId, table.allianceId], name: "vs_matchup_ashed_sync_pk" }),
  foreignKey({
    columns: [table.matchupId, table.allianceId],
    foreignColumns: [vsMatchups.id, vsMatchups.allianceId],
    name: "vs_matchup_ashed_sync_matchup_alliance_fk",
  }).onDelete("cascade"),
  index("vs_matchup_ashed_sync_alliance_idx").on(table.allianceId),
  check("vs_matchup_ashed_sync_status_check", sql`${table.status} in ('idle', 'pending', 'synced', 'conflict', 'credentials_required', 'failed', 'uncertain')`),
  check("vs_matchup_ashed_sync_dirty_fields_check", sql`jsonb_typeof(${table.dirtyFields}) = 'array' and ${table.dirtyFields} <@ '["day:1","day:2","day:3","day:4","day:5","day:6","opponentName","opponentServer","opponentTag","weekOutcome"]'::jsonb`),
  check("vs_matchup_ashed_sync_conflict_fields_check", sql`jsonb_typeof(${table.conflictFields}) = 'array' and ${table.conflictFields} <@ '["day:1","day:2","day:3","day:4","day:5","day:6","opponentName","opponentServer","opponentTag","weekOutcome"]'::jsonb`),
  check("vs_matchup_ashed_sync_versions_check", sql`${table.requestedVersion} >= 0 and ${table.processedVersion} >= 0`),
]);

export const vsCaptureReviews = pgTable("vs_capture_reviews", {
  id: text("id").primaryKey(),
  allianceId: text("alliance_id").notNull().references(() => alliances.id, { onDelete: "cascade" }),
  createdByHqUserId: text("created_by_hq_user_id").references(() => hqUsers.id, { onDelete: "set null" }),
  kind: text("kind").$type<import("@/lib/vs-performance/vs-capture.shared").VsCaptureKind>().notNull(),
  imageSha256: text("image_sha256").notNull(),
  candidate: jsonb("candidate").$type<import("@/lib/vs-performance/vs-capture.shared").VsCaptureCandidate>().notNull(),
  status: text("status").$type<"review" | "complete">().notNull().default("review"),
  version: integer("version").notNull().default(1),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  completedRequestId: text("completed_request_id"),
  completedBodyHash: text("completed_body_hash"),
  completedResult: jsonb("completed_result").$type<Record<string, unknown> | null>(),
}, (table) => [
  index("vs_capture_reviews_alliance_idx").on(table.allianceId, table.createdAt),
  index("vs_capture_reviews_expires_idx").on(table.expiresAt),
  check("vs_capture_reviews_kind_check", sql`${table.kind} in ('weekly_overview', 'daily_totals')`),
  check("vs_capture_reviews_status_check", sql`${table.status} in ('review', 'complete')`),
  check("vs_capture_reviews_version_check", sql`${table.version} > 0`),
]);

export const navigationPreferences = pgTable("navigation_preferences", {
  hqUserId: text("hq_user_id")
    .primaryKey()
    .references(() => hqUsers.id, { onDelete: "cascade" }),
  showAshedPages: boolean("show_ashed_pages").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const navigationFavorites = pgTable(
  "navigation_favorites",
  {
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    destinationId: text("destination_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.hqUserId, table.destinationId] }),
  ],
);

export const navigationRecents = pgTable(
  "navigation_recents",
  {
    hqUserId: text("hq_user_id")
      .notNull()
      .references(() => hqUsers.id, { onDelete: "cascade" }),
    destinationId: text("destination_id").notNull(),
    lastVisitedAt: timestamp("last_visited_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.hqUserId, table.destinationId] }),
    index("navigation_recents_user_time_idx").on(
      table.hqUserId,
      table.lastVisitedAt.desc(),
    ),
  ],
);

export type PerformanceNote = typeof performanceNotes.$inferSelect;
export type PerformanceNoteMember = typeof performanceNoteMembers.$inferSelect;
