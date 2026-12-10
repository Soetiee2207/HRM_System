import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { env } from '../../config/env';
import { authenticate } from '../../middlewares/auth.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { getActiveWeekNumber, getTodayVN } from '../../utils/week2027.util';
import {
  assertLoginAllowed,
  clearLoginFailures,
  getClientIp,
  recordLoginFailure,
} from '../../middlewares/rateLimit.middleware';

const router = Router();

const loginSchema = z.object({
  email: z.string().email('Email không đúng định dạng.'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu.'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Vui lòng nhập mật khẩu hiện tại.'),
  newPassword: z.string().min(6, 'Mật khẩu mới tối thiểu 6 ký tự.'),
});

// Không mở endpoint đăng ký (/register) — hệ thống chỉ dùng tài khoản cấp sẵn hoặc do Admin tạo.
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const normalizedEmail = email.trim().toLowerCase();
    const clientIp = getClientIp(req);

    assertLoginAllowed(clientIp, normalizedEmail);

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: {
        department: {
          select: { id: true, code: true, name: true },
        },
      },
    });

    if (!user || !user.isActive) {
      recordLoginFailure(clientIp, normalizedEmail);
      throw Errors.unauthorized('Email hoặc mật khẩu không chính xác.');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      recordLoginFailure(clientIp, normalizedEmail);
      throw Errors.unauthorized('Email hoặc mật khẩu không chính xác.');
    }

    clearLoginFailures(clientIp, normalizedEmail);

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const accessToken = jwt.sign(
      { sub: user.id, role: user.role, departmentId: user.departmentId },
      env.JWT_SECRET,
      { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
    );

    const serverToday = getTodayVN();
    const defaultAdminPwd = process.env.SEED_ADMIN_PASSWORD || 'Admin@2027';
    const defaultDeptPwd = process.env.SEED_DEPT_PASSWORD || 'Dept@2027';
    const isDefaultPassword =
      password === defaultAdminPwd ||
      password === defaultDeptPwd ||
      password === 'Admin@2027' ||
      password === 'Dept@2027';

    res.json({
      success: true,
      data: {
        accessToken,
        serverToday,
        activeWeekNumber: getActiveWeekNumber(serverToday, 2027),
        isDefaultPassword,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          departmentId: user.departmentId,
          department: user.department,
        },
      },
    });
  })
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const serverToday = getTodayVN();
    const user = req.user!;

    res.json({
      success: true,
      data: {
        serverToday,
        activeWeekNumber: getActiveWeekNumber(serverToday, 2027),
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          departmentId: user.departmentId,
          department: user.departmentId
            ? {
                id: user.departmentId,
                code: user.departmentCode,
                name: user.departmentName,
              }
            : null,
        },
      },
    });
  })
);

router.post(
  '/logout',
  authenticate,
  asyncHandler(async (_req, res) => {
    res.clearCookie('accessToken');
    res.json({ success: true, data: { message: 'Đã đăng xuất.' } });
  })
);

router.patch(
  '/change-password',
  authenticate,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const dbUser = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!dbUser) throw Errors.unauthorized();

    const valid = await bcrypt.compare(currentPassword, dbUser.passwordHash);
    if (!valid) {
      throw Errors.validation('Mật khẩu hiện tại không chính xác.');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: dbUser.id },
      data: { passwordHash },
    });

    res.json({ success: true, data: { message: 'Đổi mật khẩu thành công.' } });
  })
);

export const authRouter = router;
