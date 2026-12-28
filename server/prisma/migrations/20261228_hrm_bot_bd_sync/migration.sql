-- Migration: Bidirectional HRM_System <-> Bot_BaoDuong (BD) sync foundation
-- Safe idempotent PostgreSQL DDL. Review and run explicitly against HRM PostgreSQL when deploying.

ALTER TABLE "leave_requests"
  ADD COLUMN IF NOT EXISTS "external_sync_id" VARCHAR(120);

CREATE UNIQUE INDEX IF NOT EXISTS "leave_requests_external_sync_id_key"
  ON "leave_requests" ("external_sync_id");

ALTER TABLE "overtime_records"
  ADD COLUMN IF NOT EXISTS "external_sync_id" VARCHAR(120);

CREATE UNIQUE INDEX IF NOT EXISTS "overtime_records_external_sync_id_key"
  ON "overtime_records" ("external_sync_id");

CREATE TABLE IF NOT EXISTS "sync_outbox_events" (
  "id"            UUID NOT NULL DEFAULT gen_random_uuid(),
  "event_id"      VARCHAR(120) NOT NULL,
  "topic"         VARCHAR(40) NOT NULL,
  "payload_json"  TEXT NOT NULL,
  "status"        VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  "attempts"      INTEGER NOT NULL DEFAULT 0,
  "next_retry_at" TIMESTAMP(3),
  "last_error"    TEXT,
  "created_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processed_at"  TIMESTAMP(3),

  CONSTRAINT "sync_outbox_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sync_outbox_events_event_id_key" UNIQUE ("event_id")
);

CREATE INDEX IF NOT EXISTS "idx_sync_outbox_status_retry"
  ON "sync_outbox_events" ("status", "next_retry_at");

CREATE TABLE IF NOT EXISTS "sync_inbox_events" (
  "event_id"    VARCHAR(120) NOT NULL,
  "origin"      VARCHAR(40) NOT NULL,
  "topic"       VARCHAR(40) NOT NULL,
  "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "sync_inbox_events_pkey" PRIMARY KEY ("event_id")
);

CREATE INDEX IF NOT EXISTS "idx_sync_inbox_received_at"
  ON "sync_inbox_events" ("received_at");
