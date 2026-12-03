import { Request, Response, NextFunction } from 'express';
import { Errors } from '../utils/errors';

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) {
    return next(Errors.unauthorized());
  }
  if (req.user.role !== 'ADMIN') {
    return next(Errors.forbiddenRole());
  }
  return next();
}

/**
 * Resolve department scope for any query:
 * - ADMIN: may pass optional requestedDepartmentId (or undefined for all departments)
 * - DEPARTMENT_MANAGER: strictly locked to req.user.departmentId
 */
export function resolveScopedDepartmentId(
  req: Request,
  requestedDepartmentId?: string | null
): string | undefined {
  if (!req.user) throw Errors.unauthorized();

  if (req.user.role === 'ADMIN') {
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
