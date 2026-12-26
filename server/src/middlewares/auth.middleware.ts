import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { EmploymentType, Role } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../config/db';
import { Errors } from '../utils/errors';
import { PermissionKey, resolveEffectivePermissions } from '../utils/permissions.util';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  nickname: string | null;
  theme: string;
  role: Role;
  departmentId: string | null;
  departmentCode: string | null;
  departmentName: string | null;
  useCustomPermissions: boolean;
  permissions: PermissionKey[];
  effectivePermissions: PermissionKey[];
  viewableDepartmentIds: string[];
  employeeId: string | null;
  employee: {
    id: string;
    employeeCode: string;
    caddieNumber: string | null;
    employmentType: EmploymentType;
  } | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

interface JwtPayload {
  sub: string;
  role: Role;
  departmentId: string | null;
}

const AUTH_CACHE_TTL_MS = 30 * 1000;
const AUTH_CACHE_MAX_SIZE = 300;
const authUserCache = new Map<string, { user: AuthUser; expiresAt: number }>();

export function invalidateAuthUserCache(userId?: string) {
  if (userId) {
    authUserCache.delete(userId);
    return;
  }
  authUserCache.clear();
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : req.cookies?.accessToken;

    if (!token) {
      throw Errors.unauthorized('Vui lòng đăng nhập để tiếp tục.');
    }

    const decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    const cached = authUserCache.get(decoded.sub);
    if (cached && cached.expiresAt > Date.now()) {
      req.user = cached.user;
      return next();
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      include: {
        department: { select: { id: true, code: true, name: true } },
        employee: {
          select: { id: true, employeeCode: true, caddieNumber: true, employmentType: true },
        },
      },
    });

    if (!user || !user.isActive) {
      authUserCache.delete(decoded.sub);
      throw Errors.unauthorized('Tài khoản không tồn tại hoặc đã bị khóa.');
    }

    const effectivePermissions = resolveEffectivePermissions(
      user.role,
      user.useCustomPermissions,
      user.permissions
    );

    const authUser: AuthUser = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      nickname: user.nickname ?? null,
      theme: user.theme || 'emerald',
      role: user.role,
      departmentId: user.departmentId,
      departmentCode: user.department?.code ?? null,
      departmentName: user.department?.name ?? null,
      useCustomPermissions: user.useCustomPermissions,
      permissions: resolveEffectivePermissions(
        user.role,
        true,
        user.permissions
      ),
      effectivePermissions,
      viewableDepartmentIds: Array.isArray(user.viewableDepartmentIds)
        ? user.viewableDepartmentIds
        : [],
      employeeId: user.employeeId ?? null,
      employee: user.employee ?? null,
    };

    if (authUserCache.size >= AUTH_CACHE_MAX_SIZE) {
      const oldestKey = authUserCache.keys().next().value;
      if (oldestKey) authUserCache.delete(oldestKey);
    }
    authUserCache.set(user.id, { user: authUser, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });

    req.user = authUser;

    next();
  } catch (err) {
    if (err instanceof jwt.JsonWebTokenError || err instanceof jwt.TokenExpiredError) {
      return next(Errors.unauthorized('Phiên đăng nhập không hợp lệ hoặc đã hết hạn.'));
    }
    next(err);
  }
}
