import { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import type { WeekDayInfo, WeekInfo, WeeklyDepartmentGroup } from '@/types';
import { computeCompanyTotals, computeDepartmentTotals } from '@/lib/shiftFormula';
import { Button } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

type MetricFilter = 'all' | 'meals' | 'work';

export function KitchenSummaryView({
  week,
  departments,
  days,
}: {
  week: WeekInfo;
  departments: WeeklyDepartmentGroup[];
  days: WeekDayInfo[];
}) {
  const [filter, setFilter] = useState<MetricFilter>('all');

  const deptRows = useMemo(
    () =>
      departments.map((dept) => ({
        dept,
        totals: computeDepartmentTotals(dept, days),
      })),
    [departments, days]
  );

  const companyTotals = useMemo(
    () => computeCompanyTotals(departments, days),
    [departments, days]
  );

  const showWork = filter === 'all' || filter === 'work';
  const showMeals = filter === 'all' || filter === 'meals';

  const metricsPerDept = (showWork ? 1 : 0) + (showMeals ? 2 : 0);

  return (
    <div className="flex-1 overflow-auto p-4 sm:p-6 print:overflow-visible print:p-0">
      {/* Controls (Hidden when printing A4) */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="inline-flex rounded-md border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={cn(
              'rounded px-2.5 py-1 font-medium transition-colors cursor-pointer',
              filter === 'all' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-600 hover:text-zinc-950'
            )}
          >
            Tất cả (Đi làm · Trưa · Tối)
          </button>
          <button
            type="button"
            onClick={() => setFilter('meals')}
            className={cn(
              'rounded px-2.5 py-1 font-medium transition-colors cursor-pointer',
              filter === 'meals' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-600 hover:text-zinc-950'
            )}
          >
            Chỉ Báo Bếp (Trưa &amp; Tối)
          </button>
          <button
            type="button"
            onClick={() => setFilter('work')}
            className={cn(
              'rounded px-2.5 py-1 font-medium transition-colors cursor-pointer',
              filter === 'work' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-600 hover:text-zinc-950'
            )}
          >
            Chỉ Quân số Đi làm
          </button>
        </div>

        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <Printer className="h-3.5 w-3.5" />
          <span>In bảng A4</span>
        </Button>
      </div>

      {/* Print-ready Compact Report */}
      <div className="mb-3 hidden print:block text-center">
        <div className="text-xs font-semibold uppercase tracking-wide text-zinc-700">
          Công ty Cổ phần Khu nghỉ dưỡng và Sân golf Đầm Vạc
        </div>
        <h2 className="mt-0.5 text-sm font-bold text-zinc-950">
          BẢNG TỔNG HỢP BÁO BẾP &amp; QUÂN SỐ — {week.label.toUpperCase()}
        </h2>
      </div>

      <div className="rounded-lg border border-emerald-200/80 bg-white overflow-x-auto print:rounded-none print:border-zinc-400">
        <table className="w-full border-collapse text-[13px] print:text-[11px]">
          <thead className="border-b border-emerald-200 bg-gradient-to-r from-emerald-50 via-teal-50/60 to-sky-50 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
            <tr>
              <th className="w-10 border-r border-zinc-200 px-2 py-2 text-center">STT</th>
              <th className="min-w-[110px] border-r border-zinc-200 px-2.5 py-2 text-left">Bộ phận</th>
              <th className="min-w-[170px] border-r border-zinc-200 px-2.5 py-2 text-left">
                Tên bộ phận
              </th>
              <th className="w-24 border-r border-zinc-200 px-2 py-2 text-center">Chỉ tiêu</th>
              {days.map((d) => (
                <th
                  key={d.date}
                  className="min-w-[68px] border-r border-zinc-200 px-2 py-1.5 text-center"
                >
                  <div>{d.dayLabel}</div>
                  <div className="font-normal text-zinc-500 tabular-nums">{d.shortDate}</div>
                </th>
              ))}
              <th className="w-20 px-2 py-2 text-center">Tổng tuần</th>
            </tr>
          </thead>

          <tbody>
            {deptRows.map(({ dept, totals }, idx) => {
              const rows: Array<{
                key: string;
                label: string;
                values: number[];
                weekTotal: number;
                rowCls: string;
              }> = [];

              if (showWork) {
                rows.push({
                  key: 'work',
                  label: 'Đi làm',
                  values: totals.work,
                  weekTotal: totals.weekWorkTotal,
                  rowCls: 'bg-white text-zinc-900',
                });
              }
              if (showMeals) {
                rows.push({
                  key: 'lunch',
                  label: 'Bữa trưa',
                  values: totals.lunch,
                  weekTotal: totals.weekLunchTotal,
                  rowCls: 'bg-emerald-50/45 text-emerald-900',
                });
                rows.push({
                  key: 'dinner',
                  label: 'Bữa tối',
                  values: totals.dinner,
                  weekTotal: totals.weekDinnerTotal,
                  rowCls: 'bg-blue-50/45 text-blue-900',
                });
              }

              return rows.map((r, rIdx) => (
                <tr
                  key={`${dept.id}-${r.key}`}
                  className={cn(
                    'border-b border-zinc-200',
                    rIdx === rows.length - 1 && 'border-b-zinc-300',
                    r.rowCls
                  )}
                >
                  {rIdx === 0 && (
                    <>
                      <td
                        rowSpan={metricsPerDept}
                        className="border-r border-zinc-200 bg-white px-2 py-2 text-center text-xs text-zinc-500 tabular-nums align-middle"
                      >
                        {idx + 1}
                      </td>
                      <td
                        rowSpan={metricsPerDept}
                        className="border-r border-zinc-200 bg-white px-2.5 py-2 font-mono text-xs font-semibold text-zinc-950 align-middle"
                      >
                        {dept.code}
                      </td>
                      <td
                        rowSpan={metricsPerDept}
                        className="border-r border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-700 align-middle"
                      >
                        <div className="font-medium text-zinc-900">{dept.name}</div>
                        <div className="text-[11px] text-zinc-500 tabular-nums">
                          {dept.employees.length} nhân sự
                          {dept.extraDinnerPerDay > 0 ? ` · +${dept.extraDinnerPerDay} tối/ngày` : ''}
                        </div>
                      </td>
                    </>
                  )}
                  <td className="border-r border-zinc-200 px-2 py-1.5 text-center text-xs font-medium">
                    {r.label}
                  </td>
                  {r.values.map((val, dIdx) => (
                    <td
                      key={dIdx}
                      className="border-r border-zinc-200 px-2 py-1.5 text-center text-xs font-medium tabular-nums"
                    >
                      {val}
                    </td>
                  ))}
                  <td className="px-2 py-1.5 text-center text-xs font-semibold tabular-nums">
                    {r.weekTotal}
                  </td>
                </tr>
              ));
            })}
          </tbody>

          {deptRows.length > 1 && (
            <tfoot className="border-t-2 border-zinc-300 font-semibold">
              {showWork && (
                <tr className="border-b border-zinc-200 bg-zinc-100 text-zinc-950">
                  <td colSpan={4} className="border-r border-zinc-200 px-3 py-2 text-xs uppercase">
                    TỔNG ĐI LÀM TOÀN CÔNG TY
                  </td>
                  {companyTotals.work.map((v, i) => (
                    <td key={i} className="border-r border-zinc-200 px-2 py-2 text-center text-xs tabular-nums">
                      {v}
                    </td>
                  ))}
                  <td className="px-2 py-2 text-center text-xs tabular-nums">
                    {companyTotals.weekWorkTotal}
                  </td>
                </tr>
              )}
              {showMeals && (
                <>
                  <tr className="border-b border-zinc-200 bg-emerald-50 text-emerald-950">
                    <td colSpan={4} className="border-r border-zinc-200 px-3 py-2 text-xs uppercase">
                      TỔNG SUẤT BỮA TRƯA TOÀN CÔNG TY
                    </td>
                    {companyTotals.lunch.map((v, i) => (
                      <td key={i} className="border-r border-zinc-200 px-2 py-2 text-center text-xs tabular-nums">
                        {v}
                      </td>
                    ))}
                    <td className="px-2 py-2 text-center text-xs tabular-nums">
                      {companyTotals.weekLunchTotal}
                    </td>
                  </tr>
                  <tr className="bg-blue-50 text-blue-950">
                    <td colSpan={4} className="border-r border-zinc-200 px-3 py-2 text-xs uppercase">
                      TỔNG SUẤT BỮA TỐI TOÀN CÔNG TY
                    </td>
                    {companyTotals.dinner.map((v, i) => (
                      <td key={i} className="border-r border-zinc-200 px-2 py-2 text-center text-xs tabular-nums">
                        {v}
                      </td>
                    ))}
                    <td className="px-2 py-2 text-center text-xs tabular-nums">
                      {companyTotals.weekDinnerTotal}
                    </td>
                  </tr>
                </>
              )}
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
