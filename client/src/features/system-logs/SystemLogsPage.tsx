import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ScrollText,
  Search,
  Download,
  Trash2,
  Eye,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import type { LogSeverity, SystemLogItem } from '@/types';
import { Badge, Button, Input, Label, Modal, Select, SlideOver } from '@/components/ui/primitives';

interface SystemLogsResponse {
  items: SystemLogItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  filterOptions: {
    modules: string[];
    actions: string[];
  };
}

interface SystemLogStatsResponse {
  todayCount: number;
  warningCount: number;
  pastWeekEditsCount: number;
  loginFailedTodayCount: number;
  totalCount: number;
}

const MODULE_LABELS: Record<string, string> = {
  AUTH: 'Đăng nhập & Bảo mật',
  USERS: 'Tài khoản & Phân quyền',
  EMPLOYEES: 'Hồ sơ nhân sự',
  DEPARTMENTS: 'Phòng ban & Công thức',
  SCHEDULES: 'Lịch chia ca tuần',
  LEAVE_REQUESTS: 'Đơn nghỉ phép',
  OVERTIME: 'Tăng ca',
  LEAVE_LEDGER: 'Bảng phép năm',
  BACKUP: 'Sao lưu & Khôi phục',
  SYSTEM_LOGS: 'Nhật ký hệ thống',
};

function formatDateTimeVN(iso: string) {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function SystemLogsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'' | LogSeverity>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [pastWeekOnly, setPastWeekOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [detailTarget, setDetailTarget] = useState<SystemLogItem | null>(null);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [olderThanDays, setOlderThanDays] = useState('90');
  const [exporting, setExporting] = useState(false);

  const queryParams = {
    page,
    limit: 50,
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(moduleFilter ? { module: moduleFilter } : {}),
    ...(severityFilter ? { severity: severityFilter } : {}),
    ...(fromDate ? { fromDate } : {}),
    ...(toDate ? { toDate } : {}),
    ...(pastWeekOnly ? { pastWeekOnly: 'true' } : {}),
  };

  const { data: stats } = useQuery<SystemLogStatsResponse>({
    queryKey: ['system-logs-stats'],
    queryFn: async () => {
      const res = await http.get('/system-logs/stats');
      return res.data.data;
    },
    refetchInterval: 45 * 1000,
  });

  const { data, isLoading } = useQuery<SystemLogsResponse>({
    queryKey: ['system-logs', queryParams],
    queryFn: async () => {
      const res = await http.get('/system-logs', { params: queryParams });
      return res.data.data;
    },
  });

  const purgeMutation = useMutation({
    mutationFn: async () => {
      const res = await http.delete('/system-logs/purge', {
        data: { olderThanDays: Number(olderThanDays) || 90 },
      });
      return res.data.data as { deletedCount: number; olderThanDays: number };
    },
    onSuccess: (res) => {
      toast.success(`Đã dọn dẹp ${res.deletedCount} bản ghi log cũ hơn ${res.olderThanDays} ngày.`);
      setPurgeOpen(false);
      queryClient.invalidateQueries({ queryKey: ['system-logs'] });
      queryClient.invalidateQueries({ queryKey: ['system-logs-stats'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await http.get('/system-logs/export', {
        params: queryParams,
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SYSTEM_LOGS_${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Đã xuất file Excel Nhật ký hệ thống.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setModuleFilter('');
    setSeverityFilter('');
    setFromDate('');
    setToDate('');
    setPastWeekOnly(false);
    setPage(1);
  };

  const items = data?.items ?? [];

  return (
    <div className="flex h-full flex-col overflow-hidden bg-zinc-50/40">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-3 sm:px-6 shrink-0">
        <div>
          <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight text-zinc-950">
            <ScrollText className="h-4 w-4 text-emerald-700" />
            <span>Nhật ký Hệ thống (System Logs)</span>
          </h1>
          <p className="text-xs text-zinc-500">
            Theo dõi toàn bộ hoạt động đăng nhập, phân quyền, chỉnh sửa nhân sự, duyệt phép/tăng ca, khóa tuần &amp; sao lưu dữ liệu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setPurgeOpen(true)}>
            <Trash2 className="h-3.5 w-3.5 text-rose-600" />
            <span>Dọn dẹp log cũ</span>
          </Button>
          <Button size="sm" disabled={exporting} onClick={handleExport}>
            <Download className="h-3.5 w-3.5" />
            <span>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
          </Button>
        </div>
      </header>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 border-b border-zinc-200 bg-white px-4 py-2.5 sm:grid-cols-4 sm:px-6 shrink-0">
        <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2">
          <div className="text-[11px] font-medium text-zinc-500">Sự kiện hôm nay</div>
          <div className="mt-0.5 text-lg font-bold text-emerald-800 tabular-nums">
            {stats?.todayCount ?? 0}
          </div>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
          <div className="text-[11px] font-medium text-amber-800">Cảnh báo &amp; Phân quyền</div>
          <div className="mt-0.5 text-lg font-bold text-amber-900 tabular-nums">
            {stats?.warningCount ?? 0}
          </div>
        </div>
        <div className="rounded-lg border border-rose-200 bg-rose-50/60 px-3 py-2">
          <div className="text-[11px] font-medium text-rose-800">Sửa dữ liệu tuần cũ</div>
          <div className="mt-0.5 text-lg font-bold text-rose-900 tabular-nums">
            {stats?.pastWeekEditsCount ?? 0}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2">
          <div className="text-[11px] font-medium text-zinc-500">Đăng nhập sai hôm nay</div>
          <div className="mt-0.5 text-lg font-bold text-zinc-900 tabular-nums">
            {stats?.loginFailedTodayCount ?? 0}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-white px-4 py-2.5 sm:px-6 shrink-0">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm người thao tác, nội dung, IP..."
            className="h-8 w-56 pl-8 text-xs"
          />
        </div>

        <Select
          value={moduleFilter}
          onChange={(e) => {
            setModuleFilter(e.target.value);
            setPage(1);
          }}
          className="h-8 w-44 text-xs"
        >
          <option value="">Tất cả phân hệ</option>
          {(data?.filterOptions.modules ?? Object.keys(MODULE_LABELS)).map((m) => (
            <option key={m} value={m}>
              {MODULE_LABELS[m] ?? m}
            </option>
          ))}
        </Select>

        <Select
          value={severityFilter}
          onChange={(e) => {
            setSeverityFilter(e.target.value as '' | LogSeverity);
            setPage(1);
          }}
          className="h-8 w-36 text-xs"
        >
          <option value="">Mọi mức độ</option>
          <option value="INFO">INFO (Bình thường)</option>
          <option value="WARNING">WARNING (Lưu ý)</option>
          <option value="ERROR">ERROR (Lỗi / Bảo mật)</option>
        </Select>

        <div className="flex items-center gap-1.5 text-xs">
          <Input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="h-8 w-36 text-xs"
            title="Từ ngày"
          />
          <span className="text-zinc-400">–</span>
          <Input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="h-8 w-36 text-xs"
            title="Đến ngày"
          />
        </div>

        <label className="flex items-center gap-1.5 rounded border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-700 cursor-pointer">
          <input
            type="checkbox"
            checked={pastWeekOnly}
            onChange={(e) => {
              setPastWeekOnly(e.target.checked);
              setPage(1);
            }}
            className="h-3.5 w-3.5 accent-rose-600"
          />
          <span>Chỉ sửa tuần cũ</span>
        </label>

        <Button variant="ghost" size="sm" onClick={resetFilters}>
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Đặt lại lọc</span>
        </Button>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto p-4 sm:p-6">
        <div className="rounded-lg border border-zinc-200 bg-white overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-600">
              <tr>
                <th className="px-3 py-2.5 whitespace-nowrap">Thời gian (VN)</th>
                <th className="px-3 py-2.5">Mức độ</th>
                <th className="px-3 py-2.5">Người thực hiện</th>
                <th className="px-3 py-2.5">Phân hệ / Hành động</th>
                <th className="px-3 py-2.5">Chi tiết hoạt động</th>
                <th className="px-3 py-2.5">IP</th>
                <th className="px-3 py-2.5 text-right">Xem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-zinc-500">
                    Đang tải Nhật ký hệ thống...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-zinc-500">
                    Không có bản ghi nào khớp điều kiện lọc.
                  </td>
                </tr>
              ) : (
                items.map((log) => (
                  <tr key={log.id} className="hover:bg-zinc-50/70 align-top">
                    <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-zinc-700">
                      {formatDateTimeVN(log.createdAt)}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        {log.severity === 'WARNING' ? (
                          <Badge tone="warning">WARNING</Badge>
                        ) : log.severity === 'ERROR' ? (
                          <Badge tone="danger">ERROR</Badge>
                        ) : (
                          <Badge tone="neutral">INFO</Badge>
                        )}
                        {log.isPastWeekEdit && (
                          <Badge tone="danger" className="gap-1">
                            <AlertTriangle className="h-3 w-3" />
                            <span>Tuần cũ</span>
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="font-medium text-zinc-950">
                        {log.actorName || 'Khách / Hệ thống'}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {log.actorEmail || '—'}
                        {log.departmentCode ? ` · ${log.departmentCode}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="font-medium text-emerald-800">
                        {MODULE_LABELS[log.module] ?? log.module}
                      </div>
                      <div className="font-mono text-[11px] text-zinc-500">{log.action}</div>
                    </td>
                    <td className="px-3 py-2.5 min-w-[260px]">
                      <div className="text-zinc-900">{log.summary}</div>
                      {log.targetLabel && (
                        <div className="mt-0.5 text-[11px] text-zinc-500">
                          Đối tượng: <span className="font-medium">{log.targetLabel}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-zinc-500">
                      {log.ipAddress || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDetailTarget(log)}
                        title="Xem chi tiết metadata"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Chi tiết</span>
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {data && (
          <div className="mt-3 flex items-center justify-between text-xs text-zinc-600">
            <span>
              Tổng <strong className="tabular-nums">{data.total}</strong> bản ghi · Trang{' '}
              <strong className="tabular-nums">{data.page}</strong> / {data.totalPages}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Trước</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
              >
                <span>Sau</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Metadata SlideOver */}
      <SlideOver
        open={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        title="Chi tiết Nhật ký Hệ thống"
        description={detailTarget ? `${detailTarget.module} · ${detailTarget.action}` : ''}
      >
        {detailTarget && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-1.5">
              <div>
                <span className="text-zinc-500">Thời gian (VN):</span>{' '}
                <strong className="font-mono">{formatDateTimeVN(detailTarget.createdAt)}</strong>
              </div>
              <div>
                <span className="text-zinc-500">Người thực hiện:</span>{' '}
                <strong>{detailTarget.actorName || 'Khách / Hệ thống'}</strong>{' '}
                {detailTarget.actorEmail ? `(${detailTarget.actorEmail})` : ''}
              </div>
              <div>
                <span className="text-zinc-500">Vai trò / Bộ phận:</span>{' '}
                <strong>{detailTarget.actorRole || '—'}</strong>
                {detailTarget.departmentCode ? ` · ${detailTarget.departmentCode}` : ''}
              </div>
              <div>
                <span className="text-zinc-500">Địa chỉ IP:</span>{' '}
                <strong className="font-mono">{detailTarget.ipAddress || '—'}</strong>
              </div>
              {detailTarget.userAgent && (
                <div className="break-all">
                  <span className="text-zinc-500">Thiết bị / Trình duyệt:</span>{' '}
                  <span className="text-zinc-700">{detailTarget.userAgent}</span>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-zinc-200 bg-white p-3">
              <div className="font-semibold text-zinc-900 mb-1">Tóm tắt sự kiện</div>
              <p className="text-zinc-700">{detailTarget.summary}</p>
            </div>

            <div className="rounded-lg border border-zinc-200 bg-zinc-950 p-3 text-zinc-100">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-400 mb-2">
                Metadata JSON
              </div>
              <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed">
                {JSON.stringify(detailTarget.metadata ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </SlideOver>

      {/* Purge Old Logs Modal */}
      <Modal
        open={purgeOpen}
        onClose={() => setPurgeOpen(false)}
        title="Dọn dẹp Nhật ký Hệ thống cũ"
        description="Xóa bớt các bản ghi System Log quá cũ để giải phóng dung lượng cơ sở dữ liệu."
        maxWidth="max-w-md"
      >
        <div className="space-y-3 text-xs">
          <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <span>Chỉ cho phép xóa log cũ tối thiểu từ 30 ngày trở lên. Hành động dọn log cũng sẽ được ghi lại.</span>
          </div>
          <div>
            <Label htmlFor="purge-days">Xóa các log cũ hơn (số ngày)</Label>
            <Input
              id="purge-days"
              type="number"
              min={30}
              max={3650}
              value={olderThanDays}
              onChange={(e) => setOlderThanDays(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setPurgeOpen(false)}>
              Hủy
            </Button>
            <Button
              variant="danger"
              disabled={purgeMutation.isPending || Number(olderThanDays) < 30}
              onClick={() => purgeMutation.mutate()}
            >
              {purgeMutation.isPending ? 'Đang dọn...' : 'Xác nhận dọn dẹp'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
