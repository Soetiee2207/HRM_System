import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { http } from '@/api/http';
import { useAuth } from '@/stores/auth.context';
import type { Department, ScheduleAuditLogItem } from '@/types';
import { Badge, Input, Select, SlideOver } from '@/components/ui/primitives';

const ACTION_LABELS: Record<ScheduleAuditLogItem['action'], string> = {
  CELL_UPDATE: 'Đổi ca',
  CELL_DELETE: 'Xóa ô',
  ROW_FILL: 'Điền hàng',
  BULK_FILL: 'Điền tuần',
  EXCEL_IMPORT: 'Import Excel',
  LEAVE_APPROVED: 'Duyệt nghỉ',
  OVERTIME_APPROVED: 'Duyệt tăng ca',
  AUTO_COPY_WEEK: 'Tự động copy tuần',
};

function formatDateTimeVN(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AuditLogDrawer({
  open,
  onClose,
  year,
  weekNumber,
  departmentId,
}: {
  open: boolean;
  onClose: () => void;
  year: number;
  weekNumber: number;
  departmentId?: string;
}) {
  const { user } = useAuth();
  const isAdminOrHR = user?.role === 'ADMIN' || user?.role === 'HR_MANAGER';

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => {
      const res = await http.get('/departments');
      return res.data.data;
    },
    enabled: open && isAdminOrHR && !departmentId,
  });

  const { data: logs = [], isLoading } = useQuery<ScheduleAuditLogItem[]>({
    queryKey: ['audit-logs', year, weekNumber, departmentId],
    queryFn: async () => {
      const res = await http.get('/schedules/audit-logs', {
        params: {
          year,
          week: weekNumber,
          ...(departmentId ? { departmentId } : {}),
          limit: 200,
        },
      });
      return res.data.data;
    },
    enabled: open,
  });

  const availableDates = useMemo(() => {
    const set = new Set<string>();
    for (const l of logs) {
      if (l.workDate) set.add(l.workDate);
    }
    return Array.from(set).sort();
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const term = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (deptFilter && l.employee.department.id !== deptFilter) return false;
      if (actionFilter === 'PAST_ONLY' && !l.isPastWeekEdit) return false;
      if (actionFilter && actionFilter !== 'PAST_ONLY' && l.action !== actionFilter) return false;
      if (dateFilter && l.workDate !== dateFilter) return false;
      if (term) {
        const haystack = [
          l.employee.fullName,
          l.employee.employeeCode,
          l.employee.department.code,
          l.changedBy?.fullName ?? '',
          l.oldShiftCode ?? '',
          l.newShiftCode ?? '',
          l.summary ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }, [logs, search, deptFilter, actionFilter, dateFilter]);

  const hasFilter = Boolean(search || deptFilter || actionFilter || dateFilter);

  return (
    <SlideOver
      open={open}
      onClose={onClose}
      title={`Lịch sử chỉnh sửa — Tuần ${String(weekNumber).padStart(2, '0')}/${year}`}
      description="Theo dõi ai đã thay đổi ca làm việc, ngày nào và có sửa dữ liệu tuần cũ hay không."
      width="max-w-2xl"
    >
      <div className="mb-3 space-y-2 rounded-md border border-zinc-200 bg-zinc-50 p-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên nhân viên, mã NV, người sửa, mã ca..."
            className="h-8 bg-white pl-8 text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {isAdminOrHR && !departmentId && (
            <Select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="h-7 w-36 bg-white text-[11px]"
            >
              <option value="">Tất cả bộ phận</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code}
                </option>
              ))}
            </Select>
          )}
          <Select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="h-7 w-36 bg-white text-[11px]"
          >
            <option value="">Mọi thao tác</option>
            <option value="CELL_UPDATE">Đổi ca</option>
            <option value="LEAVE_APPROVED">Duyệt nghỉ</option>
            <option value="CELL_DELETE">Xóa ô</option>
            <option value="ROW_FILL">Điền hàng</option>
            <option value="BULK_FILL">Điền tuần</option>
            <option value="AUTO_COPY_WEEK">Tự động copy tuần</option>
            <option value="EXCEL_IMPORT">Import Excel</option>
            <option value="PAST_ONLY">Chỉ sửa tuần quá khứ</option>
          </Select>
          <Select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="h-7 w-32 bg-white text-[11px]"
          >
            <option value="">Mọi ngày</option>
            {availableDates.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </Select>
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setDeptFilter('');
                setActionFilter('');
                setDateFilter('');
              }}
              className="inline-flex h-7 items-center gap-1 rounded border border-zinc-300 bg-white px-2 text-[11px] text-zinc-600 hover:bg-zinc-100 cursor-pointer"
            >
              <X className="h-3 w-3" />
              <span>Xóa lọc</span>
            </button>
          )}
          <span className="ml-auto text-[11px] text-zinc-500 tabular-nums">
            {filteredLogs.length}/{logs.length} bản ghi
          </span>
        </div>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-xs text-zinc-500">Đang tải lịch sử...</div>
      ) : filteredLogs.length === 0 ? (
        <div className="py-12 text-center text-xs text-zinc-500">
          {logs.length === 0
            ? 'Chưa có lịch sử chỉnh sửa nào trong tuần này.'
            : 'Không tìm thấy bản ghi nào khớp bộ lọc.'}
        </div>
      ) : (
        <div className="divide-y divide-zinc-200 border border-zinc-200 rounded-md">
          {filteredLogs.map((log) => (
            <div key={log.id} className="px-3.5 py-2.5 text-xs hover:bg-zinc-50/70">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-zinc-950">{log.employee.fullName}</span>
                  <Badge tone="neutral">{log.employee.department.code}</Badge>
                  <Badge tone="info">{ACTION_LABELS[log.action]}</Badge>
                  {log.isPastWeekEdit && <Badge tone="warning">Sửa tuần quá khứ</Badge>}
                </div>
                <span className="text-[11px] text-zinc-400 tabular-nums">
                  {formatDateTimeVN(log.createdAt)}
                </span>
              </div>

              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-zinc-600">
                <div>
                  {log.workDate && (
                    <span className="mr-2 font-mono text-[11px] text-zinc-500 tabular-nums">
                      [{log.workDate}]
                    </span>
                  )}
                  {log.summary ? (
                    <span>{log.summary}</span>
                  ) : (
                    <span>
                      <span className="font-mono text-zinc-500">{log.oldShiftCode || 'Trống'}</span>
                      <span className="mx-1.5 text-zinc-400">→</span>
                      <span className="font-mono font-semibold text-zinc-950">
                        {log.newShiftCode || 'Xóa'}
                      </span>
                      {(log.oldHasLunch !== log.newHasLunch ||
                        log.oldHasDinner !== log.newHasDinner) && (
                        <span className="ml-2 text-[11px] text-zinc-500">
                          (Trưa: {log.newHasLunch ? 'Có' : 'Không'} · Tối:{' '}
                          {log.newHasDinner ? 'Có' : 'Không'})
                        </span>
                      )}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-zinc-500">
                  Bởi:{' '}
                  <span className="font-medium text-zinc-800">
                    {log.changedBy?.fullName ?? 'Hệ thống'}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </SlideOver>
  );
}
