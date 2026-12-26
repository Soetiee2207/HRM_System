import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { env } from '../../config/env';
import { authenticate, invalidateAuthUserCache } from '../../middlewares/auth.middleware';
import { isAdminOrHR } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { normalizeCaddieNumber } from '../../utils/caddieImport.util';
import { Errors } from '../../utils/errors';
import {
  resolveEffectivePermissions,
  sanitizePermissions,
} from '../../utils/permissions.util';
import { normalizePersonName } from '../../utils/phepNamImport.util';
import { recordSystemLog } from '../../utils/systemLog.util';
import { getActiveWeekNumber, getTodayVN } from '../../utils/week2027.util';
import {
  assertLoginAllowed,
  clearLoginFailures,
  getClientIp,
  recordLoginFailure,
} from '../../middlewares/rateLimit.middleware';

const router = Router();

function ensureCaddiePortalEnabled() {
  if (env.ENABLE_CADDIE_PORTAL !== 'true') {
    throw Errors.forbiddenRole('Cổng đăng nhập Caddie đang tạm đóng.');
  }
}

const loginSchema = z.object({
  email: z.string().email('Email không đúng định dạng.'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu.'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Vui lòng nhập mật khẩu hiện tại.'),
  newPassword: z.string().min(6, 'Mật khẩu mới tối thiểu 6 ký tự.'),
});

const ALLOWED_THEMES = ['emerald', 'rose', 'blue', 'red', 'light', 'dark'] as const;

const updateProfileSchema = z.object({
  nickname: z.string().trim().max(80, 'Biệt danh tối đa 80 ký tự.').nullable().optional(),
  theme: z.enum(ALLOWED_THEMES).optional(),
});

const caddieCheckSchema = z.object({
  caddieNumber: z.string().min(1, 'Vui lòng nhập mã Caddie.').max(20),
});

const caddieLoginSchema = z.object({
  caddieNumber: z.string().min(1, 'Vui lòng nhập mã Caddie.').max(20),
  pin: z.string().regex(/^\d{4}$/, 'Mã PIN phải gồm đúng 4 chữ số.'),
});

const caddieRegisterSchema = z.object({
  caddieNumber: z.string().min(1, 'Vui lòng nhập mã Caddie.').max(20),
  fullName: z.string().min(2, 'Vui lòng nhập họ và tên đầy đủ.').max(150),
  employmentType: z.enum(['FULL_TIME', 'PART_TIME']),
  pin: z.string().regex(/^\d{4}$/, 'Mã PIN phải gồm đúng 4 chữ số.'),
});

const caddiePinSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'Mã PIN phải gồm đúng 4 chữ số.'),
});

const caddieChangePinSchema = z.object({
  currentPin: z.string().regex(/^\d{4}$/, 'Mã PIN hiện tại phải gồm 4 chữ số.'),
  newPin: z.string().regex(/^\d{4}$/, 'Mã PIN mới phải gồm đúng 4 chữ số.'),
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
        employee: {
          select: { id: true, employeeCode: true, caddieNumber: true, employmentType: true },
        },
      },
    });

    if (!user || !user.isActive) {
      recordLoginFailure(clientIp, normalizedEmail);
      await recordSystemLog({
        req,
        actorEmail: normalizedEmail,
        actorName: user?.fullName ?? normalizedEmail,
        actorRole: user?.role ?? null,
        module: 'AUTH',
        action: 'LOGIN_FAILED',
        severity: 'WARNING',
        targetLabel: normalizedEmail,
        summary: `Đăng nhập thất bại (${!user ? 'email không tồn tại' : 'tài khoản đã khóa'}): ${normalizedEmail}`,
      });
      throw Errors.unauthorized('Email hoặc mật khẩu không chính xác.');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      recordLoginFailure(clientIp, normalizedEmail);
      await recordSystemLog({
        req,
        actorId: user.id,
        actorEmail: user.email,
        actorName: user.fullName,
        actorRole: user.role,
        departmentId: user.departmentId,
        departmentCode: user.department?.code ?? null,
        module: 'AUTH',
        action: 'LOGIN_FAILED',
        severity: 'WARNING',
        targetLabel: normalizedEmail,
        summary: `Sai mật khẩu khi đăng nhập: ${normalizedEmail}`,
      });
      throw Errors.unauthorized('Email hoặc mật khẩu không chính xác.');
    }

    clearLoginFailures(clientIp, normalizedEmail);

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await recordSystemLog({
      req,
      actorId: user.id,
      actorEmail: user.email,
      actorName: user.fullName,
      actorRole: user.role,
      departmentId: user.departmentId,
      departmentCode: user.department?.code ?? null,
      module: 'AUTH',
      action: 'LOGIN_SUCCESS',
      targetType: 'User',
      targetId: user.id,
      targetLabel: `${user.fullName} (${user.email})`,
      summary: `Đăng nhập thành công (${user.role})`,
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
          nickname: user.nickname ?? null,
          theme: user.theme || 'emerald',
          role: user.role,
          departmentId: user.departmentId,
          department: user.department,
          useCustomPermissions: user.useCustomPermissions,
          permissions: sanitizePermissions(user.permissions),
          effectivePermissions: resolveEffectivePermissions(
            user.role,
            user.useCustomPermissions,
            user.permissions
          ),
          viewableDepartmentIds: Array.isArray(user.viewableDepartmentIds)
            ? user.viewableDepartmentIds
            : [],
          employeeId: user.employeeId,
          employee: user.employee,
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
          nickname: user.nickname ?? null,
          theme: user.theme || 'emerald',
          role: user.role,
          departmentId: user.departmentId,
          department: user.departmentId
            ? {
                id: user.departmentId,
                code: user.departmentCode,
                name: user.departmentName,
              }
            : null,
          useCustomPermissions: user.useCustomPermissions,
          permissions: user.permissions,
          effectivePermissions: user.effectivePermissions,
          viewableDepartmentIds: user.viewableDepartmentIds,
          employeeId: user.employeeId,
          employee: user.employee,
        },
      },
    });
  })
);

router.get(
  '/profile',
  authenticate,
  asyncHandler(async (req, res) => {
    const dbUser = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        email: true,
        fullName: true,
        nickname: true,
        theme: true,
        role: true,
        isActive: true,
        useCustomPermissions: true,
        permissions: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        departmentId: true,
        department: {
          select: { id: true, code: true, name: true },
        },
        employeeId: true,
        employee: {
          select: {
            id: true,
            employeeCode: true,
            caddieNumber: true,
            fullName: true,
            position: true,
            teamName: true,
            employmentType: true,
            status: true,
            gender: true,
            dateOfBirth: true,
            phone: true,
            email: true,
            nationalId: true,
            address: true,
            joinDate: true,
            contractDate: true,
            annualLeaveBalance: true,
            compOffBalance: true,
            notes: true,
            department: {
              select: { id: true, code: true, name: true },
            },
          },
        },
      },
    });

    if (!dbUser || !dbUser.isActive) {
      throw Errors.unauthorized('Tài khoản không tồn tại hoặc đã bị khóa.');
    }

    res.json({
      success: true,
      data: {
        account: {
          id: dbUser.id,
          email: dbUser.email,
          fullName: dbUser.fullName,
          nickname: dbUser.nickname ?? null,
          theme: dbUser.theme || 'emerald',
          role: dbUser.role,
          isActive: dbUser.isActive,
          lastLoginAt: dbUser.lastLoginAt,
          createdAt: dbUser.createdAt,
          updatedAt: dbUser.updatedAt,
          departmentId: dbUser.departmentId,
          department: dbUser.department,
          useCustomPermissions: dbUser.useCustomPermissions,
          permissions: sanitizePermissions(dbUser.permissions),
          effectivePermissions: resolveEffectivePermissions(
            dbUser.role,
            dbUser.useCustomPermissions,
            dbUser.permissions
          ),
        },
        employee: dbUser.employee
          ? {
              ...dbUser.employee,
              annualLeaveBalance: Number(dbUser.employee.annualLeaveBalance),
              compOffBalance: Number(dbUser.employee.compOffBalance),
            }
          : null,
      },
    });
  })
);

router.patch(
  '/profile',
  authenticate,
  asyncHandler(async (req, res) => {
    const body = updateProfileSchema.parse(req.body);
    const updateData: { nickname?: string | null; theme?: string } = {};

    if (body.nickname !== undefined) {
      updateData.nickname =
        body.nickname && body.nickname.trim().length > 0 ? body.nickname.trim() : null;
    }
    if (body.theme !== undefined) {
      updateData.theme = body.theme;
    }

    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: updateData,
      select: { id: true, fullName: true, nickname: true, theme: true },
    });

    invalidateAuthUserCache(req.user!.id);

    const summaryParts: string[] = [];
    if (body.nickname !== undefined) {
      summaryParts.push(
        updateData.nickname
          ? `biệt danh → "${updateData.nickname}"`
          : 'xóa biệt danh'
      );
    }
    if (body.theme !== undefined) {
      summaryParts.push(`theme → "${body.theme}"`);
    }

    await recordSystemLog({
      req,
      module: 'AUTH',
      action: body.theme !== undefined && body.nickname === undefined
        ? 'UPDATE_PROFILE_THEME'
        : body.nickname !== undefined && body.theme === undefined
          ? 'UPDATE_PROFILE_NICKNAME'
          : 'UPDATE_PROFILE',
      targetType: 'User',
      targetId: updated.id,
      targetLabel: `${updated.fullName} (${req.user!.email})`,
      summary: summaryParts.length > 0
        ? `Cập nhật hồ sơ cá nhân: ${summaryParts.join(', ')}`
        : 'Cập nhật hồ sơ cá nhân',
      metadata: {
        previousNickname: req.user!.nickname ?? null,
        nickname: updated.nickname ?? null,
        previousTheme: req.user!.theme || 'emerald',
        theme: updated.theme || 'emerald',
      },
    });

    res.json({
      success: true,
      data: {
        id: updated.id,
        fullName: updated.fullName,
        nickname: updated.nickname ?? null,
        theme: updated.theme || 'emerald',
      },
    });
  })
);

router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    await recordSystemLog({
      req,
      module: 'AUTH',
      action: 'LOGOUT',
      targetType: 'User',
      targetId: req.user!.id,
      targetLabel: req.user!.email,
      summary: `Đăng xuất tài khoản ${req.user!.email}`,
    });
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

    invalidateAuthUserCache(dbUser.id);

    res.json({ success: true, data: { message: 'Đổi mật khẩu thành công.' } });
  })
);

router.post(
  '/caddie/check',
  asyncHandler(async (req, res) => {
    ensureCaddiePortalEnabled();
    const { caddieNumber } = caddieCheckSchema.parse(req.body);
    const normCad = normalizeCaddieNumber(caddieNumber);
    const emp = await prisma.employee.findUnique({
      where: { caddieNumber: normCad },
      include: { user: { select: { id: true, isActive: true } } },
    });

    if (!emp || emp.status !== 'ACTIVE') {
      return res.json({
        success: true,
        data: {
          caddieNumber: normCad,
          exists: false,
          isRegistered: false,
        },
      });
    }

    return res.json({
      success: true,
      data: {
        caddieNumber: normCad,
        exists: true,
        isRegistered: Boolean(emp.user),
      },
    });
  })
);

router.post(
  '/caddie/register',
  asyncHandler(async (req, res) => {
    ensureCaddiePortalEnabled();
    const body = caddieRegisterSchema.parse(req.body);
    const normCad = normalizeCaddieNumber(body.caddieNumber);
    const rateKey = `caddie-reg:${normCad}`;
    const clientIp = getClientIp(req);

    assertLoginAllowed(clientIp, rateKey);

    const emp = await prisma.employee.findUnique({
      where: { caddieNumber: normCad },
      include: {
        department: { select: { id: true, code: true, name: true } },
        user: { select: { id: true } },
      },
    });

    if (!emp || emp.status !== 'ACTIVE') {
      recordLoginFailure(clientIp, rateKey);
      throw Errors.validation(`Không tìm thấy Mã Caddie #${normCad} đang hoạt động trong hệ thống nhân sự.`);
    }

    if (emp.user) {
      throw Errors.conflict(
        `Mã Caddie #${normCad} đã đăng ký tài khoản rồi. Vui lòng chuyển sang tab Đăng nhập bằng mã PIN (hoặc báo Quản lý/HCNS đặt lại PIN nếu quên).`
      );
    }

    const nameMatches = normalizePersonName(emp.fullName) === normalizePersonName(body.fullName);
    const typeMatches = emp.employmentType === body.employmentType;
    if (!nameMatches || !typeMatches) {
      recordLoginFailure(clientIp, rateKey);
      throw Errors.validation(
        'Thông tin Họ tên hoặc Loại hình (Full-time / Part-time) chưa khớp với hồ sơ nhân sự. Vui lòng kiểm tra lại.'
      );
    }

    clearLoginFailures(clientIp, rateKey);

    const email = `caddie-${normCad.toLowerCase()}@damvacgolf.local`;
    const passwordHash = await bcrypt.hash(body.pin, 10);

    const createdUser = await prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: emp.fullName,
        role: 'CADDIE',
        departmentId: emp.departmentId,
        employeeId: emp.id,
        isActive: true,
        lastLoginAt: new Date(),
      },
    });

    await recordSystemLog({
      req,
      actorId: createdUser.id,
      actorEmail: createdUser.email,
      actorName: createdUser.fullName,
      actorRole: 'CADDIE',
      departmentId: emp.departmentId,
      departmentCode: emp.department.code,
      module: 'AUTH',
      action: 'CADDIE_REGISTER',
      targetType: 'User',
      targetId: createdUser.id,
      targetLabel: `Caddie #${normCad} — ${emp.fullName}`,
      summary: `Caddie #${normCad} (${emp.fullName}) kích hoạt tài khoản tự phục vụ`,
    });

    const accessToken = jwt.sign(
      { sub: createdUser.id, role: createdUser.role, departmentId: createdUser.departmentId },
      env.JWT_SECRET,
      { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
    );

    const serverToday = getTodayVN();
    res.status(201).json({
      success: true,
      data: {
        accessToken,
        serverToday,
        activeWeekNumber: getActiveWeekNumber(serverToday, 2027),
        isDefaultPassword: false,
        user: {
          id: createdUser.id,
          email: createdUser.email,
          fullName: createdUser.fullName,
          nickname: createdUser.nickname ?? null,
          theme: createdUser.theme || 'emerald',
          role: createdUser.role,
          departmentId: createdUser.departmentId,
          department: emp.department,
          useCustomPermissions: createdUser.useCustomPermissions,
          permissions: sanitizePermissions(createdUser.permissions),
          effectivePermissions: resolveEffectivePermissions(
            createdUser.role,
            createdUser.useCustomPermissions,
            createdUser.permissions
          ),
          employeeId: emp.id,
          employee: {
            id: emp.id,
            employeeCode: emp.employeeCode,
            caddieNumber: emp.caddieNumber,
            employmentType: emp.employmentType,
          },
        },
      },
    });
  })
);

router.post(
  '/caddie/login',
  asyncHandler(async (req, res) => {
    ensureCaddiePortalEnabled();
    const body = caddieLoginSchema.parse(req.body);
    const normCad = normalizeCaddieNumber(body.caddieNumber);
    const rateKey = `caddie-login:${normCad}`;
    const clientIp = getClientIp(req);

    assertLoginAllowed(clientIp, rateKey);

    const emp = await prisma.employee.findUnique({
      where: { caddieNumber: normCad },
      include: {
        department: { select: { id: true, code: true, name: true } },
        user: true,
      },
    });

    if (!emp || emp.status !== 'ACTIVE' || !emp.user || !emp.user.isActive) {
      recordLoginFailure(clientIp, rateKey);
      await recordSystemLog({
        req,
        actorEmail: `caddie-${normCad.toLowerCase()}`,
        actorName: emp?.fullName ?? `Caddie #${normCad}`,
        actorRole: 'CADDIE',
        module: 'AUTH',
        action: 'CADDIE_LOGIN_FAILED',
        severity: 'WARNING',
        targetLabel: `Caddie #${normCad}`,
        summary: `Caddie #${normCad} đăng nhập thất bại (chưa kích hoạt hoặc sai mã)`,
      });
      throw Errors.unauthorized(
        'Mã Caddie chưa đăng ký tài khoản hoặc mã PIN chưa chính xác.'
      );
    }

    const valid = await bcrypt.compare(body.pin, emp.user.passwordHash);
    if (!valid) {
      recordLoginFailure(clientIp, rateKey);
      await recordSystemLog({
        req,
        actorId: emp.user.id,
        actorEmail: emp.user.email,
        actorName: emp.user.fullName,
        actorRole: 'CADDIE',
        departmentId: emp.departmentId,
        departmentCode: emp.department.code,
        module: 'AUTH',
        action: 'CADDIE_LOGIN_FAILED',
        severity: 'WARNING',
        targetLabel: `Caddie #${normCad}`,
        summary: `Caddie #${normCad} nhập sai mã PIN`,
      });
      throw Errors.unauthorized('Mã Caddie hoặc mã PIN không chính xác.');
    }

    clearLoginFailures(clientIp, rateKey);

    await prisma.user.update({
      where: { id: emp.user.id },
      data: { lastLoginAt: new Date() },
    });

    await recordSystemLog({
      req,
      actorId: emp.user.id,
      actorEmail: emp.user.email,
      actorName: emp.user.fullName,
      actorRole: 'CADDIE',
      departmentId: emp.departmentId,
      departmentCode: emp.department.code,
      module: 'AUTH',
      action: 'CADDIE_LOGIN_SUCCESS',
      targetType: 'User',
      targetId: emp.user.id,
      targetLabel: `Caddie #${normCad} — ${emp.fullName}`,
      summary: `Caddie #${normCad} (${emp.fullName}) đăng nhập thành công`,
    });

    const accessToken = jwt.sign(
      { sub: emp.user.id, role: emp.user.role, departmentId: emp.user.departmentId },
      env.JWT_SECRET,
      { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
    );

    const serverToday = getTodayVN();
    res.json({
      success: true,
      data: {
        accessToken,
        serverToday,
        activeWeekNumber: getActiveWeekNumber(serverToday, 2027),
        isDefaultPassword: false,
        user: {
          id: emp.user.id,
          email: emp.user.email,
          fullName: emp.user.fullName,
          nickname: emp.user.nickname ?? null,
          theme: emp.user.theme || 'emerald',
          role: emp.user.role,
          departmentId: emp.user.departmentId,
          department: emp.department,
          useCustomPermissions: emp.user.useCustomPermissions,
          permissions: sanitizePermissions(emp.user.permissions),
          effectivePermissions: resolveEffectivePermissions(
            emp.user.role,
            emp.user.useCustomPermissions,
            emp.user.permissions
          ),
          employeeId: emp.id,
          employee: {
            id: emp.id,
            employeeCode: emp.employeeCode,
            caddieNumber: emp.caddieNumber,
            employmentType: emp.employmentType,
          },
        },
      },
    });
  })
);

router.patch(
  '/caddie/change-pin',
  authenticate,
  asyncHandler(async (req, res) => {
    ensureCaddiePortalEnabled();
    if (req.user!.role !== 'CADDIE') {
      throw Errors.forbiddenRole('Chỉ tài khoản Caddie mới dùng chức năng đổi PIN này.');
    }
    const body = caddieChangePinSchema.parse(req.body);
    const dbUser = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!dbUser) throw Errors.unauthorized();

    const valid = await bcrypt.compare(body.currentPin, dbUser.passwordHash);
    if (!valid) {
      throw Errors.validation('Mã PIN hiện tại không chính xác.');
    }

    const passwordHash = await bcrypt.hash(body.newPin, 10);
    await prisma.user.update({
      where: { id: dbUser.id },
      data: { passwordHash },
    });

    invalidateAuthUserCache(dbUser.id);

    res.json({ success: true, data: { message: 'Đã đổi mã PIN thành công.' } });
  })
);

router.patch(
  '/caddie/reset-pin/:employeeId',
  authenticate,
  asyncHandler(async (req, res) => {
    const employeeId = String(req.params.employeeId);
    const body = caddiePinSchema.parse(req.body);

    const emp = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { user: true },
    });
    if (!emp || !emp.caddieNumber) {
      throw Errors.notFound('Không tìm thấy hồ sơ Caddie.');
    }

    const allowed =
      isAdminOrHR(req.user!.role) ||
      (req.user!.role === 'DEPARTMENT_MANAGER' && req.user!.departmentId === emp.departmentId);
    if (!allowed) {
      throw Errors.forbiddenRole('Bạn không có quyền đặt lại mã PIN cho Caddie này.');
    }

    const passwordHash = await bcrypt.hash(body.pin, 10);
    const email = `caddie-${emp.caddieNumber.toLowerCase()}@damvacgolf.local`;

    await prisma.user.upsert({
      where: { email },
      update: {
        passwordHash,
        fullName: emp.fullName,
        role: 'CADDIE',
        departmentId: emp.departmentId,
        employeeId: emp.id,
        isActive: true,
      },
      create: {
        email,
        passwordHash,
        fullName: emp.fullName,
        role: 'CADDIE',
        departmentId: emp.departmentId,
        employeeId: emp.id,
        isActive: true,
      },
    });

    await recordSystemLog({
      req,
      module: 'AUTH',
      action: 'CADDIE_PIN_RESET',
      severity: 'WARNING',
      targetType: 'Employee',
      targetId: emp.id,
      targetLabel: `Caddie #${emp.caddieNumber} — ${emp.fullName}`,
      summary: `Đặt lại mã PIN cho Caddie #${emp.caddieNumber} (${emp.fullName})`,
    });

    res.json({
      success: true,
      data: { message: `Đã đặt lại mã PIN mới cho Caddie #${emp.caddieNumber}.` },
    });
  })
);

export const authRouter = router;
