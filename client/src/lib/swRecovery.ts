const RELOAD_STORAGE_KEY = 'hrm_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 15_000;

export function isStaleChunkError(err: unknown): boolean {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : '';
  return /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|loading chunk|expected a javascript(?:-or-wasm)? module script|mime type/i.test(
    message
  );
}

export function tryAutoReloadForStaleChunk(): boolean {
  try {
    const now = Date.now();
    const last = Number(sessionStorage.getItem(RELOAD_STORAGE_KEY) || '0');
    if (Number.isFinite(last) && now - last < RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(RELOAD_STORAGE_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears Cache Storage entries without unregistering the Service Worker,
 * so Web Push subscriptions remain intact, then reloads the app cleanly.
 */
export async function refreshAppShell(): Promise<void> {
  try {
    sessionStorage.removeItem(RELOAD_STORAGE_KEY);
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg?.update().catch(() => {});
    }
  } finally {
    window.location.reload();
  }
}
