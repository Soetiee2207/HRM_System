import { Router } from 'express';
import ExcelJS from 'exceljs';
import { LogSeverity, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { requireNonCaddie, requirePermission } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { recordSystemLog } from '../../utils/systemLog.util';
import { parseYMD } from '../../utils/week2027.util';

const router = Router();
router.use(authenticate, requireNonCaddie, requirePermission('system.view_logs'));

function formatDateTimeVN(date: Date): string {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

function buildSystemLogWhere(query: Record<string, unknown>): Prisma.SystemLogWhereInput {
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  const moduleName = typeof query.module === 'string' ? query.module.trim() : '';
  const action = typeof query.action === 'string' ? query.action.trim() : '';
  const severity = typeof query.severity === 'string' ? query.severity.trim() : '';
  const actorId = typeof query.actorId === 'string' ? query.actorId.trim() : '';
  const departmentId = typeof query.departmentId === 'string' ? query.departmentId.trim() : '';
  const fromDate = typeof query.fromDate === 'string' ? query.fromDate.trim() : '';
  const toDate = typeof query.toDate === 'string' ? query.toDate.trim() : '';
  const pastWeekOnly = query.pastWeekOnly === 'true';

  const dateFilter: Prisma.DateTimeFilter = {};
  if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
    // 00:00:00 VN = UTC-7h
    dateFilter.gte = new Date(parseYMD(fromDate).getTime() - 7 * 3600 * 1000);
  }
  if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    dateFilter.lte = new Date(parseYMD(toDate).getTime() + (17 * 3600 - 1) * 1000 + 999);
  }

  return {
    ...(moduleName ? { module: moduleName } : {}),
    ...(action ? { action } : {}),
    ...(severity && ['INFO', 'WARNING', 'ERROR'].includes(severity)
      ? { severity: severity as LogSeverity }
      : {}),
    ...(actorId ? { actorId } : {}),
    ...(departmentId ? { departmentId } : {}),
    ...(pastWeekOnly ? { isPastWeekEdit: true } : {}),
    ...(fromDate || toDate ? { createdAt: dateFilter } : {}),
    ...(search
      ? {
          OR: [
            { summary: { contains: search, mode: 'insensitive' } },
            { actorName: { contains: search, mode: 'insensitive' } },
            { actorEmail: { contains: search, mode: 'insensitive' } },
            { targetLabel: { contains: search, mode: 'insensitive' } },
            { ipAddress: { contains: search, mode: 'insensitive' } },
            { action: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}

router.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const now = new Date();
    const vnToday = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const todayStartUtc = new Date(parseYMD(vnToday).getTime() - 7 * 3600 * 1000);

    const [todayCount, warningCount, pastWeekEditsCount, loginFailedTodayCount, totalCount] =
      await Promise.all([
        prisma.systemLog.count({ where: { createdAt: { gte: todayStartUtc } } }),
        prisma.systemLog.count({ where: { severity: { in: ['WARNING', 'ERROR'] } } }),
        prisma.systemLog.count({ where: { isPastWeekEdit: true } }),
        prisma.systemLog.count({
          where: {
            createdAt: { gte: todayStartUtc },
            action: { in: ['LOGIN_FAILED', 'CADDIE_LOGIN_FAILED'] },
          },
        }),
        prisma.systemLog.count(),
      ]);

    res.json({
      success: true,
      data: {
        todayCount,
        warningCount,
        pastWeekEditsCount,
        loginFailedTodayCount,
        totalCount,
      },
    });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 50));
    const where = buildSystemLogWhere(req.query as Record<string, unknown>);

    const [total, items, distinctModules, distinctActions] = await Promise.all([
      prisma.systemLog.count({ where }),
      prisma.systemLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.systemLog.findMany({
        distinct: ['module'],
        select: { module: true },
        orderBy: { module: 'asc' },
      }),
      prisma.systemLog.findMany({
        distinct: ['action'],
        select: { action: true },
        orderBy: { action: 'asc' },
      }),
    ]);

    res.json({
      success: true,
      data: {
        items: items.map((item) => ({
          ...item,
          createdAt: item.createdAt.toISOString(),
        })),
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        filterOptions: {
          modules: distinctModules.map((m) => m.module),
          actions: distinctActions.map((a) => a.action),
        },
      },
    });
  })
);

router.get(
  '/export',
  asyncHandler(async (req, res) => {
    const where = buildSystemLogWhere(req.query as Record<string, unknown>);
    const items = await prisma.systemLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('System Logs');
    ws.columns = [
      { header: 'Thời gian (VN)', key: 'createdAt', width: 22 },
      { header: 'Mức độ', key: 'severity', width: 12 },
      { header: 'Module', key: 'module', width: 18 },
      { header: 'Hành động', key: 'action', width: 26 },
      { header: 'Người thực hiện', key: 'actorName', width: 24 },
      { header: 'Email', key: 'actorEmail', width: 28 },
      { header: 'Vai trò', key: 'actorRole', width: 20 },
      { header: 'Bộ phận', key: 'departmentCode', width: 16 },
      { header: 'Đối tượng', key: 'targetLabel', width: 28 },
      { header: 'Tóm tắt', key: 'summary', width: 55 },
      { header: 'Sửa tuần cũ', key: 'isPastWeekEdit', width: 14 },
      { header: 'IP', key: 'ipAddress', width: 18 },
    ];

    ws.getRow(1).font = { bold: true };
    for (const item of items) {
      ws.addRow({
        createdAt: formatDateTimeVN(item.createdAt),
        severity: item.severity,
        module: item.module,
        action: item.action,
        actorName: item.actorName ?? '',
        actorEmail: item.actorEmail ?? '',
        actorRole: item.actorRole ?? '',
        departmentCode: item.departmentCode ?? '',
        targetLabel: item.targetLabel ?? '',
        summary: item.summary,
        isPastWeekEdit: item.isPastWeekEdit ? 'Có' : 'Không',
        ipAddress: item.ipAddress ?? '',
      });
    }

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const stamp = new Date().toISOString().slice(0, 10);
    await recordSystemLog({
      req,
      module: 'SYSTEM_LOGS',
      action: 'EXPORT_SYSTEM_LOGS',
      targetLabel: `Export ${items.length} dòng log`,
      summary: `Xuất Excel Nhật ký hệ thống (${items.length} dòng)`,
    });

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="SYSTEM_LOGS_${stamp}.xlsx"`
    );
    res.send(buf);
  })
);

const purgeSchema = z.object({
  olderThanDays: z.coerce.number().int().min(30).max(3650).default(90),
});

router.delete(
  '/purge',
  asyncHandler(async (req, res) => {
    const body = purgeSchema.parse(req.body ?? req.query);
    const cutoff = new Date(Date.now() - body.olderThanDays * 24 * 3600 * 1000);

    const deleted = await prisma.systemLog.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });

    await recordSystemLog({
      req,
      module: 'SYSTEM_LOGS',
      action: 'PURGE_OLD_LOGS',
      severity: 'WARNING',
      targetLabel: `Trước ${cutoff.toISOString().slice(0, 10)}`,
      summary: `Dọn dẹp ${deleted.count} bản ghi System Log cũ hơn ${body.olderThanDays} ngày`,
      metadata: { olderThanDays: body.olderThanDays, deletedCount: deleted.count },
    });

    res.json({
      success: true,
      data: {
        deletedCount: deleted.count,
        olderThanDays: body.olderThanDays,
      },
    });
  })
);

export const systemLogsRouter = router;
