import { Router } from 'express';
import ExcelJS from 'exceljs';
import { EmployeeStatus, EmploymentType, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { hasPermission, requireNonCaddie, requirePermission } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { chunkArray } from '../../utils/batch.util';
import {
  EXCEL_COLOR_PALETTE,
  getTimesheetExcelCellStyle,
} from '../../utils/excelColors.util';
import { Errors } from '../../utils/errors';
import { formatDMY, formatYMD, parseYMD } from '../../utils/week2027.util';
import { recordSystemLog } from '../../utils/systemLog.util';
import { sortEmployeesByPosition } from '../../utils/employeeSort.util';
import {
  computeEmployeeTimesheetTotals,
  evaluateManualTimesheetSymbol,
  getCurrentWeekEndYMD,
  getTimesheetPeriod,
  mapScheduleToTimesheetCell,
} from './timesheet.util';
import {
  emitLockChangeToBotBd,
  emitTimesheetChangesToBotBd,
  getBotBdDepartmentCode,
} from '../integrations/bot-bd-sync.service';

const router = Router();
router.use(authenticate, requireNonCaddie);

const upsertCellSchema = z.object({
  employeeId: z.string().uuid('Nhân sự không hợp lệ.'),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không đúng định dạng YYYY-MM-DD.'),
  periodYear: z.coerce.number().int().min(2025).max(2035).default(2027),
  periodMonth: z.coerce.number().int().min(1).max(12),
  symbol: z.string().max(20).optional().default(''),
  sourceCode: z.string().max(40).optional().nullable(),
  note: z.string().trim().max(255).optional().nullable(),
  resetToSchedule: z.boolean().optional().default(false),
});

const syncSchema = z.object({
  year: z.coerce.number().int().min(2025).max(2035).default(2027),
  month: z.coerce.number().int().min(1).max(12),
  departmentId: z.string().uuid().optional().nullable(),
  overwriteManual: z.boolean().optional().default(false),
});

const lockSchema = z.object({
  year: z.coerce.number().int().min(2025).max(2035).default(2027),
  month: z.coerce.number().int().min(1).max(12),
  isLocked: z.boolean(),
  note: z.string().trim().max(255).optional().nullable(),
});

const upsertRowNoteSchema = z.object({
  employeeId: z.string().uuid('Nhân sự không hợp lệ.'),
  periodYear: z.coerce.number().int().min(2025).max(2035).default(2027),
  periodMonth: z.coerce.number().int().min(1).max(12),
  note: z.string().trim().max(255, 'Ghi chú tối đa 255 ký tự.').nullable(),
});

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function colLetter(colNumber: number): string {
  let n = colNumber;
  let s = '';
  while (n > 0) {
    const mod = (n - 1) % 26;
    s = String.fromCharCode(65 + mod) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

async function buildTimesheetReport(params: {
  year: number;
  month: number;
  departmentId?: string;
  employmentType?: string;
  status?: string;
  mismatchFilter?: string;
  search?: string;
}) {
  const period = getTimesheetPeriod(params.year, params.month);
  const currentWeekEndYMD = getCurrentWeekEndYMD();
  const startDateObj = parseYMD(period.startDate);
  const endDateObj = parseYMD(period.endDate);
  const search = params.search?.trim() ?? '';

  const statusWhere =
    params.status === 'ALL'
      ? {}
      : {
          status:
            params.status &&
            Object.values(EmployeeStatus).includes(params.status as EmployeeStatus)
              ? (params.status as EmployeeStatus)
              : EmployeeStatus.ACTIVE,
        };

  const [departments, lockRecord] = await Promise.all([
    prisma.department.findMany({
      where: {
        isActive: true,
        ...(params.departmentId ? { id: params.departmentId } : {}),
      },
      include: {
        employees: {
          where: {
            ...statusWhere,
            ...(params.employmentType &&
            Object.values(EmploymentType).includes(params.employmentType as EmploymentType)
              ? { employmentType: params.employmentType as EmploymentType }
              : {}),
            ...(search
              ? {
                  OR: [
                    { fullName: { contains: search, mode: 'insensitive' } },
                    { employeeCode: { contains: search, mode: 'insensitive' } },
                    { caddieNumber: { contains: search, mode: 'insensitive' } },
                    { position: { contains: search, mode: 'insensitive' } },
                    { teamName: { contains: search, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
          include: {
            schedules: {
              where: {
                workDate: { gte: startDateObj, lte: endDateObj },
              },
              select: {
                workDate: true,
                shiftCode: true,
                isWorking: true,
                workUnits: true,
                cellNote: true,
              },
            },
            timesheetEntries: {
              where: {
                workDate: { gte: startDateObj, lte: endDateObj },
              },
              select: {
                workDate: true,
                symbol: true,
                sourceCode: true,
                workValue: true,
                leaveValue: true,
                holidayValue: true,
                isManualOverride: true,
                note: true,
              },
            },
            timesheetNotes: {
              where: {
                periodYear: params.year,
                periodMonth: params.month,
              },
              take: 1,
              select: {
                note: true,
              },
            },
          },
          orderBy: [{ sortOrder: 'asc' }, { employeeCode: 'asc' }],
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    }),
    prisma.timesheetPeriodLock.findUnique({
      where: {
        uq_timesheet_period_lock: {
          year: params.year,
          month: params.month,
        },
      },
      include: {
        updatedBy: { select: { id: true, fullName: true } },
      },
    }),
  ]);

  let totalEmployeesAll = 0;
  let matchCount = 0;
  let mismatchCount = 0;
  let underCount = 0;
  let overCount = 0;
  let totalActualWorkDays = 0;
  let totalPaidLeaveDays = 0;

  const builtDepartments = departments
    .map((dept) => {
      const empRows = sortEmployeesByPosition(dept.employees, dept.code).map((emp) => {
        const scheduleByDate = new Map(
          emp.schedules.map((s) => [formatYMD(s.workDate), s])
        );
        const manualByDate = new Map(
          emp.timesheetEntries.map((t) => [formatYMD(t.workDate), t])
        );

        const days: Record<
          string,
          {
            symbol: string;
            sourceCode: string | null;
            workValue: number;
            leaveValue: number;
            holidayValue: number;
            isManualOverride: boolean;
            note: string | null;
            scheduleCode: string | null;
          }
        > = {};

        let hasManualAny = false;
        const cellList: Array<{
          symbol: string;
          workValue: number;
          leaveValue: number;
          holidayValue: number;
        }> = [];

        for (const d of period.days) {
          const isFutureWeek = d.date > currentWeekEndYMD;
          const manual = manualByDate.get(d.date);
          const sched = scheduleByDate.get(d.date);

          if (manual && (manual.isManualOverride || !isFutureWeek)) {
            const isCaddieEmp = dept.code === 'BP.Caddie' || Boolean(emp.caddieNumber);
            const manualSrcUpper = (manual.sourceCode ?? '').trim().toUpperCase();
            const manualSymUpper = (manual.symbol ?? '').trim().toUpperCase();
            const shouldCoerceCaddieO =
              isCaddieEmp &&
              !manual.isManualOverride &&
              (manualSrcUpper === 'NBT' || manualSrcUpper === 'XNBT' || manualSrcUpper === 'XNT' || manualSrcUpper === 'NT') &&
              manual.symbol !== 'O';
            const isLegacyCompOffB = manualSymUpper === 'B';
            const cell = shouldCoerceCaddieO
              ? {
                  symbol: 'O',
                  sourceCode: manual.sourceCode,
                  workValue: 0,
                  leaveValue: 0,
                  holidayValue: 0,
                  isManualOverride: false,
                  note: manual.note,
                  scheduleCode: sched?.shiftCode ?? null,
                }
              : isLegacyCompOffB
                ? {
                    symbol: 'NBG',
                    sourceCode: manual.sourceCode ?? 'NBG',
                    workValue: 1.0,
                    leaveValue: 0,
                    holidayValue: 0,
                    isManualOverride: manual.isManualOverride,
                    note: manual.note,
                    scheduleCode: sched?.shiftCode ?? null,
                  }
                : {
                    symbol: manual.symbol,
                    sourceCode: manual.sourceCode,
                    workValue: Number(manual.workValue),
                    leaveValue: Number(manual.leaveValue),
                    holidayValue: Number(manual.holidayValue),
                    isManualOverride: manual.isManualOverride,
                    note: manual.note,
                    scheduleCode: sched?.shiftCode ?? null,
                  };
            if (manual.isManualOverride) hasManualAny = true;
            days[d.date] = cell;
            cellList.push(cell);
          } else if (sched && !isFutureWeek) {
            const isCaddieEmp = dept.code === 'BP.Caddie' || Boolean(emp.caddieNumber);
            const mapped = mapScheduleToTimesheetCell({
              shiftCode: sched.shiftCode,
              isWorking: sched.isWorking,
              workUnits: Number(sched.workUnits),
              isCaddie: isCaddieEmp,
            });
            const cell = {
              ...mapped,
              isManualOverride: false,
              note: sched.cellNote,
              scheduleCode: sched.shiftCode,
            };
            days[d.date] = cell;
            cellList.push(cell);
          }
        }

        const totals = computeEmployeeTimesheetTotals(cellList, period.standardWorkDays);

        totalEmployeesAll += 1;
        if (totals.mismatchStatus === 'MATCH') matchCount += 1;
        else {
          mismatchCount += 1;
          if (totals.mismatchStatus === 'UNDER') underCount += 1;
          else overCount += 1;
        }
        totalActualWorkDays += totals.actualWorkDays;
        totalPaidLeaveDays += totals.paidLeaveDays;

        return {
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          caddieNumber: emp.caddieNumber,
          fullName: emp.fullName,
          departmentId: dept.id,
          departmentCode: dept.code,
          departmentName: dept.name,
          teamName: emp.teamName,
          position: emp.position,
          employmentType: emp.employmentType,
          status: emp.status,
          joinDate: formatYMD(emp.joinDate),
          contractDate: emp.contractDate ? formatYMD(emp.contractDate) : null,
          phone: emp.phone,
          email: emp.email,
          hasManualOverride: hasManualAny,
          rowNote: emp.timesheetNotes[0]?.note ?? null,
          days,
          totals: {
            ...totals,
            overtimeHours: 0,
          },
        };
      });

      const filteredRows = empRows.filter((row) => {
        const f = params.mismatchFilter || 'ALL';
        if (f === 'MISMATCH') return row.totals.mismatchStatus !== 'MATCH';
        if (f === 'UNDER') return row.totals.mismatchStatus === 'UNDER';
        if (f === 'OVER') return row.totals.mismatchStatus === 'OVER';
        if (f === 'MATCH') return row.totals.mismatchStatus === 'MATCH';
        if (f === 'HAS_LEAVE') return row.totals.paidLeaveDays > 0;
        if (f === 'MANUAL_ONLY') return row.hasManualOverride;
        return true;
      });

      return {
        departmentId: dept.id,
        code: dept.code,
        name: dept.name,
        employees: filteredRows,
      };
    })
    .filter((d) => d.employees.length > 0);

  return {
    period,
    currentWeekEndDate: currentWeekEndYMD,
    lock: {
      isLocked: lockRecord?.isLocked ?? false,
      note: lockRecord?.note ?? null,
      updatedAt: lockRecord?.updatedAt ? lockRecord.updatedAt.toISOString() : null,
      updatedByName: lockRecord?.updatedBy?.fullName ?? null,
    },
    companySummary: {
      totalEmployees: totalEmployeesAll,
      matchCount,
      mismatchCount,
      underCount,
      overCount,
      totalActualWorkDays: Math.round(totalActualWorkDays * 10) / 10,
      totalPaidLeaveDays: Math.round(totalPaidLeaveDays * 10) / 10,
      totalOvertimeHours: 0,
    },
    departments: builtDepartments,
  };
}

router.get(
  '/',
  requirePermission('timesheets.view'),
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const month = Number(req.query.month) || 1;
    const departmentId =
      typeof req.query.departmentId === 'string' && req.query.departmentId
        ? req.query.departmentId
        : undefined;
    const employmentType =
      typeof req.query.employmentType === 'string' ? req.query.employmentType : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : 'ACTIVE';
    const mismatchFilter =
      typeof req.query.mismatchFilter === 'string' ? req.query.mismatchFilter : 'ALL';
    const search = typeof req.query.search === 'string' ? req.query.search : '';

    const data = await buildTimesheetReport({
      year,
      month,
      departmentId,
      employmentType,
      status,
      mismatchFilter,
      search,
    });

    res.json({ success: true, data });
  })
);

router.put(
  '/row-note',
  requirePermission('timesheets.edit'),
  asyncHandler(async (req, res) => {
    const body = upsertRowNoteSchema.parse(req.body);

    const lock = await prisma.timesheetPeriodLock.findUnique({
      where: {
        uq_timesheet_period_lock: {
          year: body.periodYear,
          month: body.periodMonth,
        },
      },
    });
    if (lock?.isLocked) {
      throw Errors.weekLocked(
        `Kỳ chấm công Tháng ${pad2(body.periodMonth)}/${body.periodYear} đã chốt sổ. Vui lòng mở khóa kỳ trước khi chỉnh sửa ghi chú.`
      );
    }

    const employee = await prisma.employee.findUnique({
      where: { id: body.employeeId },
      select: { id: true, fullName: true, employeeCode: true },
    });
    if (!employee) throw Errors.notFound('Không tìm thấy nhân sự.');

    const normalizedNote = body.note && body.note.trim().length > 0 ? body.note.trim() : null;

    if (normalizedNote === null) {
      await prisma.timesheetEmployeeNote.deleteMany({
        where: {
          employeeId: body.employeeId,
          periodYear: body.periodYear,
          periodMonth: body.periodMonth,
        },
      });
    } else {
      await prisma.timesheetEmployeeNote.upsert({
        where: {
          uq_timesheet_emp_note: {
            employeeId: body.employeeId,
            periodYear: body.periodYear,
            periodMonth: body.periodMonth,
          },
        },
        update: {
          note: normalizedNote,
          updatedById: req.user!.id,
        },
        create: {
          employeeId: body.employeeId,
          periodYear: body.periodYear,
          periodMonth: body.periodMonth,
          note: normalizedNote,
          updatedById: req.user!.id,
        },
      });
    }

    void recordSystemLog({
      req,
      module: 'TIMESHEETS',
      action: normalizedNote ? 'UPDATE_ROW_NOTE' : 'DELETE_ROW_NOTE',
      targetType: 'Employee',
      targetId: employee.id,
      targetLabel: `${employee.fullName} (${employee.employeeCode}) — T${pad2(body.periodMonth)}/${body.periodYear}`,
      summary: normalizedNote
        ? `Cập nhật ghi chú bảng chấm công T${pad2(body.periodMonth)}/${body.periodYear} cho ${employee.fullName}: "${normalizedNote}"`
        : `Xóa ghi chú bảng chấm công T${pad2(body.periodMonth)}/${body.periodYear} của ${employee.fullName}`,
    }).catch((err) => {
      console.error('[SystemLog] background write failed:', err);
    });

    res.json({
      success: true,
      data: {
        employeeId: body.employeeId,
        periodYear: body.periodYear,
        periodMonth: body.periodMonth,
        rowNote: normalizedNote,
      },
    });
  })
);

router.put(
  '/cell',
  requirePermission('timesheets.edit'),
  asyncHandler(async (req, res) => {
    const body = upsertCellSchema.parse(req.body);
    const period = getTimesheetPeriod(body.periodYear, body.periodMonth);

    if (body.workDate < period.startDate || body.workDate > period.endDate) {
      throw Errors.validation(
        `Ngày ${body.workDate} không nằm trong kỳ chấm công (${period.startDate} → ${period.endDate}).`
      );
    }

    const lock = await prisma.timesheetPeriodLock.findUnique({
      where: {
        uq_timesheet_period_lock: {
          year: body.periodYear,
          month: body.periodMonth,
        },
      },
    });
    if (lock?.isLocked) {
      throw Errors.weekLocked(
        `Kỳ chấm công Tháng ${pad2(body.periodMonth)}/${body.periodYear} đã chốt sổ. Vui lòng mở khóa kỳ trước khi chỉnh sửa.`
      );
    }

    const employee = await prisma.employee.findUnique({
      where: { id: body.employeeId },
      select: { id: true, employeeCode: true, fullName: true, department: { select: { code: true } } },
    });
    if (!employee) throw Errors.notFound('Không tìm thấy nhân sự.');

    const workDateObj = parseYMD(body.workDate);

    if (body.resetToSchedule) {
      await prisma.timesheetEntry.deleteMany({
        where: { employeeId: body.employeeId, workDate: workDateObj },
      });
      if (employee.department?.code === getBotBdDepartmentCode()) {
        emitTimesheetChangesToBotBd([
          {
            employeeCode: employee.employeeCode,
            fullName: employee.fullName,
            workDate: body.workDate,
            deleted: true,
            updatedAt: new Date().toISOString(),
          },
        ]);
      }
      return res.json({ success: true, data: { reset: true } });
    }

    let computed;
    try {
      computed = evaluateManualTimesheetSymbol(body.symbol, body.sourceCode);
    } catch (err) {
      throw Errors.validation(
        err instanceof Error ? err.message : 'Ký hiệu chấm công không hợp lệ.'
      );
    }

    const saved = await prisma.timesheetEntry.upsert({
      where: {
        uq_timesheet_emp_date: {
          employeeId: body.employeeId,
          workDate: workDateObj,
        },
      },
      update: {
        periodYear: body.periodYear,
        periodMonth: body.periodMonth,
        symbol: computed.symbol,
        sourceCode: computed.sourceCode,
        workValue: new Prisma.Decimal(computed.workValue),
        leaveValue: new Prisma.Decimal(computed.leaveValue),
        holidayValue: new Prisma.Decimal(computed.holidayValue),
        isManualOverride: true,
        note: body.note?.trim() || null,
        updatedById: req.user!.id,
      },
      create: {
        employeeId: body.employeeId,
        workDate: workDateObj,
        periodYear: body.periodYear,
        periodMonth: body.periodMonth,
        symbol: computed.symbol,
        sourceCode: computed.sourceCode,
        workValue: new Prisma.Decimal(computed.workValue),
        leaveValue: new Prisma.Decimal(computed.leaveValue),
        holidayValue: new Prisma.Decimal(computed.holidayValue),
        isManualOverride: true,
        note: body.note?.trim() || null,
        updatedById: req.user!.id,
      },
    });

    if (employee.department?.code === getBotBdDepartmentCode()) {
      emitTimesheetChangesToBotBd([
        {
          employeeCode: employee.employeeCode,
          fullName: employee.fullName,
          workDate: body.workDate,
          symbol: saved.symbol,
          sourceCode: saved.sourceCode,
          note: saved.note,
          isManualOverride: saved.isManualOverride,
          updatedAt: saved.updatedAt.toISOString(),
        },
      ]);
    }

    res.json({
      success: true,
      data: {
        id: saved.id,
        symbol: saved.symbol,
        sourceCode: saved.sourceCode,
        workValue: Number(saved.workValue),
        leaveValue: Number(saved.leaveValue),
        holidayValue: Number(saved.holidayValue),
        isManualOverride: saved.isManualOverride,
        note: saved.note,
      },
    });
  })
);

router.post(
  '/sync',
  requirePermission('timesheets.edit'),
  asyncHandler(async (req, res) => {
    const body = syncSchema.parse(req.body);
    const period = getTimesheetPeriod(body.year, body.month);

    const lock = await prisma.timesheetPeriodLock.findUnique({
      where: {
        uq_timesheet_period_lock: {
          year: body.year,
          month: body.month,
        },
      },
    });
    if (lock?.isLocked) {
      throw Errors.weekLocked(
        `Kỳ chấm công Tháng ${pad2(body.month)}/${body.year} đang khóa. Vui lòng mở khóa trước khi đồng bộ.`
      );
    }

    const startDateObj = parseYMD(period.startDate);
    const endDateObj = parseYMD(period.endDate);
    const currentWeekEndYMD = getCurrentWeekEndYMD();
    const syncCutoffYMD = period.endDate < currentWeekEndYMD ? period.endDate : currentWeekEndYMD;
    const syncEndDateObj = parseYMD(syncCutoffYMD);

    // Dọn sạch các ô tuần tương lai đã từng sync tự động (không xóa ô HCNS nhập tay)
    if (syncCutoffYMD < period.endDate) {
      await prisma.timesheetEntry.deleteMany({
        where: {
          workDate: { gt: syncEndDateObj, lte: endDateObj },
          isManualOverride: false,
          ...(body.departmentId ? { employee: { departmentId: body.departmentId } } : {}),
        },
      });
    }

    const [schedules, existingEntries] =
      syncCutoffYMD < period.startDate
        ? [[], []]
        : await Promise.all([
            prisma.dailySchedule.findMany({
              where: {
                workDate: { gte: startDateObj, lte: syncEndDateObj },
                ...(body.departmentId ? { employee: { departmentId: body.departmentId } } : {}),
              },
              include: {
                employee: {
                  select: {
                    caddieNumber: true,
                    department: { select: { code: true } },
                  },
                },
              },
            }),
            prisma.timesheetEntry.findMany({
              where: {
                workDate: { gte: startDateObj, lte: syncEndDateObj },
                ...(body.departmentId ? { employee: { departmentId: body.departmentId } } : {}),
              },
              select: { id: true, employeeId: true, workDate: true, isManualOverride: true },
            }),
          ]);

    const manualSet = new Set(
      existingEntries
        .filter((e) => e.isManualOverride)
        .map((e) => `${e.employeeId}_${formatYMD(e.workDate)}`)
    );

    const rowsToSync = schedules
      .filter((s) => body.overwriteManual || !manualSet.has(`${s.employeeId}_${formatYMD(s.workDate)}`))
      .map((s) => {
        const isCaddieEmp =
          s.employee?.department?.code === 'BP.Caddie' || Boolean(s.employee?.caddieNumber);
        const mapped = mapScheduleToTimesheetCell({
          shiftCode: s.shiftCode,
          isWorking: s.isWorking,
          workUnits: Number(s.workUnits),
          isCaddie: isCaddieEmp,
        });
        return {
          employeeId: s.employeeId,
          workDate: s.workDate,
          periodYear: body.year,
          periodMonth: body.month,
          symbol: mapped.symbol,
          sourceCode: mapped.sourceCode,
          workValue: new Prisma.Decimal(mapped.workValue),
          leaveValue: new Prisma.Decimal(mapped.leaveValue),
          holidayValue: new Prisma.Decimal(mapped.holidayValue),
          isManualOverride: false,
          note: s.cellNote,
          updatedById: req.user!.id,
        };
      });

    if (body.overwriteManual) {
      const bdCode = getBotBdDepartmentCode();
      const deletedBdManuals = await prisma.timesheetEntry.findMany({
        where: {
          workDate: { gte: startDateObj, lte: endDateObj },
          isManualOverride: true,
          employee: {
            department: { code: bdCode },
            ...(body.departmentId ? { departmentId: body.departmentId } : {}),
          },
        },
        include: { employee: { select: { employeeCode: true, fullName: true } } },
      });

      await prisma.timesheetEntry.deleteMany({
        where: {
          workDate: { gte: startDateObj, lte: endDateObj },
          ...(body.departmentId ? { employee: { departmentId: body.departmentId } } : {}),
        },
      });
      for (const chunk of chunkArray(rowsToSync, 500)) {
        await prisma.timesheetEntry.createMany({ data: chunk, skipDuplicates: true });
      }
      if (deletedBdManuals.length > 0) {
        const nowIso = new Date().toISOString();
        await emitTimesheetChangesToBotBd(
          deletedBdManuals.map((m) => ({
            employeeCode: m.employee.employeeCode,
            fullName: m.employee.fullName,
            workDate: formatYMD(m.workDate),
            deleted: true,
            updatedAt: nowIso,
          })),
        );
      }
    } else {
      for (const chunk of chunkArray(rowsToSync, 50)) {
        await Promise.all(
          chunk.map((item) =>
            prisma.timesheetEntry.upsert({
              where: {
                uq_timesheet_emp_date: {
                  employeeId: item.employeeId,
                  workDate: item.workDate,
                },
              },
              update: {
                periodYear: item.periodYear,
                periodMonth: item.periodMonth,
                symbol: item.symbol,
                sourceCode: item.sourceCode,
                workValue: item.workValue,
                leaveValue: item.leaveValue,
                holidayValue: item.holidayValue,
                isManualOverride: false,
                note: item.note,
                updatedById: item.updatedById,
              },
              create: item,
            })
          )
        );
      }
    }

    res.json({
      success: true,
      data: {
        syncedCount: rowsToSync.length,
        skippedManualCount: body.overwriteManual ? 0 : manualSet.size,
      },
    });
  })
);

router.put(
  '/lock',
  requirePermission('timesheets.lock'),
  asyncHandler(async (req, res) => {
    const body = lockSchema.parse(req.body);
    const saved = await prisma.timesheetPeriodLock.upsert({
      where: {
        uq_timesheet_period_lock: {
          year: body.year,
          month: body.month,
        },
      },
      update: {
        isLocked: body.isLocked,
        note: body.note?.trim() || null,
        updatedById: req.user!.id,
      },
      create: {
        year: body.year,
        month: body.month,
        isLocked: body.isLocked,
        note: body.note?.trim() || null,
        updatedById: req.user!.id,
      },
      include: {
        updatedBy: { select: { id: true, fullName: true } },
      },
    });

    emitLockChangeToBotBd({
      lockType: 'TIMESHEET',
      departmentCode: null,
      year: body.year,
      month: body.month,
      isLocked: saved.isLocked,
      note: saved.note,
      updatedAt: saved.updatedAt.toISOString(),
    });

    res.json({
      success: true,
      data: {
        isLocked: saved.isLocked,
        note: saved.note,
        updatedAt: saved.updatedAt.toISOString(),
        updatedByName: saved.updatedBy?.fullName ?? null,
      },
    });
  })
);

router.get(
  '/export',
  requirePermission('timesheets.view'),
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const month = Number(req.query.month) || 1;
    const departmentId =
      typeof req.query.departmentId === 'string' && req.query.departmentId
        ? req.query.departmentId
        : undefined;
    const employmentType =
      typeof req.query.employmentType === 'string' ? req.query.employmentType : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : 'ACTIVE';
    const mismatchFilter =
      typeof req.query.mismatchFilter === 'string' ? req.query.mismatchFilter : 'ALL';
    const search = typeof req.query.search === 'string' ? req.query.search : '';

    const report = await buildTimesheetReport({
      year,
      month,
      departmentId,
      employmentType,
      status,
      mismatchFilter,
      search,
    });

    const { period } = report;
    const dayCount = period.days.length;
    const firstDayCol = 7; // Col G
    const lastDayCol = firstDayCol + dayCount - 1;
    const firstDayLet = colLetter(firstDayCol);
    const lastDayLet = colLetter(lastDayCol);

    const stdCol = lastDayCol + 1;
    const workedCol = lastDayCol + 2;
    const pCol = lastDayCol + 3;
    const holidayCol = lastDayCol + 4;
    const oCol = lastDayCol + 5;
    const actualCol = lastDayCol + 6;
    const varCol = lastDayCol + 7;
    const noteCol = lastDayCol + 8;
    const totalCols = noteCol;

    const stdLet = colLetter(stdCol);
    const workedLet = colLetter(workedCol);
    const holidayLet = colLetter(holidayCol);
    const actualLet = colLetter(actualCol);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'HRM System Đầm Vạc';
    const ws = wb.addWorksheet(`Chấm công T${pad2(month)}.${year}`, {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    const thinBorder: Partial<ExcelJS.Borders> = {
      top: { style: 'thin', color: { argb: 'FFD4D4D8' } },
      left: { style: 'thin', color: { argb: 'FFD4D4D8' } },
      bottom: { style: 'thin', color: { argb: 'FFD4D4D8' } },
      right: { style: 'thin', color: { argb: 'FFD4D4D8' } },
    };

    ws.mergeCells(1, 1, 1, totalCols);
    ws.getCell(1, 1).value =
      'CÔNG TY CỔ PHẦN KHU NGHỈ DƯỠNG VÀ SÂN GOLF ĐẦM VẠC — PHÒNG HÀNH CHÍNH NHÂN SỰ';
    ws.getCell(1, 1).font = { name: 'Times New Roman', size: 11, bold: true };
    ws.getCell(1, 1).alignment = { horizontal: 'left', vertical: 'middle' };

    ws.mergeCells(2, 1, 2, totalCols);
    ws.getCell(2, 1).value = `BẢNG CHẤM CÔNG KỲ THÁNG ${pad2(month)}/${year} (Từ ${formatDMY(
      period.startDate
    )} đến ${formatDMY(period.endDate)}) — Công tiêu chuẩn: ${period.standardWorkDays} công`;
    ws.getCell(2, 1).font = { name: 'Times New Roman', size: 13, bold: true };
    ws.getCell(2, 1).alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(2).height = 24;

    // Header Rows (Row 4 & Row 5)
    const fixedHeaders = ['STT', 'MÃ NV', 'HỌ VÀ TÊN', 'BỘ PHẬN', 'CHỨC DANH', 'LOẠI HÌNH'];
    fixedHeaders.forEach((h, i) => {
      ws.mergeCells(4, i + 1, 5, i + 1);
      const cell = ws.getCell(4, i + 1);
      cell.value = h;
      cell.font = { name: 'Times New Roman', size: 9.5, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
      ws.getCell(4, i + 1).border = thinBorder;
      ws.getCell(5, i + 1).border = thinBorder;
    });

    period.days.forEach((d, idx) => {
      const col = firstDayCol + idx;
      const topCell = ws.getCell(4, col);
      const botCell = ws.getCell(5, col);
      topCell.value = `${pad2(d.dayNumber)}/${pad2(d.monthNumber)}`;
      botCell.value = d.dayLabel;
      const fillHex = d.isSunday ? 'FFFCE7F3' : 'FFECFDF5';
      for (const c of [topCell, botCell]) {
        c.font = {
          name: 'Times New Roman',
          size: 9,
          bold: true,
          color: { argb: d.isSunday ? 'FFBE123C' : 'FF0F172A' },
        };
        c.alignment = { horizontal: 'center', vertical: 'middle' };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillHex } };
        c.border = thinBorder;
      }
    });

    const summaryHeaders = [
      'CÔNG CHUẨN',
      'ĐI LÀM (+)',
      'TỔNG P',
      'LỄ (L)',
      'NGHỈ O',
      'CÔNG THỰC TẾ',
      'CHÊNH LỆCH',
      'GHI CHÚ',
    ];
    summaryHeaders.forEach((h, i) => {
      const col = stdCol + i;
      ws.mergeCells(4, col, 5, col);
      const cell = ws.getCell(4, col);
      cell.value = h;
      cell.font = { name: 'Times New Roman', size: 9, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: i === 5 ? 'FFD1FAE5' : 'FFF4F4F5' },
      };
      ws.getCell(4, col).border = thinBorder;
      ws.getCell(5, col).border = thinBorder;
    });
    ws.getRow(4).height = 20;
    ws.getRow(5).height = 18;

    let rIdx = 6;
    let seq = 1;
    for (const dept of report.departments) {
      ws.mergeCells(rIdx, 1, rIdx, totalCols);
      const deptRow = ws.getRow(rIdx);
      deptRow.getCell(1).value = `${dept.code} — ${dept.name} (${dept.employees.length} NV)`;
      deptRow.getCell(1).font = { name: 'Times New Roman', size: 10, bold: true };
      deptRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F4F5' } };
      deptRow.getCell(1).border = thinBorder;
      rIdx += 1;

      for (const emp of dept.employees) {
        const row = ws.getRow(rIdx);
        row.height = 19;
        const isMismatch = emp.totals.mismatchStatus !== 'MATCH';

        const baseVals = [
          seq++,
          emp.employeeCode,
          emp.fullName,
          emp.departmentCode,
          emp.position,
          emp.employmentType,
        ];
        baseVals.forEach((v, idx) => {
          const c = row.getCell(1 + idx);
          c.value = v;
          c.font = { name: 'Times New Roman', size: 9.5 };
          c.alignment = {
            horizontal: idx === 2 || idx === 4 ? 'left' : 'center',
            vertical: 'middle',
          };
          if (isMismatch) {
            c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
          }
          c.border = thinBorder;
        });

        period.days.forEach((d, idx) => {
          const col = firstDayCol + idx;
          const cell = row.getCell(col);
          const cellData = emp.days[d.date];
          const sym = cellData?.symbol ?? '';
          const src = cellData?.sourceCode ?? cellData?.scheduleCode ?? null;
          const style = getTimesheetExcelCellStyle(sym, src, {
            isSunday: d.isSunday,
            isMismatchRow: isMismatch,
          });
          cell.value = sym;
          cell.font = {
            name: 'Times New Roman',
            size: 9.5,
            bold: style.bold,
            color: { argb: style.fontArgb },
          };
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: style.fillArgb },
          };
          cell.border = thinBorder;
        });

        const range = `${firstDayLet}${rIdx}:${lastDayLet}${rIdx}`;
        row.getCell(stdCol).value = period.standardWorkDays;
        row.getCell(workedCol).value = {
          formula: `COUNTIF(${range},"+")+COUNTIF(${range},"NBG")+COUNTIF(${range},"1/2")*0.5+COUNTIF(${range},"1/2P")*0.5+COUNTIF(${range},"1/2L")*0.5+COUNTIF(${range},"1/2BL")*0.5`,
          result: emp.totals.workedDays,
        };
        row.getCell(pCol).value = {
          formula: `COUNTIF(${range},"P")+COUNTIF(${range},"1/2P")*0.5`,
          result: emp.totals.paidLeaveDays,
        };
        row.getCell(holidayCol).value = {
          formula: `COUNTIF(${range},"L")+COUNTIF(${range},"BL")+COUNTIF(${range},"1/2L")*0.5+COUNTIF(${range},"1/2BL")*0.5`,
          result: emp.totals.holidayDays,
        };
        row.getCell(oCol).value = {
          formula: `COUNTIF(${range},"O")`,
          result: emp.totals.unpaidOffDays,
        };
        row.getCell(actualCol).value = {
          formula: `SUM(${workedLet}${rIdx}:${holidayLet}${rIdx})`,
          result: emp.totals.actualWorkDays,
        };
        row.getCell(varCol).value = {
          formula: `${actualLet}${rIdx}-${stdLet}${rIdx}`,
          result: emp.totals.variance,
        };
        row.getCell(noteCol).value = emp.rowNote ?? '';

        for (let c = stdCol; c <= noteCol; c++) {
          const cell = row.getCell(c);
          const highlightMismatch = isMismatch && (c === actualCol || c === varCol);
          const isPCol = c === pCol;
          const isHolCol = c === holidayCol;
          const isActualCol = c === actualCol;

          let fillArgb: string | null = null;
          let fontArgb = 'FF0F172A';

          if (highlightMismatch) {
            fillArgb = 'FFFECACA';
            fontArgb = EXCEL_COLOR_PALETTE.red800;
          } else if (isMismatch) {
            fillArgb = EXCEL_COLOR_PALETTE.red100;
          } else if (isActualCol) {
            fillArgb = EXCEL_COLOR_PALETTE.emerald50;
            fontArgb = EXCEL_COLOR_PALETTE.emerald900;
          } else if (isPCol) {
            fillArgb = EXCEL_COLOR_PALETTE.sky50;
            fontArgb = EXCEL_COLOR_PALETTE.sky950;
          } else if (isHolCol) {
            fillArgb = EXCEL_COLOR_PALETTE.sky50;
          }

          cell.font = {
            name: 'Times New Roman',
            size: 9.5,
            bold: c === actualCol || c === varCol || c === pCol,
            color: { argb: fontArgb },
          };
          if (fillArgb) {
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: fillArgb },
            };
          }
          cell.alignment = { horizontal: c === noteCol ? 'left' : 'center', vertical: 'middle' };
          cell.border = thinBorder;
        }

        rIdx += 1;
      }
    }

    // Legend & Signature footer
    rIdx += 1;
    ws.mergeCells(rIdx, 1, rIdx, totalCols);
    ws.getCell(rIdx, 1).value =
      'Ký hiệu: (+) Đi làm đủ công | (1/2) Nửa ngày công | (NBG) Nghỉ bù giờ (tính 1 công) | (P) Nghỉ phép | (1/2P) Làm nửa ngày + Phép nửa ngày | (O) Không tính công (NT/BH/Ố/CỐ/TS/KL) | (L) Nghỉ lễ | (BL/BT) Nghỉ bù lễ/tuần';
    ws.getCell(rIdx, 1).font = { name: 'Times New Roman', size: 9, italic: true };

    rIdx += 2;
    ws.mergeCells(rIdx, 2, rIdx, 5);
    ws.getCell(rIdx, 2).value = 'NGƯỜI CHẤM CÔNG';
    ws.getCell(rIdx, 2).font = { name: 'Times New Roman', size: 10, bold: true };
    ws.getCell(rIdx, 2).alignment = { horizontal: 'center' };

    ws.mergeCells(rIdx, 12, rIdx, 18);
    ws.getCell(rIdx, 12).value = 'PHÒNG HÀNH CHÍNH - NHÂN SỰ';
    ws.getCell(rIdx, 12).font = { name: 'Times New Roman', size: 10, bold: true };
    ws.getCell(rIdx, 12).alignment = { horizontal: 'center' };

    ws.mergeCells(rIdx, stdCol, rIdx, varCol);
    ws.getCell(rIdx, stdCol).value = 'BAN GIÁM ĐỐC';
    ws.getCell(rIdx, stdCol).font = { name: 'Times New Roman', size: 10, bold: true };
    ws.getCell(rIdx, stdCol).alignment = { horizontal: 'center' };

    // Column widths
    ws.getColumn(1).width = 5;
    ws.getColumn(2).width = 10;
    ws.getColumn(3).width = 23;
    ws.getColumn(4).width = 13;
    ws.getColumn(5).width = 20;
    ws.getColumn(6).width = 11;
    for (let i = 0; i < dayCount; i++) {
      ws.getColumn(firstDayCol + i).width = 5.2;
    }
    for (let c = stdCol; c <= varCol; c++) {
      ws.getColumn(c).width = 11;
    }
    ws.getColumn(noteCol).width = 24;

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const filename = `BANG_CHAM_CONG_T${pad2(month)}_${year}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buf);
  })
);

export const timesheetsRouter = router;
