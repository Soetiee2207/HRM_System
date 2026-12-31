import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { EmployeeStatus, EmploymentType, Gender } from '@prisma/client';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { requireNonCaddie, requirePermission, resolveScopedDepartmentId } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { recordSystemLog } from '../../utils/systemLog.util';
import { parseYMD } from '../../utils/week2027.util';
import { sortEmployeesWithDepartment } from '../../utils/employeeSort.util';
import {
  emitEmployeesToBotBd,
  isBdDepartmentId,
  mapHrmEmployeeToSyncItem,
} from '../integrations/bot-bd-sync.service';

const router = Router();
router.use(authenticate, requireNonCaddie);

const optionalDateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Định dạng ngày YYYY-MM-DD')
  .nullable()
  .optional()
  .or(z.literal(''));

const employeeBaseSchema = z.object({
  employeeCode: z.string().min(2, 'Mã NV tối thiểu 2 ký tự.').max(30),
  caddieNumber: z.string().max(20).nullable().optional(),
  fullName: z.string().min(2, 'Họ và tên tối thiểu 2 ký tự.').max(150),
  departmentId: z.string().uuid('Bộ phận không hợp lệ.'),
  teamName: z.string().max(100).nullable().optional(),
  position: z.string().min(1).max(120).default('Nhân viên'),
  email: z.string().email('Email không hợp lệ.').nullable().optional().or(z.literal('')),
  phone: z.string().max(30).nullable().optional(),
  gender: z.nativeEnum(Gender).nullable().optional(),
  dateOfBirth: optionalDateStr,
  nationalId: z.string().max(30).nullable().optional(),
  address: z.string().nullable().optional(),
  joinDate: optionalDateStr,
  contractDate: optionalDateStr,
  resignDate: optionalDateStr,
  employmentType: z.nativeEnum(EmploymentType).default('FULL_TIME'),
  status: z.nativeEnum(EmployeeStatus).default('ACTIVE'),
  includeInLunch: z.boolean().default(true),
  includeInDinner: z.boolean().default(true),
  compOffBalance: z.coerce.number().min(0).default(0),
  annualLeaveBalance: z.coerce.number().min(0).default(0),
  sortOrder: z.coerce.number().int().min(0).default(0),
  notes: z.string().nullable().optional(),
});

const createEmployeeSchema = employeeBaseSchema.extend({
  createAccount: z
    .object({
      email: z.string().email('Email tài khoản không hợp lệ.'),
      password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự.'),
      role: z.enum(['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER']).default('DEPARTMENT_MANAGER'),
    })
    .nullable()
    .optional(),
});

const updateEmployeeSchema = employeeBaseSchema.partial();

router.get(
  '/',
  requirePermission('employees.view'),
  asyncHandler(async (req, res) => {
    const requestedDeptId = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const scopedDeptId = resolveScopedDepartmentId(req, requestedDeptId);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const employmentType =
      typeof req.query.employmentType === 'string' ? req.query.employmentType : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const employees = await prisma.employee.findMany({
      where: {
        ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
        ...(status && Object.values(EmployeeStatus).includes(status as EmployeeStatus)
          ? { status: status as EmployeeStatus }
          : {}),
        ...(employmentType &&
        Object.values(EmploymentType).includes(employmentType as EmploymentType)
          ? { employmentType: employmentType as EmploymentType }
          : {}),
        ...(search
          ? {
              OR: [
                { employeeCode: { contains: search, mode: 'insensitive' } },
                { caddieNumber: { contains: search, mode: 'insensitive' } },
                { fullName: { contains: search, mode: 'insensitive' } },
                { position: { contains: search, mode: 'insensitive' } },
                { teamName: { contains: search, mode: 'insensitive' } },
                { phone: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        department: { select: { id: true, code: true, name: true, sortOrder: true } },
        user: { select: { id: true, email: true, role: true, isActive: true } },
      },
      orderBy: [
        { department: { sortOrder: 'asc' } },
        { sortOrder: 'asc' },
        { employeeCode: 'asc' },
      ],
    });

    const sortedEmployees = sortEmployeesWithDepartment(employees);

    res.json({
      success: true,
      data: sortedEmployees.map((e) => ({
        ...e,
        compOffBalance: Number(e.compOffBalance),
        annualLeaveBalance: Number(e.annualLeaveBalance),
      })),
    });
  })
);

const reorderSchema = z.object({
  departmentId: z.string().uuid(),
  orderedEmployeeIds: z.array(z.string().uuid()).min(1),
});

router.patch(
  '/reorder',
  requirePermission('employees.manage'),
  asyncHandler(async (req, res) => {
    const body = reorderSchema.parse(req.body);
    await prisma.$transaction(
      body.orderedEmployeeIds.map((empId, idx) =>
        prisma.employee.updateMany({
          where: { id: empId, departmentId: body.departmentId },
          data: { sortOrder: idx + 1 },
        })
      )
    );
    if (await isBdDepartmentId(body.departmentId)) {
      const reordered = await prisma.employee.findMany({
        where: { id: { in: body.orderedEmployeeIds }, departmentId: body.departmentId },
      });
      await emitEmployeesToBotBd(reordered.map((e) => mapHrmEmployeeToSyncItem(e)));
    }
    res.json({ success: true, data: { updated: body.orderedEmployeeIds.length } });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const employee = await prisma.employee.findUnique({
      where: { id: String(req.params.id) },
      include: {
        department: { select: { id: true, code: true, name: true } },
        user: { select: { id: true, email: true, role: true, isActive: true } },
      },
    });
    if (!employee) throw Errors.notFound('Không tìm thấy nhân sự.');

    resolveScopedDepartmentId(req, employee.departmentId);

    res.json({
      success: true,
      data: {
        ...employee,
        compOffBalance: Number(employee.compOffBalance),
        annualLeaveBalance: Number(employee.annualLeaveBalance),
      },
    });
  })
);

router.post(
  '/',
  requirePermission('employees.manage'),
  asyncHandler(async (req, res) => {
    const body = createEmployeeSchema.parse(req.body);
    if (body.createAccount?.role === 'ADMIN' && req.user!.role !== 'ADMIN') {
      throw Errors.forbiddenRole('Chỉ Admin mới có quyền cấp tài khoản Admin.');
    }

    const created = await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.create({
        data: {
          employeeCode: body.employeeCode.trim().toUpperCase(),
          caddieNumber: body.caddieNumber?.trim().toUpperCase() || null,
          fullName: body.fullName.trim(),
          departmentId: body.departmentId,
          teamName: body.teamName?.trim() || null,
          position: body.position.trim(),
          email: body.email?.trim() || null,
          phone: body.phone?.trim() || null,
          gender: body.gender ?? null,
          dateOfBirth: body.dateOfBirth ? parseYMD(body.dateOfBirth) : null,
          nationalId: body.nationalId?.trim() || null,
          address: body.address?.trim() || null,
          joinDate: body.joinDate ? parseYMD(body.joinDate) : new Date(),
          contractDate: body.contractDate ? parseYMD(body.contractDate) : null,
          resignDate: body.resignDate ? parseYMD(body.resignDate) : null,
          employmentType: body.employmentType,
          status: body.status,
          includeInLunch: body.includeInLunch,
          includeInDinner: body.includeInDinner,
          compOffBalance: body.compOffBalance,
          annualLeaveBalance: body.annualLeaveBalance,
          sortOrder: body.sortOrder,
          notes: body.notes?.trim() || null,
        },
        include: {
          department: { select: { id: true, code: true, name: true } },
        },
      });

      if (body.createAccount) {
        const passwordHash = await bcrypt.hash(body.createAccount.password, 10);
        await tx.user.create({
          data: {
            email: body.createAccount.email.trim().toLowerCase(),
            passwordHash,
            fullName: emp.fullName,
            role: body.createAccount.role,
            departmentId: body.createAccount.role === 'ADMIN' ? null : emp.departmentId,
            employeeId: emp.id,
            isActive: true,
          },
        });
      }

      return emp;
    });

    if (await isBdDepartmentId(created.departmentId)) {
      await emitEmployeesToBotBd([mapHrmEmployeeToSyncItem(created)]);
    }

    res.status(201).json({
      success: true,
      data: {
        ...created,
        compOffBalance: Number(created.compOffBalance),
        annualLeaveBalance: Number(created.annualLeaveBalance),
      },
    });
    void recordSystemLog({
      req,
      module: 'EMPLOYEES',
      action: 'CREATE_EMPLOYEE',
      targetType: 'Employee',
      targetId: created.id,
      targetLabel: `${created.fullName} (${created.employeeCode})`,
      summary: `Thêm hồ sơ nhân sự ${created.fullName} (${created.employeeCode}) — ${created.department.code}`,
    });
  })
);

router.patch(
  '/:id',
  requirePermission('employees.manage'),
  asyncHandler(async (req, res) => {
    const body = updateEmployeeSchema.parse(req.body);
    const empId = String(req.params.id);
    const previous = await prisma.employee.findUnique({ where: { id: empId } });
    const updated = await prisma.employee.update({
      where: { id: empId },
      data: {
        ...(body.employeeCode !== undefined ? { employeeCode: body.employeeCode.trim().toUpperCase() } : {}),
        ...(body.caddieNumber !== undefined
          ? { caddieNumber: body.caddieNumber?.trim().toUpperCase() || null }
          : {}),
        ...(body.fullName !== undefined ? { fullName: body.fullName.trim() } : {}),
        ...(body.departmentId !== undefined ? { departmentId: body.departmentId } : {}),
        ...(body.teamName !== undefined ? { teamName: body.teamName?.trim() || null } : {}),
        ...(body.position !== undefined ? { position: body.position.trim() } : {}),
        ...(body.email !== undefined ? { email: body.email?.trim() || null } : {}),
        ...(body.phone !== undefined ? { phone: body.phone?.trim() || null } : {}),
        ...(body.gender !== undefined ? { gender: body.gender } : {}),
        ...(body.dateOfBirth !== undefined
          ? { dateOfBirth: body.dateOfBirth ? parseYMD(body.dateOfBirth) : null }
          : {}),
        ...(body.nationalId !== undefined ? { nationalId: body.nationalId?.trim() || null } : {}),
        ...(body.address !== undefined ? { address: body.address?.trim() || null } : {}),
        ...(body.joinDate !== undefined && body.joinDate ? { joinDate: parseYMD(body.joinDate) } : {}),
        ...(body.contractDate !== undefined
          ? { contractDate: body.contractDate ? parseYMD(body.contractDate) : null }
          : {}),
        ...(body.resignDate !== undefined
          ? { resignDate: body.resignDate ? parseYMD(body.resignDate) : null }
          : {}),
        ...(body.employmentType !== undefined ? { employmentType: body.employmentType } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.includeInLunch !== undefined ? { includeInLunch: body.includeInLunch } : {}),
        ...(body.includeInDinner !== undefined ? { includeInDinner: body.includeInDinner } : {}),
        ...(body.compOffBalance !== undefined ? { compOffBalance: body.compOffBalance } : {}),
        ...(body.annualLeaveBalance !== undefined ? { annualLeaveBalance: body.annualLeaveBalance } : {}),
        ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
        ...(body.notes !== undefined ? { notes: body.notes?.trim() || null } : {}),
      },
      include: {
        department: { select: { id: true, code: true, name: true } },
        user: { select: { id: true, email: true, role: true, isActive: true } },
      },
    });

    await recordSystemLog({
      req,
      module: 'EMPLOYEES',
      action: 'UPDATE_EMPLOYEE',
      targetType: 'Employee',
      targetId: updated.id,
      targetLabel: `${updated.fullName} (${updated.employeeCode})`,
      summary: `Cập nhật hồ sơ nhân sự ${updated.fullName} (${updated.employeeCode}) — ${updated.department.code}`,
    });

    const wasBd = previous ? await isBdDepartmentId(previous.departmentId) : false;
    const isNowBd = await isBdDepartmentId(updated.departmentId);
    if (isNowBd) {
      await emitEmployeesToBotBd([
        mapHrmEmployeeToSyncItem(updated, {
          previousEmployeeCode:
            previous && previous.employeeCode !== updated.employeeCode
              ? previous.employeeCode
              : null,
        }),
      ]);
    } else if (wasBd && !isNowBd) {
      await emitEmployeesToBotBd([
        mapHrmEmployeeToSyncItem(updated, {
          previousEmployeeCode: previous?.employeeCode ?? null,
          forceInactive: true,
        }),
      ]);
    }

    res.json({
      success: true,
      data: {
        ...updated,
        compOffBalance: Number(updated.compOffBalance),
        annualLeaveBalance: Number(updated.annualLeaveBalance),
      },
    });
  })
);

router.delete(
  '/:id',
  requirePermission('employees.delete'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const hard = req.query.hard === 'true';

    if (hard) {
      if (req.user!.role !== 'ADMIN') {
        throw Errors.forbiddenRole('Chỉ Admin mới có quyền xóa vĩnh viễn nhân sự.');
      }
      const deleted = await prisma.employee.delete({
        where: { id },
      });
      if (await isBdDepartmentId(deleted.departmentId)) {
        await emitEmployeesToBotBd([mapHrmEmployeeToSyncItem(deleted, { deleted: true })]);
      }
      await recordSystemLog({
        req,
        module: 'EMPLOYEES',
        action: 'HARD_DELETE_EMPLOYEE',
        severity: 'WARNING',
        targetType: 'Employee',
        targetId: id,
        targetLabel: `${deleted.fullName} (${deleted.employeeCode})`,
        summary: `Xóa vĩnh viễn hồ sơ nhân sự ${deleted.fullName} (${deleted.employeeCode})`,
      });
      return res.json({ success: true, data: { message: 'Đã xóa vĩnh viễn nhân sự.' } });
    }

    const resigned = await prisma.employee.update({
      where: { id },
      data: { status: 'RESIGNED', resignDate: new Date() },
    });
    if (await isBdDepartmentId(resigned.departmentId)) {
      await emitEmployeesToBotBd([mapHrmEmployeeToSyncItem(resigned)]);
    }
    await recordSystemLog({
      req,
      module: 'EMPLOYEES',
      action: 'SOFT_DELETE_EMPLOYEE',
      severity: 'WARNING',
      targetType: 'Employee',
      targetId: id,
      targetLabel: `${resigned.fullName} (${resigned.employeeCode})`,
      summary: `Chuyển nhân sự ${resigned.fullName} (${resigned.employeeCode}) sang trạng thái Đã nghỉ việc`,
    });
    res.json({ success: true, data: { message: 'Đã chuyển nhân sự sang trạng thái Đã nghỉ việc.' } });
  })
);

export const employeesRouter = router;
