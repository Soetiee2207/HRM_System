import { Router } from 'express';
import ExcelJS from 'exceljs';
import { EmploymentType } from '@prisma/client';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { hasPermission, requireNonCaddie, requirePermission, resolveScopedDepartmentId } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { formatYMD, parseYMD } from '../../utils/week2027.util';
import { normalizeShiftCode } from '../../utils/shiftFormula.util';
import { createBackupSnapshot, serializeBackupPayload } from '../backup/backup.service';
import { sortEmployeesByPosition } from '../../utils/employeeSort.util';
import { EXCEL_COLOR_PALETTE } from '../../utils/excelColors.util';

const router = Router();
router.use(authenticate, requireNonCaddie, requirePermission('reports.view'));

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function classifyOffMetrics(rawCode: string) {
  const code = normalizeShiftCode(rawCode).toUpperCase();
  let annualLeave = 0;
  let compOff = 0;
  let unpaidLeave = 0;
  let sickLeave = 0;
  let weeklyOff = 0;
  let holiday = 0;

  if (code === 'NP' || code === 'P') annualLeave = 1;
  else if (code === '1/2P' || code.includes('1/2P') || code === '1/2 NP' || code === '1/2NP') {
    annualLeave = 0.5;
  } else if (code === '1/2 NBT' || code === '1/2NBT' || code === '1/2 NBL' || code === '1/2NBL') {
    compOff = 0.5;
  } else if (
    ['NBT', 'NBG', 'NBL', 'NB', 'BL'].includes(code) ||
    /^NB[-\s]?\d+(\.\d+)?$/i.test(code)
  ) {
    compOff = 1;
  } else if (code === 'NKL' || code === 'OL') unpaidLeave = 1;
  else if (code === '1/2 NKL' || code === '1/2NKL') unpaidLeave = 0.5;
  else if (['NỐ', 'NO', 'NCỐ', 'NCO', 'NBH', 'NTS', 'BH', 'TS', 'CĐ', 'CD'].includes(code)) {
    sickLeave = 1;
  } else if (code === 'NT') weeklyOff = 1;
  else if (code === '1/2 NT' || code === '1/2NT') weeklyOff = 0.5;
  else if (code === 'NL' || code === 'L') holiday = 1;
  else if (code === '1/2 NL' || code === '1/2NL') holiday = 0.5;

  return { annualLeave, compOff, unpaidLeave, sickLeave, weeklyOff, holiday };
}

async function computeMonthlyReport(params: {
  year: number;
  month: number;
  departmentId?: string;
  employmentType?: string;
}) {
  if (params.month < 1 || params.month > 12) {
    throw Errors.validation('Tháng phải nằm trong khoảng 1..12.');
  }

  const daysInMonth = new Date(Date.UTC(params.year, params.month, 0)).getUTCDate();
  const startStr = `${params.year}-${pad2(params.month)}-01`;
  const endStr = `${params.year}-${pad2(params.month)}-${pad2(daysInMonth)}`;

  const departments = await prisma.department.findMany({
    where: {
      isActive: true,
      ...(params.departmentId ? { id: params.departmentId } : {}),
    },
    include: {
      employees: {
        where: {
          status: 'ACTIVE',
          ...(params.employmentType &&
          Object.values(EmploymentType).includes(params.employmentType as EmploymentType)
            ? { employmentType: params.employmentType as EmploymentType }
            : {}),
        },
        include: {
          schedules: {
            where: {
              workDate: {
                gte: parseYMD(startStr),
                lte: parseYMD(endStr),
              },
            },
          },
          overtimeRecords: {
            where: {
              status: 'APPROVED',
              workDate: {
                gte: parseYMD(startStr),
                lte: parseYMD(endStr),
              },
            },
            select: { hours: true },
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { employeeCode: 'asc' }],
      },
    },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });

  const deptSummaries = departments.map((dept) => {
    const activeDatesInDept = new Set<string>();

    const empRows = sortEmployeesByPosition(dept.employees, dept.code).map((emp) => {
      let workUnits = 0;
      let workingDays = 0;
      let annualLeaveDays = 0;
      let compOffDays = 0;
      let unpaidLeaveDays = 0;
      let sickLeaveDays = 0;
      let weeklyOffDays = 0;
      let holidayDays = 0;
      let lunches = 0;
      let dinners = 0;

      for (const s of emp.schedules) {
        activeDatesInDept.add(formatYMD(s.workDate));
        workUnits += Number(s.workUnits);
        if (s.isWorking) workingDays += 1;
        if (s.hasLunch) lunches += 1;
        if (s.hasDinner) dinners += 1;

        const m = classifyOffMetrics(s.shiftCode);
        annualLeaveDays += m.annualLeave;
        compOffDays += m.compOff;
        unpaidLeaveDays += m.unpaidLeave;
        sickLeaveDays += m.sickLeave;
        weeklyOffDays += m.weeklyOff;
        holidayDays += m.holiday;
      }

      const totalOffDays =
        annualLeaveDays +
        compOffDays +
        unpaidLeaveDays +
        sickLeaveDays +
        weeklyOffDays +
        holidayDays;

      const overtimeHours =
        Math.round(
          emp.overtimeRecords.reduce((sum, ot) => sum + Number(ot.hours), 0) * 100
        ) / 100;

      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        caddieNumber: emp.caddieNumber,
        employmentType: emp.employmentType,
        fullName: emp.fullName,
        position: emp.position,
        scheduledDays: emp.schedules.length,
        workingDays,
        workUnits,
        overtimeHours,
        annualLeaveDays,
        compOffDays,
        unpaidLeaveDays,
        sickLeaveDays,
        weeklyOffDays,
        holidayDays,
        totalOffDays,
        lunches,
        dinners,
      };
    });

    const extraLunches = dept.extraLunchPerDay * activeDatesInDept.size;
    const extraDinners = dept.extraDinnerPerDay * activeDatesInDept.size;

    const totals = empRows.reduce(
      (acc, r) => ({
        workingDays: acc.workingDays + r.workingDays,
        workUnits: acc.workUnits + r.workUnits,
        overtimeHours: Math.round((acc.overtimeHours + r.overtimeHours) * 100) / 100,
        annualLeaveDays: acc.annualLeaveDays + r.annualLeaveDays,
        compOffDays: acc.compOffDays + r.compOffDays,
        unpaidLeaveDays: acc.unpaidLeaveDays + r.unpaidLeaveDays,
        sickLeaveDays: acc.sickLeaveDays + r.sickLeaveDays,
        weeklyOffDays: acc.weeklyOffDays + r.weeklyOffDays,
        holidayDays: acc.holidayDays + r.holidayDays,
        totalOffDays: acc.totalOffDays + r.totalOffDays,
        lunches: acc.lunches + r.lunches,
        dinners: acc.dinners + r.dinners,
      }),
      {
        workingDays: 0,
        workUnits: 0,
        overtimeHours: 0,
        annualLeaveDays: 0,
        compOffDays: 0,
        unpaidLeaveDays: 0,
        sickLeaveDays: 0,
        weeklyOffDays: 0,
        holidayDays: 0,
        totalOffDays: 0,
        lunches: extraLunches,
        dinners: extraDinners,
      }
    );

    return {
      departmentId: dept.id,
      code: dept.code,
      name: dept.name,
      employeeCount: dept.employees.length,
      extraLunches,
      extraDinners,
      totals,
      employees: empRows,
    };
  });

  const companyTotals = deptSummaries.reduce(
    (acc, d) => ({
      employeeCount: acc.employeeCount + d.employeeCount,
      workingDays: acc.workingDays + d.totals.workingDays,
      workUnits: acc.workUnits + d.totals.workUnits,
      overtimeHours: Math.round((acc.overtimeHours + d.totals.overtimeHours) * 100) / 100,
      annualLeaveDays: acc.annualLeaveDays + d.totals.annualLeaveDays,
      compOffDays: acc.compOffDays + d.totals.compOffDays,
      unpaidLeaveDays: acc.unpaidLeaveDays + d.totals.unpaidLeaveDays,
      sickLeaveDays: acc.sickLeaveDays + d.totals.sickLeaveDays,
      weeklyOffDays: acc.weeklyOffDays + d.totals.weeklyOffDays,
      holidayDays: acc.holidayDays + d.totals.holidayDays,
      totalOffDays: acc.totalOffDays + d.totals.totalOffDays,
      lunches: acc.lunches + d.totals.lunches,
      dinners: acc.dinners + d.totals.dinners,
    }),
    {
      employeeCount: 0,
      workingDays: 0,
      workUnits: 0,
      overtimeHours: 0,
      annualLeaveDays: 0,
      compOffDays: 0,
      unpaidLeaveDays: 0,
      sickLeaveDays: 0,
      weeklyOffDays: 0,
      holidayDays: 0,
      totalOffDays: 0,
      lunches: 0,
      dinners: 0,
    }
  );

  return {
    year: params.year,
    month: params.month,
    startDate: startStr,
    endDate: endStr,
    daysInMonth,
    departments: deptSummaries,
    companyTotals,
  };
}

router.get(
  '/monthly',
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const month = Number(req.query.month) || 1;
    const requestedDeptId =
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const employmentType =
      typeof req.query.employmentType === 'string' ? req.query.employmentType : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);

    const report = await computeMonthlyReport({
      year,
      month,
      departmentId: scopedDeptId,
      employmentType,
    });
    res.json({ success: true, data: report });
  })
);

router.get(
  '/monthly/export',
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const month = Number(req.query.month) || 1;
    const requestedDeptId =
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const employmentType =
      typeof req.query.employmentType === 'string' ? req.query.employmentType : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);

    const report = await computeMonthlyReport({
      year,
      month,
      departmentId: scopedDeptId,
      employmentType,
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Tháng ${pad2(month)}.${year}`, {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    ws.columns = [
      { width: 6 },
      { width: 11 },
      { width: 25 },
      { width: 15 },
      { width: 24 },
      { width: 11 },
      { width: 11 },
      { width: 10 },
      { width: 10 },
      { width: 10 },
      { width: 10 },
      { width: 10 },
      { width: 10 },
      { width: 11 },
      { width: 11 },
      { width: 11 },
      { width: 12 },
    ];

    const border: Partial<ExcelJS.Borders> = {
      top: { style: 'thin', color: { argb: 'FFD4D4D8' } },
      left: { style: 'thin', color: { argb: 'FFD4D4D8' } },
      bottom: { style: 'thin', color: { argb: 'FFD4D4D8' } },
      right: { style: 'thin', color: { argb: 'FFD4D4D8' } },
    };

    ws.mergeCells('A1:Q1');
    ws.getCell('A1').value = `BẢNG TỔNG HỢP CÔNG & SUẤT ĂN THÁNG ${pad2(month)}/${year}`;
    ws.getCell('A1').font = { name: 'Arial', size: 13, bold: true };
    ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };

    const headers = [
      'STT',
      'MÃ NV',
      'HỌ VÀ TÊN',
      'BỘ PHẬN',
      'CHỨC VỤ',
      'CÔNG (NGÀY)',
      'SỐ CA',
      'PHÉP (NP)',
      'NGHỈ BÙ',
      'K.LƯƠNG',
      'ỐM/CĐ',
      'NGHỈ TUẦN',
      'NGHỈ LỄ',
      'TỔNG NGHỈ',
      'BỮA TRƯA',
      'BỮA TỐI',
      'TĂNG CA (GIỜ)',
    ];
    const hRow = ws.getRow(3);
    hRow.height = 24;
    headers.forEach((h, i) => {
      const c = hRow.getCell(i + 1);
      c.value = h;
      c.font = { name: 'Arial', size: 10, bold: true, color: { argb: EXCEL_COLOR_PALETTE.slate900 } };
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      const hdrBg =
        i === 5 || i === 6
          ? EXCEL_COLOR_PALETTE.emerald100
          : i === 7
            ? EXCEL_COLOR_PALETTE.green600
            : i === 8
              ? EXCEL_COLOR_PALETTE.amber200
              : i === 9 || i === 10
                ? EXCEL_COLOR_PALETTE.rose200
                : i === 12
                  ? EXCEL_COLOR_PALETTE.sky200
                  : i === 16
                    ? EXCEL_COLOR_PALETTE.blue100
                    : EXCEL_COLOR_PALETTE.zinc100;
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: hdrBg } };
      if (i === 7) {
        c.font = { name: 'Arial', size: 10, bold: true, color: { argb: EXCEL_COLOR_PALETTE.white } };
      }
      c.border = border;
    });

    let rIdx = 4;
    const deptTotalRows: number[] = [];

    for (const dept of report.departments) {
      if (dept.employees.length === 0) continue;
      const startR = rIdx;
      dept.employees.forEach((emp, idx) => {
        const row = ws.getRow(rIdx);
        row.height = 19;
        const vals: Array<number | string | { formula: string; result: number }> = [
          idx + 1,
          emp.employeeCode,
          emp.fullName,
          dept.code,
          emp.position,
          emp.workUnits,
          emp.workingDays,
          emp.annualLeaveDays,
          emp.compOffDays,
          emp.unpaidLeaveDays,
          emp.sickLeaveDays,
          emp.weeklyOffDays,
          emp.holidayDays,
          { formula: `SUM(H${rIdx}:M${rIdx})`, result: emp.totalOffDays },
          emp.lunches,
          emp.dinners,
          emp.overtimeHours,
        ];
        vals.forEach((v, cIdx) => {
          const cell = row.getCell(cIdx + 1);
          cell.value = v;
          const isPositiveNum = typeof v === 'number' && v > 0;
          let fillArgb: string | null = null;
          let fontArgb: string = EXCEL_COLOR_PALETTE.slate900;
          if (cIdx === 5) {
            fillArgb = EXCEL_COLOR_PALETTE.emerald50;
            fontArgb = EXCEL_COLOR_PALETTE.emerald900;
          } else if (cIdx === 7 && isPositiveNum) {
            fillArgb = EXCEL_COLOR_PALETTE.green600;
            fontArgb = EXCEL_COLOR_PALETTE.white;
          } else if (cIdx === 8 && isPositiveNum) {
            fillArgb = EXCEL_COLOR_PALETTE.amber200;
            fontArgb = EXCEL_COLOR_PALETTE.amber950;
          } else if ((cIdx === 9 || cIdx === 10) && isPositiveNum) {
            fillArgb = EXCEL_COLOR_PALETTE.rose200;
            fontArgb = EXCEL_COLOR_PALETTE.rose950;
          } else if (cIdx === 11 && isPositiveNum) {
            fillArgb = EXCEL_COLOR_PALETTE.green600;
            fontArgb = EXCEL_COLOR_PALETTE.white;
          } else if (cIdx === 12 && isPositiveNum) {
            fillArgb = EXCEL_COLOR_PALETTE.sky200;
            fontArgb = EXCEL_COLOR_PALETTE.sky950;
          } else if (cIdx === 16 && isPositiveNum) {
            fillArgb = EXCEL_COLOR_PALETTE.blue100;
            fontArgb = EXCEL_COLOR_PALETTE.blue900;
          }
          if (fillArgb) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
          }
          cell.font = {
            name: 'Arial',
            size: 10,
            bold: cIdx === 5 || cIdx === 13 || Boolean(fillArgb),
            color: { argb: fontArgb },
          };
          cell.border = border;
          cell.alignment = {
            horizontal: cIdx === 2 || cIdx === 4 ? 'left' : 'center',
            vertical: 'middle',
          };
        });
        rIdx++;
      });
      const endR = rIdx - 1;

      // Department total row with live SUM formulas
      ws.mergeCells(`A${rIdx}:E${rIdx}`);
      const dRow = ws.getRow(rIdx);
      dRow.height = 20;
      dRow.getCell(1).value = `CỘNG ${dept.code} (${dept.employeeCount} NV)`;

      const numCols = ['F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q'];
      numCols.forEach((colLetter, idx) => {
        const c = dRow.getCell(6 + idx);
        let extra = 0;
        if (colLetter === 'O') extra = dept.extraLunches;
        if (colLetter === 'P') extra = dept.extraDinners;
        c.value = {
          formula: extra > 0 ? `SUM(${colLetter}${startR}:${colLetter}${endR})+${extra}` : `SUM(${colLetter}${startR}:${colLetter}${endR})`,
        };
      });

      for (let c = 1; c <= 17; c++) {
        const cell = dRow.getCell(c);
        cell.font = { name: 'Arial', size: 10, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } };
        cell.border = border;
        cell.alignment = { horizontal: c === 1 ? 'left' : 'center', vertical: 'middle' };
      }

      deptTotalRows.push(rIdx);
      rIdx++;
    }

    if (deptTotalRows.length > 1) {
      ws.mergeCells(`A${rIdx}:E${rIdx}`);
      const gRow = ws.getRow(rIdx);
      gRow.height = 22;
      gRow.getCell(1).value = 'TỔNG CỘNG TOÀN CÔNG TY';
      const numCols = ['F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q'];
      numCols.forEach((colLetter, idx) => {
        gRow.getCell(6 + idx).value = {
          formula: deptTotalRows.map((tr) => `${colLetter}${tr}`).join('+'),
        };
      });
      for (let c = 1; c <= 17; c++) {
        const cell = gRow.getCell(c);
        cell.font = { name: 'Arial', size: 10, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE4E4E7' } };
        cell.border = border;
        cell.alignment = { horizontal: c === 1 ? 'left' : 'center', vertical: 'middle' };
      }
    }

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const filename = `BAO_CAO_THANG_${pad2(month)}_${year}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buf);
  })
);

router.get(
  '/backup',
  requirePermission('system.backup_restore'),
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const payload = await createBackupSnapshot({
      year,
      includeUsers: false,
      includeAuditLogs: true,
    });
    const buffer = serializeBackupPayload(payload, 'json');
    res.setHeader('X-Backup-Checksum', payload.checksum);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="HRM_BACKUP_${year}_${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(buffer);
  })
);

export const reportsRouter = router;
