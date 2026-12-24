import { Router } from 'express';
import { z } from 'zod';
import { CalendarEventType, Prisma } from '@prisma/client';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { hasPermission, requireNonCaddie, requirePermission } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { recordSystemLog } from '../../utils/systemLog.util';
import { formatYMD, getTodayVN, parseYMD } from '../../utils/week2027.util';
import {
  countDaysInclusive,
  enumerateDatesInclusive,
  getVietnamPublicHolidays,
} from './calendar.util';

const router = Router();
router.use(authenticate, requireNonCaddie);

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const calendarEventBodySchema = z
  .object({
    title: z.string().trim().min(2, 'Tiêu đề tối thiểu 2 ký tự').max(180),
    eventType: z.nativeEnum(CalendarEventType).default(CalendarEventType.COMPANY_EVENT),
    startDate: z.string().regex(DATE_REGEX, 'Ngày bắt đầu không hợp lệ (YYYY-MM-DD)'),
    endDate: z.string().regex(DATE_REGEX, 'Ngày kết thúc không hợp lệ (YYYY-MM-DD)').optional(),
    isAllDay: z.boolean().default(true),
    startTime: z.string().regex(TIME_REGEX, 'Giờ bắt đầu không hợp lệ (HH:mm)').nullable().optional(),
    endTime: z.string().regex(TIME_REGEX, 'Giờ kết thúc không hợp lệ (HH:mm)').nullable().optional(),
    location: z.string().trim().max(180).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    color: z
      .enum(['rose', 'emerald', 'violet', 'sky', 'amber', 'indigo', 'pink', 'teal'])
      .nullable()
      .optional(),
    sticker: z.string().trim().max(16).nullable().optional(),
    isCompanyWide: z.boolean().default(true),
    departmentIds: z.array(z.string().uuid()).default([]),
    isPinned: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
    const end = val.endDate || val.startDate;
    if (end < val.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.',
      });
    }
    if (!val.isCompanyWide && val.departmentIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['departmentIds'],
        message: 'Vui lòng chọn ít nhất 1 bộ phận áp dụng (hoặc chọn Toàn công ty).',
      });
    }
    if (!val.isAllDay && val.startTime && val.endTime && val.endTime <= val.startTime && end === val.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endTime'],
        message: 'Giờ kết thúc phải lớn hơn giờ bắt đầu.',
      });
    }
  });

const seedHolidaysSchema = z.object({
  year: z.coerce.number().int().min(2024).max(2035),
  isCompanyWide: z.boolean().default(true),
  departmentIds: z.array(z.string().uuid()).default([]),
});

const applyHolidayScheduleSchema = z.object({
  overwriteExisting: z.boolean().default(false),
});

function serializeCalendarEvent(ev: {
  id: string;
  title: string;
  eventType: CalendarEventType;
  startDate: Date;
  endDate: Date;
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  description: string | null;
  color: string | null;
  sticker: string | null;
  isCompanyWide: boolean;
  isPinned: boolean;
  createdAt: Date;
  updatedAt: Date;
  departments: Array<{
    department: { id: string; code: string; name: string };
  }>;
  createdBy?: { id: string; fullName: string; nickname: string | null } | null;
  updatedBy?: { id: string; fullName: string; nickname: string | null } | null;
}) {
  const startDate = formatYMD(ev.startDate);
  const endDate = formatYMD(ev.endDate);
  return {
    id: ev.id,
    title: ev.title,
    eventType: ev.eventType,
    startDate,
    endDate,
    dayCount: countDaysInclusive(startDate, endDate),
    isAllDay: ev.isAllDay,
    startTime: ev.startTime,
    endTime: ev.endTime,
    location: ev.location,
    description: ev.description,
    color: ev.color,
    sticker: ev.sticker,
    isCompanyWide: ev.isCompanyWide,
    isPinned: ev.isPinned,
    departments: ev.departments.map((d) => d.department),
    createdBy: ev.createdBy
      ? {
          id: ev.createdBy.id,
          name: ev.createdBy.nickname || ev.createdBy.fullName,
        }
      : null,
    updatedBy: ev.updatedBy
      ? {
          id: ev.updatedBy.id,
          name: ev.updatedBy.nickname || ev.updatedBy.fullName,
        }
      : null,
    createdAt: ev.createdAt.toISOString(),
    updatedAt: ev.updatedAt.toISOString(),
  };
}

const EVENT_INCLUDE = {
  departments: {
    include: {
      department: { select: { id: true, code: true, name: true } },
    },
    orderBy: { department: { sortOrder: 'asc' as const } },
  },
  createdBy: { select: { id: true, fullName: true, nickname: true } },
  updatedBy: { select: { id: true, fullName: true, nickname: true } },
} satisfies Prisma.CompanyCalendarEventInclude;

// GET /api/v1/calendar/events
router.get(
  '/events',
  requirePermission('calendar.view'),
  asyncHandler(async (req, res) => {
    const yearRaw = req.query.year ? Number(req.query.year) : undefined;
    const monthRaw = req.query.month ? Number(req.query.month) : undefined;
    const fromRaw = typeof req.query.from === 'string' && DATE_REGEX.test(req.query.from) ? req.query.from : undefined;
    const toRaw = typeof req.query.to === 'string' && DATE_REGEX.test(req.query.to) ? req.query.to : undefined;
    const eventTypeRaw = typeof req.query.eventType === 'string' ? req.query.eventType : undefined;
    const departmentIdRaw = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const searchRaw = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    let rangeStart: Date | undefined;
    let rangeEnd: Date | undefined;

    if (fromRaw && toRaw) {
      rangeStart = parseYMD(fromRaw);
      rangeEnd = parseYMD(toRaw);
    } else if (yearRaw && Number.isInteger(yearRaw)) {
      if (monthRaw && Number.isInteger(monthRaw) && monthRaw >= 1 && monthRaw <= 12) {
        // Include 7-day buffer on both sides so multi-day events and calendar grid spillover days render cleanly
        const firstDay = new Date(Date.UTC(yearRaw, monthRaw - 1, 1));
        const lastDay = new Date(Date.UTC(yearRaw, monthRaw, 0));
        firstDay.setUTCDate(firstDay.getUTCDate() - 7);
        lastDay.setUTCDate(lastDay.getUTCDate() + 7);
        rangeStart = firstDay;
        rangeEnd = lastDay;
      } else {
        rangeStart = new Date(Date.UTC(yearRaw, 0, 1));
        rangeEnd = new Date(Date.UTC(yearRaw, 11, 31));
      }
    }

    const where: Prisma.CompanyCalendarEventWhereInput = {};
    if (rangeStart && rangeEnd) {
      where.startDate = { lte: rangeEnd };
      where.endDate = { gte: rangeStart };
    }
    if (eventTypeRaw && Object.values(CalendarEventType).includes(eventTypeRaw as CalendarEventType)) {
      where.eventType = eventTypeRaw as CalendarEventType;
    }
    if (departmentIdRaw && departmentIdRaw !== 'ALL') {
      if (departmentIdRaw === 'COMPANY_WIDE') {
        where.isCompanyWide = true;
      } else {
        where.OR = [
          { isCompanyWide: true },
          { departments: { some: { departmentId: departmentIdRaw } } },
        ];
      }
    }
    if (searchRaw) {
      where.AND = [
        {
          OR: [
            { title: { contains: searchRaw, mode: 'insensitive' } },
            { description: { contains: searchRaw, mode: 'insensitive' } },
            { location: { contains: searchRaw, mode: 'insensitive' } },
          ],
        },
      ];
    }

    const rows = await prisma.companyCalendarEvent.findMany({
      where,
      include: EVENT_INCLUDE,
      orderBy: [{ startDate: 'asc' }, { isPinned: 'desc' }, { createdAt: 'asc' }],
    });

    res.json({
      success: true,
      data: {
        events: rows.map(serializeCalendarEvent),
        canManage: hasPermission(req.user, 'calendar.manage'),
      },
    });
  })
);

// GET /api/v1/calendar/holidays
router.get(
  '/holidays',
  asyncHandler(async (req, res) => {
    const todayStr = getTodayVN();
    const year = Number(req.query.year) || Number(todayStr.slice(0, 4));
    const departmentIdRaw = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;

    const yearStart = new Date(Date.UTC(year, 0, 1));
    const yearEnd = new Date(Date.UTC(year, 11, 31));

    const where: Prisma.CompanyCalendarEventWhereInput = {
      eventType: CalendarEventType.HOLIDAY,
      startDate: { lte: yearEnd },
      endDate: { gte: yearStart },
    };

    if (departmentIdRaw && departmentIdRaw !== 'ALL') {
      if (departmentIdRaw === 'COMPANY_WIDE') {
        where.isCompanyWide = true;
      } else {
        where.OR = [
          { isCompanyWide: true },
          { departments: { some: { departmentId: departmentIdRaw } } },
        ];
      }
    }

    const rows = await prisma.companyCalendarEvent.findMany({
      where,
      include: EVENT_INCLUDE,
      orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
    });

    const holidays = rows.map(serializeCalendarEvent);
    const totalDays = holidays.reduce((acc, h) => acc + h.dayCount, 0);

    res.json({
      success: true,
      data: {
        year,
        holidays,
        summary: {
          totalPeriods: holidays.length,
          totalDays,
          companyWideCount: holidays.filter((h) => h.isCompanyWide).length,
          deptSpecificCount: holidays.filter((h) => !h.isCompanyWide).length,
        },
        canManage: hasPermission(req.user, 'calendar.manage'),
      },
    });
  })
);

// GET /api/v1/calendar/upcoming
router.get(
  '/upcoming',
  asyncHandler(async (req, res) => {
    const todayStr = getTodayVN();
    const todayDate = parseYMD(todayStr);
    const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 8));
    const departmentId =
      typeof req.query.departmentId === 'string' && req.query.departmentId !== 'ALL'
        ? req.query.departmentId
        : undefined;

    const where: Prisma.CompanyCalendarEventWhereInput = {
      endDate: { gte: todayDate },
    };
    if (departmentId) {
      where.OR = [
        { isCompanyWide: true },
        { departments: { some: { departmentId } } },
      ];
    }

    const rows = await prisma.companyCalendarEvent.findMany({
      where,
      include: EVENT_INCLUDE,
      orderBy: [{ startDate: 'asc' }, { isPinned: 'desc' }, { createdAt: 'asc' }],
      take: limit,
    });

    res.json({
      success: true,
      data: {
        today: todayStr,
        events: rows.map(serializeCalendarEvent),
        canManage: hasPermission(req.user, 'calendar.manage'),
      },
    });
  })
);

// POST /api/v1/calendar/events — HCNS/Admin only
router.post(
  '/events',
  requirePermission('calendar.manage'),
  asyncHandler(async (req, res) => {
    const body = calendarEventBodySchema.parse(req.body);
    const endDateStr = body.endDate || body.startDate;
    const uniqueDeptIds = body.isCompanyWide ? [] : Array.from(new Set(body.departmentIds));

    if (uniqueDeptIds.length > 0) {
      const count = await prisma.department.count({ where: { id: { in: uniqueDeptIds } } });
      if (count !== uniqueDeptIds.length) {
        throw Errors.validation('Một hoặc nhiều bộ phận được chọn không tồn tại.');
      }
    }

    const created = await prisma.companyCalendarEvent.create({
      data: {
        title: body.title,
        eventType: body.eventType,
        startDate: parseYMD(body.startDate),
        endDate: parseYMD(endDateStr),
        isAllDay: body.isAllDay,
        startTime: body.isAllDay ? null : body.startTime ?? null,
        endTime: body.isAllDay ? null : body.endTime ?? null,
        location: body.location || null,
        description: body.description || null,
        color: body.color || null,
        sticker: body.sticker || null,
        isCompanyWide: body.isCompanyWide,
        isPinned: body.isPinned,
        createdById: req.user!.id,
        updatedById: req.user!.id,
        departments: uniqueDeptIds.length
          ? { createMany: { data: uniqueDeptIds.map((departmentId) => ({ departmentId })) } }
          : undefined,
      },
      include: EVENT_INCLUDE,
    });

    await recordSystemLog({
      req,
      module: 'CALENDAR',
      action: body.eventType === CalendarEventType.HOLIDAY ? 'HOLIDAY_CREATE' : 'EVENT_CREATE',
      targetType: 'CompanyCalendarEvent',
      targetId: created.id,
      targetLabel: created.title,
      summary: `Tạo ${body.eventType === CalendarEventType.HOLIDAY ? 'ngày lễ' : 'sự kiện'} "${created.title}" (${body.startDate}${endDateStr !== body.startDate ? ` → ${endDateStr}` : ''})`,
    });

    res.status(201).json({
      success: true,
      data: serializeCalendarEvent(created),
    });
  })
);

// PUT /api/v1/calendar/events/:id — HCNS/Admin only
router.put(
  '/events/:id',
  requirePermission('calendar.manage'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.companyCalendarEvent.findUnique({ where: { id } });
    if (!existing) throw Errors.notFound('Không tìm thấy sự kiện / ngày lễ.');

    const body = calendarEventBodySchema.parse(req.body);
    const endDateStr = body.endDate || body.startDate;
    const uniqueDeptIds = body.isCompanyWide ? [] : Array.from(new Set(body.departmentIds));

    if (uniqueDeptIds.length > 0) {
      const count = await prisma.department.count({ where: { id: { in: uniqueDeptIds } } });
      if (count !== uniqueDeptIds.length) {
        throw Errors.validation('Một hoặc nhiều bộ phận được chọn không tồn tại.');
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.companyCalendarEventDepartment.deleteMany({ where: { eventId: id } });
      return tx.companyCalendarEvent.update({
        where: { id },
        data: {
          title: body.title,
          eventType: body.eventType,
          startDate: parseYMD(body.startDate),
          endDate: parseYMD(endDateStr),
          isAllDay: body.isAllDay,
          startTime: body.isAllDay ? null : body.startTime ?? null,
          endTime: body.isAllDay ? null : body.endTime ?? null,
          location: body.location || null,
          description: body.description || null,
          color: body.color || null,
          sticker: body.sticker || null,
          isCompanyWide: body.isCompanyWide,
          isPinned: body.isPinned,
          updatedById: req.user!.id,
          departments: uniqueDeptIds.length
            ? { createMany: { data: uniqueDeptIds.map((departmentId) => ({ departmentId })) } }
            : undefined,
        },
        include: EVENT_INCLUDE,
      });
    });

    await recordSystemLog({
      req,
      module: 'CALENDAR',
      action: body.eventType === CalendarEventType.HOLIDAY ? 'HOLIDAY_UPDATE' : 'EVENT_UPDATE',
      targetType: 'CompanyCalendarEvent',
      targetId: updated.id,
      targetLabel: updated.title,
      summary: `Cập nhật "${updated.title}" (${body.startDate}${endDateStr !== body.startDate ? ` → ${endDateStr}` : ''})`,
    });

    res.json({
      success: true,
      data: serializeCalendarEvent(updated),
    });
  })
);

// DELETE /api/v1/calendar/events/:id — HCNS/Admin only
router.delete(
  '/events/:id',
  requirePermission('calendar.manage'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.companyCalendarEvent.findUnique({ where: { id } });
    if (!existing) throw Errors.notFound('Không tìm thấy sự kiện / ngày lễ.');

    await prisma.companyCalendarEvent.delete({ where: { id } });

    await recordSystemLog({
      req,
      module: 'CALENDAR',
      action: existing.eventType === CalendarEventType.HOLIDAY ? 'HOLIDAY_DELETE' : 'EVENT_DELETE',
      targetType: 'CompanyCalendarEvent',
      targetId: existing.id,
      targetLabel: existing.title,
      summary: `Xóa ${existing.eventType === CalendarEventType.HOLIDAY ? 'ngày lễ' : 'sự kiện'} "${existing.title}"`,
    });

    res.json({ success: true, data: { id } });
  })
);

// POST /api/v1/calendar/holidays/seed-vn — HCNS/Admin only
router.post(
  '/holidays/seed-vn',
  requirePermission('calendar.manage'),
  asyncHandler(async (req, res) => {
    const body = seedHolidaysSchema.parse(req.body);
    const templates = getVietnamPublicHolidays(body.year);
    const uniqueDeptIds = body.isCompanyWide ? [] : Array.from(new Set(body.departmentIds));

    if (!body.isCompanyWide && uniqueDeptIds.length === 0) {
      throw Errors.validation('Vui lòng chọn ít nhất 1 bộ phận áp dụng hoặc chọn Toàn công ty.');
    }

    const existingRows = await prisma.companyCalendarEvent.findMany({
      where: {
        eventType: CalendarEventType.HOLIDAY,
        startDate: {
          gte: new Date(Date.UTC(body.year, 0, 1)),
          lte: new Date(Date.UTC(body.year, 11, 31)),
        },
      },
      select: { title: true, startDate: true },
    });
    const existingKeys = new Set(
      existingRows.map((r) => `${formatYMD(r.startDate)}|${r.title.trim().toLowerCase()}`)
    );

    let createdCount = 0;
    let skippedCount = 0;

    for (const tpl of templates) {
      const key = `${tpl.startDate}|${tpl.title.trim().toLowerCase()}`;
      if (existingKeys.has(key)) {
        skippedCount += 1;
        continue;
      }
      await prisma.companyCalendarEvent.create({
        data: {
          title: tpl.title,
          eventType: CalendarEventType.HOLIDAY,
          startDate: parseYMD(tpl.startDate),
          endDate: parseYMD(tpl.endDate),
          isAllDay: true,
          description: tpl.description,
          color: tpl.color,
          sticker: tpl.sticker,
          isCompanyWide: body.isCompanyWide,
          isPinned: true,
          createdById: req.user!.id,
          updatedById: req.user!.id,
          departments: uniqueDeptIds.length
            ? { createMany: { data: uniqueDeptIds.map((departmentId) => ({ departmentId })) } }
            : undefined,
        },
      });
      createdCount += 1;
    }

    await recordSystemLog({
      req,
      module: 'CALENDAR',
      action: 'HOLIDAY_SEED_VN',
      targetType: 'CompanyCalendarEvent',
      targetLabel: `Ngày lễ VN ${body.year}`,
      summary: `Khởi tạo ngày lễ Việt Nam năm ${body.year}: thêm mới ${createdCount}, bỏ qua ${skippedCount}`,
    });

    res.json({
      success: true,
      data: {
        year: body.year,
        createdCount,
        skippedCount,
      },
    });
  })
);

// POST /api/v1/calendar/holidays/:id/apply-schedule — HCNS/Admin only
router.post(
  '/holidays/:id/apply-schedule',
  requirePermission('calendar.manage'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const { overwriteExisting } = applyHolidayScheduleSchema.parse(req.body ?? {});

    const holiday = await prisma.companyCalendarEvent.findUnique({
      where: { id },
      include: { departments: { select: { departmentId: true } } },
    });
    if (!holiday || holiday.eventType !== CalendarEventType.HOLIDAY) {
      throw Errors.notFound('Không tìm thấy cấu hình ngày lễ.');
    }

    const startYmd = formatYMD(holiday.startDate);
    const endYmd = formatYMD(holiday.endDate);
    const dateStrings = enumerateDatesInclusive(startYmd, endYmd, 31);
    if (dateStrings.length === 0) {
      throw Errors.validation('Khoảng ngày lễ không hợp lệ.');
    }

    const targetDeptIds = holiday.isCompanyWide
      ? (await prisma.department.findMany({ where: { isActive: true }, select: { id: true } })).map(
          (d) => d.id
        )
      : holiday.departments.map((d) => d.departmentId);

    if (targetDeptIds.length === 0) {
      throw Errors.validation('Ngày lễ này chưa gắn bộ phận áp dụng nào.');
    }

    const employees = await prisma.employee.findMany({
      where: {
        status: 'ACTIVE',
        departmentId: { in: targetDeptIds },
      },
      select: { id: true },
    });

    if (employees.length === 0) {
      res.json({
        success: true,
        data: { created: 0, updated: 0, skipped: 0, employeeCount: 0, dayCount: dateStrings.length },
      });
      return;
    }

    const empIds = employees.map((e) => e.id);
    const workDates = dateStrings.map((d) => parseYMD(d));

    const existingCells = await prisma.dailySchedule.findMany({
      where: {
        employeeId: { in: empIds },
        workDate: { in: workDates },
      },
      select: { id: true, employeeId: true, workDate: true, shiftCode: true },
    });
    const existingMap = new Map(
      existingCells.map((c) => [`${c.employeeId}|${formatYMD(c.workDate)}`, c])
    );

    const toCreate: Prisma.DailyScheduleCreateManyInput[] = [];
    const toUpdateIds: string[] = [];
    let skipped = 0;

    for (const empId of empIds) {
      for (const dStr of dateStrings) {
        const key = `${empId}|${dStr}`;
        const existing = existingMap.get(key);
        if (!existing) {
          toCreate.push({
            employeeId: empId,
            workDate: parseYMD(dStr),
            shiftCode: 'NL',
            isWorking: false,
            workUnits: new Prisma.Decimal(0),
            hasLunch: false,
            hasDinner: false,
            isManualMealOverride: false,
            cellNote: holiday.title.slice(0, 255),
            updatedById: req.user!.id,
          });
        } else if (overwriteExisting && existing.shiftCode !== 'NL') {
          toUpdateIds.push(existing.id);
        } else {
          skipped += 1;
        }
      }
    }

    await prisma.$transaction(async (tx) => {
      if (toCreate.length > 0) {
        await tx.dailySchedule.createMany({
          data: toCreate,
          skipDuplicates: true,
        });
      }
      if (toUpdateIds.length > 0) {
        await tx.dailySchedule.updateMany({
          where: { id: { in: toUpdateIds } },
          data: {
            shiftCode: 'NL',
            isWorking: false,
            workUnits: new Prisma.Decimal(0),
            hasLunch: false,
            hasDinner: false,
            isManualMealOverride: false,
            cellNote: holiday.title.slice(0, 255),
            updatedById: req.user!.id,
          },
        });
      }
    });

    await recordSystemLog({
      req,
      module: 'CALENDAR',
      action: 'HOLIDAY_APPLY_SCHEDULE',
      targetType: 'CompanyCalendarEvent',
      targetId: holiday.id,
      targetLabel: holiday.title,
      summary: `Điền NL vào lịch tuần cho "${holiday.title}" (${startYmd}${endYmd !== startYmd ? ` → ${endYmd}` : ''}): tạo ${toCreate.length}, cập nhật ${toUpdateIds.length}, giữ nguyên ${skipped}`,
    });

    res.json({
      success: true,
      data: {
        created: toCreate.length,
        updated: toUpdateIds.length,
        skipped,
        employeeCount: empIds.length,
        dayCount: dateStrings.length,
      },
    });
  })
);

export const calendarRouter = router;
