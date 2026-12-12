import { useQuery } from '@tanstack/react-query';
import { http } from '@/api/http';
import type { ScheduleAuditLogItem } from '@/types';
import { Badge, SlideOver } from '@/components/ui/primitives';

const ACTION_LABELS: Record<ScheduleAuditLogItem['action'], string> = {
  CELL_UPDATE: 'Đổi ca',
  CELL_DELETE: 'Xóa ô',
  ROW_FILL: 'Điền hàng',
  BULK_FILL: 'Điền tuần',
  EXCEL_IMPORT: 'Import Excel',
  LEAVE_APPROVED: 'Duyệt nghỉ',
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
  const { data: logs = [], isLoading } = useQuery<ScheduleAuditLogItem[]>({
    queryKey: ['audit-logs', year, weekNumber, departmentId],
    queryFn: async () => {
      const res = await http.get('/schedules/audit-logs', {
        params: {
          year,
          week: weekNumber,
          ...(departmentId ? { departmentId } : {}),
          limit: 120,
        },
      });
      return res.data.data;
    },
    enabled: open,
  });

  return (
    <SlideOver
      open={open}
      onClose={onClose}
      title={`Lịch sử chỉnh sửa — Tuần ${String(weekNumber).padStart(2, '0')}/${year}`}
      description="Theo dõi ai đã thay đổi ca làm việc, ngày nào và có sửa dữ liệu tuần cũ hay không."
      width="max-w-2xl"
    >
      {isLoading ? (
        <div className="py-12 text-center text-xs text-zinc-500">Đang tải lịch sử...</div>
      ) : logs.length === 0 ? (
        <div className="py-12 text-center text-xs text-zinc-500">
          Chưa có lịch sử chỉnh sửa nào trong tuần này.
        </div>
      ) : (
        <div className="divide-y divide-zinc-200 border border-zinc-200 rounded-md">
          {logs.map((log) => (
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
