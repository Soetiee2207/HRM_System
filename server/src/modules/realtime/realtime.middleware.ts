import type { NextFunction, Request, Response } from 'express';
import { bumpRealtimeTopics, type RealtimeTopic } from './realtime.service';

interface MutationRule {
  prefix: string;
  topics: RealtimeTopic[];
  summary: string;
  excludePaths?: RegExp[];
}

const MUTATION_RULES: MutationRule[] = [
  {
    prefix: '/api/v1/schedules',
    topics: ['schedules', 'leave_ledger', 'timesheets', 'leave_requests', 'notifications'],
    summary: 'Lịch chia ca tuần vừa được cập nhật',
  },
  {
    prefix: '/api/v1/leave-ledger',
    topics: ['leave_ledger', 'schedules', 'timesheets'],
    summary: 'Bảng phép năm vừa được cập nhật',
  },
  {
    prefix: '/api/v1/leave-requests',
    topics: ['leave_requests', 'schedules', 'leave_ledger', 'timesheets', 'notifications'],
    summary: 'Đơn nghỉ phép / Thông báo HCNS vừa có thay đổi',
  },
  {
    prefix: '/api/v1/timesheets',
    topics: ['timesheets', 'leave_ledger'],
    summary: 'Bảng chấm công vừa được cập nhật',
  },
  {
    prefix: '/api/v1/overtime',
    topics: ['overtime', 'notifications'],
    summary: 'Dữ liệu tăng ca vừa có thay đổi',
  },
  {
    prefix: '/api/v1/employees',
    topics: ['employees', 'schedules', 'leave_ledger', 'timesheets'],
    summary: 'Hồ sơ nhân sự vừa được cập nhật',
  },
  {
    prefix: '/api/v1/departments',
    topics: ['departments', 'schedules'],
    summary: 'Bộ phận & công thức ca vừa được cập nhật',
  },
  {
    prefix: '/api/v1/users',
    topics: ['users'],
    summary: 'Tài khoản hệ thống vừa được cập nhật',
  },
  {
    prefix: '/api/v1/calendar',
    topics: ['calendar', 'schedules'],
    summary: 'Lịch sự kiện / Ngày lễ công ty vừa được cập nhật',
  },
  {
    prefix: '/api/v1/zalo-bot',
    topics: ['zalo_bot'],
    summary: 'Cấu hình Bot Zalo vừa được cập nhật',
    excludePaths: [/\/simulate$/, /\/test$/],
  },
  {
    prefix: '/api/v1/caddie',
    topics: ['leave_requests', 'schedules', 'leave_ledger', 'notifications'],
    summary: 'Yêu cầu nghỉ phép Caddie vừa có thay đổi',
  },
  {
    prefix: '/api/v1/excel',
    topics: ['schedules', 'leave_ledger', 'timesheets', 'employees'],
    summary: 'Dữ liệu vừa được import từ Excel',
  },
  {
    prefix: '/api/v1/backup',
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
    summary: 'Dữ liệu hệ thống vừa được khôi phục từ bản sao lưu',
    excludePaths: [/\/export/],
  },
];

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function resolveRealtimeMutationRule(
  method: string,
  originalUrl: string
): MutationRule | null {
  if (!MUTATING_METHODS.has(method.toUpperCase())) return null;
  const pathname = originalUrl.split('?')[0] ?? '';
  for (const rule of MUTATION_RULES) {
    if (!pathname.startsWith(rule.prefix)) continue;
    if (rule.excludePaths?.some((re) => re.test(pathname))) return null;
    return rule;
  }
  return null;
}

/**
 * Intercepts successful mutating JSON responses and awaits a lightweight
 * realtime revision bump before flushing the response (Vercel Serverless safe).
 */
export function realtimeAutoBumpMiddleware(req: Request, res: Response, next: NextFunction) {
  const rule = resolveRealtimeMutationRule(req.method, req.originalUrl);
  if (!rule) return next();

  const originalJson = res.json.bind(res);
  let bumped = false;

  res.json = ((body: unknown) => {
    if (bumped || res.statusCode < 200 || res.statusCode >= 300) {
      return originalJson(body);
    }
    bumped = true;
    const actorId = req.user?.id ?? null;
    const actorLabel = req.user?.nickname || req.user?.fullName || null;
    const summary = actorLabel ? `${actorLabel}: ${rule.summary}` : rule.summary;

    void bumpRealtimeTopics(rule.topics, { actorId, summary }).finally(() => {
      originalJson(body);
    });
    return res;
  }) as Response['json'];

  next();
}
