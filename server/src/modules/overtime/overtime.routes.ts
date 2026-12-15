import { Router } from 'express';
import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import {
  isAdminOrHR,
  requireAdminOrHR,
  requireNonCaddie,
  resolveScopedDepartmentId,
} from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { formatYMD, getWeekByDate, parseYMD } from '../../utils/week2027.util';
import { calculateOvertimeHours, hasOvertimeOverlap } from './overtime.util';

const router = Router();
router.use(authenticate, requireNonCaddie);

const hhmmSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Giờ phải đúng định dạng HH:mm (VD: 17:30).');

const createOvertimeSchema = z.object({
  employeeIds: z.array(z.string().uuid()).min(1, 'Vui lòng chọn ít nhất 1 nhân sự.').max(50),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không đúng định dạng YYYY-MM-DD.'),
  startTime: hhmmSchema,
  endTime: hhmmSchema,
  multiplier: z.coerce.number().min(1.0).max(4.0).optional().default(1.5),
  compensationType: z.enum(['COMP_OFF', 'PAID_OT']).optional().default('COMP_OFF'),
  reason: z.string().trim().min(3, 'Vui lòng nhập lý do/công việc tăng ca (tối thiểu 3 ký tự).').max(500),
  approveImmediately: z.boolean().optional().default(false),
});

const updateOvertimeSchema = z.object({
  startTime: hhmmSchema.optional(),
  endTime: hhmmSchema.optional(),
  multiplier: z.coerce.number().min(1.0).max(4.0).optional(),
  compensationType: z.enum(['COMP_OFF', 'PAID_OT']).optional(),
  reason: z.string().trim().min(3, 'Lý do tối thiểu 3 ký tự.').max(500).optional(),
});

const approveNoteSchema = z.object({
  reviewNote: z.string().trim().max(255).optional().nullable(),
});

const rejectNoteSchema = z.object({
  reviewNote: z.string().trim().min(3, 'Vui lòng nhập lý do từ chối (tối thiểu 3 ký tự).').max(255),
});

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function serializeOvertime(rec: {
  id: string;
  employeeId: string;
  departmentId: string;
  workDate: Date;
  year: number;
  weekNumber: number;
  startTime: string;
  endTime: string;
  hours: Prisma.Decimal;
  multiplier: Prisma.Decimal;
  compensationType: string;
  reason: string;
  status: string;
  reviewedAt: Date | null;
  reviewNote: string | null;
  createdAt: Date;
  employee: { id: string; employeeCode: string; fullName: string; position: string };
  department: { id: string; code: string; name: string };
  createdBy: { id: string; fullName: string; role: string } | null;
  reviewedBy: { id: string; fullName: string; role: string } | null;
}) {
  return {
    id: rec.id,
    employeeId: rec.employeeId,
    departmentId: rec.departmentId,
    workDate: formatYMD(rec.workDate),
    year: rec.year,
    weekNumber: rec.weekNumber,
    startTime: rec.startTime,
    endTime: rec.endTime,
    hours: Number(rec.hours),
    multiplier: Number(rec.multiplier),
    compensationType: rec.compensationType,
    reason: rec.reason,
    status: rec.status,
    reviewedAt: rec.reviewedAt ? rec.reviewedAt.toISOString() : null,
    reviewNote: rec.reviewNote,
    createdAt: rec.createdAt.toISOString(),
    employee: rec.employee,
    department: rec.department,
    createdBy: rec.createdBy,
    reviewedBy: rec.reviewedBy,
  };
}

function buildOvertimeWhere(req: {
  user?: { role: string; departmentId: string | null };
  query: Record<string, unknown>;
}) {
  const year = Number(req.query.year) || 2027;
  const month = req.query.month ? Number(req.query.month) : undefined;
  const weekNumber = req.query.weekNumber ? Number(req.query.weekNumber) : undefined;
  const requestedDeptId =
    typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scopedDeptId = resolveScopedDepartmentId(req as any, requestedDeptId);
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  let dateFilter: { gte?: Date; lte?: Date } | undefined;
  if (month && month >= 1 && month <= 12) {
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    dateFilter = {
      gte: parseYMD(`${year}-${pad2(month)}-01`),
      lte: parseYMD(`${year}-${pad2(month)}-${pad2(daysInMonth)}`),
    };
  }

  return {
    year,
    month,
    scopedDeptId,
    where: {
      year,
      ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
      ...(weekNumber ? { weekNumber } : {}),
      ...(dateFilter ? { workDate: dateFilter } : {}),
      ...(status && ['PENDING_HR', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(status)
        ? { status: status as 'PENDING_HR' | 'APPROVED' | 'REJECTED' | 'CANCELLED' }
        : {}),
      ...(search
        ? {
            OR: [
              { employee: { fullName: { contains: search, mode: 'insensitive' as const } } },
              { employee: { employeeCode: { contains: search, mode: 'insensitive' as const } } },
              { reason: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    },
  };
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { year, scopedDeptId, where } = buildOvertimeWhere(req);

    const [items, pendingHrGlobalCount] = await Promise.all([
      prisma.overtimeRecord.findMany({
        where,
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          createdBy: { select: { id: true, fullName: true, role: true } },
          reviewedBy: { select: { id: true, fullName: true, role: true } },
        },
        orderBy: [{ workDate: 'desc' }, { createdAt: 'desc' }],
        take: 400,
      }),
      prisma.overtimeRecord.count({
        where: {
          year,
          status: 'PENDING_HR',
          ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
        },
      }),
    ]);

    let pendingCount = 0;
    let approvedCount = 0;
    let rejectedCount = 0;
    let approvedHours = 0;
    let pendingHours = 0;
    let compOffHours = 0;
    let paidOtHours = 0;

    for (const r of items) {
      const h = Number(r.hours);
      if (r.status === 'PENDING_HR') {
        pendingCount += 1;
        pendingHours += h;
      } else if (r.status === 'APPROVED') {
        approvedCount += 1;
        approvedHours += h;
        if (r.compensationType === 'COMP_OFF') compOffHours += h;
        else paidOtHours += h;
      } else if (r.status === 'REJECTED') {
        rejectedCount += 1;
      }
    }

    res.json({
      success: true,
      data: {
        items: items.map(serializeOvertime),
        pendingForMeCount: isAdminOrHR(req.user!.role) ? pendingHrGlobalCount : 0,
        summary: {
          totalRecords: items.length,
          pendingCount,
          approvedCount,
          rejectedCount,
          approvedHours: Math.round(approvedHours * 100) / 100,
          pendingHours: Math.round(pendingHours * 100) / 100,
          compOffHours: Math.round(compOffHours * 100) / 100,
          paidOtHours: Math.round(paidOtHours * 100) / 100,
        },
      },
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = createOvertimeSchema.parse(req.body);
    let hours: number;
    try {
      hours = calculateOvertimeHours(body.startTime, body.endTime);
    } catch (err) {
      throw Errors.validation(err instanceof Error ? err.message : 'Khung giờ tăng ca không hợp lệ.');
    }

    const targetYear = Number(body.workDate.slice(0, 4)) || 2027;
    const week = getWeekByDate(body.workDate, targetYear);
    if (!week) {
      throw Errors.validation(`Ngày tăng ca nằm ngoài phạm vi lịch tuần năm ${targetYear}.`);
    }

    const uniqueEmpIds = Array.from(new Set(body.employeeIds));
    const employees = await prisma.employee.findMany({
      where: { id: { in: uniqueEmpIds } },
      select: { id: true, fullName: true, employeeCode: true, departmentId: true, status: true },
    });
    if (employees.length !== uniqueEmpIds.length) {
      throw Errors.notFound('Một hoặc nhiều nhân sự được chọn không tồn tại.');
    }

    for (const emp of employees) {
      resolveScopedDepartmentId(req, emp.departmentId);
    }

    const workDateObj = parseYMD(body.workDate);
    const existingSameDay = await prisma.overtimeRecord.findMany({
      where: {
        employeeId: { in: uniqueEmpIds },
        workDate: workDateObj,
        status: { in: ['PENDING_HR', 'APPROVED'] },
      },
      select: { employeeId: true, startTime: true, endTime: true },
    });

    for (const emp of employees) {
      const empRanges = existingSameDay.filter((r) => r.employeeId === emp.id);
      if (hasOvertimeOverlap(empRanges, body.startTime, body.endTime)) {
        throw Errors.conflict(
          `Nhân sự ${emp.fullName} (${emp.employeeCode}) đã có khung giờ tăng ca bị trùng trong ngày ${body.workDate}.`
        );
      }
    }

    const isPrivileged = isAdminOrHR(req.user!.role);
    const autoApprove = isPrivileged && body.approveImmediately;

    const createdRecords = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const emp of employees) {
        const created = await tx.overtimeRecord.create({
          data: {
            employeeId: emp.id,
            departmentId: emp.departmentId,
            workDate: workDateObj,
            year: week.year,
            weekNumber: week.weekNumber,
            startTime: body.startTime,
            endTime: body.endTime,
            hours: new Prisma.Decimal(hours),
            multiplier: new Prisma.Decimal(body.multiplier),
            compensationType: body.compensationType,
            reason: body.reason.trim(),
            status: autoApprove ? 'APPROVED' : 'PENDING_HR',
            createdById: req.user!.id,
            ...(autoApprove
              ? {
                  reviewedById: req.user!.id,
                  reviewedAt: new Date(),
                  reviewNote: 'HCNS/Admin tạo & duyệt ngay',
                }
              : {}),
          },
          include: {
            employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
            department: { select: { id: true, code: true, name: true } },
            createdBy: { select: { id: true, fullName: true, role: true } },
            reviewedBy: { select: { id: true, fullName: true, role: true } },
          },
        });

        if (autoApprove && body.compensationType === 'COMP_OFF') {
          await tx.employee.update({
            where: { id: emp.id },
            data: { compOffBalance: { increment: new Prisma.Decimal(hours) } },
          });
        }

        results.push(created);
      }
      return results;
    });

    res.status(201).json({
      success: true,
      data: {
        createdCount: createdRecords.length,
        items: createdRecords.map(serializeOvertime),
      },
    });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = updateOvertimeSchema.parse(req.body);

    const existing = await prisma.overtimeRecord.findUnique({ where: { id } });
    if (!existing) throw Errors.notFound('Không tìm thấy bản ghi tăng ca.');

    resolveScopedDepartmentId(req, existing.departmentId);
    const isPrivileged = isAdminOrHR(req.user!.role);

    if (!isPrivileged && existing.status !== 'PENDING_HR') {
      throw Errors.forbiddenRole('Chỉ sửa được bản ghi tăng ca khi đang ở trạng thái Chờ HCNS duyệt.');
    }
    if (existing.status === 'REJECTED' || existing.status === 'CANCELLED') {
      throw Errors.validation('Không thể chỉnh sửa bản ghi tăng ca đã bị từ chối hoặc hủy.');
    }

    const nextStart = body.startTime ?? existing.startTime;
    const nextEnd = body.endTime ?? existing.endTime;
    let nextHours: number;
    try {
      nextHours = calculateOvertimeHours(nextStart, nextEnd);
    } catch (err) {
      throw Errors.validation(err instanceof Error ? err.message : 'Khung giờ tăng ca không hợp lệ.');
    }

    const otherSameDay = await prisma.overtimeRecord.findMany({
      where: {
        id: { not: existing.id },
        employeeId: existing.employeeId,
        workDate: existing.workDate,
        status: { in: ['PENDING_HR', 'APPROVED'] },
      },
      select: { startTime: true, endTime: true },
    });
    if (hasOvertimeOverlap(otherSameDay, nextStart, nextEnd)) {
      throw Errors.conflict('Khung giờ tăng ca bị trùng với bản ghi khác trong cùng ngày.');
    }

    const nextCompType = body.compensationType ?? existing.compensationType;
    const oldCompHours =
      existing.status === 'APPROVED' && existing.compensationType === 'COMP_OFF'
        ? Number(existing.hours)
        : 0;
    const newCompHours =
      existing.status === 'APPROVED' && nextCompType === 'COMP_OFF' ? nextHours : 0;
    const compDelta = Math.round((newCompHours - oldCompHours) * 100) / 100;

    const updated = await prisma.$transaction(async (tx) => {
      if (compDelta !== 0) {
        await tx.employee.update({
          where: { id: existing.employeeId },
          data: { compOffBalance: { increment: new Prisma.Decimal(compDelta) } },
        });
      }
      return tx.overtimeRecord.update({
        where: { id },
        data: {
          startTime: nextStart,
          endTime: nextEnd,
          hours: new Prisma.Decimal(nextHours),
          multiplier:
            body.multiplier !== undefined ? new Prisma.Decimal(body.multiplier) : undefined,
          compensationType: nextCompType,
          reason: body.reason !== undefined ? body.reason.trim() : undefined,
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          createdBy: { select: { id: true, fullName: true, role: true } },
          reviewedBy: { select: { id: true, fullName: true, role: true } },
        },
      });
    });

    res.json({ success: true, data: serializeOvertime(updated) });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.overtimeRecord.findUnique({ where: { id } });
    if (!existing) throw Errors.notFound('Không tìm thấy bản ghi tăng ca.');

    resolveScopedDepartmentId(req, existing.departmentId);
    const isPrivileged = isAdminOrHR(req.user!.role);

    if (!isPrivileged && existing.status !== 'PENDING_HR') {
      throw Errors.forbiddenRole('Bộ phận chỉ được xóa phiếu tăng ca khi đang chờ HCNS duyệt.');
    }

    await prisma.$transaction(async (tx) => {
      if (existing.status === 'APPROVED' && existing.compensationType === 'COMP_OFF') {
        await tx.employee.update({
          where: { id: existing.employeeId },
          data: {
            compOffBalance: { decrement: existing.hours },
          },
        });
      }
      await tx.overtimeRecord.delete({ where: { id } });
    });

    res.json({ success: true, data: { deletedId: id } });
  })
);

router.patch(
  '/:id/approve',
  requireAdminOrHR,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = approveNoteSchema.parse(req.body ?? {});

    const existing = await prisma.overtimeRecord.findUnique({ where: { id } });
    if (!existing) throw Errors.notFound('Không tìm thấy bản ghi tăng ca.');
    if (existing.status !== 'PENDING_HR') {
      throw Errors.validation('Phiếu tăng ca này không còn ở trạng thái Chờ HCNS duyệt.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const rec = await tx.overtimeRecord.update({
        where: { id },
        data: {
          status: 'APPROVED',
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
          reviewNote: body.reviewNote?.trim() || null,
        },
        include: {
          employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
          department: { select: { id: true, code: true, name: true } },
          createdBy: { select: { id: true, fullName: true, role: true } },
          reviewedBy: { select: { id: true, fullName: true, role: true } },
        },
      });

      if (existing.compensationType === 'COMP_OFF') {
        await tx.employee.update({
          where: { id: existing.employeeId },
          data: { compOffBalance: { increment: existing.hours } },
        });
      }

      return rec;
    });

    res.json({ success: true, data: serializeOvertime(updated) });
  })
);

router.patch(
  '/:id/reject',
  requireAdminOrHR,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = rejectNoteSchema.parse(req.body);

    const existing = await prisma.overtimeRecord.findUnique({ where: { id } });
    if (!existing) throw Errors.notFound('Không tìm thấy bản ghi tăng ca.');
    if (existing.status !== 'PENDING_HR') {
      throw Errors.validation('Chỉ có thể từ chối phiếu tăng ca đang chờ duyệt.');
    }

    const updated = await prisma.overtimeRecord.update({
      where: { id },
      data: {
        status: 'REJECTED',
        reviewedById: req.user!.id,
        reviewedAt: new Date(),
        reviewNote: body.reviewNote.trim(),
      },
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true, position: true } },
        department: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, fullName: true, role: true } },
        reviewedBy: { select: { id: true, fullName: true, role: true } },
      },
    });

    res.json({ success: true, data: serializeOvertime(updated) });
  })
);

router.get(
  '/export',
  asyncHandler(async (req, res) => {
    const { year, month, where } = buildOvertimeWhere(req);
    const items = await prisma.overtimeRecord.findMany({
      where,
      include: {
        employee: { select: { employeeCode: true, fullName: true, position: true } },
        department: { select: { code: true, name: true } },
        createdBy: { select: { fullName: true } },
        reviewedBy: { select: { fullName: true } },
      },
      orderBy: [{ department: { sortOrder: 'asc' } }, { workDate: 'asc' }, { startTime: 'asc' }],
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'HRM System Đầm Vạc';
    const ws = wb.addWorksheet('Bảng tăng ca');

    const titlePeriod = month ? `THÁNG ${pad2(month)}/${year}` : `NĂM ${year}`;
    ws.mergeCells('A1:K1');
    ws.getCell('A1').value = `BẢNG TỔNG HỢP TĂNG CA LÀM VIỆC — ${titlePeriod}`;
    ws.getCell('A1').font = { name: 'Times New Roman', size: 13, bold: true };
    ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 28;

    const headers = [
      'STT',
      'Ngày',
      'Mã NV',
      'Họ và tên',
      'Bộ phận',
      'Từ giờ',
      'Đến giờ',
      'Số giờ',
      'Hệ số',
      'Hình thức',
      'Trạng thái / Lý do',
    ];
    const headerRow = ws.getRow(3);
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { name: 'Times New Roman', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      };
    });
    headerRow.height = 24;

    const statusLabel = (s: string) =>
      s === 'APPROVED'
        ? 'Đã duyệt'
        : s === 'PENDING_HR'
          ? 'Chờ HCNS'
          : s === 'REJECTED'
            ? 'Từ chối'
            : 'Đã hủy';

    items.forEach((item, idx) => {
      const r = ws.getRow(4 + idx);
      const vals = [
        idx + 1,
        formatYMD(item.workDate),
        item.employee.employeeCode,
        item.employee.fullName,
        item.department.code,
        item.startTime,
        item.endTime,
        Number(item.hours),
        `${Number(item.multiplier)}x`,
        item.compensationType === 'COMP_OFF' ? 'Quy đổi nghỉ bù' : 'Tính công tăng ca',
        `[${statusLabel(item.status)}] ${item.reason}`,
      ];
      vals.forEach((v, cIdx) => {
        const cell = r.getCell(cIdx + 1);
        cell.value = v;
        cell.font = { name: 'Times New Roman', size: 10 };
        cell.alignment = {
          horizontal: [0, 1, 2, 5, 6, 7, 8].includes(cIdx) ? 'center' : 'left',
          vertical: 'middle',
          wrapText: cIdx === 10,
        };
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };
      });
    });

    ws.columns = [
      { width: 6 },
      { width: 12 },
      { width: 12 },
      { width: 24 },
      { width: 15 },
      { width: 9 },
      { width: 9 },
      { width: 9 },
      { width: 8 },
      { width: 18 },
      { width: 38 },
    ];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const fileLabel = month ? `${pad2(month)}_${year}` : `${year}`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="BANG_TANG_CA_${fileLabel}.xlsx"`
    );
    res.send(buf);
  })
);

export const overtimeRouter = router;
