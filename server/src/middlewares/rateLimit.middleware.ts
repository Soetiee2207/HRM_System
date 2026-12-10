import { Request } from 'express';
import { AppError } from '../utils/errors';

interface AttemptRecord {
  timestamps: number[];
}

const WINDOW_MS = 15 * 60 * 1000; // 15 phút
const MAX_FAILS_PER_EMAIL_IP = 10;
const MAX_FAILS_PER_IP = 25;

const attemptsStore = new Map<string, AttemptRecord>();

function pruneAndCount(key: string, now: number): number {
  const rec = attemptsStore.get(key);
  if (!rec) return 0;
  const fresh = rec.timestamps.filter((t) => now - t < WINDOW_MS);
  if (fresh.length === 0) {
    attemptsStore.delete(key);
    return 0;
  }
  rec.timestamps = fresh;
  return fresh.length;
}

function pushAttempt(key: string, now: number) {
  const rec = attemptsStore.get(key) ?? { timestamps: [] };
  rec.timestamps = rec.timestamps.filter((t) => now - t < WINDOW_MS);
  rec.timestamps.push(now);
  attemptsStore.set(key, rec);

  // Giới hạn kích thước Map tránh rò rỉ bộ nhớ trên tiến trình chạy lâu
  if (attemptsStore.size > 5000) {
    for (const [k, v] of attemptsStore.entries()) {
      if (v.timestamps.every((t) => now - t >= WINDOW_MS)) {
        attemptsStore.delete(k);
      }
    }
  }
}

export function getClientIp(req: Pick<Request, 'headers' | 'ip' | 'socket'>): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  if (Array.isArray(fwd) && fwd.length > 0) {
    return fwd[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function assertLoginAllowed(ip: string, email: string, now: number = Date.now()) {
  const normalizedEmail = email.trim().toLowerCase();
  const ipCount = pruneAndCount(`ip:${ip}`, now);
  const emailIpCount = pruneAndCount(`acct:${ip}:${normalizedEmail}`, now);

  if (emailIpCount >= MAX_FAILS_PER_EMAIL_IP || ipCount >= MAX_FAILS_PER_IP) {
    throw new AppError(
      429,
      'TOO_MANY_REQUESTS',
      'Bạn đã nhập sai thông tin đăng nhập quá nhiều lần. Vui lòng thử lại sau 15 phút.'
    );
  }
}

export function recordLoginFailure(ip: string, email: string, now: number = Date.now()) {
  const normalizedEmail = email.trim().toLowerCase();
  pushAttempt(`ip:${ip}`, now);
  if (normalizedEmail) {
    pushAttempt(`acct:${ip}:${normalizedEmail}`, now);
  }
}

export function clearLoginFailures(ip: string, email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  attemptsStore.delete(`acct:${ip}:${normalizedEmail}`);
}

export function resetRateLimitStoreForTest() {
  attemptsStore.clear();
}
