export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export const Errors = {
  unauthorized: (message = 'Chưa đăng nhập hoặc phiên đã hết hạn.') =>
    new AppError(401, 'UNAUTHORIZED', message),
  forbiddenRole: (message = 'Chỉ quản trị viên (Admin) mới có quyền thực hiện thao tác này.') =>
    new AppError(403, 'FORBIDDEN_ROLE', message),
  forbiddenDepartment: (message = 'Bạn chỉ được phép xem và chỉnh sửa dữ liệu thuộc bộ phận của mình.') =>
    new AppError(403, 'FORBIDDEN_DEPARTMENT', message),
  weekLocked: (message = 'Tuần làm việc này đã kết thúc. Tài khoản bộ phận không thể chỉnh sửa lịch tuần cũ.') =>
    new AppError(403, 'WEEK_LOCKED', message),
  notFound: (message = 'Không tìm thấy dữ liệu yêu cầu.') =>
    new AppError(404, 'NOT_FOUND', message),
  conflict: (message = 'Dữ liệu đã tồn tại.') =>
    new AppError(409, 'CONFLICT', message),
  validation: (message = 'Dữ liệu đầu vào không hợp lệ.', details?: unknown) =>
    new AppError(422, 'VALIDATION_ERROR', message, details),
};
