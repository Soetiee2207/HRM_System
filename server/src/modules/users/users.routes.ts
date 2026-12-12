import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { authenticate } from '../../middlewares/auth.middleware';
import { requireAdmin } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';

const router = Router();

router.use(authenticate, requireAdmin);

const createUserSchema = z.object({
  email: z.string().email('Email không hợp lệ.'),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự.'),
  fullName: z.string().min(2, 'Vui lòng nhập họ và tên.'),
  role: z.enum(['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER']).default('DEPARTMENT_MANAGER'),
  departmentId: z.string().uuid().nullable().optional(),
  employeeId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional().default(true),
});

const updateUserSchema = z.object({
  fullName: z.string().min(2).optional(),
  role: z.enum(['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER']).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  employeeId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional(),
});

const resetPasswordSchema = z.object({
  newPassword: z.string().min(6, 'Mật khẩu mới tối thiểu 6 ký tự.'),
});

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
        role: true,
        departmentId: true,
        employeeId: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        department: { select: { id: true, code: true, name: true } },
        employee: { select: { id: true, employeeCode: true, fullName: true } },
      },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    });

    res.json({ success: true, data: users });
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
    const created = await prisma.user.create({
      data: {
        email: body.email.trim().toLowerCase(),
        passwordHash,
        fullName: body.fullName.trim(),
        role: body.role,
        departmentId: body.role === 'ADMIN' ? null : body.departmentId ?? null,
        employeeId: body.employeeId ?? null,
        isActive: body.isActive,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        departmentId: true,
        isActive: true,
        department: { select: { id: true, code: true, name: true } },
      },
    });

    res.status(201).json({ success: true, data: created });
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

    const updated = await prisma.user.update({
      where: { id: targetId },
      data: {
        ...(body.fullName !== undefined ? { fullName: body.fullName.trim() } : {}),
        ...(body.role !== undefined ? { role: body.role } : {}),
        departmentId: nextDepartmentId,
        ...(body.employeeId !== undefined ? { employeeId: body.employeeId } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        departmentId: true,
        isActive: true,
        department: { select: { id: true, code: true, name: true } },
      },
    });

    res.json({ success: true, data: updated });
  })
);

router.patch(
  '/:id/reset-password',
  asyncHandler(async (req, res) => {
    const { newPassword } = resetPasswordSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(newPassword, 10);

    await prisma.user.update({
      where: { id: String(req.params.id) },
      data: { passwordHash },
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
    await prisma.user.delete({ where: { id: targetId } });
    res.json({ success: true, data: { message: 'Đã xóa tài khoản.' } });
  })
);

export const usersRouter = router;
