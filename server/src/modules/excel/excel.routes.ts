import { Router } from 'express';
import multer from 'multer';
import { authenticate } from '../../middlewares/auth.middleware';
import { requireAdminOrHR, requireNonCaddie, resolveScopedDepartmentId } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { getActiveWeekNumber, getTodayVN } from '../../utils/week2027.util';
import { generateWeeklyExcelBuffer, importWeeklyExcel } from './excel.service';

const router = Router();
router.use(authenticate, requireNonCaddie);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 }, // 4MB (an toàn trong giới hạn 4.5MB của Vercel Serverless)
});

router.get(
  '/export',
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
  requireAdminOrHR,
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

    res.json({ success: true, data: result });
  })
);

export const excelRouter = router;
