import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { http } from '@/api/http';
import { useAuth } from '@/stores/auth.context';
import {
  subscribeLocalRealtimeBroadcast,
  TOPIC_TO_QUERY_KEYS,
  type RealtimeTopic,
} from '@/lib/realtime';

interface RealtimeRevisionEntry {
  version: number;
  lastActorId: string | null;
  lastSummary: string | null;
  updatedAt: string;
}

interface RealtimePulseResponse {
  serverTime: string;
  revisions: Partial<Record<RealtimeTopic, RealtimeRevisionEntry>>;
}

export type RealtimeStatus = 'live' | 'syncing' | 'offline';

const PULSE_INTERVAL_MS = 8000;
const TOAST_THROTTLE_MS = 4000;

export function useRealtimeSync(enabled = true) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [status, setStatus] = useState<RealtimeStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'live'
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const prevVersionsRef = useRef<Partial<Record<RealtimeTopic, number>> | null>(null);
  const inFlightRef = useRef(false);
  const lastToastAtRef = useRef(0);

  const invalidateTopics = useCallback(
    (topics: RealtimeTopic[]) => {
      const seenKeys = new Set<string>();
      for (const topic of topics) {
        const keys = TOPIC_TO_QUERY_KEYS[topic];
        if (!keys) continue;
        for (const key of keys) {
          const sig = key.join(':');
          if (seenKeys.has(sig)) continue;
          seenKeys.add(sig);
          void queryClient.invalidateQueries({ queryKey: key });
        }
      }
    },
    [queryClient]
  );

  const runPulse = useCallback(async () => {
    if (!enabled || !user) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setStatus('offline');
      return;
    }
    if (inFlightRef.current) return;

    inFlightRef.current = true;
    try {
      const res = await http.get<{ success: boolean; data: RealtimePulseResponse }>(
        '/realtime/pulse',
        { timeout: 8000 }
      );
      const revisions = res.data?.data?.revisions ?? {};
      const prev = prevVersionsRef.current;

      if (!prev) {
        // First pulse sets baseline versions without triggering unnecessary refetches
        const baseline: Partial<Record<RealtimeTopic, number>> = {};
        for (const [topic, entry] of Object.entries(revisions)) {
          if (entry) baseline[topic as RealtimeTopic] = entry.version;
        }
        prevVersionsRef.current = baseline;
      } else {
        const changedTopics: RealtimeTopic[] = [];
        let externalSummary: string | null = null;

        for (const [rawTopic, entry] of Object.entries(revisions)) {
          if (!entry) continue;
          const topic = rawTopic as RealtimeTopic;
          const oldVersion = prev[topic] ?? 0;
          if (entry.version > oldVersion) {
            prev[topic] = entry.version;
            changedTopics.push(topic);
            if (entry.lastActorId !== user.id && entry.lastSummary && !externalSummary) {
              externalSummary = entry.lastSummary;
            }
          }
        }

        if (changedTopics.length > 0) {
          setStatus('syncing');
          invalidateTopics(changedTopics);

          const now = Date.now();
          if (externalSummary && now - lastToastAtRef.current >= TOAST_THROTTLE_MS) {
            lastToastAtRef.current = now;
            toast.info(externalSummary, {
              description: 'Dữ liệu trên trang đã tự động cập nhật.',
              duration: 3500,
            });
          }
        }
      }

      setLastSyncedAt(new Date());
      setStatus('live');
    } catch {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('offline');
      }
    } finally {
      inFlightRef.current = false;
    }
  }, [enabled, user, invalidateTopics]);

  // Reset baseline when user changes (login/logout)
  useEffect(() => {
    prevVersionsRef.current = null;
  }, [user?.id]);

  // Cross-tab instant sync (0ms)
  useEffect(() => {
    if (!enabled || !user) return;
    return subscribeLocalRealtimeBroadcast((topics) => {
      invalidateTopics(topics);
      setLastSyncedAt(new Date());
    });
  }, [enabled, user, invalidateTopics]);

  // Periodic lightweight pulse + instant wake-up on visibility / focus / online
  useEffect(() => {
    if (!enabled || !user) return;

    void runPulse();

    const timer = window.setInterval(() => {
      void runPulse();
    }, PULSE_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runPulse();
      }
    };
    const onFocus = () => {
      void runPulse();
    };
    const onOnline = () => {
      setStatus('syncing');
      void runPulse();
    };
    const onOffline = () => {
      setStatus('offline');
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [enabled, user, runPulse]);

  return { status, lastSyncedAt, syncNow: runPulse };
}
