import React from 'react';
import { isStaleChunkError, refreshAppShell, tryAutoReloadForStaleChunk } from '@/lib/swRecovery';

interface AppErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { hasError: false, isChunkError: false };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      isChunkError: isStaleChunkError(error),
    };
  }

  componentDidCatch(error: Error) {
    console.error('[AppErrorBoundary]', error);
    if (isStaleChunkError(error)) {
      tryAutoReloadForStaleChunk();
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4">
        <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-base font-semibold text-zinc-900">
            {this.state.isChunkError
              ? 'Hệ thống vừa có bản cập nhật mới'
              : 'Đã xảy ra lỗi hiển thị'}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-zinc-600">
            {this.state.isChunkError
              ? 'Trang đang dùng phiên bản cũ nên không tải được dữ liệu giao diện. Vui lòng bấm tải lại để cập nhật.'
              : 'Không thể hiển thị trang hiện tại. Vui lòng tải lại ứng dụng.'}
          </p>
          <button
            type="button"
            onClick={() => void refreshAppShell()}
            className="mt-4 inline-flex items-center justify-center rounded-lg bg-emerald-800 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-900"
          >
            Tải lại ứng dụng
          </button>
        </div>
      </div>
    );
  }
}
