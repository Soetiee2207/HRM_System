import { Router } from 'express';
import multer from 'multer';
import { authenticate } from '../../middlewares/auth.middleware';
import { requireNonCaddie, requirePermission, resolveScopedDepartmentId } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { recordSystemLog } from '../../utils/systemLog.util';
import { getActiveWeekNumber, getTodayVN, getWeekByNumber } from '../../utils/week2027.util';
import { generateWeeklyExcelBuffer, importWeeklyExcel } from './excel.service';
import {
  emitBdScheduleRangeAfterMutation,
  getBotBdDepartmentCode,
} from '../integrations/bot-bd-sync.service';
import { prisma } from '../../config/db';

const router = Router();
router.use(authenticate, requireNonCaddie);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 }, // 4MB (an toàn trong giới hạn 4.5MB của Vercel Serverless)
});

router.get(
  '/export',
  requirePermission('schedules.excel_io'),
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const weekNumber = req.query.week
      ? Number(req.query.week)
      : getActiveWeekNumber(getTodayVN(), year);
    const requestedDeptId = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);

    const { buffer, filename } = await generateWeeklyExcelBuffer({
      year,
      weekNumber,
      departmentId: scopedDeptId,
    });

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  })
);

router.post(
  '/import',
  requirePermission('schedules.excel_io'),
  requirePermission('schedules.edit_all_depts'),
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw Errors.validation('Vui lòng chọn file Excel (.xlsx).');
    }

    const year = Number(req.body.year) || 2027;
    const weekNumber = Number(req.body.weekNumber) || 1;
    const dryRun = req.body.dryRun === 'true' || req.body.dryRun === true;

    const result = await importWeeklyExcel({
      buffer: req.file.buffer,
      year,
      weekNumber,
      dryRun,
      userId: req.user!.id,
    });

    if (!dryRun) {
      await recordSystemLog({
        req,
        module: 'SCHEDULES',
        action: 'EXCEL_IMPORT',
        targetType: 'WeekSchedule',
        targetId: `${year}-W${weekNumber}`,
        targetLabel: `Tuần ${weekNumber}/${year}`,
        summary: `Import Excel lịch làm việc Tuần ${weekNumber}/${year} (${req.file.originalname})`,
      });
      const weekInfo = getWeekByNumber(weekNumber, year);
      if (weekInfo) {
        const bdEmps = await prisma.employee.findMany({
          where: { department: { code: getBotBdDepartmentCode() } },
          select: { id: true },
        });
        if (bdEmps.length > 0) {
          await emitBdScheduleRangeAfterMutation({
            employeeIds: bdEmps.map((e) => e.id),
            startDate: weekInfo.startDate,
            endDate: weekInfo.endDate,
          });
        }
      }
    }

    res.json({ success: true, data: result });
  })
);

export const excelRouter = router;
