import { useState } from 'react';
import { ChevronDown, ChevronRight, Settings2 } from 'lucide-react';
import type {
  LeaveLedgerRow,
  TimesheetDayInfo,
  TimesheetDepartmentGroup,
} from '@/types';
import { getShiftCellTone } from '@/lib/shiftFormula';
import { getTimesheetCellTone } from '@/lib/timesheetFormula';
import { CaddieNumberTag, EmploymentTypeBadge } from '@/components/ui/EmploymentBadges';
import { TimesheetCellEditor } from '@/components/timesheet/TimesheetCellEditor';
import { cn } from '@/lib/utils';

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

interface MobileLeaveLedgerDeptGroup {
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  rows: LeaveLedgerRow[];
}

export function MobileLeaveLedgerList({
  deptGroups,
  year,
  month,
  daysArray,
  summaryMode,
  canEdit,
  onOpenDetail,
}: {
  deptGroups: MobileLeaveLedgerDeptGroup[];
  year: number;
  month: number;
  daysArray: number[];
  summaryMode: 'MONTH' | 'YTD';
  canEdit: boolean;
  onOpenDetail: (row: LeaveLedgerRow) => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const pad2 = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="space-y-3 p-3 md:hidden">
      {deptGroups.map((group) => {
        const isCollapsed = Boolean(collapsed[group.departmentId]);
        const deptTN = group.rows.reduce(
          (sum, r) =>
            sum + (summaryMode === 'MONTH' ? r.selectedMonthSummary.usedAnnualInMonth : r.ytdSummary.TN),
          0
        );
        return (
          <div
            key={group.departmentId}
            className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xs"
          >
            <button
              type="button"
              onClick={() =>
                setCollapsed((prev) => ({
                  ...prev,
                  [group.departmentId]: !prev[group.departmentId],
                }))
              }
              className="flex w-full items-center justify-between border-l-4 border-l-emerald-500 bg-emerald-50 px-3 py-2.5 text-left"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {isCollapsed ? (
                  <ChevronRight className="h-4 w-4 shrink-0 text-emerald-700" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-emerald-700" />
                )}
                <span className="truncate text-xs font-bold text-emerald-950">
                  {group.departmentCode} — {group.departmentName}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5 text-[10px] font-bold">
                <span className="rounded-full bg-white px-2 py-0.5 text-zinc-700">
                  {group.rows.length} NV
                </span>
                <span className="rounded-full bg-orange-100 px-2 py-0.5 text-orange-800">
                  TN: {fmt(deptTN)}
                </span>
              </div>
            </button>

            {!isCollapsed && (
              <div className="divide-y divide-zinc-100">
                {group.rows.map((row) => {
                  const s =
                    summaryMode === 'MONTH'
                      ? {
                          tn: row.selectedMonthSummary.usedAnnualInMonth,
                          pc: row.selectedMonthSummary.availableEndOfMonth,
                          tnCum: row.selectedMonthSummary.cumulativeUsedAnnual,
                        }
                      : {
                          tn: row.ytdSummary.TN,
                          pc: row.ytdSummary.fullYearRemaining,
                          tnCum: row.selectedMonthSummary.cumulativeUsedAnnual,
                        };

                  const leaveChips = daysArray
                    .map((d) => {
                      const ymd = `${year}-${pad2(month)}-${pad2(d)}`;
                      const entry = row.monthDays[ymd];
                      return entry?.shiftCode ? { day: d, code: entry.shiftCode } : null;
                    })
                    .filter((x): x is { day: number; code: string } => Boolean(x));

                  return (
                    <button
                      key={row.employeeId}
                      type="button"
                      onClick={() => onOpenDetail(row)}
                      className="flex w-full flex-col gap-2 p-3 text-left transition-colors active:bg-emerald-50/40"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-zinc-950">{row.fullName}</span>
                            <CaddieNumberTag caddieNumber={row.caddieNumber} compact />
                            {canEdit && <Settings2 className="h-3 w-3 text-zinc-400" />}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                            <span className="font-mono">#{row.employeeCode}</span>
                            <EmploymentTypeBadge type={row.employmentType} compact />
                          </div>
                        </div>

                        <span
                          className={cn(
                            'shrink-0 rounded-full px-2.5 py-1 text-xs font-extrabold tabular-nums',
                            s.pc < 0
                              ? 'bg-red-100 text-red-800'
                              : 'bg-emerald-100 text-emerald-900'
                          )}
                        >
                          Còn {fmt(s.pc)}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-zinc-50 p-2 text-center text-[11px] tabular-nums">
                        <div>
                          <div className="text-[10px] text-zinc-500">Tổng P</div>
                          <div className="font-bold text-zinc-900">
                            {fmt(row.config.totalEntitlement)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-zinc-500">
                            {summaryMode === 'MONTH' ? `TN T${pad2(month)}` : 'Đã nghỉ'}
                          </div>
                          <div className="font-bold text-orange-700">{fmt(s.tn)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-zinc-500">
                            {month >= 2 ? `Lũy kế TN1${month}` : 'P.Tồn'}
                          </div>
                          <div className="font-bold text-amber-800">
                            {month >= 2 ? fmt(s.tnCum) : fmt(row.config.carryOverDays)}
                          </div>
                        </div>
                      </div>

                      {leaveChips.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {leaveChips.slice(0, 8).map((chip) => (
                            <span
                              key={chip.day}
                              className={cn(
                                'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] tabular-nums',
                                getShiftCellTone(chip.code)
                              )}
                            >
                              <span className="opacity-80">{pad2(chip.day)}:</span>
                              <strong>{chip.code}</strong>
                            </span>
                          ))}
                          {leaveChips.length > 8 && (
                            <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600">
                              +{leaveChips.length - 8}
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function MobileTimesheetList({
  departments,
  days,
  canEditTimesheet,
  onSaveCell,
}: {
  departments: TimesheetDepartmentGroup[];
  days: TimesheetDayInfo[];
  canEditTimesheet: boolean;
  onSaveCell: (
    employeeId: string,
    workDate: string,
    payload: {
      symbol: string;
      sourceCode?: string | null;
      note?: string | null;
      resetToSchedule?: boolean;
    }
  ) => void;
}) {
  const [expandedEmp, setExpandedEmp] = useState<Record<string, boolean>>({});
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});
  const pad2 = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="space-y-3 p-3 md:hidden print:hidden">
      {departments.map((dept) => {
        const isDeptCollapsed = Boolean(collapsedDepts[dept.departmentId]);
        return (
          <div
            key={dept.departmentId}
            className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xs"
          >
            <button
              type="button"
              onClick={() =>
                setCollapsedDepts((prev) => ({
                  ...prev,
                  [dept.departmentId]: !prev[dept.departmentId],
                }))
              }
              className="flex w-full items-center justify-between border-l-4 border-l-emerald-600 bg-emerald-50 px-3 py-2.5 text-left"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {isDeptCollapsed ? (
                  <ChevronRight className="h-4 w-4 shrink-0 text-emerald-700" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-emerald-700" />
                )}
                <span className="truncate text-xs font-bold text-emerald-950">
                  {dept.code} — {dept.name}
                </span>
              </div>
              <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-zinc-700">
                {dept.employees.length} NV
              </span>
            </button>

            {!isDeptCollapsed && (
              <div className="divide-y divide-zinc-100">
                {dept.employees.map((emp) => {
                  const isMismatch = emp.totals.mismatchStatus !== 'MATCH';
                  const isExpanded = Boolean(expandedEmp[emp.employeeId]);
                  const variance = emp.totals.variance;

                  return (
                    <div
                      key={emp.employeeId}
                      className={cn(
                        'p-3',
                        isMismatch && 'border-l-4 border-l-red-500 bg-red-50/40'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedEmp((prev) => ({
                            ...prev,
                            [emp.employeeId]: !prev[emp.employeeId],
                          }))
                        }
                        className="flex w-full items-start justify-between gap-2 text-left"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-zinc-950">{emp.fullName}</span>
                            <CaddieNumberTag caddieNumber={emp.caddieNumber} compact />
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-500">
                            #{emp.employeeCode} · {emp.position}
                          </div>
                        </div>

                        <span
                          className={cn(
                            'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums',
                            isMismatch
                              ? 'bg-red-100 text-red-800'
                              : 'bg-emerald-100 text-emerald-800'
                          )}
                        >
                          {isMismatch
                            ? `${variance > 0 ? '+' : ''}${fmt(variance)}`
                            : 'Đủ công'}
                        </span>
                      </button>

                      <div className="mt-2 grid grid-cols-5 gap-1 rounded-lg bg-zinc-50 p-1.5 text-center text-[10px] tabular-nums">
                        <div>
                          <div className="text-zinc-500">+</div>
                          <div className="font-bold text-zinc-900">
                            {fmt(emp.totals.workedDays)}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">P</div>
                          <div className="font-bold text-green-700">
                            {fmt(emp.totals.paidLeaveDays)}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">L</div>
                          <div className="font-bold text-sky-800">
                            {fmt(emp.totals.holidayDays)}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">O</div>
                          <div className="font-bold text-rose-700">
                            {fmt(emp.totals.unpaidOffDays)}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Thực tế</div>
                          <div
                            className={cn(
                              'font-extrabold',
                              isMismatch ? 'text-red-700' : 'text-emerald-800'
                            )}
                          >
                            {fmt(emp.totals.actualWorkDays)}
                          </div>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="mt-2.5 grid grid-cols-7 gap-1 border-t border-zinc-100 pt-2.5">
                          {days.map((d, dIdx) => {
                            const cell = emp.days[d.date];
                            const sym = cell?.symbol ?? '';
                            return (
                              <div key={d.date} className="flex flex-col items-center gap-0.5">
                                <span
                                  className={cn(
                                    'text-[9px] font-semibold tabular-nums',
                                    d.isSunday ? 'text-rose-600' : 'text-zinc-500'
                                  )}
                                >
                                  {pad2(d.dayNumber)}/{pad2(d.monthNumber)}
                                </span>
                                <div
                                  className={cn(
                                    'w-full overflow-hidden rounded border border-zinc-200',
                                    getTimesheetCellTone(sym, d.isSunday, isMismatch, cell?.sourceCode)
                                  )}
                                >
                                  <TimesheetCellEditor
                                    cell={cell}
                                    isSunday={d.isSunday}
                                    isMismatchRow={isMismatch}
                                    canEdit={canEditTimesheet}
                                    rowIndex={0}
                                    colIndex={dIdx}
                                    onSave={(payload) =>
                                      onSaveCell(emp.employeeId, d.date, payload)
                                    }
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="mt-1.5 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedEmp((prev) => ({
                              ...prev,
                              [emp.employeeId]: !prev[emp.employeeId],
                            }))
                          }
                          className="text-[11px] font-semibold text-emerald-700"
                        >
                          {isExpanded ? 'Thu gọn chi tiết ngày' : 'Xem / Chấm chi tiết ngày'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
