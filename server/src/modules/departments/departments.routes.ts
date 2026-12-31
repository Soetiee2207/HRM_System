import { Router } from 'express';
import { z } from 'zod';
import { ShiftCategory } from '@prisma/client';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { hasPermission, requireNonCaddie, requirePermission, resolveScopedDepartmentId } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { recordSystemLog } from '../../utils/systemLog.util';
import { emitShiftRulesToBotBd } from '../integrations/bot-bd-sync.service';
import { bumpRealtimeTopics } from '../realtime/realtime.service';

const router = Router();
router.use(authenticate, requireNonCaddie);

const createDepartmentSchema = z.object({
  code: z.string().min(2, 'Mã bộ phận tối thiểu 2 ký tự.').max(40),
  name: z.string().min(2, 'Tên bộ phận tối thiểu 2 ký tự.').max(150),
  description: z.string().nullable().optional(),
  extraLunchPerDay: z.coerce.number().int().min(0).max(50).optional().default(0),
  extraDinnerPerDay: z.coerce.number().int().min(0).max(50).optional().default(0),
  sortOrder: z.coerce.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

const updateDepartmentSchema = createDepartmentSchema.partial();

const shiftRuleItemSchema = z.object({
  shiftCode: z.string().min(1).max(40),
  category: z.nativeEnum(ShiftCategory).default('WORK'),
  countsAsWork: z.boolean().default(true),
  workDaysWeight: z.coerce.number().min(0).max(2).default(1),
  countsAsLunch: z.boolean().default(false),
  countsAsDinner: z.boolean().default(false),
  description: z.string().max(255).nullable().optional(),
});

const updateShiftRulesSchema = z.object({
  rules: z.array(shiftRuleItemSchema).min(1),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const scopedDeptId = resolveScopedDepartmentId(req, null);
    const includeInactive =
      req.query.includeInactive === 'true' && hasPermission(req.user, 'departments.manage');

    const departments = await prisma.department.findMany({
      where: {
        ...(scopedDeptId ? { id: scopedDeptId } : {}),
        ...(includeInactive ? {} : { isActive: true }),
      },
      include: {
        _count: {
          select: {
            employees: { where: { status: 'ACTIVE' } },
            managers: true,
          },
        },
        managers: {
          select: { id: true, email: true, fullName: true, isActive: true },
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    res.json({ success: true, data: departments });
  })
);

router.post(
  '/',
  requirePermission('departments.manage'),
  asyncHandler(async (req, res) => {
    const body = createDepartmentSchema.parse(req.body);
    const created = await prisma.department.create({
      data: {
        code: body.code.trim(),
        name: body.name.trim(),
        description: body.description?.trim() || null,
        extraLunchPerDay: body.extraLunchPerDay,
        extraDinnerPerDay: body.extraDinnerPerDay,
        sortOrder: body.sortOrder,
        isActive: body.isActive,
      },
    });
    await recordSystemLog({
      req,
      module: 'DEPARTMENTS',
      action: 'CREATE_DEPARTMENT',
      targetType: 'Department',
      targetId: created.id,
      targetLabel: `${created.code} — ${created.name}`,
      summary: `Tạo bộ phận ${created.code} (${created.name})`,
    });
    res.status(201).json({ success: true, data: created });
  })
);

router.patch(
  '/:id',
  requirePermission('departments.manage'),
  asyncHandler(async (req, res) => {
    const body = updateDepartmentSchema.parse(req.body);
    const isAdmin = req.user!.role === 'ADMIN';
    if (!isAdmin && (body.code !== undefined || body.isActive !== undefined || body.sortOrder !== undefined)) {
      throw Errors.forbiddenRole('Chỉ Admin mới có quyền thay đổi mã, thứ tự hoặc trạng thái hoạt động bộ phận.');
    }
    const updated = await prisma.department.update({
      where: { id: String(req.params.id) },
      data: {
        ...(isAdmin && body.code !== undefined ? { code: body.code.trim() } : {}),
        ...(isAdmin && body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.description !== undefined ? { description: body.description?.trim() || null } : {}),
        ...(body.extraLunchPerDay !== undefined ? { extraLunchPerDay: body.extraLunchPerDay } : {}),
        ...(body.extraDinnerPerDay !== undefined ? { extraDinnerPerDay: body.extraDinnerPerDay } : {}),
        ...(isAdmin && body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
        ...(isAdmin && body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
    });
    await recordSystemLog({
      req,
      module: 'DEPARTMENTS',
      action: 'UPDATE_DEPARTMENT',
      targetType: 'Department',
      targetId: updated.id,
      targetLabel: `${updated.code} — ${updated.name}`,
      summary: `Cập nhật bộ phận ${updated.code} (cơm trưa +${updated.extraLunchPerDay}, tối +${updated.extraDinnerPerDay})`,
    });
    if (body.extraLunchPerDay !== undefined || body.extraDinnerPerDay !== undefined) {
      await emitShiftRulesToBotBd(updated.id, 'MEAL_CONFIG_ONLY');
    }
    void bumpRealtimeTopics(['departments'], {
      actorId: req.user?.id,
      summary: 'DEPARTMENT_UPDATED',
    }).catch(() => undefined);
    res.json({ success: true, data: updated });
  })
);

router.delete(
  '/:id',
  requirePermission('departments.manage'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const empCount = await prisma.employee.count({ where: { departmentId: id } });
    if (empCount > 0) {
      throw Errors.conflict(
        `Không thể xóa bộ phận đang có ${empCount} nhân sự. Hãy chuyển nhân sự sang bộ phận khác hoặc ẩn bộ phận này.`
      );
    }
    const deleted = await prisma.department.delete({ where: { id } });
    await recordSystemLog({
      req,
      module: 'DEPARTMENTS',
      action: 'DELETE_DEPARTMENT',
      severity: 'WARNING',
      targetType: 'Department',
      targetId: id,
      targetLabel: `${deleted.code} — ${deleted.name}`,
      summary: `Xóa bộ phận ${deleted.code} (${deleted.name})`,
    });
    res.json({ success: true, data: { message: 'Đã xóa bộ phận.' } });
  })
);

router.get(
  '/:id/shift-rules',
  asyncHandler(async (req, res) => {
    const deptId = String(req.params.id);
    resolveScopedDepartmentId(req, deptId);

    const rules = await prisma.departmentShiftRule.findMany({
      where: { departmentId: deptId },
      orderBy: [{ sortOrder: 'asc' }, { shiftCode: 'asc' }],
    });

    res.json({
      success: true,
      data: rules.map((r) => ({
        ...r,
        workDaysWeight: Number(r.workDaysWeight),
      })),
    });
  })
);

router.put(
  '/:id/shift-rules',
  requirePermission('departments.manage'),
  asyncHandler(async (req, res) => {
    const deptId = String(req.params.id);
    const { rules } = updateShiftRulesSchema.parse(req.body);

    const dept = await prisma.department.findUnique({ where: { id: deptId } });
    if (!dept) throw Errors.notFound('Không tìm thấy bộ phận.');

    const saved = await prisma.$transaction(async (tx) => {
      await tx.departmentShiftRule.deleteMany({ where: { departmentId: deptId } });
      await tx.departmentShiftRule.createMany({
        data: rules.map((r, idx) => ({
          departmentId: deptId,
          shiftCode: r.shiftCode.trim(),
          category: r.category,
          countsAsWork: r.countsAsWork,
          workDaysWeight: r.workDaysWeight,
          countsAsLunch: r.countsAsLunch,
          countsAsDinner: r.countsAsDinner,
          description: r.description?.trim() || null,
          sortOrder: idx + 1,
        })),
      });
      return tx.departmentShiftRule.findMany({
        where: { departmentId: deptId },
        orderBy: [{ sortOrder: 'asc' }],
      });
    });

    await emitShiftRulesToBotBd(deptId, 'REPLACE_ALL');
    void bumpRealtimeTopics(['departments', 'schedules', 'timesheets', 'leave_ledger'], {
      actorId: req.user?.id,
      summary: 'SHIFT_RULES_UPDATED',
    }).catch(() => undefined);

    res.json({
      success: true,
      data: saved.map((r) => ({ ...r, workDaysWeight: Number(r.workDaysWeight) })),
    });
  })
);

export const departmentsRouter = router;
