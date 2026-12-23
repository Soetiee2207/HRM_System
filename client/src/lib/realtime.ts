export type RealtimeTopic =
  | 'schedules'
  | 'leave_ledger'
  | 'leave_requests'
  | 'timesheets'
  | 'overtime'
  | 'notifications'
  | 'zalo_bot'
  | 'employees'
  | 'departments'
  | 'users'
  | 'calendar';

export const TOPIC_TO_QUERY_KEYS: Record<RealtimeTopic, readonly (readonly string[])[]> = {
  schedules: [
    ['weekly-schedule'],
    ['dashboard-today'],
    ['week-locks'],
    ['audit-logs'],
    ['monthly-report'],
    ['caddie-schedule'],
  ],
  leave_ledger: [
    ['leave-ledger'],
    ['leave-ledger-emp'],
    ['dashboard-leave-ledger'],
    ['caddie-overview'],
  ],
  leave_requests: [
    ['leave-requests'],
    ['leave-requests-badge'],
    ['caddie-requests'],
  ],
  timesheets: [['timesheets']],
  overtime: [
    ['overtime-records'],
    ['overtime-summary'],
    ['overtime-calendar'],
    ['overtime-badge'],
    ['comp-off-balance'],
  ],
  notifications: [['hr-notifications'], ['hr-notifications-badge']],
  zalo_bot: [['zalo-bot-logs'], ['zalo-bot-groups'], ['zalo-bot-config']],
  employees: [
    ['employees'],
    ['employees-for-overtime'],
    ['dashboard-today'],
    ['weekly-schedule'],
    ['leave-ledger'],
    ['timesheets'],
  ],
  departments: [['departments-list'], ['departments-admin']],
  users: [['system-users']],
  calendar: [['calendar-events'], ['calendar-holidays'], ['calendar-upcoming']],
};

const MUTATING_METHODS = new Set(['post', 'put', 'patch', 'delete']);

const URL_TOPIC_RULES: Array<{
  prefix: string;
  topics: RealtimeTopic[];
  exclude?: RegExp[];
}> = [
  {
    prefix: '/schedules',
    topics: ['schedules', 'leave_ledger', 'timesheets', 'leave_requests', 'notifications'],
  },
  { prefix: '/leave-ledger', topics: ['leave_ledger', 'schedules', 'timesheets'] },
  {
    prefix: '/leave-requests',
    topics: ['leave_requests', 'schedules', 'leave_ledger', 'timesheets', 'notifications'],
  },
  { prefix: '/timesheets', topics: ['timesheets', 'leave_ledger'] },
  { prefix: '/overtime', topics: ['overtime', 'notifications'] },
  { prefix: '/employees', topics: ['employees', 'schedules', 'leave_ledger', 'timesheets'] },
  { prefix: '/departments', topics: ['departments', 'schedules'] },
  { prefix: '/users', topics: ['users'] },
  { prefix: '/calendar', topics: ['calendar', 'schedules'] },
  { prefix: '/zalo-bot', topics: ['zalo_bot'], exclude: [/\/simulate$/, /\/test$/] },
  { prefix: '/caddie', topics: ['leave_requests', 'schedules', 'leave_ledger', 'notifications'] },
  { prefix: '/excel', topics: ['schedules', 'leave_ledger', 'timesheets', 'employees'] },
  {
    prefix: '/backup',
    topics: [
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
    ],
    exclude: [/\/export/],
  },
];

export function resolveTopicsForRequestUrl(
  method?: string,
  url?: string
): RealtimeTopic[] {
  if (!method || !url) return [];
  if (!MUTATING_METHODS.has(method.toLowerCase())) return [];
  const pathname = url.split('?')[0] ?? '';
  const normalized = pathname.startsWith('/api/v1') ? pathname.slice('/api/v1'.length) : pathname;

  for (const rule of URL_TOPIC_RULES) {
    if (!normalized.startsWith(rule.prefix)) continue;
    if (rule.exclude?.some((re) => re.test(normalized))) return [];
    return rule.topics;
  }
  return [];
}

const CHANNEL_NAME = 'hrm-realtime-sync';
const STORAGE_KEY = 'hrm_realtime_broadcast';
const TAB_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

interface BroadcastPayload {
  tabId: string;
  topics: RealtimeTopic[];
  ts: number;
}

let sharedChannel: BroadcastChannel | null = null;

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

export function broadcastRealtimeTopics(topics: RealtimeTopic[]): void {
  if (topics.length === 0 || typeof window === 'undefined') return;
  const payload: BroadcastPayload = { tabId: TAB_ID, topics, ts: Date.now() };

  const ch = getBroadcastChannel();
  if (ch) {
    try {
      ch.postMessage(payload);
      return;
    } catch {
      // Fallback to localStorage below
    }
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function subscribeLocalRealtimeBroadcast(
  onTopics: (topics: RealtimeTopic[]) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handlePayload = (payload: BroadcastPayload | null) => {
    if (!payload || payload.tabId === TAB_ID || !Array.isArray(payload.topics)) return;
    if (payload.topics.length > 0) {
      onTopics(payload.topics);
    }
  };

  const ch = getBroadcastChannel();
  const onMessage = (ev: MessageEvent<BroadcastPayload>) => {
    handlePayload(ev.data);
  };
  ch?.addEventListener('message', onMessage);

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== STORAGE_KEY || !ev.newValue) return;
    try {
      handlePayload(JSON.parse(ev.newValue) as BroadcastPayload);
    } catch {
      // Ignore malformed storage data
    }
  };
  window.addEventListener('storage', onStorage);

  return () => {
    ch?.removeEventListener('message', onMessage);
    window.removeEventListener('storage', onStorage);
  };
}
