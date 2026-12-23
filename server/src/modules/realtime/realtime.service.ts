import { prisma } from '../../config/db';

export const REALTIME_TOPICS = [
  'schedules',
  'leave_ledger',
  'leave_requests',
  'timesheets',
  'overtime',
  'notifications',
  'zalo_bot',
  'employees',
  'departments',
  'users',
  'calendar',
] as const;

export type RealtimeTopic = (typeof REALTIME_TOPICS)[number];

export interface RealtimeBumpMeta {
  actorId?: string | null;
  summary?: string | null;
}

export interface RealtimeRevisionEntry {
  version: number;
  lastActorId: string | null;
  lastSummary: string | null;
  updatedAt: string;
}

export interface RealtimeSnapshot {
  serverTime: string;
  revisions: Partial<Record<RealtimeTopic, RealtimeRevisionEntry>>;
}

const VALID_TOPIC_SET = new Set<string>(REALTIME_TOPICS);

export function normalizeRealtimeTopics(topics: readonly RealtimeTopic[]): RealtimeTopic[] {
  const unique = new Set<RealtimeTopic>();
  for (const t of topics) {
    if (VALID_TOPIC_SET.has(t)) {
      unique.add(t);
    }
  }
  return Array.from(unique);
}

export function sanitizeRealtimeSummary(summary?: string | null): string | null {
  if (!summary) return null;
  const trimmed = summary.replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 200);
}

export function formatRealtimeSnapshot(
  rows: Array<{
    topic: string;
    version: number;
    lastActorId: string | null;
    lastSummary: string | null;
    updatedAt: Date;
  }>,
  now = new Date()
): RealtimeSnapshot {
  const revisions: Partial<Record<RealtimeTopic, RealtimeRevisionEntry>> = {};
  for (const row of rows) {
    if (!VALID_TOPIC_SET.has(row.topic)) continue;
    revisions[row.topic as RealtimeTopic] = {
      version: row.version,
      lastActorId: row.lastActorId,
      lastSummary: row.lastSummary,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
  return {
    serverTime: now.toISOString(),
    revisions,
  };
}

/**
 * Increments revision counters for the given domain topics.
 * Safe to call without breaking the primary mutation if DB momentarily fails.
 */
export async function bumpRealtimeTopics(
  topics: readonly RealtimeTopic[],
  meta?: RealtimeBumpMeta
): Promise<void> {
  const uniqueTopics = normalizeRealtimeTopics(topics);
  if (uniqueTopics.length === 0) return;

  const actorId = meta?.actorId ?? null;
  const summary = sanitizeRealtimeSummary(meta?.summary);

  try {
    await Promise.all(
      uniqueTopics.map((topic) =>
        prisma.realtimeRevision.upsert({
          where: { topic },
          create: {
            topic,
            version: 1,
            lastActorId: actorId,
            lastSummary: summary,
          },
          update: {
            version: { increment: 1 },
            lastActorId: actorId,
            lastSummary: summary,
          },
        })
      )
    );
  } catch (err) {
    console.warn(
      '[Realtime] Không thể cập nhật revision:',
      err instanceof Error ? err.message : err
    );
  }
}

export async function getRealtimeSnapshot(): Promise<RealtimeSnapshot> {
  const rows = await prisma.realtimeRevision.findMany({
    select: {
      topic: true,
      version: true,
      lastActorId: true,
      lastSummary: true,
      updatedAt: true,
    },
  });
  return formatRealtimeSnapshot(rows);
}
