import { Request, Response, NextFunction } from 'express';
import { Role } from '@prisma/client';
import { Errors } from '../utils/errors';

export function isAdminOrHR(role?: Role | null): boolean {
  return role === 'ADMIN' || role === 'HR_MANAGER';
}

export function requireRoles(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(Errors.unauthorized());
    }
    if (!roles.includes(req.user.role)) {
      return next(Errors.forbiddenRole('Bạn không có quyền thực hiện thao tác này.'));
    }
    return next();
  };
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) {
    return next(Errors.unauthorized());
  }
  if (req.user.role !== 'ADMIN') {
    return next(Errors.forbiddenRole());
  }
  return next();
}

export const requireAdminOrHR = requireRoles('ADMIN', 'HR_MANAGER');

/**
 * Resolve department scope for any query:
 * - ADMIN / HR_MANAGER: may pass optional requestedDepartmentId (or undefined for all departments)
 * - DEPARTMENT_MANAGER: strictly locked to req.user.departmentId
 */
export function resolveScopedDepartmentId(
  req: Request,
  requestedDepartmentId?: string | null
): string | undefined {
  if (!req.user) throw Errors.unauthorized();

  if (isAdminOrHR(req.user.role)) {
    return requestedDepartmentId || undefined;
  }

  if (!req.user.departmentId) {
    throw Errors.forbiddenDepartment('Tài khoản của bạn chưa được gán bộ phận quản lý.');
  }

  if (requestedDepartmentId && requestedDepartmentId !== req.user.departmentId) {
    throw Errors.forbiddenDepartment();
  }

  return req.user.departmentId;
}
