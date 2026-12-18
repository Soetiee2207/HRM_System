import { Fragment, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  ListChecks,
  Pencil,
  Plus,
  Search,
  TableProperties,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage, http } from '@/api/http';
import { hasPermission } from '@/lib/permissions';
import { useAuth } from '@/stores/auth.context';
import type {
  Department,
  Employee,
  OvertimeCompensationType,
  OvertimeRecordItem,
  OvertimeStatus,
  OvertimeSummaryResponse,
} from '@/types';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

type OvertimeTab = 'DETAIL' | 'SUMMARY';

const STATUS_META: Record<
  OvertimeStatus,
  { label: string; tone: 'warning' | 'success' | 'danger' | 'neutral' }
> = {
  PENDING_HR: { label: 'Chờ duyệt', tone: 'warning' },
  APPROVED: { label: 'Đã duyệt', tone: 'success' },
  REJECTED: { label: 'Từ chối', tone: 'danger' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

function calcDurationPreview(startTime: string, endTime: string): { hours: number; overnight: boolean } | null {
  const rx = /^([01]\d|2[0-3]):([0-5]\d)$/;
  const m1 = rx.exec(startTime.trim());
  const m2 = rx.exec(endTime.trim());
  if (!m1 || !m2) return null;
  const s = Number(m1[1]) * 60 + Number(m1[2]);
  const e = Number(m2[1]) * 60 + Number(m2[2]);
  if (s === e) return null;
  const overnight = e < s;
  const diff = overnight ? e + 24 * 60 - s : e - s;
  if (diff <= 0 || diff > 16 * 60) return null;
  return { hours: Math.round((diff / 60) * 100) / 100, overnight };
}

function fmtHours(v: number): string {
  return v > 0 ? v.toFixed(1) : '—';
}

export function OvertimePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const canViewAllDepts =
    hasPermission(user, 'approvals.approve_all_depts') ||
    hasPermission(user, 'employees.view_all_depts');
  const canApproveOt = hasPermission(user, 'approvals.approve_leave_ot');
  const isAdminOrHR = canApproveOt;

  const [activeTab, setActiveTab] = useState<OvertimeTab>('DETAIL');
  const [year] = useState<number>(2027);
  const [month, setMonth] = useState<number>(1);
  const [departmentId, setDepartmentId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [onlyWithActivity, setOnlyWithActivity] = useState<boolean>(true);
  const [search, setSearch] = useState<string>('');
  const [exporting, setExporting] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<OvertimeRecordItem | null>(null);
  const [rejectTarget, setRejectTarget] = useState<OvertimeRecordItem | null>(null);
  const [batchRejectOpen, setBatchRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => {
      const res = await http.get('/departments');
      return res.data.data;
    },
    enabled: canViewAllDepts,
  });

  const { data, isLoading } = useQuery<{
    items: OvertimeRecordItem[];
    pendingForMeCount: number;
    summary: {
      totalRecords: number;
      pendingCount: number;
      approvedCount: number;
      rejectedCount: number;
      approvedHours: number;
      pendingHours: number;
      compOffHours: number;
      paidOtHours: number;
    };
  }>({
    queryKey: ['overtime-records', year, month, departmentId, statusFilter, search],
    queryFn: async () => {
      const res = await http.get('/overtime', {
        params: {
          year,
          ...(month > 0 ? { month } : {}),
          ...(departmentId ? { departmentId } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
        },
      });
      return res.data.data;
    },
  });

  const { data: summaryData, isLoading: isLoadingSummary } = useQuery<OvertimeSummaryResponse>({
    queryKey: ['overtime-summary', year, month, departmentId, onlyWithActivity, search],
    queryFn: async () => {
      const res = await http.get('/overtime/summary', {
        params: {
          year,
          month,
          ...(departmentId ? { departmentId } : {}),
          onlyWithActivity: String(onlyWithActivity),
          ...(search.trim() ? { search: search.trim() } : {}),
        },
      });
      return res.data.data;
    },
    enabled: activeTab === 'SUMMARY',
  });

  const items = data?.items ?? [];
  const summary = data?.summary;
  const selectablePendingItems = useMemo(
    () => items.filter((i) => i.status === 'PENDING_HR'),
    [items]
  );

  // Clear stale selected IDs if items refresh
  useEffect(() => {
    const validSet = new Set(selectablePendingItems.map((i) => i.id));
    setSelectedIds((prev) => prev.filter((id) => validSet.has(id)));
  }, [selectablePendingItems]);

  const selectedHoursTotal = useMemo(() => {
    const set = new Set(selectedIds);
    return (
      Math.round(
        items.filter((i) => set.has(i.id)).reduce((s, i) => s + i.hours, 0) * 100
      ) / 100
    );
  }, [items, selectedIds]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['overtime-records'] });
    queryClient.invalidateQueries({ queryKey: ['overtime-summary'] });
    queryClient.invalidateQueries({ queryKey: ['overtime-badge'] });
    queryClient.invalidateQueries({ queryKey: ['hr-notifications'] });
    queryClient.invalidateQueries({ queryKey: ['comp-off-balance'] });
    queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] });
    queryClient.invalidateQueries({ queryKey: ['monthly-report'] });
    queryClient.invalidateQueries({ queryKey: ['employees'] });
  };

  const approveMutation = useMutation({
    mutationFn: async (id: string) => {
      await http.patch(`/overtime/${id}/approve`, {});
    },
    onSuccess: () => {
      toast.success('Đã duyệt phiếu tăng ca.');
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const batchApproveMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const res = await http.post('/overtime/batch-approve', { ids });
      return res.data.data as { approvedCount: number; skippedCount: number; totalHoursApproved: number };
    },
    onSuccess: (res) => {
      toast.success(
        `Đã duyệt hàng loạt ${res.approvedCount} phiếu tăng ca (tổng ${res.totalHoursApproved}h).`
      );
      setSelectedIds([]);
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const rejectMutation = useMutation({
    mutationFn: async () => {
      if (batchRejectOpen) {
        const res = await http.post('/overtime/batch-reject', {
          ids: selectedIds,
          reviewNote: rejectReason.trim(),
        });
        return res.data.data as { rejectedCount: number };
      }
      if (!rejectTarget) return null;
      await http.patch(`/overtime/${rejectTarget.id}/reject`, {
        reviewNote: rejectReason.trim(),
      });
      return null;
    },
    onSuccess: (res) => {
      if (res && 'rejectedCount' in res) {
        toast.success(`Đã từ chối hàng loạt ${res.rejectedCount} phiếu tăng ca.`);
        setSelectedIds([]);
      } else {
        toast.success('Đã từ chối phiếu tăng ca.');
      }
      setRejectTarget(null);
      setBatchRejectOpen(false);
      setRejectReason('');
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await http.delete(`/overtime/${id}`);
    },
    onSuccess: () => {
      toast.success('Đã xóa phiếu tăng ca.');
      invalidateAll();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const res = await http.get('/overtime/export', {
        params: {
          year,
          ...(month > 0 ? { month } : {}),
          ...(departmentId ? { departmentId } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
        },
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const label = month > 0 ? `${String(month).padStart(2, '0')}_${year}` : `${year}`;
      a.download = `BANG_TANG_CA_${label}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Đã xuất file Excel 2 sheet (Chi tiết & Tổng hợp theo nhân sự).');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const allPendingSelected =
    selectablePendingItems.length > 0 &&
    selectablePendingItems.every((i) => selectedIds.includes(i.id));

  const toggleSelectAll = () => {
    if (allPendingSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectablePendingItems.map((i) => i.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-zinc-50/40">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-3 sm:px-6 shrink-0">
        <div>
          <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight text-zinc-950">
            <Clock className="h-4 w-4 text-emerald-700" />
            <span>Quản lý Tăng ca Làm việc</span>
            {canApproveOt && (data?.pendingForMeCount ?? 0) > 0 && (
              <Badge tone="warning" className="tabular-nums">
                {data?.pendingForMeCount} chờ duyệt
              </Badge>
            )}
          </h1>
          <p className="text-xs text-zinc-500">
            Trưởng bộ phận tạo &amp; duyệt tăng ca là ghi nhận chính thức ngay (tự động thông báo sang Phòng HCNS theo dõi).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="h-8 w-36 text-xs"
          >
            <option value={0}>Cả năm {year}</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                Tháng {String(m).padStart(2, '0')}/{year}
              </option>
            ))}
          </Select>

          {canViewAllDepts && (
            <Select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="h-8 w-44 text-xs"
            >
              <option value="">Tất cả bộ phận</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </Select>
          )}

          {activeTab === 'DETAIL' && (
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 w-36 text-xs"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="PENDING_HR">Chờ duyệt</option>
              <option value="APPROVED">Đã duyệt</option>
              <option value="REJECTED">Từ chối</option>
            </Select>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm nhân sự, mã NV..."
              className="h-8 w-44 pl-8 text-xs"
            />
          </div>

          <Button variant="outline" size="sm" disabled={exporting} onClick={handleExportExcel}>
            <Download className="h-3.5 w-3.5" />
            <span>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
          </Button>

          <Button
            size="sm"
            onClick={() => {
              setEditingItem(null);
              setFormOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tạo tăng ca</span>
          </Button>
        </div>
      </header>

      {/* Tabs Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-2 sm:px-6 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('DETAIL')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
              activeTab === 'DETAIL'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200/70'
            )}
          >
            <ListChecks className="h-3.5 w-3.5" />
            <span>Phiếu tăng ca chi tiết</span>
            <span
              className={cn(
                'rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums',
                activeTab === 'DETAIL' ? 'bg-white/20 text-white' : 'bg-white text-zinc-700'
              )}
            >
              {summary?.totalRecords ?? 0}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('SUMMARY')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
              activeTab === 'SUMMARY'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200/70'
            )}
          >
            <TableProperties className="h-3.5 w-3.5" />
            <span>Bảng tổng hợp giờ tăng ca</span>
          </button>
        </div>

        {activeTab === 'SUMMARY' && (
          <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyWithActivity}
              onChange={(e) => setOnlyWithActivity(e.target.checked)}
              className="h-3.5 w-3.5 accent-emerald-600"
            />
            <span>Chỉ hiện nhân sự có phát sinh tăng ca / còn quỹ bù</span>
          </label>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 border-b border-emerald-100 bg-gradient-to-r from-emerald-50/60 via-teal-50/40 to-sky-50/60 px-4 py-2.5 sm:grid-cols-4 sm:px-6 shrink-0">
        <KpiCard label="Tổng lượt tăng ca" value={summary?.totalRecords ?? 0} tone="violet" />
        <KpiCard label="Chờ duyệt" value={summary?.pendingCount ?? 0} tone="amber" />
        <KpiCard
          label="Giờ tăng ca đã duyệt"
          value={`${(summary?.approvedHours ?? 0).toFixed(1)}h`}
          tone="emerald"
        />
        <KpiCard
          label="Nghỉ bù / Tính công"
          value={`${(summary?.compOffHours ?? 0).toFixed(1)}h / ${(summary?.paidOtHours ?? 0).toFixed(1)}h`}
          tone="blue"
        />
      </div>

      {/* Batch Action Bar (when rows selected on DETAIL tab) */}
      {activeTab === 'DETAIL' && isAdminOrHR && selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-2 sm:px-6 shrink-0">
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-950">
            <CheckSquare className="h-4 w-4 text-emerald-700" />
            <span>
              Đã chọn <strong>{selectedIds.length}</strong> phiếu chờ duyệt (tổng{' '}
              <strong className="tabular-nums">{selectedHoursTotal.toFixed(2)}h</strong>)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={batchApproveMutation.isPending}
              onClick={() => batchApproveMutation.mutate(selectedIds)}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                {batchApproveMutation.isPending
                  ? 'Đang duyệt...'
                  : `Duyệt hàng loạt (${selectedIds.length})`}
              </span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="border-red-300 text-red-700 hover:bg-red-50"
              onClick={() => {
                setRejectTarget(null);
                setBatchRejectOpen(true);
                setRejectReason('');
              }}
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>Từ chối hàng loạt ({selectedIds.length})</span>
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedIds([])}>
              Bỏ chọn
            </Button>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 overflow-auto p-4 sm:p-6 pb-24 md:pb-6">
        {activeTab === 'DETAIL' ? (
          isLoading ? (
            <div className="py-12 text-center text-xs text-zinc-500">
              Đang tải danh sách tăng ca...
            </div>
          ) : items.length === 0 ? (
            <div className="mx-auto max-w-md rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center">
              <Clock className="mx-auto h-7 w-7 text-zinc-300" />
              <div className="mt-2 text-sm font-medium text-zinc-800">
                Chưa có bản ghi tăng ca nào
              </div>
              <div className="mt-1 text-xs text-zinc-500">
                Bấm nút <strong>+ Tạo tăng ca</strong> để ghi nhận giờ tăng ca cho nhân sự trong bộ phận.
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
              <table className="w-full border-collapse text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase text-zinc-600">
                  <tr>
                    {isAdminOrHR && (
                      <th className="w-9 border-r border-zinc-200 px-2 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={allPendingSelected}
                          disabled={selectablePendingItems.length === 0}
                          onChange={toggleSelectAll}
                          title="Chọn tất cả phiếu đang chờ HCNS duyệt"
                          className="h-3.5 w-3.5 accent-emerald-600 cursor-pointer"
                        />
                      </th>
                    )}
                    <th className="border-r border-zinc-200 px-3 py-2 text-left">Ngày</th>
                    <th className="border-r border-zinc-200 px-3 py-2 text-left">Nhân sự</th>
                    <th className="border-r border-zinc-200 px-3 py-2 text-left">Bộ phận</th>
                    <th className="border-r border-zinc-200 px-3 py-2 text-center">Khung giờ</th>
                    <th className="border-r border-zinc-200 px-3 py-2 text-center">Số giờ</th>
                    <th className="border-r border-zinc-200 px-3 py-2 text-center">Hệ số</th>
                    <th className="border-r border-zinc-200 px-3 py-2 text-left">Hình thức</th>
                    <th className="border-r border-zinc-200 px-3 py-2 text-left">
                      Lý do / Công việc
                    </th>
                    <th className="border-r border-zinc-200 px-3 py-2 text-center">Trạng thái</th>
                    <th className="px-3 py-2 text-center">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {items.map((item) => {
                    const meta = STATUS_META[item.status];
                    const canSelect = isAdminOrHR && item.status === 'PENDING_HR';
                    const isChecked = selectedIds.includes(item.id);
                    const canEditItem =
                      item.status === 'PENDING_HR' ||
                      (canViewAllDepts && item.status === 'APPROVED');
                    const canDeleteItem = item.status === 'PENDING_HR' || canViewAllDepts;

                    return (
                      <tr
                        key={item.id}
                        className={cn(
                          'hover:bg-zinc-50/70',
                          isChecked && 'bg-emerald-50/70'
                        )}
                      >
                        {isAdminOrHR && (
                          <td className="border-r border-zinc-200 px-2 py-2 text-center">
                            {canSelect ? (
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleSelectOne(item.id)}
                                className="h-3.5 w-3.5 accent-emerald-600 cursor-pointer"
                              />
                            ) : (
                              <span className="text-zinc-300">—</span>
                            )}
                          </td>
                        )}
                        <td className="border-r border-zinc-200 px-3 py-2 whitespace-nowrap font-mono text-zinc-800">
                          {item.workDate}
                          <div className="text-[10px] text-zinc-400">
                            Tuần {String(item.weekNumber).padStart(2, '0')}
                          </div>
                        </td>
                        <td className="border-r border-zinc-200 px-3 py-2 whitespace-nowrap">
                          <div className="font-medium text-zinc-950">{item.employee.fullName}</div>
                          <div className="font-mono text-[10px] text-zinc-500">
                            {item.employee.employeeCode} · {item.employee.position}
                          </div>
                        </td>
                        <td className="border-r border-zinc-200 px-3 py-2 whitespace-nowrap">
                          <Badge tone="neutral">{item.department.code}</Badge>
                        </td>
                        <td className="border-r border-zinc-200 px-3 py-2 text-center whitespace-nowrap font-mono font-medium text-zinc-900">
                          {item.startTime} – {item.endTime}
                        </td>
                        <td className="border-r border-zinc-200 px-3 py-2 text-center font-bold text-violet-800 tabular-nums">
                          {item.hours.toFixed(2)}h
                        </td>
                        <td className="border-r border-zinc-200 px-3 py-2 text-center tabular-nums">
                          {item.multiplier}x
                        </td>
                        <td className="border-r border-zinc-200 px-3 py-2 whitespace-nowrap">
                          {item.compensationType === 'COMP_OFF' ? (
                            <Badge tone="info">Quy đổi nghỉ bù</Badge>
                          ) : (
                            <Badge tone="neutral">Tính công tăng ca</Badge>
                          )}
                        </td>
                        <td className="border-r border-zinc-200 px-3 py-2 max-w-[260px]">
                          <div className="text-zinc-800">{item.reason}</div>
                          <div className="mt-0.5 text-[10px] text-zinc-400">
                            Tạo bởi: {item.createdBy?.fullName ?? 'Hệ thống'}
                            {item.reviewNote ? ` · Ghi chú duyệt: "${item.reviewNote}"` : ''}
                          </div>
                        </td>
                        <td className="border-r border-zinc-200 px-3 py-2 text-center whitespace-nowrap">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </td>
                        <td className="px-3 py-2 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1">
                            {isAdminOrHR && item.status === 'PENDING_HR' && (
                              <>
                                <Button
                                  size="sm"
                                  className="h-7 px-2 text-[11px]"
                                  disabled={approveMutation.isPending}
                                  onClick={() => approveMutation.mutate(item.id)}
                                  title="Duyệt ghi nhận tăng ca ngay"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>Duyệt</span>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 border-red-200 px-2 text-[11px] text-red-700 hover:bg-red-50"
                                  onClick={() => {
                                    setBatchRejectOpen(false);
                                    setRejectTarget(item);
                                    setRejectReason('');
                                  }}
                                >
                                  <XCircle className="h-3 w-3" />
                                </Button>
                              </>
                            )}
                            {canEditItem && (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-zinc-600"
                                onClick={() => {
                                  setEditingItem(item);
                                  setFormOpen(true);
                                }}
                                title="Chỉnh sửa"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {canDeleteItem && (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-rose-600 hover:bg-rose-50"
                                disabled={deleteMutation.isPending}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Xóa phiếu tăng ca của ${item.employee.fullName} ngày ${item.workDate}?`
                                    )
                                  ) {
                                    deleteMutation.mutate(item.id);
                                  }
                                }}
                                title="Xóa"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : isLoadingSummary ? (
          <div className="py-12 text-center text-xs text-zinc-500">
            Đang tổng hợp giờ tăng ca theo nhân sự...
          </div>
        ) : !summaryData || summaryData.departments.length === 0 ? (
          <div className="mx-auto max-w-md rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center">
            <TableProperties className="mx-auto h-7 w-7 text-zinc-300" />
            <div className="mt-2 text-sm font-medium text-zinc-800">
              Không có dữ liệu tăng ca trong kỳ này
            </div>
            <div className="mt-1 text-xs text-zinc-500">
              Thử bỏ chọn &ldquo;Chỉ hiện nhân sự có phát sinh&rdquo; hoặc chuyển sang tháng khác.
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
            <table className="w-full border-collapse text-xs">
              <thead className="border-b border-emerald-200 bg-emerald-50 text-[11px] font-semibold uppercase text-slate-700">
                <tr>
                  <th className="w-10 border-r border-zinc-200 px-2 py-2 text-center">STT</th>
                  <th className="border-r border-zinc-200 px-2.5 py-2 text-left">Mã NV</th>
                  <th className="min-w-[170px] border-r border-zinc-200 px-2.5 py-2 text-left">
                    Họ và tên
                  </th>
                  <th className="min-w-[130px] border-r border-zinc-200 px-2.5 py-2 text-left">
                    Chức vụ
                  </th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">Số lượt</th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">1.5x (h)</th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">2.0x (h)</th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">3.0x (h)</th>
                  <th className="border-r border-zinc-200 bg-sky-50/70 px-2 py-2 text-center text-sky-900">
                    Nghỉ bù (h)
                  </th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">Tính công (h)</th>
                  <th className="border-r border-zinc-200 bg-emerald-100/70 px-2 py-2 text-center text-emerald-950">
                    Tổng duyệt
                  </th>
                  <th className="border-r border-zinc-200 bg-amber-50/70 px-2 py-2 text-center text-amber-900">
                    Chờ duyệt
                  </th>
                  <th className="border-r border-zinc-200 bg-orange-50/70 px-2 py-2 text-center text-orange-900">
                    NBG đã dùng
                  </th>
                  <th className="bg-violet-100/70 px-2 py-2 text-center text-violet-950">
                    Quỹ bù còn lại
                  </th>
                </tr>
              </thead>
              <tbody>
                {summaryData.departments.map((dept) => (
                  <Fragment key={dept.departmentId}>
                    <tr className="border-t-2 border-b border-zinc-200 bg-zinc-50">
                      <td colSpan={14} className="px-3 py-1.5 text-xs font-semibold text-zinc-950">
                        {dept.code}{' '}
                        <span className="font-normal text-zinc-500">— {dept.name}</span>
                        <Badge tone="neutral" className="ml-2 tabular-nums">
                          {dept.employees.length} NV
                        </Badge>
                      </td>
                    </tr>

                    {dept.employees.map((emp, idx) => (
                      <tr
                        key={emp.employeeId}
                        className="border-b border-zinc-200 hover:bg-emerald-50/40"
                      >
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-zinc-500 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="border-r border-zinc-200 px-2.5 py-1.5 font-mono text-zinc-600 tabular-nums">
                          {emp.employeeCode}
                        </td>
                        <td className="border-r border-zinc-200 px-2.5 py-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setSearch(emp.employeeCode);
                              setActiveTab('DETAIL');
                            }}
                            className="font-medium text-emerald-800 hover:underline cursor-pointer text-left"
                            title="Bấm để xem các phiếu tăng ca của nhân sự này"
                          >
                            {emp.fullName}
                          </button>
                        </td>
                        <td className="border-r border-zinc-200 px-2.5 py-1.5 text-zinc-600 whitespace-nowrap">
                          {emp.position}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                          {emp.approvedCount}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                          {fmtHours(emp.hours15x)}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                          {fmtHours(emp.hours20x)}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                          {fmtHours(emp.hours30x)}
                        </td>
                        <td className="border-r border-zinc-200 bg-sky-50/40 px-2 py-1.5 text-center font-medium text-sky-900 tabular-nums">
                          {fmtHours(emp.compOffHours)}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                          {fmtHours(emp.paidOtHours)}
                        </td>
                        <td className="border-r border-zinc-200 bg-emerald-50/60 px-2 py-1.5 text-center font-bold text-emerald-900 tabular-nums">
                          {emp.totalApprovedHours.toFixed(1)}h
                        </td>
                        <td className="border-r border-zinc-200 bg-amber-50/40 px-2 py-1.5 text-center text-amber-800 tabular-nums">
                          {fmtHours(emp.pendingHours)}
                        </td>
                        <td className="border-r border-zinc-200 bg-orange-50/40 px-2 py-1.5 text-center text-orange-800 tabular-nums">
                          {fmtHours(emp.usedCompOffHoursInPeriod)}
                        </td>
                        <td className="bg-violet-50/50 px-2 py-1.5 text-center font-bold text-violet-900 tabular-nums">
                          {emp.remainingCompOffBalance.toFixed(1)}h
                        </td>
                      </tr>
                    ))}

                    <tr className="border-b border-zinc-300 bg-zinc-50/90 font-semibold text-zinc-900">
                      <td colSpan={4} className="border-r border-zinc-200 px-3 py-1.5">
                        Cộng {dept.code}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.approvedCount}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.hours15x.toFixed(1)}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.hours20x.toFixed(1)}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.hours30x.toFixed(1)}
                      </td>
                      <td className="border-r border-zinc-200 bg-sky-50 px-2 py-1.5 text-center text-sky-950 tabular-nums">
                        {dept.totals.compOffHours.toFixed(1)}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.paidOtHours.toFixed(1)}
                      </td>
                      <td className="border-r border-zinc-200 bg-emerald-100 px-2 py-1.5 text-center text-emerald-950 tabular-nums">
                        {dept.totals.totalApprovedHours.toFixed(1)}h
                      </td>
                      <td className="border-r border-zinc-200 bg-amber-50 px-2 py-1.5 text-center text-amber-900 tabular-nums">
                        {dept.totals.pendingHours.toFixed(1)}
                      </td>
                      <td className="border-r border-zinc-200 bg-orange-50 px-2 py-1.5 text-center text-orange-900 tabular-nums">
                        {dept.totals.usedCompOffHoursInPeriod.toFixed(1)}
                      </td>
                      <td className="bg-violet-100 px-2 py-1.5 text-center text-violet-950 tabular-nums">
                        {dept.totals.remainingCompOffBalance.toFixed(1)}h
                      </td>
                    </tr>
                  </Fragment>
                ))}

                {summaryData.departments.length > 1 && (
                  <tr className="border-t-2 border-zinc-400 bg-zinc-200/80 font-bold text-zinc-950">
                    <td colSpan={4} className="border-r border-zinc-300 px-3 py-2">
                      TỔNG TOÀN CÔNG TY ({summaryData.companyTotals.employeeCount} NV)
                    </td>
                    <td className="border-r border-zinc-300 px-2 py-2 text-center tabular-nums">
                      {summaryData.companyTotals.approvedCount}
                    </td>
                    <td className="border-r border-zinc-300 px-2 py-2 text-center tabular-nums">
                      {summaryData.companyTotals.hours15x.toFixed(1)}
                    </td>
                    <td className="border-r border-zinc-300 px-2 py-2 text-center tabular-nums">
                      {summaryData.companyTotals.hours20x.toFixed(1)}
                    </td>
                    <td className="border-r border-zinc-300 px-2 py-2 text-center tabular-nums">
                      {summaryData.companyTotals.hours30x.toFixed(1)}
                    </td>
                    <td className="border-r border-zinc-300 px-2 py-2 text-center tabular-nums">
                      {summaryData.companyTotals.compOffHours.toFixed(1)}
                    </td>
                    <td className="border-r border-zinc-300 px-2 py-2 text-center tabular-nums">
                      {summaryData.companyTotals.paidOtHours.toFixed(1)}
                    </td>
                    <td className="border-r border-zinc-300 px-2 py-2 text-center tabular-nums">
                      {summaryData.companyTotals.totalApprovedHours.toFixed(1)}h
                    </td>
                    <td className="border-r border-zinc-300 px-2 py-2 text-center tabular-nums">
                      {summaryData.companyTotals.pendingHours.toFixed(1)}
                    </td>
                    <td className="border-r border-zinc-300 px-2 py-2 text-center tabular-nums">
                      {summaryData.companyTotals.usedCompOffHoursInPeriod.toFixed(1)}
                    </td>
                    <td className="px-2 py-2 text-center tabular-nums">
                      {summaryData.companyTotals.remainingCompOffBalance.toFixed(1)}h
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <OvertimeFormModal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditingItem(null);
        }}
        editingItem={editingItem}
        isPrivileged={canApproveOt}
        canViewAllDepts={canViewAllDepts}
        departments={departments}
        userDepartmentId={user?.departmentId ?? null}
        onSaved={invalidateAll}
      />

      <Modal
        open={Boolean(rejectTarget) || batchRejectOpen}
        onClose={() => {
          setRejectTarget(null);
          setBatchRejectOpen(false);
        }}
        title={
          batchRejectOpen
            ? `Từ chối hàng loạt ${selectedIds.length} phiếu tăng ca`
            : `Từ chối phiếu tăng ca — ${rejectTarget?.employee.fullName ?? ''}`
        }
        description="Vui lòng nhập lý do từ chối để bộ phận nắm thông tin."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            rejectMutation.mutate();
          }}
          className="space-y-3"
        >
          <textarea
            required
            minLength={3}
            rows={3}
            autoFocus
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="VD: Chưa đúng khung giờ phát sinh thực tế hoặc đã tính vào ca chính..."
            className="w-full rounded-md border border-zinc-300 px-3 py-2 text-xs text-zinc-950 focus:border-red-500 focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setRejectTarget(null);
                setBatchRejectOpen(false);
              }}
            >
              Đóng
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={rejectMutation.isPending || rejectReason.trim().length < 3}
            >
              {rejectMutation.isPending ? 'Đang xử lý...' : 'Xác nhận từ chối'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function OvertimeFormModal({
  open,
  onClose,
  editingItem,
  isPrivileged,
  canViewAllDepts,
  departments,
  userDepartmentId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editingItem: OvertimeRecordItem | null;
  isPrivileged: boolean;
  canViewAllDepts: boolean;
  departments: Department[];
  userDepartmentId: string | null;
  onSaved: () => void;
}) {
  const [deptFilter, setDeptFilter] = useState<string>(userDepartmentId ?? '');
  const [empSearch, setEmpSearch] = useState('');
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [workDate, setWorkDate] = useState('2027-01-04');
  const [startTime, setStartTime] = useState('17:30');
  const [endTime, setEndTime] = useState('19:30');
  const [multiplier, setMultiplier] = useState<string>('1.5');
  const [compensationType, setCompensationType] = useState<OvertimeCompensationType>('COMP_OFF');
  const [reason, setReason] = useState('');
  const [approveImmediately, setApproveImmediately] = useState(false);

  const { data: employeesList = [] } = useQuery<Employee[]>({
    queryKey: ['employees-for-overtime', deptFilter],
    queryFn: async () => {
      const res = await http.get('/employees', {
        params: {
          status: 'ACTIVE',
          ...(deptFilter ? { departmentId: deptFilter } : {}),
        },
      });
      return res.data.data;
    },
    enabled: open && !editingItem,
  });

  useEffect(() => {
    if (!open) return;
    if (editingItem) {
      setWorkDate(editingItem.workDate);
      setStartTime(editingItem.startTime);
      setEndTime(editingItem.endTime);
      setMultiplier(String(editingItem.multiplier));
      setCompensationType(editingItem.compensationType);
      setReason(editingItem.reason);
      setSelectedEmpIds([editingItem.employeeId]);
      setApproveImmediately(false);
    } else {
      setDeptFilter(userDepartmentId ?? '');
      setEmpSearch('');
      setSelectedEmpIds([]);
      setStartTime('17:30');
      setEndTime('19:30');
      setMultiplier('1.5');
      setCompensationType('COMP_OFF');
      setReason('');
      setApproveImmediately(isPrivileged);
    }
  }, [open, editingItem, userDepartmentId, isPrivileged]);

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return employeesList;
    return employeesList.filter(
      (e) =>
        e.fullName.toLowerCase().includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        e.position.toLowerCase().includes(q)
    );
  }, [employeesList, empSearch]);

  const duration = useMemo(() => calcDurationPreview(startTime, endTime), [startTime, endTime]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!duration) {
        throw new Error(
          'Khung giờ tăng ca không hợp lệ (tối đa 16 giờ/lượt, không trùng giờ bắt đầu và kết thúc).'
        );
      }
      if (editingItem) {
        await http.patch(`/overtime/${editingItem.id}`, {
          startTime,
          endTime,
          multiplier: Number(multiplier),
          compensationType,
          reason: reason.trim(),
        });
        return;
      }
      if (selectedEmpIds.length === 0) {
        throw new Error('Vui lòng chọn ít nhất 1 nhân sự tăng ca.');
      }
      await http.post('/overtime', {
        employeeIds: selectedEmpIds,
        workDate,
        startTime,
        endTime,
        multiplier: Number(multiplier),
        compensationType,
        reason: reason.trim(),
        approveImmediately: isPrivileged ? approveImmediately : false,
      });
    },
    onSuccess: () => {
      toast.success(
        editingItem
          ? 'Đã cập nhật phiếu tăng ca.'
          : `Đã tạo phiếu tăng ca cho ${selectedEmpIds.length} nhân sự.`
      );
      onSaved();
      onClose();
    },
    onError: (err) => {
      if (err instanceof Error && !('response' in err)) {
        toast.error(err.message);
      } else {
        toast.error(getApiErrorMessage(err));
      }
    },
  });

  const toggleEmployee = (id: string) => {
    setSelectedEmpIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingItem ? `Cập nhật tăng ca — ${editingItem.employee.fullName}` : 'Tạo Ghi nhận Tăng ca'}
      description="Chọn nhân sự, ngày tăng ca và nhập khung giờ thực tế (hệ thống tự tính số giờ tăng ca)."
      maxWidth="max-w-xl"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveMutation.mutate();
        }}
        className="space-y-3.5"
      >
        {!editingItem && (
          <div className="space-y-2 rounded-md border border-zinc-200 bg-zinc-50/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="mb-0">
                Chọn nhân sự tăng ca ({selectedEmpIds.length} đã chọn) *
              </Label>
              <div className="flex items-center gap-1.5">
                {canViewAllDepts && (
                  <Select
                    value={deptFilter}
                    onChange={(e) => {
                      setDeptFilter(e.target.value);
                      setSelectedEmpIds([]);
                    }}
                    className="h-7 w-40 text-xs"
                  >
                    <option value="">Tất cả bộ phận</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code}
                      </option>
                    ))}
                  </Select>
                )}
                <Input
                  value={empSearch}
                  onChange={(e) => setEmpSearch(e.target.value)}
                  placeholder="Tìm tên / mã NV..."
                  className="h-7 w-40 text-xs"
                />
              </div>
            </div>

            <div className="max-h-40 overflow-y-auto rounded border border-zinc-200 bg-white divide-y divide-zinc-100">
              {filteredEmployees.length === 0 ? (
                <div className="p-3 text-center text-xs text-zinc-400">
                  Không tìm thấy nhân sự phù hợp.
                </div>
              ) : (
                filteredEmployees.map((emp) => {
                  const checked = selectedEmpIds.includes(emp.id);
                  return (
                    <label
                      key={emp.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs hover:bg-emerald-50/50 cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleEmployee(emp.id)}
                          className="h-3.5 w-3.5 accent-emerald-600"
                        />
                        <span className="truncate font-medium text-zinc-900">{emp.fullName}</span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {emp.employeeCode}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] text-zinc-500">
                        {emp.department.code}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <Label htmlFor="ot-date">Ngày tăng ca *</Label>
            <Input
              id="ot-date"
              type="date"
              required
              disabled={Boolean(editingItem)}
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <Label htmlFor="ot-start">Từ giờ *</Label>
            <Input
              id="ot-start"
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="h-9 text-xs font-mono"
            />
          </div>
          <div>
            <Label htmlFor="ot-end">Đến giờ *</Label>
            <Input
              id="ot-end"
              type="time"
              required
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="h-9 text-xs font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-violet-200 bg-violet-50/70 px-3 py-2 text-xs">
          <span className="font-medium text-violet-900">Thời lượng tự động tính:</span>
          {duration ? (
            <span className="font-bold text-violet-950 tabular-nums">
              {duration.hours.toFixed(2)} giờ{' '}
              {duration.overnight && (
                <Badge tone="info" className="ml-1">
                  Qua đêm
                </Badge>
              )}
            </span>
          ) : (
            <span className="font-medium text-red-700">Khung giờ chưa hợp lệ</span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="ot-multiplier">Hệ số tăng ca</Label>
            <Select
              id="ot-multiplier"
              value={multiplier}
              onChange={(e) => setMultiplier(e.target.value)}
              className="h-9 text-xs"
            >
              <option value="1.5">1.5x — Ngày thường</option>
              <option value="2">2.0x — Ngày nghỉ tuần (NT)</option>
              <option value="3">3.0x — Ngày lễ / Tết (NL)</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="ot-comp-type">Hình thức ghi nhận</Label>
            <Select
              id="ot-comp-type"
              value={compensationType}
              onChange={(e) => setCompensationType(e.target.value as OvertimeCompensationType)}
              className="h-9 text-xs"
            >
              <option value="COMP_OFF">Quy đổi nghỉ bù giờ (cộng quỹ NBG)</option>
              <option value="PAID_OT">Tính công tăng ca</option>
            </Select>
          </div>
        </div>

        <div>
          <Label htmlFor="ot-reason">Lý do / Nội dung công việc tăng ca *</Label>
          <textarea
            id="ot-reason"
            required
            minLength={3}
            maxLength={500}
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="VD: Trực phục vụ giải Golf cuối tuần / Bảo trì máy cắt cỏ sau ca..."
            className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-950 focus:border-emerald-600 focus:outline-none"
          />
        </div>

        {!editingItem && isPrivileged && (
          <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
            <input
              type="checkbox"
              checked={approveImmediately}
              onChange={(e) => setApproveImmediately(e.target.checked)}
              className="h-3.5 w-3.5 accent-emerald-600"
            />
            <span>Duyệt &amp; ghi nhận chính thức ngay khi tạo (tự động thông báo HCNS)</span>
          </label>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Hủy
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={saveMutation.isPending || !duration || reason.trim().length < 3}
          >
            {saveMutation.isPending
              ? 'Đang lưu...'
              : editingItem
                ? 'Lưu cập nhật'
                : 'Tạo phiếu tăng ca'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function KpiCard({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string | number;
  tone?: 'neutral' | 'emerald' | 'blue' | 'amber' | 'violet';
}) {
  const cls =
    tone === 'emerald'
      ? 'border-emerald-200 bg-emerald-50/90 text-emerald-950'
      : tone === 'blue'
        ? 'border-sky-200 bg-sky-50/90 text-sky-950'
        : tone === 'amber'
          ? 'border-amber-200 bg-amber-50/90 text-amber-950'
          : tone === 'violet'
            ? 'border-violet-200 bg-violet-50/90 text-violet-950'
            : 'border-zinc-200 bg-white text-zinc-950';

  return (
    <div className={`rounded-lg border px-3 py-2 shadow-2xs ${cls}`}>
      <div className="text-[11px] font-medium opacity-75">{label}</div>
      <div className="mt-0.5 text-base font-bold tabular-nums">{value}</div>
    </div>
  );
}
