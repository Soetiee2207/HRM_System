import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, DatabaseBackup, Search } from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { hasPermission } from '@/lib/permissions';
import { useAuth } from '@/stores/auth.context';
import type { Department, MonthlyReportResponse } from '@/types';
import { Badge, Button, Input, Select } from '@/components/ui/primitives';
import { CaddieNumberTag, EmploymentTypeBadge } from '@/components/ui/EmploymentBadges';
import { BackupRestoreModal } from '@/components/backup/BackupRestoreModal';

export function ReportsPage() {
  const { user } = useAuth();
  const isAdmin = hasPermission(user, 'system.backup_restore');
  const isAdminOrHR =
    hasPermission(user, 'schedules.view_all_depts') ||
    hasPermission(user, 'dashboard.view_all_depts');

  const [month, setMonth] = useState<number>(1);
  const [departmentId, setDepartmentId] = useState<string>('');
  const [empTypeFilter, setEmpTypeFilter] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [exporting, setExporting] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);

  const { data: allDepartments = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => {
      const res = await http.get('/departments');
      return res.data.data;
    },
  });

  const { data: report, isLoading } = useQuery<MonthlyReportResponse>({
    queryKey: ['monthly-report', 2027, month, departmentId, empTypeFilter],
    queryFn: async () => {
      const res = await http.get('/reports/monthly', {
        params: {
          year: 2027,
          month,
          ...(departmentId ? { departmentId } : {}),
          ...(empTypeFilter ? { employmentType: empTypeFilter } : {}),
        },
      });
      return res.data.data;
    },
  });

  const filteredDepartments = useMemo(() => {
    if (!report) return [];
    const term = search.trim().toLowerCase();
    if (!term) return report.departments;
    return report.departments
      .map((d) => ({
        ...d,
        employees: d.employees.filter(
          (e) =>
            e.fullName.toLowerCase().includes(term) ||
            e.employeeCode.toLowerCase().includes(term) ||
            e.position.toLowerCase().includes(term)
        ),
      }))
      .filter((d) => d.employees.length > 0);
  }, [report, search]);

  const handleExportMonthly = async () => {
    setExporting(true);
    try {
      const res = await http.get('/reports/monthly/export', {
        params: { year: 2027, month, ...(departmentId ? { departmentId } : {}) },
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `BAO_CAO_THANG_${String(month).padStart(2, '0')}_2027.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Đã xuất báo cáo Tháng ${month}/2027.`);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-6 py-3 shrink-0">
        <h1 className="text-base font-semibold tracking-tight text-zinc-950">
          Báo cáo Tổng hợp Công &amp; Suất ăn Tháng
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="h-8 w-36 text-xs"
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                Tháng {String(m).padStart(2, '0')}/2027
              </option>
            ))}
          </Select>

          {isAdminOrHR && (
            <Select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="h-8 w-44 text-xs"
            >
              <option value="">Tất cả bộ phận</option>
              {allDepartments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </Select>
          )}

          <Select
            value={empTypeFilter}
            onChange={(e) => setEmpTypeFilter(e.target.value)}
            className="h-8 w-32 text-xs"
          >
            <option value="">Mọi loại hình</option>
            <option value="FULL_TIME">Full-time</option>
            <option value="PART_TIME">Part-time</option>
          </Select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm nhân sự..."
              className="h-8 w-40 pl-8 text-xs"
            />
          </div>

          {isAdmin && (
            <Button variant="outline" size="sm" onClick={() => setBackupModalOpen(true)}>
              <DatabaseBackup className="h-3.5 w-3.5" />
              <span>Sao lưu &amp; Khôi phục</span>
            </Button>
          )}

          <Button size="sm" disabled={exporting} onClick={handleExportMonthly}>
            <Download className="h-3.5 w-3.5" />
            <span>{exporting ? 'Đang xuất...' : 'Xuất Excel Tháng'}</span>
          </Button>
        </div>
      </header>

      {/* KPI Strip */}
      {report && (
        <div className="grid grid-cols-2 gap-3 border-b border-emerald-100 bg-gradient-to-r from-emerald-50/60 via-teal-50/40 to-sky-50/60 px-6 py-3 sm:grid-cols-6 shrink-0">
          <KpiCard label="Nhân sự" value={report.companyTotals.employeeCount} tone="violet" />
          <KpiCard label="Tổng ngày công" value={report.companyTotals.workUnits.toFixed(1)} tone="emerald" />
          <KpiCard label="Tổng ngày nghỉ" value={report.companyTotals.totalOffDays} tone="orange" />
          <KpiCard label="Nghỉ phép (NP)" value={report.companyTotals.annualLeaveDays.toFixed(1)} tone="amber" />
          <KpiCard label="Tổng bữa trưa" value={report.companyTotals.lunches} tone="emerald" />
          <KpiCard label="Tổng bữa tối" value={report.companyTotals.dinners} tone="blue" />
        </div>
      )}

      {/* Monthly Table */}
      <div className="flex-1 overflow-auto p-6">
        {isLoading ? (
          <div className="py-12 text-center text-xs text-zinc-500">
            Đang tổng hợp dữ liệu Tháng {month}/2027...
          </div>
        ) : filteredDepartments.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-500">
            Không có dữ liệu phù hợp trong tháng này.
          </div>
        ) : (
          <>
          {/* Mobile Department Summary Cards */}
          <div className="space-y-3 md:hidden">
            {filteredDepartments.map((dept) => (
              <div
                key={`mr-${dept.departmentId}`}
                className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xs"
              >
                <div className="flex items-center justify-between border-l-4 border-l-emerald-600 bg-emerald-50 px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-emerald-950">
                      {dept.code} — {dept.name}
                    </div>
                  </div>
                  <Badge tone="neutral" className="shrink-0 tabular-nums">
                    {dept.employees.length} NV
                  </Badge>
                </div>
                <div className="grid grid-cols-3 gap-1.5 bg-zinc-50 p-2.5 text-center text-[11px] tabular-nums">
                  <div className="rounded-lg bg-white p-1.5">
                    <div className="text-[10px] text-zinc-500">Công</div>
                    <div className="font-bold text-emerald-800">{dept.totals.workUnits}</div>
                  </div>
                  <div className="rounded-lg bg-white p-1.5">
                    <div className="text-[10px] text-zinc-500">Phép (NP)</div>
                    <div className="font-bold text-green-700">{dept.totals.annualLeaveDays}</div>
                  </div>
                  <div className="rounded-lg bg-white p-1.5">
                    <div className="text-[10px] text-zinc-500">Tổng nghỉ</div>
                    <div className="font-bold text-zinc-900">{dept.totals.totalOffDays}</div>
                  </div>
                  <div className="rounded-lg bg-white p-1.5">
                    <div className="text-[10px] text-zinc-500">Trưa</div>
                    <div className="font-bold text-emerald-700">{dept.totals.lunches}</div>
                  </div>
                  <div className="rounded-lg bg-white p-1.5">
                    <div className="text-[10px] text-zinc-500">Tối</div>
                    <div className="font-bold text-blue-700">{dept.totals.dinners}</div>
                  </div>
                  <div className="rounded-lg bg-white p-1.5">
                    <div className="text-[10px] text-zinc-500">Tăng ca</div>
                    <div className="font-bold text-violet-700">{dept.totals.overtimeHours}h</div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden rounded-lg border border-zinc-200 bg-white overflow-x-auto md:block">
            <table className="w-full border-collapse text-[13px]">
              <thead className="sticky top-0 z-10 border-b border-emerald-200 bg-gradient-to-r from-emerald-50 via-teal-50/60 to-sky-50 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                <tr>
                  <th className="w-10 border-r border-zinc-200 px-2 py-2 text-center">STT</th>
                  <th className="border-r border-zinc-200 px-2.5 py-2 text-left">Mã NV</th>
                  <th className="min-w-[180px] border-r border-zinc-200 px-2.5 py-2 text-left">
                    Họ và tên
                  </th>
                  <th className="min-w-[140px] border-r border-zinc-200 px-2.5 py-2 text-left">
                    Chức vụ
                  </th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">Công (ngày)</th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">Số ca</th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">Phép (NP)</th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">Nghỉ bù</th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">K.Lương</th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">Ốm/CĐ</th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">N.Tuần</th>
                  <th className="border-r border-zinc-200 px-2 py-2 text-center">Lễ</th>
                  <th className="border-r border-zinc-200 bg-zinc-200/60 px-2 py-2 text-center text-zinc-900">
                    Tổng nghỉ
                  </th>
                  <th className="border-r border-zinc-200 bg-emerald-50/60 px-2 py-2 text-center text-emerald-900">
                    Bữa trưa
                  </th>
                  <th className="border-r border-zinc-200 bg-blue-50/60 px-2 py-2 text-center text-blue-900">
                    Bữa tối
                  </th>
                  <th className="bg-violet-50/60 px-2 py-2 text-center text-violet-900">
                    Tăng ca (giờ)
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredDepartments.map((dept) => (
                  <>
                    <tr key={`h-${dept.departmentId}`} className="border-t-2 border-b border-zinc-200 bg-zinc-50">
                      <td colSpan={16} className="px-3 py-1.5 text-xs font-semibold text-zinc-950">
                        {dept.code}{' '}
                        <span className="font-normal text-zinc-500">— {dept.name}</span>
                        <Badge tone="neutral" className="ml-2 tabular-nums">
                          {dept.employees.length} NV
                        </Badge>
                        {dept.extraDinners > 0 && (
                          <Badge tone="info" className="ml-1.5 tabular-nums">
                            +{dept.extraDinners} suất tối cố định
                          </Badge>
                        )}
                      </td>
                    </tr>
                    {dept.employees.map((emp, idx) => (
                      <tr key={emp.employeeId} className="border-b border-zinc-200 hover:bg-zinc-50/60">
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-[11px] text-zinc-500 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="border-r border-zinc-200 px-2.5 py-1.5 font-mono text-xs text-zinc-600 tabular-nums">
                          {emp.employeeCode}
                        </td>
                        <td className="border-r border-zinc-200 px-2.5 py-1.5 font-medium text-zinc-950 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span>{emp.fullName}</span>
                            <CaddieNumberTag caddieNumber={emp.caddieNumber} compact />
                            <EmploymentTypeBadge type={emp.employmentType} compact />
                          </div>
                        </td>
                        <td className="border-r border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-600 whitespace-nowrap">
                          {emp.position}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center font-medium tabular-nums">
                          {emp.workUnits.toFixed(1)}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-zinc-600 tabular-nums">
                          {emp.workingDays}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-zinc-600 tabular-nums">
                          {emp.annualLeaveDays}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-zinc-600 tabular-nums">
                          {emp.compOffDays}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-zinc-600 tabular-nums">
                          {emp.unpaidLeaveDays}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-zinc-600 tabular-nums">
                          {emp.sickLeaveDays}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-zinc-600 tabular-nums">
                          {emp.weeklyOffDays}
                        </td>
                        <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-zinc-600 tabular-nums">
                          {emp.holidayDays}
                        </td>
                        <td className="border-r border-zinc-200 bg-zinc-50 px-2 py-1.5 text-center font-medium text-zinc-900 tabular-nums">
                          {emp.totalOffDays}
                        </td>
                        <td className="border-r border-zinc-200 bg-emerald-50/30 px-2 py-1.5 text-center font-medium text-emerald-800 tabular-nums">
                          {emp.lunches}
                        </td>
                        <td className="border-r border-zinc-200 bg-blue-50/30 px-2 py-1.5 text-center font-medium text-blue-800 tabular-nums">
                          {emp.dinners}
                        </td>
                        <td className="bg-violet-50/30 px-2 py-1.5 text-center font-medium text-violet-800 tabular-nums">
                          {emp.overtimeHours > 0 ? Math.round(emp.overtimeHours * 100) / 100 : '—'}
                        </td>
                      </tr>
                    ))}
                    <tr
                      key={`t-${dept.departmentId}`}
                      className="border-b border-zinc-300 bg-zinc-50/90 text-xs font-semibold text-zinc-900"
                    >
                      <td colSpan={4} className="border-r border-zinc-200 px-3 py-1.5">
                        Cộng {dept.code}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.workUnits.toFixed(1)}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.workingDays}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.annualLeaveDays}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.compOffDays}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.unpaidLeaveDays}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.sickLeaveDays}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.weeklyOffDays}
                      </td>
                      <td className="border-r border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                        {dept.totals.holidayDays}
                      </td>
                      <td className="border-r border-zinc-200 bg-zinc-100 px-2 py-1.5 text-center text-zinc-950 tabular-nums">
                        {dept.totals.totalOffDays}
                      </td>
                      <td className="border-r border-zinc-200 bg-emerald-50 px-2 py-1.5 text-center text-emerald-900 tabular-nums">
                        {dept.totals.lunches}
                      </td>
                      <td className="border-r border-zinc-200 bg-blue-50 px-2 py-1.5 text-center text-blue-900 tabular-nums">
                        {dept.totals.dinners}
                      </td>
                      <td className="bg-violet-50 px-2 py-1.5 text-center text-violet-900 tabular-nums">
                        {Math.round(dept.totals.overtimeHours * 100) / 100}
                      </td>
                    </tr>
                  </>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {isAdmin && (
        <BackupRestoreModal
          open={backupModalOpen}
          onClose={() => setBackupModalOpen(false)}
        />
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string | number;
  tone?: 'neutral' | 'emerald' | 'blue' | 'orange' | 'amber' | 'violet';
}) {
  const cls =
    tone === 'emerald'
      ? 'border-emerald-200 bg-emerald-50/90 text-emerald-950'
      : tone === 'blue'
        ? 'border-sky-200 bg-sky-50/90 text-sky-950'
        : tone === 'orange'
          ? 'border-orange-200 bg-orange-50/90 text-orange-950'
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
