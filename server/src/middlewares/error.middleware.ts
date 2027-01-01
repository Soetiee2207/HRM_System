import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { AppError } from '../utils/errors';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(422).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu đầu vào không hợp lệ.',
        details: err.errors.map((e) => ({
          path: e.path.join('.'),
          message: e.message,
        })),
      },
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        success: false,
        error: {
          code: 'CONFLICT',
          message: 'Dữ liệu bị trùng lặp (email, mã bộ phận hoặc mã nhân sự đã tồn tại).',
          details: err.meta,
        },
      });
    }
    if (err.code === 'P2003') {
      return res.status(409).json({
        success: false,
        error: {
          code: 'CONFLICT',
          message: 'Không thể xóa vì đang có dữ liệu liên kết.',
        },
      });
    }
    if (err.code === 'P2025') {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: 'Không tìm thấy bản ghi yêu cầu.',
        },
      });
    }
    if (err.code === 'P1017' || err.code === 'P1001' || err.code === 'P1002' || err.code === 'P2024' || err.code === 'P2028') {
      return res.status(503).json({
        success: false,
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Kết nối cơ sở dữ liệu tạm gián đoạn hoặc quá thời gian xử lý. Vui lòng thử lại sau vài giây.',
        },
      });
    }
  }

  console.error('[Unhandled Error]', err);
  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Đã có lỗi xảy ra trên hệ thống.',
    },
  });
}
