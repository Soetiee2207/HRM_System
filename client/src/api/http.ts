import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { broadcastRealtimeTopics, resolveTopicsForRequestUrl } from '@/lib/realtime';

const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';

interface RetryableConfig extends InternalAxiosRequestConfig {
  __retryCount?: number;
}

export const http = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  timeout: 15000,
});

http.interceptors.request.use((config) => {
  const token = localStorage.getItem('hrm_access_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

function shouldRetryColdStart(err: AxiosError): boolean {
  const cfg = err.config as RetryableConfig | undefined;
  if (!cfg) return false;
  const method = (cfg.method || 'get').toLowerCase();
  if (method !== 'get' && method !== 'put') return false;
  if ((cfg.__retryCount ?? 0) >= 2) return false;

  const status = err.response?.status;
  if (status === 502 || status === 503 || status === 504) return true;
  if (!err.response && err.code !== 'ERR_CANCELED') return true;
  return false;
}

http.interceptors.response.use(
  (res) => {
    const topics = resolveTopicsForRequestUrl(res.config?.method, res.config?.url);
    if (topics.length > 0) {
      broadcastRealtimeTopics(topics);
    }
    return res;
  },
  async (err: AxiosError) => {
    if (shouldRetryColdStart(err)) {
      const cfg = err.config as RetryableConfig;
      cfg.__retryCount = (cfg.__retryCount ?? 0) + 1;
      const delayMs = cfg.__retryCount * 700;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return http.request(cfg);
    }

    if (err.response?.status === 401 && !window.location.pathname.startsWith('/login')) {
      localStorage.removeItem('hrm_access_token');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  }
);

export function getApiErrorMessage(err: unknown, fallback = 'Đã xảy ra lỗi. Vui lòng thử lại.'): string {
  if (axios.isAxiosError(err)) {
    const apiMsg = (err.response?.data as { error?: { message?: string } } | undefined)?.error?.message;
    if (typeof apiMsg === 'string' && apiMsg.trim()) return apiMsg;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}
