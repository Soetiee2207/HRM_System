/**
 * Executes non-critical side effects (Web Push, SystemLog, HrNotification)
 * without blocking the HTTP response. On Vercel Serverless, hooks into
 * the request context's `waitUntil` when available so background work
 * finishes reliably after the response is flushed.
 */
interface VercelRequestContext {
  get?: () => { waitUntil?: (promise: Promise<unknown>) => void } | undefined;
}

const VERCEL_CTX_SYMBOL = Symbol.for('@vercel/request-context');

export function runInBackground(label: string, fn: () => Promise<unknown>): void {
  let promise: Promise<unknown>;
  try {
    promise = Promise.resolve().then(fn);
  } catch (err) {
    console.error(`[Background:${label}] sync error:`, err);
    return;
  }

  const handled = promise.catch((err) => {
    console.error(`[Background:${label}] failed:`, err);
  });

  try {
    const ctx = (globalThis as Record<symbol, VercelRequestContext | undefined>)[VERCEL_CTX_SYMBOL];
    const waitUntil = ctx?.get?.()?.waitUntil;
    if (typeof waitUntil === 'function') {
      waitUntil(handled);
    }
  } catch {
    // Ignore outside Vercel runtime
  }
}
