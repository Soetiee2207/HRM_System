import { useEffect, useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { Button } from '@/components/ui/primitives';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PwaInstallBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [dismissed, setDismissed] = useState<boolean>(
    () => sessionStorage.getItem('hrm_pwa_banner_dismissed') === '1'
  );

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true);

  const isIosSafari =
    typeof navigator !== 'undefined' &&
    /iphone|ipad|ipod/i.test(navigator.userAgent) &&
    /safari/i.test(navigator.userAgent) &&
    !/crios|fxios|edgios/i.test(navigator.userAgent);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
  };

  const handleDismiss = () => {
    sessionStorage.setItem('hrm_pwa_banner_dismissed', '1');
    setDismissed(true);
  };

  return (
    <>
      {!isOnline && (
        <div className="flex items-center justify-center gap-2 border-b border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-900 shrink-0 print:hidden">
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>Không có kết nối mạng — Dữ liệu ca/phép có thể chưa cập nhật mới nhất.</span>
        </div>
      )}

      {!isStandalone && !dismissed && deferredPrompt && (
        <div className="flex items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-950 shrink-0 md:hidden print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <Download className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
            <span className="truncate">Cài <strong>Đầm Vạc HRM</strong> lên điện thoại để mở nhanh như App</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button size="sm" className="h-7 px-2 text-[11px]" onClick={handleInstallClick}>
              Cài đặt
            </Button>
            <button
              type="button"
              onClick={handleDismiss}
              className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer"
              aria-label="Đóng"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {!isStandalone && !dismissed && !deferredPrompt && isIosSafari && (
        <div className="flex items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] text-emerald-950 shrink-0 md:hidden print:hidden">
          <span>
            Để cài App trên iPhone: bấm nút <strong>Chia sẻ (↑)</strong> → chọn{' '}
            <strong>Thêm vào MH chính</strong>.
          </span>
          <button
            type="button"
            onClick={handleDismiss}
            className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer shrink-0"
            aria-label="Đóng"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
