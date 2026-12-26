import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate, invalidateAuthUserCache } from '../../middlewares/auth.middleware';
import { requirePermission } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import {
  getGroupedPermissionCatalog,
  PERMISSION_CATALOG,
  resolveEffectivePermissions,
  sanitizePermissions,
} from '../../utils/permissions.util';
import { recordSystemLog } from '../../utils/systemLog.util';

const router = Router();

router.use(authenticate, requirePermission('users.manage'));

const permissionKeySchema = z.string().min(1).max(80);

const createUserSchema = z.object({
  email: z.string().email('Email không hợp lệ.'),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự.'),
  fullName: z.string().min(2, 'Vui lòng nhập họ và tên.'),
  role: z.enum(['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER']).default('DEPARTMENT_MANAGER'),
  departmentId: z.string().uuid().nullable().optional(),
  employeeId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional().default(true),
  useCustomPermissions: z.boolean().optional().default(false),
  permissions: z.array(permissionKeySchema).optional().default([]),
  viewableDepartmentIds: z.array(z.string().uuid()).optional().default([]),
});

const updateUserSchema = z.object({
  fullName: z.string().min(2).optional(),
  role: z.enum(['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER']).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  employeeId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional(),
  useCustomPermissions: z.boolean().optional(),
  permissions: z.array(permissionKeySchema).optional(),
  viewableDepartmentIds: z.array(z.string().uuid()).optional(),
});

const updatePermissionsSchema = z.object({
  useCustomPermissions: z.boolean(),
  permissions: z.array(permissionKeySchema).default([]),
  viewableDepartmentIds: z.array(z.string().uuid()).optional(),
});

const resetPasswordSchema = z.object({
  newPassword: z.string().min(6, 'Mật khẩu mới tối thiểu 6 ký tự.'),
});

function formatUserAccount<
  T extends {
    role: 'ADMIN' | 'HR_MANAGER' | 'DEPARTMENT_MANAGER' | 'CADDIE';
    useCustomPermissions: boolean;
    permissions: string[];
    viewableDepartmentIds?: string[];
  },
>(user: T) {
  return {
    ...user,
    permissions: sanitizePermissions(user.permissions),
    viewableDepartmentIds: Array.isArray(user.viewableDepartmentIds)
      ? Array.from(new Set(user.viewableDepartmentIds))
      : [],
    effectivePermissions: resolveEffectivePermissions(
      user.role,
      user.useCustomPermissions,
      user.permissions
    ),
  };
}

router.get(
  '/permissions-catalog',
  asyncHandler(async (_req, res) => {
    res.json({
      success: true,
      data: {
        groups: getGroupedPermissionCatalog(),
        items: PERMISSION_CATALOG,
      },
    });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const departmentId = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const role = typeof req.query.role === 'string' ? req.query.role : undefined;

    const users = await prisma.user.findMany({
      where: {
        ...(departmentId ? { departmentId } : {}),
        ...(role === 'ADMIN' || role === 'HR_MANAGER' || role === 'DEPARTMENT_MANAGER' ? { role } : {}),
        ...(search
          ? {
              OR: [
                { email: { contains: search, mode: 'insensitive' } },
                { fullName: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        nickname: true,
        role: true,
        departmentId: true,
        employeeId: true,
        isActive: true,
        useCustomPermissions: true,
        permissions: true,
        viewableDepartmentIds: true,
        lastLoginAt: true,
        createdAt: true,
        department: { select: { id: true, code: true, name: true } },
        employee: { select: { id: true, employeeCode: true, fullName: true } },
      },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    });

    res.json({ success: true, data: users.map(formatUserAccount) });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = createUserSchema.parse(req.body);
    if (body.role === 'DEPARTMENT_MANAGER' && !body.departmentId) {
      throw Errors.validation('Tài khoản Trưởng bộ phận bắt buộc phải chọn Bộ phận phụ trách.');
    }

    const passwordHash = await bcrypt.hash(body.password, 10);
    const useCustom = body.role === 'ADMIN' ? false : body.useCustomPermissions;
    const sanitizedPerms = useCustom ? sanitizePermissions(body.permissions) : [];
    const nextViewableDeptIds =
      useCustom && sanitizedPerms.includes('schedules.view_other_depts')
        ? Array.from(new Set(body.viewableDepartmentIds)).filter(
            (id) => id !== (body.departmentId ?? null)
          )
        : [];

    const created = await prisma.user.create({
      data: {
        email: body.email.trim().toLowerCase(),
        passwordHash,
        fullName: body.fullName.trim(),
        role: body.role,
        departmentId: body.role === 'ADMIN' ? null : body.departmentId ?? null,
        employeeId: body.employeeId ?? null,
        isActive: body.isActive,
        useCustomPermissions: useCustom,
        permissions: sanitizedPerms,
        viewableDepartmentIds: nextViewableDeptIds,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        nickname: true,
        role: true,
        departmentId: true,
        isActive: true,
        useCustomPermissions: true,
        permissions: true,
        viewableDepartmentIds: true,
        lastLoginAt: true,
        createdAt: true,
        department: { select: { id: true, code: true, name: true } },
      },
    });

    await recordSystemLog({
      req,
      module: 'USERS',
      action: 'CREATE_USER',
      targetType: 'User',
      targetId: created.id,
      targetLabel: `${created.fullName} (${created.email})`,
      summary: `Tạo tài khoản ${created.email} — Vai trò ${created.role}`,
      metadata: {
        role: created.role,
        departmentCode: created.department?.code ?? null,
        useCustomPermissions: created.useCustomPermissions,
        permissionsCount: created.useCustomPermissions
          ? sanitizedPerms.length
          : resolveEffectivePermissions(created.role).length,
      },
    });

    res.status(201).json({ success: true, data: formatUserAccount(created) });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const body = updateUserSchema.parse(req.body);
    const targetId = String(req.params.id);

    const existing = await prisma.user.findUnique({ where: { id: targetId } });
    if (!existing) throw Errors.notFound('Không tìm thấy tài khoản.');

    if (targetId === req.user!.id && body.isActive === false) {
      throw Errors.validation('Không thể tự khóa tài khoản Admin đang đăng nhập.');
    }

    const nextRole = body.role ?? existing.role;
    const nextDepartmentId =
      nextRole === 'ADMIN'
        ? null
        : body.departmentId !== undefined
          ? body.departmentId
          : existing.departmentId;

    if (nextRole === 'DEPARTMENT_MANAGER' && !nextDepartmentId) {
      throw Errors.validation('Tài khoản Bộ phận bắt buộc phải gán Bộ phận phụ trách.');
    }

    const nextUseCustom =
      nextRole === 'ADMIN'
        ? false
        : body.useCustomPermissions !== undefined
          ? body.useCustomPermissions
          : existing.useCustomPermissions;
    const nextPerms =
      nextRole === 'ADMIN'
        ? []
        : body.permissions !== undefined
          ? sanitizePermissions(body.permissions)
          : existing.permissions;
    const rawViewable =
      body.viewableDepartmentIds !== undefined
        ? body.viewableDepartmentIds
        : existing.viewableDepartmentIds;
    const nextViewableDeptIds =
      nextRole === 'ADMIN'
        ? []
        : nextUseCustom && nextPerms.includes('schedules.view_other_depts')
          ? Array.from(new Set(rawViewable)).filter((id) => id !== nextDepartmentId)
          : [];

    const updated = await prisma.user.update({
      where: { id: targetId },
      data: {
        ...(body.fullName !== undefined ? { fullName: body.fullName.trim() } : {}),
        ...(body.role !== undefined ? { role: body.role } : {}),
        departmentId: nextDepartmentId,
        ...(body.employeeId !== undefined ? { employeeId: body.employeeId } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        useCustomPermissions: nextUseCustom,
        permissions: nextPerms,
        viewableDepartmentIds: nextViewableDeptIds,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        nickname: true,
        role: true,
        departmentId: true,
        isActive: true,
        useCustomPermissions: true,
        permissions: true,
        viewableDepartmentIds: true,
        lastLoginAt: true,
        createdAt: true,
        department: { select: { id: true, code: true, name: true } },
      },
    });

    invalidateAuthUserCache(targetId);

    await recordSystemLog({
      req,
      module: 'USERS',
      action:
        body.isActive !== undefined && body.isActive !== existing.isActive
          ? body.isActive
            ? 'UNLOCK_USER'
            : 'LOCK_USER'
          : 'UPDATE_USER',
      severity: body.isActive === false ? 'WARNING' : 'INFO',
      targetType: 'User',
      targetId: updated.id,
      targetLabel: `${updated.fullName} (${updated.email})`,
      summary: `Cập nhật tài khoản ${updated.email} (${updated.role})`,
      metadata: {
        before: {
          role: existing.role,
          departmentId: existing.departmentId,
          isActive: existing.isActive,
          useCustomPermissions: existing.useCustomPermissions,
        },
        after: {
          role: updated.role,
          departmentId: updated.departmentId,
          isActive: updated.isActive,
          useCustomPermissions: updated.useCustomPermissions,
        },
      },
    });

    res.json({ success: true, data: formatUserAccount(updated) });
  })
);

router.patch(
  '/:id/permissions',
  asyncHandler(async (req, res) => {
    const body = updatePermissionsSchema.parse(req.body);
    const targetId = String(req.params.id);

    const existing = await prisma.user.findUnique({ where: { id: targetId } });
    if (!existing) throw Errors.notFound('Không tìm thấy tài khoản.');

    if (existing.role === 'ADMIN') {
      throw Errors.validation('Tài khoản Admin mặc định có toàn quyền hệ thống, không thể thu hẹp.');
    }

    const sanitizedPerms = body.useCustomPermissions
      ? sanitizePermissions(body.permissions)
      : [];
    const nextViewableDeptIds =
      body.useCustomPermissions && sanitizedPerms.includes('schedules.view_other_depts')
        ? Array.from(
            new Set(
              body.viewableDepartmentIds !== undefined
                ? body.viewableDepartmentIds
                : existing.viewableDepartmentIds
            )
          ).filter((id) => id !== existing.departmentId)
        : [];

    const updated = await prisma.user.update({
      where: { id: targetId },
      data: {
        useCustomPermissions: body.useCustomPermissions,
        permissions: sanitizedPerms,
        viewableDepartmentIds: nextViewableDeptIds,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        nickname: true,
        role: true,
        departmentId: true,
        isActive: true,
        useCustomPermissions: true,
        permissions: true,
        viewableDepartmentIds: true,
        lastLoginAt: true,
        createdAt: true,
        department: { select: { id: true, code: true, name: true } },
      },
    });

    invalidateAuthUserCache(targetId);

    await recordSystemLog({
      req,
      module: 'USERS',
      action: 'UPDATE_PERMISSIONS',
      severity: 'WARNING',
      targetType: 'User',
      targetId: updated.id,
      targetLabel: `${updated.fullName} (${updated.email})`,
      summary: updated.useCustomPermissions
        ? `Phân quyền tùy chỉnh cho ${updated.email}: ${sanitizedPerms.length} quyền`
        : `Khôi phục quyền mặc định theo vai trò ${updated.role} cho ${updated.email}`,
      metadata: {
        previousUseCustom: existing.useCustomPermissions,
        previousPermissions: existing.permissions,
        previousViewableDepartmentIds: existing.viewableDepartmentIds,
        useCustomPermissions: updated.useCustomPermissions,
        permissions: sanitizedPerms,
        viewableDepartmentIds: nextViewableDeptIds,
      },
    });

    res.json({ success: true, data: formatUserAccount(updated) });
  })
);

router.patch(
  '/:id/reset-password',
  asyncHandler(async (req, res) => {
    const { newPassword } = resetPasswordSchema.parse(req.body);
    const targetId = String(req.params.id);
    const passwordHash = await bcrypt.hash(newPassword, 10);

    const updated = await prisma.user.update({
      where: { id: targetId },
      data: { passwordHash },
      select: { id: true, email: true, fullName: true },
    });

    await recordSystemLog({
      req,
      module: 'USERS',
      action: 'RESET_PASSWORD',
      severity: 'WARNING',
      targetType: 'User',
      targetId: updated.id,
      targetLabel: `${updated.fullName} (${updated.email})`,
      summary: `Đặt lại mật khẩu cho tài khoản ${updated.email}`,
    });

    res.json({ success: true, data: { message: 'Đặt lại mật khẩu thành công.' } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const targetId = String(req.params.id);
    if (targetId === req.user!.id) {
      throw Errors.validation('Không thể tự xóa tài khoản Admin đang đăng nhập.');
    }
    const existing = await prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true, email: true, fullName: true, role: true },
    });
    if (!existing) throw Errors.notFound('Không tìm thấy tài khoản.');

    await prisma.user.delete({ where: { id: targetId } });

    invalidateAuthUserCache(targetId);

    await recordSystemLog({
      req,
      module: 'USERS',
      action: 'DELETE_USER',
      severity: 'WARNING',
      targetType: 'User',
      targetId: existing.id,
      targetLabel: `${existing.fullName} (${existing.email})`,
      summary: `Xóa tài khoản ${existing.email} (${existing.role})`,
    });

    res.json({ success: true, data: { message: 'Đã xóa tài khoản.' } });
  })
);

export const usersRouter = router;
