import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/db';
import { chunkArray } from '../../utils/batch.util';
import {
  formatDMY,
  formatYMD,
  getWeekByNumber,
  parseYMD,
} from '../../utils/week2027.util';
import {
  evaluateShift,
  mapLegacyOffCode,
  normalizeShiftCode,
  ShiftRuleInput,
  STANDARD_OFF_CODES,
} from '../../utils/shiftFormula.util';
import { Errors } from '../../utils/errors';
import { shouldShowInWeeklySchedule } from '../../utils/caddieFilter.util';
import { sortEmployeesByPosition } from '../../utils/employeeSort.util';
import { getScheduleExcelCellStyle } from '../../utils/excelColors.util';

const DAY_COLS = ['D', 'E', 'F', 'G', 'H', 'I', 'J'];

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD4D4D8' } },
  left: { style: 'thin', color: { argb: 'FFD4D4D8' } },
  bottom: { style: 'thin', color: { argb: 'FFD4D4D8' } },
  right: { style: 'thin', color: { argb: 'FFD4D4D8' } },
};

function buildCountIfsFormula(
  colLetter: string,
  startRow: number,
  endRow: number,
  codes: string[],
  extraConstant = 0
): string {
  const uniqueCodes = Array.from(new Set(codes.filter(Boolean)));
  if (uniqueCodes.length === 0) {
    return String(extraConstant);
  }
  const parts = uniqueCodes.map(
    (code) => `COUNTIFS(${colLetter}${startRow}:${colLetter}${endRow},"${code.replace(/"/g, '""')}")`
  );
  let formula = parts.join('+');
  if (extraConstant > 0) {
    formula += `+${extraConstant}`;
  } else if (extraConstant < 0) {
    formula += `${extraConstant}`;
  }
  return formula;
}

function buildOffCountIfFormula(rowIdx: number, includeHalfOff: boolean): string {
  const range = `D${rowIdx}:J${rowIdx}`;
  const parts = STANDARD_OFF_CODES.map((code) => `COUNTIF(${range},"${code}")`);
  if (includeHalfOff) {
    parts.push(`0.5*COUNTIF(${range},"1/2P")`, `0.5*COUNTIF(${range},"HC 1/2P")`);
  }
  return parts.join('+');
}

function buildWorkUnitsFormula(
  rowIdx: number,
  fullCodes: string[],
  halfCodes: string[]
): string {
  const range = `D${rowIdx}:J${rowIdx}`;
  const parts: string[] = [];
  for (const code of Array.from(new Set(fullCodes.filter(Boolean)))) {
    parts.push(`COUNTIF(${range},"${code.replace(/"/g, '""')}")`);
  }
  for (const code of Array.from(new Set(halfCodes.filter(Boolean)))) {
    parts.push(`0.5*COUNTIF(${range},"${code.replace(/"/g, '""')}")`);
  }
  return parts.length > 0 ? parts.join('+') : '0';
}

const STANDARD_OFF_ORDER = new Map<string, number>(
  STANDARD_OFF_CODES.map((c, idx) => [c, idx])
);

function computeOffSummaryForRow(
  entries: Array<{ shiftCode: string; isWorking: boolean } | undefined>
): { totalOffDays: number; summaryText: string } {
  const counts = new Map<string, number>();
  let totalOffDays = 0;

  for (const entry of entries) {
    if (!entry || !entry.shiftCode) continue;
    const normalized = normalizeShiftCode(entry.shiftCode);
    const upper = normalized.toUpperCase();
    if (!entry.isWorking) {
      if (upper === '1/2P') {
        totalOffDays += 0.5;
        counts.set('NP', (counts.get('NP') ?? 0) + 0.5);
      } else {
        const displayCode = mapLegacyOffCode(normalized) || normalized;
        totalOffDays += 1;
        counts.set(displayCode, (counts.get(displayCode) ?? 0) + 1);
      }
    } else if (upper.includes('1/2P')) {
      totalOffDays += 0.5;
      counts.set('NP', (counts.get('NP') ?? 0) + 0.5);
    }
  }

  const summaryText = Array.from(counts.entries())
    .sort((a, b) => {
      const oa = STANDARD_OFF_ORDER.get(a[0].toUpperCase()) ?? 999;
      const ob = STANDARD_OFF_ORDER.get(b[0].toUpperCase()) ?? 999;
      return oa !== ob ? oa - ob : a[0].localeCompare(b[0]);
    })
    .map(([code, cnt]) => `${Number.isInteger(cnt) ? cnt : cnt.toFixed(1)} ${code}`)
    .join(', ');

  return { totalOffDays, summaryText };
}

export async function generateWeeklyExcelBuffer(params: {
  year: number;
  weekNumber: number;
  departmentId?: string;
}): Promise<{ buffer: Buffer; filename: string }> {
  const week = getWeekByNumber(params.weekNumber, params.year);
  if (!week) throw Errors.validation('Tuần không hợp lệ.');

  const rawDepartments = await prisma.department.findMany({
    where: {
      isActive: true,
      ...(params.departmentId ? { id: params.departmentId } : {}),
    },
    include: {
      shiftRules: true,
      employees: {
        where: { status: 'ACTIVE' },
        include: {
          schedules: {
            where: {
              workDate: {
                gte: parseYMD(week.startDate),
                lte: parseYMD(week.endDate),
              },
            },
          },
          weeklyMetas: {
            where: { year: params.year, weekNumber: params.weekNumber },
            take: 1,
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { employeeCode: 'asc' }],
      },
    },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });

  const departments = rawDepartments.map((dept) => ({
    ...dept,
    employees: sortEmployeesByPosition(
      dept.employees.filter((emp) => shouldShowInWeeklySchedule(dept.code, emp)),
      dept.code
    ),
  }));

  const wb = new ExcelJS.Workbook();
  wb.creator = 'HRM System - Dam Vac Golf & Resort';
  wb.created = new Date();

  const sheetName = `Tuần ${String(week.weekNumber).padStart(2, '0')}.${week.year}`;
  const ws = wb.addWorksheet(sheetName, {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 9 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  // Column widths matching company template + Công / Ngày nghỉ / Chi tiết nghỉ
  ws.columns = [
    { key: 'fullName', width: 25 },
    { key: 'department', width: 15 },
    { key: 'position', width: 28 },
    { key: 'd1', width: 12 },
    { key: 'd2', width: 12 },
    { key: 'd3', width: 12 },
    { key: 'd4', width: 12 },
    { key: 'd5', width: 12 },
    { key: 'd6', width: 12 },
    { key: 'd7', width: 12 },
    { key: 'workTotal', width: 9 },
    { key: 'offTotal', width: 10 },
    { key: 'offDetail', width: 16 },
    { key: 'nb', width: 11 },
    { key: 'np', width: 11 },
    { key: 'note', width: 18 },
    { key: 'spacer', width: 3 },
    { key: 'leg1', width: 22 },
    { key: 'leg2', width: 8 },
    { key: 'leg3', width: 18 },
    { key: 'leg4', width: 8 },
    { key: 'leg5', width: 18 },
    { key: 'leg6', width: 8 },
  ];

  // Title Block
  ws.mergeCells('D1:P1');
  ws.getCell('D1').value = 'Công ty cổ phần khu nghỉ dưỡng và sân golf Đầm Vạc';
  ws.getCell('D1').font = { name: 'Arial', size: 11, bold: true };
  ws.getCell('D1').alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('D3:P5');
  ws.getCell('D3').value = `LỊCH CHIA CA TỔNG\nTUẦN ${String(week.weekNumber).padStart(2, '0')}. Từ ngày ${formatDMY(week.startDate)} - ${formatDMY(week.endDate)}`;
  ws.getCell('D3').font = { name: 'Arial', size: 13, bold: true };
  ws.getCell('D3').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  // Table Headers (Rows 7-9)
  ws.mergeCells('A7:A9');
  ws.getCell('A7').value = 'HỌ VÀ TÊN';
  ws.mergeCells('B7:B9');
  ws.getCell('B7').value = 'BỘ PHẬN';
  ws.mergeCells('C7:C9');
  ws.getCell('C7').value = 'CHỨC VỤ';
  ws.mergeCells('D7:J7');
  ws.getCell('D7').value = 'LỊCH LÀM VIỆC';
  ws.mergeCells('K7:K9');
  ws.getCell('K7').value = 'Công';
  ws.mergeCells('L7:L9');
  ws.getCell('L7').value = 'Ngày nghỉ';
  ws.mergeCells('M7:M9');
  ws.getCell('M7').value = 'Chi tiết nghỉ';
  ws.mergeCells('N7:N9');
  ws.getCell('N7').value = 'Tổng ngày/h NB';
  ws.mergeCells('O7:O9');
  ws.getCell('O7').value = 'Tổng ngày NP';
  ws.mergeCells('P7:P9');
  ws.getCell('P7').value = 'GHI CHÚ';

  week.days.forEach((d, idx) => {
    const col = DAY_COLS[idx];
    ws.getCell(`${col}8`).value = d.dayLabel;
    const [y, m, day] = d.date.split('-').map(Number);
    const dateCell = ws.getCell(`${col}9`);
    if (idx === 0) {
      dateCell.value = { formula: `DATE(${y},${m},${day})`, result: new Date(Date.UTC(y, m - 1, day)) };
    } else {
      dateCell.value = { formula: `${DAY_COLS[idx - 1]}9+1`, result: new Date(Date.UTC(y, m - 1, day)) };
    }
    dateCell.numFmt = 'dd/mm/yyyy';
  });

  for (let r = 7; r <= 9; r++) {
    for (let c = 1; c <= 16; c++) {
      const cell = ws.getRow(r).getCell(c);
      cell.font = { name: 'Arial', size: 10, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F4F5' } };
      cell.border = THIN_BORDER;
    }
  }

  // Legend block in R9..W15 (đủ ca đêm C tô vàng + 11 mã nghỉ chuẩn)
  ws.getCell('R9').value = 'KÝ HIỆU:';
  ws.getCell('R9').font = { name: 'Arial', size: 10, bold: true };
  const legendRows = [
    ['Hành chính', 'HC', 'Nghỉ tuần', 'NT', 'Nghỉ ốm', 'NỐ'],
    ['Ca sáng', 'A', 'Nghỉ bù tuần', 'NBT', 'Nghỉ con ốm', 'NCỐ'],
    ['Ca chiều', 'B', 'Nghỉ bù giờ', 'NBG', 'Nghỉ không lương', 'NKL'],
    ['Ca đêm (màu vàng)', 'C', 'Nghỉ phép', 'NP', 'Nghỉ bảo hiểm', 'NBH'],
    ['Ca từ 5h - Hết khách', 'AB', 'Nghỉ lễ', 'NL', 'Nghỉ thai sản', 'NTS'],
    ['Ca gãy', 'G', 'Nghỉ bù lễ', 'NBL', 'Công tác', 'CT'],
  ];
  legendRows.forEach((lr, idx) => {
    const row = ws.getRow(10 + idx);
    lr.forEach((txt, cIdx) => {
      const cell = row.getCell(18 + cIdx);
      cell.value = txt;
      const isNightCode = cIdx % 2 === 1 && txt === 'C';
      cell.font = isNightCode
        ? { name: 'Arial', size: 9, bold: true, color: { argb: 'FF713F12' } }
        : { name: 'Arial', size: 9, bold: cIdx % 2 === 1 };
      if (isNightCode) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF08A' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else if (cIdx % 2 === 1) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      }
      cell.border = THIN_BORDER;
    });
  });

  let currentRow = 10;
  const deptSummaryRows: Array<{
    code: string;
    name: string;
    empCount: number;
    workRow: number;
    lunchRow: number;
    dinnerRow: number;
  }> = [];
  const companyTotals = {
    work: Array(7).fill(0),
    lunch: Array(7).fill(0),
    dinner: Array(7).fill(0),
    weekWorkUnits: 0,
    weekOffDays: 0,
  };

  for (const dept of departments) {
    if (dept.employees.length === 0) continue;

    const workRowIdx = currentRow;
    const lunchRowIdx = currentRow + 1;
    const dinnerRowIdx = currentRow + 2;
    const empStartRow = currentRow + 3;
    const empEndRow = empStartRow + dept.employees.length - 1;

    deptSummaryRows.push({
      code: dept.code,
      name: dept.name,
      empCount: dept.employees.length,
      workRow: workRowIdx,
      lunchRow: lunchRowIdx,
      dinnerRow: dinnerRowIdx,
    });

    const deptRules: ShiftRuleInput[] = dept.shiftRules.map((r) => ({
      shiftCode: r.shiftCode,
      category: r.category,
      countsAsWork: r.countsAsWork,
      workDaysWeight: Number(r.workDaysWeight),
      countsAsLunch: r.countsAsLunch,
      countsAsDinner: r.countsAsDinner,
      description: r.description,
    }));

    // Collect codes actually counting as work / lunch / dinner in this dept
    const workCodes = new Set<string>(
      dept.shiftRules.filter((r) => r.countsAsWork).map((r) => r.shiftCode)
    );
    const fullWorkCodes = new Set<string>(
      dept.shiftRules
        .filter((r) => r.countsAsWork && Number(r.workDaysWeight) >= 1)
        .map((r) => r.shiftCode)
    );
    const halfWorkCodes = new Set<string>(
      dept.shiftRules
        .filter((r) => r.countsAsWork && Number(r.workDaysWeight) > 0 && Number(r.workDaysWeight) < 1)
        .map((r) => r.shiftCode)
    );
    let deptHasHalfOff = false;
    for (const emp of dept.employees) {
      for (const s of emp.schedules) {
        if (s.isWorking) {
          workCodes.add(s.shiftCode);
          if (Number(s.workUnits) > 0 && Number(s.workUnits) < 1) {
            halfWorkCodes.add(s.shiftCode);
            fullWorkCodes.delete(s.shiftCode);
          } else {
            fullWorkCodes.add(s.shiftCode);
          }
        }
        if (s.shiftCode.toUpperCase().includes('1/2P')) {
          deptHasHalfOff = true;
        }
      }
    }

    const lunchCodes = new Set<string>(
      dept.shiftRules.filter((r) => r.countsAsLunch).map((r) => r.shiftCode)
    );
    const dinnerCodes = new Set<string>(
      dept.shiftRules.filter((r) => r.countsAsDinner).map((r) => r.shiftCode)
    );

    const deptDailyTotals = {
      work: Array(7).fill(0),
      lunch: Array(7).fill(dept.extraLunchPerDay),
      dinner: Array(7).fill(dept.extraDinnerPerDay),
      weekWorkUnits: 0,
      weekOffDays: 0,
    };
    const manualLunchDelta = Array(7).fill(0);
    const manualDinnerDelta = Array(7).fill(0);
    const lunchOverrideNotes: string[][] = Array.from({ length: 7 }, () => []);
    const dinnerOverrideNotes: string[][] = Array.from({ length: 7 }, () => []);

    const firstExcludedLunch = dept.employees.length > 1 && !dept.employees[0].includeInLunch;
    const lunchStartRow = firstExcludedLunch ? empStartRow + 1 : empStartRow;

    // Write employee rows first so we know all codes used and manual overrides
    dept.employees.forEach((emp, eIdx) => {
      const rIdx = empStartRow + eIdx;
      const row = ws.getRow(rIdx);
      row.height = 20;

      row.getCell(1).value = emp.fullName;
      row.getCell(2).value = dept.code;
      row.getCell(3).value = emp.position;

      const byDate = new Map(emp.schedules.map((s) => [formatYMD(s.workDate), s]));
      let empWorkUnits = 0;
      const empDayEntries: Array<{ shiftCode: string; isWorking: boolean } | undefined> = [];

      week.days.forEach((d, dIdx) => {
        const entry = byDate.get(d.date);
        const cell = row.getCell(4 + dIdx);
        if (entry && d.inTargetYear) {
          cell.value = entry.shiftCode;
          empWorkUnits += Number(entry.workUnits);
          empDayEntries.push({ shiftCode: entry.shiftCode, isWorking: entry.isWorking });

          const ruleEval = evaluateShift({
            departmentCode: dept.code,
            rawShiftCode: entry.shiftCode,
            departmentRules: deptRules,
            includeInLunch: firstExcludedLunch && eIdx === 0 ? false : true,
            includeInDinner: true,
          });

          if (entry.isWorking) {
            deptDailyTotals.work[dIdx] += 1;
            workCodes.add(entry.shiftCode);
          }
          if (entry.hasLunch) {
            deptDailyTotals.lunch[dIdx] += 1;
            if (!entry.isManualMealOverride && !(firstExcludedLunch && eIdx === 0)) {
              lunchCodes.add(entry.shiftCode);
            }
          }
          if (entry.hasDinner) {
            deptDailyTotals.dinner[dIdx] += 1;
            if (!entry.isManualMealOverride) {
              dinnerCodes.add(entry.shiftCode);
            }
          }

          // Đối chiếu chênh lệch giữa công thức COUNTIFS mã ca và thực tế đã ghi đè thủ công / cờ NV
          const expectedByCountIfsLunch =
            !(firstExcludedLunch && eIdx === 0) && lunchCodes.has(entry.shiftCode)
              ? true
              : ruleEval.hasLunch;
          const expectedByCountIfsDinner = dinnerCodes.has(entry.shiftCode)
            ? true
            : ruleEval.hasDinner;

          if (entry.hasLunch !== expectedByCountIfsLunch) {
            const diff = entry.hasLunch ? 1 : -1;
            manualLunchDelta[dIdx] += diff;
            lunchOverrideNotes[dIdx].push(`${emp.fullName} (${diff > 0 ? '+1' : '-1'})`);
          }
          if (entry.hasDinner !== expectedByCountIfsDinner) {
            const diff = entry.hasDinner ? 1 : -1;
            manualDinnerDelta[dIdx] += diff;
            dinnerOverrideNotes[dIdx].push(`${emp.fullName} (${diff > 0 ? '+1' : '-1'})`);
          }

          if (entry.isManualMealOverride) {
            cell.note = `Chỉnh tay suất ăn: Trưa (${entry.hasLunch ? 'Có' : 'Không'}), Tối (${entry.hasDinner ? 'Có' : 'Không'})`;
          }
        } else {
          cell.value = '';
          empDayEntries.push(undefined);
        }
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      const empOffSummary = computeOffSummaryForRow(empDayEntries);
      deptDailyTotals.weekWorkUnits += empWorkUnits;
      deptDailyTotals.weekOffDays += empOffSummary.totalOffDays;

      row.getCell(11).value = {
        formula: buildWorkUnitsFormula(
          rIdx,
          Array.from(fullWorkCodes),
          Array.from(halfWorkCodes)
        ),
        result: empWorkUnits,
      };
      row.getCell(11).numFmt = '0.0';

      row.getCell(12).value = {
        formula: buildOffCountIfFormula(rIdx, deptHasHalfOff),
        result: empOffSummary.totalOffDays,
      };
      row.getCell(13).value = empOffSummary.summaryText;

      const meta = emp.weeklyMetas[0];
      row.getCell(14).value = meta?.compOffText || '';
      row.getCell(15).value = meta?.annualLeaveText || '';
      row.getCell(16).value = meta?.note || '';

      for (let c = 1; c <= 16; c++) {
        const cell = row.getCell(c);
        cell.font = { name: 'Arial', size: 10, bold: c === 11 || c === 12 };
        cell.border = THIN_BORDER;
        if (c >= 4 && c <= 15) {
          cell.alignment = {
            horizontal: c === 13 ? 'left' : 'center',
            vertical: 'middle',
          };
        }
      }

      // Tô màu từng ô ngày đồng bộ 100% với bảng trên web (đi làm trắng, NT/NP xanh lá đậm, v.v.)
      week.days.forEach((d, dIdx) => {
        const entry = byDate.get(d.date);
        const dayCell = row.getCell(4 + dIdx);
        const code = entry && d.inTargetYear ? entry.shiftCode : '';
        const style = getScheduleExcelCellStyle(code, { isSunday: d.dayOfWeek === 7 });
        dayCell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: style.fillArgb },
        };
        dayCell.font = {
          name: 'Arial',
          size: 10,
          bold: style.bold,
          color: { argb: style.fontArgb },
        };
      });
    });

    // Style & fill 3 department summary rows
    const summaryConfigs = [
      {
        rowIdx: workRowIdx,
        label: `ĐI LÀM (${dept.code})`,
        fill: 'FFF4F4F5',
        codes: Array.from(workCodes),
        startR: empStartRow,
        extras: Array(7).fill(0),
        totals: deptDailyTotals.work,
        notes: Array(7).fill([] as string[]),
      },
      {
        rowIdx: lunchRowIdx,
        label: `BỮA TRƯA (${dept.code})`,
        fill: 'FFF0FDF4',
        codes: Array.from(lunchCodes),
        startR: lunchStartRow,
        extras: manualLunchDelta.map((delta) => dept.extraLunchPerDay + delta),
        totals: deptDailyTotals.lunch,
        notes: lunchOverrideNotes,
      },
      {
        rowIdx: dinnerRowIdx,
        label: `BỮA TỐI (${dept.code})`,
        fill: 'FFEFF6FF',
        codes: Array.from(dinnerCodes),
        startR: empStartRow,
        extras: manualDinnerDelta.map((delta) => dept.extraDinnerPerDay + delta),
        totals: deptDailyTotals.dinner,
        notes: dinnerOverrideNotes,
      },
    ];

    for (const cfg of summaryConfigs) {
      ws.mergeCells(`A${cfg.rowIdx}:C${cfg.rowIdx}`);
      const row = ws.getRow(cfg.rowIdx);
      row.height = 19;
      row.getCell(1).value = cfg.label;
      row.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };

      DAY_COLS.forEach((col, dIdx) => {
        const formula = buildCountIfsFormula(col, cfg.startR, empEndRow, cfg.codes, cfg.extras[dIdx]);
        const cell = row.getCell(4 + dIdx);
        cell.value = { formula, result: cfg.totals[dIdx] };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        if (cfg.notes[dIdx]?.length > 0) {
          cell.note = `Điều chỉnh ngoại lệ: ${cfg.notes[dIdx].join(', ')}`;
        }
      });

      if (cfg.rowIdx === workRowIdx) {
        row.getCell(11).value = {
          formula: `SUM(K${empStartRow}:K${empEndRow})`,
          result: deptDailyTotals.weekWorkUnits,
        };
        row.getCell(11).numFmt = '0.0';
        row.getCell(11).alignment = { horizontal: 'center', vertical: 'middle' };

        row.getCell(12).value = {
          formula: `SUM(L${empStartRow}:L${empEndRow})`,
          result: deptDailyTotals.weekOffDays,
        };
        row.getCell(12).alignment = { horizontal: 'center', vertical: 'middle' };
      }

      for (let c = 1; c <= 16; c++) {
        const cell = row.getCell(c);
        cell.font = { name: 'Arial', size: 10, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cfg.fill } };
        cell.border = THIN_BORDER;
      }
    }

    for (let dIdx = 0; dIdx < 7; dIdx++) {
      companyTotals.work[dIdx] += deptDailyTotals.work[dIdx];
      companyTotals.lunch[dIdx] += deptDailyTotals.lunch[dIdx];
      companyTotals.dinner[dIdx] += deptDailyTotals.dinner[dIdx];
    }
    companyTotals.weekWorkUnits += deptDailyTotals.weekWorkUnits;
    companyTotals.weekOffDays += deptDailyTotals.weekOffDays;

    currentRow = empEndRow + 1;
  }

  // Grand total 3 rows when exporting multiple departments (Admin full export)
  if (deptSummaryRows.length > 1) {
    const grandConfigs = [
      {
        rowIdx: currentRow,
        label: 'TỔNG ĐI LÀM TOÀN CÔNG TY',
        rows: deptSummaryRows.map((x) => x.workRow),
        totals: companyTotals.work,
        fill: 'FFE4E4E7',
        isWorkRow: true,
      },
      {
        rowIdx: currentRow + 1,
        label: 'TỔNG BỮA TRƯA TOÀN CÔNG TY',
        rows: deptSummaryRows.map((x) => x.lunchRow),
        totals: companyTotals.lunch,
        fill: 'FFDCFCE7',
        isWorkRow: false,
      },
      {
        rowIdx: currentRow + 2,
        label: 'TỔNG BỮA TỐI TOÀN CÔNG TY',
        rows: deptSummaryRows.map((x) => x.dinnerRow),
        totals: companyTotals.dinner,
        fill: 'FFDBEAFE',
        isWorkRow: false,
      },
    ];

    for (const g of grandConfigs) {
      ws.mergeCells(`A${g.rowIdx}:C${g.rowIdx}`);
      const row = ws.getRow(g.rowIdx);
      row.height = 22;
      row.getCell(1).value = g.label;
      DAY_COLS.forEach((col, dIdx) => {
        const formula = g.rows.map((r) => `${col}${r}`).join('+');
        const cell = row.getCell(4 + dIdx);
        cell.value = { formula, result: g.totals[dIdx] };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });
      if (g.isWorkRow) {
        row.getCell(11).value = {
          formula: g.rows.map((r) => `K${r}`).join('+'),
          result: companyTotals.weekWorkUnits,
        };
        row.getCell(11).numFmt = '0.0';
        row.getCell(11).alignment = { horizontal: 'center', vertical: 'middle' };

        row.getCell(12).value = {
          formula: g.rows.map((r) => `L${r}`).join('+'),
          result: companyTotals.weekOffDays,
        };
        row.getCell(12).alignment = { horizontal: 'center', vertical: 'middle' };
      }
      for (let c = 1; c <= 16; c++) {
        const cell = row.getCell(c);
        cell.font = { name: 'Arial', size: 10, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: g.fill } };
        cell.border = THIN_BORDER;
      }
    }
  }

  // Sheet 2: Báo bếp & Quân số gọn (tham chiếu công thức sống từ Sheet 1)
  if (deptSummaryRows.length > 0) {
    const ks = wb.addWorksheet('Báo bếp & Quân số', {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1 },
    });
    ks.columns = [
      { key: 'stt', width: 6 },
      { key: 'dept', width: 16 },
      { key: 'name', width: 28 },
      { key: 'metric', width: 14 },
      { key: 'd1', width: 11 },
      { key: 'd2', width: 11 },
      { key: 'd3', width: 11 },
      { key: 'd4', width: 11 },
      { key: 'd5', width: 11 },
      { key: 'd6', width: 11 },
      { key: 'd7', width: 11 },
      { key: 'total', width: 12 },
    ];

    ks.mergeCells('A1:L1');
    ks.getCell('A1').value = `BÁO BẾP & QUÂN SỐ ĐI LÀM — TUẦN ${String(week.weekNumber).padStart(2, '0')} (${formatDMY(week.startDate)} - ${formatDMY(week.endDate)})`;
    ks.getCell('A1').font = { name: 'Arial', size: 12, bold: true };
    ks.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    ks.getRow(1).height = 24;

    const headerLabels = [
      'STT',
      'BỘ PHẬN',
      'TÊN BỘ PHẬN',
      'CHỈ TIÊU',
      ...week.days.map((d) => `${d.dayLabel}\n${d.shortDate}`),
      'TỔNG TUẦN',
    ];
    const hRow = ks.getRow(3);
    hRow.height = 28;
    headerLabels.forEach((lbl, idx) => {
      const c = hRow.getCell(idx + 1);
      c.value = lbl;
      c.font = { name: 'Arial', size: 10, bold: true };
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F4F5' } };
      c.border = THIN_BORDER;
    });

    const quotedSheet = `'${sheetName.replace(/'/g, "''")}'`;
    let rCursor = 4;
    const workSummaryRefs: number[] = [];
    const lunchSummaryRefs: number[] = [];
    const dinnerSummaryRefs: number[] = [];

    deptSummaryRows.forEach((ds, idx) => {
      const startR = rCursor;
      const metricDefs = [
        { label: 'Đi làm', sourceRow: ds.workRow, fill: 'FFFFFFFF', refs: workSummaryRefs },
        { label: 'Bữa trưa', sourceRow: ds.lunchRow, fill: 'FFF0FDF4', refs: lunchSummaryRefs },
        { label: 'Bữa tối', sourceRow: ds.dinnerRow, fill: 'FFEFF6FF', refs: dinnerSummaryRefs },
      ];

      metricDefs.forEach((m) => {
        const row = ks.getRow(rCursor);
        row.height = 19;
        row.getCell(1).value = idx + 1;
        row.getCell(2).value = ds.code;
        row.getCell(3).value = `${ds.name} (${ds.empCount} NV)`;
        row.getCell(4).value = m.label;

        DAY_COLS.forEach((col, dIdx) => {
          const c = row.getCell(5 + dIdx);
          c.value = { formula: `${quotedSheet}!${col}${m.sourceRow}` };
          c.alignment = { horizontal: 'center', vertical: 'middle' };
        });

        const totalCell = row.getCell(12);
        totalCell.value = { formula: `SUM(E${rCursor}:K${rCursor})` };
        totalCell.alignment = { horizontal: 'center', vertical: 'middle' };

        for (let colNum = 1; colNum <= 12; colNum++) {
          const cell = row.getCell(colNum);
          cell.font = { name: 'Arial', size: 10, bold: colNum === 12 };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: m.fill } };
          cell.border = THIN_BORDER;
          if (colNum === 1) cell.alignment = { horizontal: 'center', vertical: 'middle' };
        }

        m.refs.push(rCursor);
        rCursor++;
      });

      ks.mergeCells(`A${startR}:A${startR + 2}`);
      ks.mergeCells(`B${startR}:B${startR + 2}`);
      ks.mergeCells(`C${startR}:C${startR + 2}`);
      ks.getCell(`A${startR}`).alignment = { horizontal: 'center', vertical: 'middle' };
      ks.getCell(`B${startR}`).alignment = { horizontal: 'left', vertical: 'middle' };
      ks.getCell(`C${startR}`).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    });

    if (deptSummaryRows.length > 1) {
      const grandDefs = [
        { label: 'TỔNG ĐI LÀM TOÀN CÔNG TY', refs: workSummaryRefs, fill: 'FFE4E4E7', totals: companyTotals.work },
        { label: 'TỔNG BỮA TRƯA TOÀN CÔNG TY', refs: lunchSummaryRefs, fill: 'FFDCFCE7', totals: companyTotals.lunch },
        { label: 'TỔNG BỮA TỐI TOÀN CÔNG TY', refs: dinnerSummaryRefs, fill: 'FFDBEAFE', totals: companyTotals.dinner },
      ];
      grandDefs.forEach((g) => {
        ks.mergeCells(`A${rCursor}:D${rCursor}`);
        const row = ks.getRow(rCursor);
        row.height = 21;
        row.getCell(1).value = g.label;
        const summaryCols = ['E', 'F', 'G', 'H', 'I', 'J', 'K'];
        summaryCols.forEach((col, dIdx) => {
          const cell = row.getCell(5 + dIdx);
          cell.value = {
            formula: g.refs.map((r) => `${col}${r}`).join('+'),
            result: g.totals[dIdx],
          };
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        });
        const totalCell = row.getCell(12);
        totalCell.value = {
          formula: `SUM(E${rCursor}:K${rCursor})`,
          result: g.totals.reduce((a, b) => a + b, 0),
        };
        totalCell.alignment = { horizontal: 'center', vertical: 'middle' };

        for (let colNum = 1; colNum <= 12; colNum++) {
          const cell = row.getCell(colNum);
          cell.font = { name: 'Arial', size: 10, bold: true };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: g.fill } };
          cell.border = THIN_BORDER;
        }
        rCursor++;
      });
    }
  }

  const rawBuffer = await wb.xlsx.writeBuffer();
  const buffer = Buffer.from(rawBuffer);
  const startDot = formatDMY(week.startDate).replace(/\//g, '.');
  const endDot = formatDMY(week.endDate).replace(/\//g, '.');
  const filename = `CA_TONG_TUAN_${String(week.weekNumber).padStart(2, '0')}_${startDot}-${endDot}.xlsx`;

  return { buffer, filename };
}

function readCellText(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number') return String(val);
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('').trim();
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
  }
  return String(val).trim();
}

export async function importWeeklyExcel(params: {
  buffer: Buffer;
  year: number;
  weekNumber: number;
  dryRun: boolean;
  userId: string;
}) {
  const week = getWeekByNumber(params.weekNumber, params.year);
  if (!week) throw Errors.validation('Tuần đích không hợp lệ.');

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(params.buffer as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) throw Errors.validation('File Excel không có sheet dữ liệu.');

  const departments = await prisma.department.findMany({
    include: { shiftRules: true, employees: true },
  });
  const deptByCode = new Map(departments.map((d) => [d.code, d]));

  const parsedRows: Array<{
    fullName: string;
    departmentCode: string;
    position: string;
    codes: string[];
    compOffText: string;
    annualLeaveText: string;
    note: string;
  }> = [];

  const hasSummaryCols = readCellText(ws.getRow(7).getCell(11)).toLowerCase() === 'công';
  const nbColIdx = hasSummaryCols ? 14 : 11;
  const npColIdx = hasSummaryCols ? 15 : 12;
  const noteColIdx = hasSummaryCols ? 16 : 13;

  for (let r = 10; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const fullName = readCellText(row.getCell(1));
    const bpCode = readCellText(row.getCell(2));
    const position = readCellText(row.getCell(3)) || 'Nhân viên';

    if (!fullName || !bpCode.startsWith('BP.')) continue;

    const codes: string[] = [];
    for (let c = 4; c <= 10; c++) {
      codes.push(mapLegacyOffCode(normalizeShiftCode(readCellText(row.getCell(c)))));
    }

    parsedRows.push({
      fullName,
      departmentCode: bpCode,
      position,
      codes,
      compOffText: readCellText(row.getCell(nbColIdx)),
      annualLeaveText: readCellText(row.getCell(npColIdx)),
      note: readCellText(row.getCell(noteColIdx)),
    });
  }

  const departmentSummary = new Map<string, { employeeCount: number; newDepartments: boolean }>();
  for (const pr of parsedRows) {
    const existing = departmentSummary.get(pr.departmentCode) ?? {
      employeeCount: 0,
      newDepartments: !deptByCode.has(pr.departmentCode),
    };
    existing.employeeCount++;
    departmentSummary.set(pr.departmentCode, existing);
  }

  if (params.dryRun) {
    return {
      dryRun: true,
      week: week.label,
      totalEmployeesParsed: parsedRows.length,
      departments: Array.from(departmentSummary.entries()).map(([code, info]) => ({
        code,
        ...info,
      })),
    };
  }

  // Commit transaction theo Batch để tránh vượt quá timeout 10s trên Vercel Free
  const missingDeptCodes = Array.from(
    new Set(parsedRows.map((r) => r.departmentCode).filter((code) => !deptByCode.has(code)))
  );

  if (missingDeptCodes.length > 0) {
    await prisma.department.createMany({
      data: missingDeptCodes.map((code, idx) => ({
        code,
        name: code,
        sortOrder: deptByCode.size + idx + 1,
      })),
      skipDuplicates: true,
    });
    const newlyCreatedDepts = await prisma.department.findMany({
      where: { code: { in: missingDeptCodes } },
      include: { shiftRules: true, employees: true },
    });
    for (const d of newlyCreatedDepts) {
      deptByCode.set(d.code, d);
    }
  }

  // Gom các nhân sự chưa tồn tại để batch create
  let nextEmpSeq = (await prisma.employee.count()) + 1;
  const newEmployeesData: Prisma.EmployeeCreateManyInput[] = [];
  const pendingEmpKeySet = new Set<string>();
  const deptEmpCounts = new Map<string, number>();

  for (const d of deptByCode.values()) {
    deptEmpCounts.set(d.id, d.employees.length);
  }

  for (const pr of parsedRows) {
    const dept = deptByCode.get(pr.departmentCode)!;
    const empNameKey = `${dept.id}::${pr.fullName.trim().toLowerCase()}`;
    const existsInDb = dept.employees.some(
      (e) => e.fullName.trim().toLowerCase() === pr.fullName.trim().toLowerCase()
    );
    if (!existsInDb && !pendingEmpKeySet.has(empNameKey)) {
      pendingEmpKeySet.add(empNameKey);
      const nextSort = (deptEmpCounts.get(dept.id) ?? 0) + 1;
      deptEmpCounts.set(dept.id, nextSort);
      newEmployeesData.push({
        employeeCode: `HRL${String(nextEmpSeq++).padStart(3, '0')}`,
        fullName: pr.fullName,
        departmentId: dept.id,
        position: pr.position,
        sortOrder: nextSort,
      });
    }
  }

  if (newEmployeesData.length > 0) {
    for (const chunk of chunkArray(newEmployeesData, 500)) {
      await prisma.employee.createMany({ data: chunk, skipDuplicates: true });
    }
    const insertedEmps = await prisma.employee.findMany({
      where: { employeeCode: { in: newEmployeesData.map((e) => e.employeeCode) } },
    });
    for (const emp of insertedEmps) {
      for (const d of deptByCode.values()) {
        if (d.id === emp.departmentId) {
          d.employees.push(emp);
          break;
        }
      }
    }
  }

  const scheduleRowsToInsert: Prisma.DailyScheduleCreateManyInput[] = [];
  const metaRowsToInsert: Prisma.WeeklyEmployeeMetaCreateManyInput[] = [];
  const importedScheduleEmpIds = new Set<string>();
  const importedMetaEmpIds = new Set<string>();
  const seenScheduleCellKeys = new Set<string>();
  const seenMetaEmpIds = new Set<string>();

  for (const pr of parsedRows) {
    const dept = deptByCode.get(pr.departmentCode)!;
    const emp = dept.employees.find(
      (e) => e.fullName.trim().toLowerCase() === pr.fullName.trim().toLowerCase()
    );
    if (!emp) continue;

    const rules: ShiftRuleInput[] = dept.shiftRules.map((r) => ({
      shiftCode: r.shiftCode,
      category: r.category,
      countsAsWork: r.countsAsWork,
      workDaysWeight: Number(r.workDaysWeight),
      countsAsLunch: r.countsAsLunch,
      countsAsDinner: r.countsAsDinner,
      description: r.description,
    }));

    for (let dIdx = 0; dIdx < 7; dIdx++) {
      const day = week.days[dIdx];
      const code = pr.codes[dIdx];
      if (!day.inTargetYear || !code) continue;

      const cellKey = `${emp.id}_${day.date}`;
      if (seenScheduleCellKeys.has(cellKey)) continue;
      seenScheduleCellKeys.add(cellKey);

      const ev = evaluateShift({
        departmentCode: dept.code,
        rawShiftCode: code,
        departmentRules: rules,
        includeInLunch: emp.includeInLunch,
        includeInDinner: emp.includeInDinner,
      });

      importedScheduleEmpIds.add(emp.id);
      scheduleRowsToInsert.push({
        employeeId: emp.id,
        workDate: parseYMD(day.date),
        shiftCode: ev.normalizedCode,
        isWorking: ev.isWorking,
        workUnits: ev.workUnits,
        hasLunch: ev.hasLunch,
        hasDinner: ev.hasDinner,
        isManualMealOverride: false,
        updatedById: params.userId,
      });
    }

    if ((pr.compOffText || pr.annualLeaveText || pr.note) && !seenMetaEmpIds.has(emp.id)) {
      seenMetaEmpIds.add(emp.id);
      importedMetaEmpIds.add(emp.id);
      metaRowsToInsert.push({
        employeeId: emp.id,
        year: params.year,
        weekNumber: params.weekNumber,
        compOffText: pr.compOffText || null,
        annualLeaveText: pr.annualLeaveText || null,
        note: pr.note || null,
      });
    }
  }

  const targetDates = week.days.filter((d) => d.inTargetYear).map((d) => parseYMD(d.date));

  await prisma.$transaction(async (tx) => {
    if (importedScheduleEmpIds.size > 0 && targetDates.length > 0) {
      await tx.dailySchedule.deleteMany({
        where: {
          employeeId: { in: Array.from(importedScheduleEmpIds) },
          workDate: { in: targetDates },
        },
      });
      for (const chunk of chunkArray(scheduleRowsToInsert, 500)) {
        await tx.dailySchedule.createMany({
          data: chunk,
          skipDuplicates: true,
        });
      }
    }

    if (importedMetaEmpIds.size > 0) {
      await tx.weeklyEmployeeMeta.deleteMany({
        where: {
          employeeId: { in: Array.from(importedMetaEmpIds) },
          year: params.year,
          weekNumber: params.weekNumber,
        },
      });
      for (const chunk of chunkArray(metaRowsToInsert, 500)) {
        await tx.weeklyEmployeeMeta.createMany({
          data: chunk,
          skipDuplicates: true,
        });
      }
    }

    if (importedScheduleEmpIds.size > 0) {
      const auditData = Array.from(importedScheduleEmpIds).map((empId) => ({
        employeeId: empId,
        year: params.year,
        weekNumber: params.weekNumber,
        action: 'EXCEL_IMPORT' as const,
        isPastWeekEdit: false,
        summary: `Import Excel Tuần ${params.weekNumber}/${params.year}`,
        changedById: params.userId,
      }));
      for (const chunk of chunkArray(auditData, 500)) {
        await tx.scheduleAuditLog.createMany({ data: chunk });
      }
    }
  });

  return {
    dryRun: false,
    week: week.label,
    totalEmployeesParsed: parsedRows.length,
    createdEmployees: newEmployeesData.length,
    updatedSchedules: scheduleRowsToInsert.length,
  };
}
