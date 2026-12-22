export const ZALO_MAX_POLLING_TIMEOUT_SECONDS = 25;
export const ZALO_DEFAULT_POLLING_TIMEOUT_SECONDS = 20;
export const ZALO_MAX_MESSAGE_LENGTH = 2000;

export interface ZaloUser {
  id: string;
  is_bot?: boolean;
  display_name?: string;
}

export interface ZaloChat {
  id: string;
  chat_type: 'PRIVATE' | 'GROUP' | string;
}

export interface ZaloMessage {
  message_id: string;
  date?: number;
  message_type?: string;
  chat: ZaloChat;
  from: ZaloUser;
  text?: string;
}

export interface ZaloWebhookEvent {
  event_name: string;
  message?: ZaloMessage;
  [key: string]: unknown;
}

export interface ZaloGetMeResult {
  id: string;
  account_name: string;
  account_type: string;
  can_join_groups: boolean;
}

export interface ZaloSendMessageResult {
  message_id: string;
  date: number;
  message_type?: string;
}

export interface ZaloDeleteWebhookResult {
  url: string;
  updated_at: number;
}

type ZaloApiResponse<T> =
  | { ok: true; result: T; error_code?: number }
  | { ok: false; error_code: number; description: string };

export function splitZaloMessageChunks(
  text: string,
  maxLength = ZALO_MAX_MESSAGE_LENGTH
): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxLength) return [trimmed];

  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    if (current.trim().length > 0) chunks.push(current.trim());
    current = '';
  };

  for (const line of trimmed.split('\n')) {
    if (line.length > maxLength) {
      pushCurrent();
      for (let i = 0; i < line.length; i += maxLength) {
        chunks.push(line.slice(i, i + maxLength));
      }
      continue;
    }
    const candidate = current.length === 0 ? line : `${current}\n${line}`;
    if (candidate.length <= maxLength) {
      current = candidate;
    } else {
      pushCurrent();
      current = line;
    }
  }
  pushCurrent();
  return chunks;
}

export function redactBotToken(input: string, token?: string | null): string {
  let out = input;
  if (token && token.length > 0) {
    out = out.split(token).join('[REDACTED_TOKEN]');
  }
  return out.replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot[REDACTED_TOKEN]');
}

export class ZaloApiError extends Error {
  readonly statusCode?: number;
  readonly errorCode?: number;
  readonly retryable: boolean;

  constructor(
    message: string,
    opts: { statusCode?: number; errorCode?: number; retryable: boolean; cause?: unknown }
  ) {
    super(message);
    this.name = 'ZaloApiError';
    this.statusCode = opts.statusCode;
    this.errorCode = opts.errorCode;
    this.retryable = opts.retryable;
    if (opts.cause !== undefined) this.cause = opts.cause;
  }
}

export class ZaloBotClient {
  private readonly token: string;
  private readonly baseUrl: string;
  private readonly apiTimeoutMs: number;
  private readonly maxRetries: number;

  constructor(opts: {
    token: string;
    baseUrl?: string;
    apiTimeoutMs?: number;
    maxRetries?: number;
  }) {
    if (!opts.token || opts.token.trim().length === 0) {
      throw new Error('ZaloBotClient requires a non-empty bot token');
    }
    this.token = opts.token.trim();
    this.baseUrl = (opts.baseUrl ?? 'https://bot-api.zaloplatforms.com').replace(/\/+$/, '');
    this.apiTimeoutMs = opts.apiTimeoutMs ?? 10_000;
    this.maxRetries = opts.maxRetries ?? 2;
  }

  getMe(): Promise<ZaloGetMeResult> {
    return this.requestWithRetry<ZaloGetMeResult>('getMe', {}, this.apiTimeoutMs, this.maxRetries);
  }

  async getUpdates(params?: { timeout?: number }): Promise<ZaloWebhookEvent | null> {
    const requested = params?.timeout ?? ZALO_DEFAULT_POLLING_TIMEOUT_SECONDS;
    const timeoutSeconds = Math.min(
      ZALO_MAX_POLLING_TIMEOUT_SECONDS,
      Math.max(1, Math.floor(requested))
    );
    const httpTimeoutMs = timeoutSeconds * 1000 + 5000;

    try {
      return await this.requestOnce<ZaloWebhookEvent>(
        'getUpdates',
        { timeout: timeoutSeconds },
        httpTimeoutMs
      );
    } catch (err) {
      if (err instanceof ZaloApiError && err.errorCode === 408) {
        return null;
      }
      throw err;
    }
  }

  sendMessage(params: { chat_id: string; text: string }): Promise<ZaloSendMessageResult> {
    const text = params.text.trim();
    if (!text) {
      throw new ZaloApiError('sendMessage requires non-empty text', { retryable: false });
    }
    const safeText =
      text.length > ZALO_MAX_MESSAGE_LENGTH
        ? `${text.slice(0, ZALO_MAX_MESSAGE_LENGTH - 3)}...`
        : text;
    return this.requestWithRetry<ZaloSendMessageResult>(
      'sendMessage',
      { chat_id: params.chat_id, text: safeText },
      this.apiTimeoutMs,
      this.maxRetries
    );
  }

  setWebhook(params: { url: string; secret_token?: string }): Promise<boolean> {
    return this.requestWithRetry<boolean>(
      'setWebhook',
      {
        url: params.url,
        ...(params.secret_token ? { secret_token: params.secret_token } : {}),
      },
      this.apiTimeoutMs,
      this.maxRetries
    );
  }

  deleteWebhook(): Promise<ZaloDeleteWebhookResult> {
    return this.requestWithRetry<ZaloDeleteWebhookResult>(
      'deleteWebhook',
      {},
      this.apiTimeoutMs,
      this.maxRetries
    );
  }

  private async requestWithRetry<T>(
    method: string,
    body: Record<string, unknown>,
    timeoutMs: number,
    maxRetries: number
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        return await this.requestOnce<T>(method, body, timeoutMs);
      } catch (err) {
        lastError = err;
        const retryable = err instanceof ZaloApiError && err.retryable;
        if (!retryable || attempt === maxRetries) break;
        await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
      }
    }
    throw lastError;
  }

  private async requestOnce<T>(
    method: string,
    body: Record<string, unknown>,
    timeoutMs: number
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const url = `${this.baseUrl}/bot${this.token}/${method}`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const rawText = await res.text();
      let payload: ZaloApiResponse<T> | null = null;
      try {
        payload = JSON.parse(rawText) as ZaloApiResponse<T>;
      } catch {
        payload = null;
      }

      if (!res.ok) {
        const desc =
          payload && !payload.ok
            ? payload.description
            : `HTTP ${res.status} từ Zalo Bot API (${method})`;
        throw new ZaloApiError(redactBotToken(desc, this.token), {
          statusCode: res.status,
          errorCode: payload && !payload.ok ? payload.error_code : undefined,
          retryable: res.status === 429 || res.status >= 500,
        });
      }

      if (!payload || !payload.ok) {
        const errCode = payload && !payload.ok ? payload.error_code : undefined;
        const desc =
          payload && !payload.ok
            ? payload.description
            : `Phản hồi không hợp lệ từ Zalo Bot API (${method})`;
        throw new ZaloApiError(redactBotToken(desc, this.token), {
          statusCode: res.status,
          errorCode: errCode,
          retryable: errCode === 429 || (errCode !== undefined && errCode >= 500),
        });
      }

      return payload.result;
    } catch (err) {
      if (err instanceof ZaloApiError) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      throw new ZaloApiError(redactBotToken(`Lỗi kết nối Zalo Bot API: ${msg}`, this.token), {
        retryable: true,
        cause: err,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
