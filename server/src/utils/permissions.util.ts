import { Role } from '@prisma/client';

export const PERMISSION_KEYS = [
  'dashboard.view_all_depts',
  'reports.view',
  'timesheets.manage',
  'schedules.view_all_depts',
  'schedules.edit',
  'schedules.edit_all_depts',
  'schedules.edit_past_week',
  'schedules.lock_unlock',
  'schedules.excel_io',
  'approvals.submit_leave',
  'approvals.approve_leave_ot',
  'approvals.approve_all_depts',
  'leave_ledger.edit',
  'leave_ledger.manage',
  'employees.view_all_depts',
  'employees.manage',
  'departments.manage',
  'users.manage',
  'system.backup_restore',
  'system.view_logs',
  'caddie.self_service',
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export interface PermissionDefinition {
  key: PermissionKey;
  groupKey: string;
  groupLabel: string;
  label: string;
  description: string;
  defaultRoles: Role[];
}

export interface PermissionGroupDefinition {
  groupKey: string;
  groupLabel: string;
  items: PermissionDefinition[];
}

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  {
    key: 'dashboard.view_all_depts',
    groupKey: 'dashboard',
    groupLabel: 'Tổng quan & Báo cáo',
    label: 'Xem tổng quan toàn công ty',
    description:
      'Xem số liệu nhân sự, suất ăn, tra cứu phép của tất cả các bộ phận trên Dashboard.',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'reports.view',
    groupKey: 'dashboard',
    groupLabel: 'Tổng quan & Báo cáo',
    label: 'Xem báo cáo thống kê',
    description: 'Xem và xuất các báo cáo tổng hợp công, ngày nghỉ & suất ăn.',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'timesheets.manage',
    groupKey: 'dashboard',
    groupLabel: 'Tổng quan & Báo cáo',
    label: 'Quản lý Bảng chấm công HR',
    description: 'Xem, tổng hợp công hàng tháng, chỉnh tay và khóa/mở khóa kỳ công.',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'schedules.view_all_depts',
    groupKey: 'schedules',
    groupLabel: 'Lịch làm việc & Phân ca',
    label: 'Xem lịch mọi bộ phận',
    description: 'Xem bảng chia ca tuần của tất cả các bộ phận trong công ty.',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'schedules.edit',
    groupKey: 'schedules',
    groupLabel: 'Lịch làm việc & Phân ca',
    label: 'Chỉnh sửa lịch chia ca',
    description: 'Chấm ca, điền nhanh, sao chép hoặc xóa lịch trong phạm vi bộ phận quản lý.',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'schedules.edit_all_depts',
    groupKey: 'schedules',
    groupLabel: 'Lịch làm việc & Phân ca',
    label: 'Chỉnh sửa lịch mọi bộ phận',
    description: 'Sửa trực tiếp bảng chia ca tuần của bất kỳ bộ phận nào như Admin.',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'schedules.edit_past_week',
    groupKey: 'schedules',
    groupLabel: 'Lịch làm việc & Phân ca',
    label: 'Sửa lịch tuần cũ (sau Chủ Nhật)',
    description: 'Ghi đè khóa tự động để chỉnh sửa hoặc duyệt đơn cho các tuần đã qua.',
    defaultRoles: ['ADMIN'],
  },
  {
    key: 'schedules.lock_unlock',
    groupKey: 'schedules',
    groupLabel: 'Lịch làm việc & Phân ca',
    label: 'Khóa / Mở khóa tuần',
    description: 'Khóa hoặc mở khóa thủ công bảng chia ca theo từng tuần và bộ phận.',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'schedules.excel_io',
    groupKey: 'schedules',
    groupLabel: 'Lịch làm việc & Phân ca',
    label: 'Xuất / Nhập Excel lịch tuần',
    description: 'Import và Export bảng chia ca định dạng Excel.',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'approvals.submit_leave',
    groupKey: 'approvals',
    groupLabel: 'Nghỉ phép, Tăng ca & Bảng phép',
    label: 'Tạo đơn nghỉ phép / tăng ca',
    description: 'Gửi đề xuất nghỉ phép (PN, NKL, NBG...) hoặc đăng ký tăng ca cho nhân sự.',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'approvals.approve_leave_ot',
    groupKey: 'approvals',
    groupLabel: 'Nghỉ phép, Tăng ca & Bảng phép',
    label: 'Duyệt đơn nghỉ phép & tăng ca',
    description: 'Phê duyệt/từ chối đơn nghỉ và tăng ca (ghi nhận ngay vào lịch/quỹ).',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'approvals.approve_all_depts',
    groupKey: 'approvals',
    groupLabel: 'Nghỉ phép, Tăng ca & Bảng phép',
    label: 'Duyệt đơn mọi bộ phận',
    description: 'Duyệt đơn nghỉ phép và tăng ca của nhân viên thuộc mọi bộ phận.',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'leave_ledger.edit',
    groupKey: 'approvals',
    groupLabel: 'Nghỉ phép, Tăng ca & Bảng phép',
    label: 'Chỉnh sửa Bảng phép năm & Ghi chú',
    description:
      'Chỉnh sửa quỹ phép đầu năm (phép năm, thâm niên, phép tồn, ngày HĐLĐ) và thêm/sửa/xóa ghi chú trên Bảng phép năm.',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'leave_ledger.manage',
    groupKey: 'approvals',
    groupLabel: 'Nghỉ phép, Tăng ca & Bảng phép',
    label: 'Quản trị Bảng phép năm (Import Excel & Chốt tồn)',
    description:
      'Import Excel bảng phép năm, chốt chuyển phép tồn sang năm mới và xem thông báo HCNS.',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'employees.view_all_depts',
    groupKey: 'employees',
    groupLabel: 'Hồ sơ nhân sự & Phòng ban',
    label: 'Xem nhân sự toàn công ty',
    description: 'Xem danh sách và thông tin hồ sơ nhân viên của tất cả các bộ phận.',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'employees.manage',
    groupKey: 'employees',
    groupLabel: 'Hồ sơ nhân sự & Phòng ban',
    label: 'Thêm & sửa hồ sơ nhân sự',
    description: 'Tạo mới, chỉnh sửa thông tin hợp đồng, trạng thái nhân viên hoặc import Excel.',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'departments.manage',
    groupKey: 'employees',
    groupLabel: 'Hồ sơ nhân sự & Phòng ban',
    label: 'Quản lý phòng ban & định mức',
    description: 'Tạo, sửa phòng ban, cấu hình ca làm việc và suất ăn mặc định.',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'users.manage',
    groupKey: 'admin',
    groupLabel: 'Quản trị hệ thống',
    label: 'Quản lý tài khoản & Phân quyền',
    description: 'Cấp tài khoản, khóa/mở tài khoản, đặt lại mật khẩu và tích phân quyền chi tiết.',
    defaultRoles: ['ADMIN'],
  },
  {
    key: 'system.backup_restore',
    groupKey: 'admin',
    groupLabel: 'Quản trị hệ thống',
    label: 'Sao lưu & Khôi phục dữ liệu',
    description: 'Xuất file sao lưu toàn bộ cơ sở dữ liệu và khôi phục hệ thống.',
    defaultRoles: ['ADMIN'],
  },
  {
    key: 'system.view_logs',
    groupKey: 'admin',
    groupLabel: 'Quản trị hệ thống',
    label: 'Xem Nhật ký hệ thống (System Logs)',
    description: 'Truy cập module theo dõi toàn bộ hoạt động đăng nhập, sửa đổi, duyệt đơn.',
    defaultRoles: ['ADMIN'],
  },
  {
    key: 'caddie.self_service',
    groupKey: 'caddie',
    groupLabel: 'Cổng Caddie tự phục vụ',
    label: 'Sử dụng cổng tự đăng ký lịch Caddie',
    description: 'Đăng nhập bằng mã PIN để xem lịch cá nhân, phép còn và gửi đơn xin nghỉ.',
    defaultRoles: ['CADDIE'],
  },
];

const PERMISSION_SET = new Set<string>(PERMISSION_KEYS);

export function isValidPermissionKey(value: string): value is PermissionKey {
  return PERMISSION_SET.has(value);
}

export function sanitizePermissions(values: readonly string[] | null | undefined): PermissionKey[] {
  if (!values || values.length === 0) return [];
  const seen = new Set<PermissionKey>();
  for (const val of values) {
    if (isValidPermissionKey(val)) {
      seen.add(val);
    }
  }
  return PERMISSION_KEYS.filter((key) => seen.has(key));
}

export function getDefaultPermissionsForRole(role: Role): PermissionKey[] {
  if (role === 'ADMIN') {
    return PERMISSION_KEYS.filter((k) => k !== 'caddie.self_service');
  }
  return PERMISSION_CATALOG.filter((item) => item.defaultRoles.includes(role)).map((item) => item.key);
}

export function resolveEffectivePermissions(
  role: Role,
  useCustomPermissions?: boolean | null,
  customPermissions?: readonly string[] | null
): PermissionKey[] {
  if (role === 'ADMIN') {
    return getDefaultPermissionsForRole('ADMIN');
  }
  if (useCustomPermissions) {
    return sanitizePermissions(customPermissions);
  }
  return getDefaultPermissionsForRole(role);
}

export function getGroupedPermissionCatalog(): PermissionGroupDefinition[] {
  const groups = new Map<string, PermissionGroupDefinition>();
  for (const item of PERMISSION_CATALOG) {
    let group = groups.get(item.groupKey);
    if (!group) {
      group = {
        groupKey: item.groupKey,
        groupLabel: item.groupLabel,
        items: [],
      };
      groups.set(item.groupKey, group);
    }
    group.items.push(item);
  }
  return Array.from(groups.values());
}

export function hasEffectivePermission(
  effectivePermissions: readonly string[] | undefined | null,
  permission: PermissionKey
): boolean {
  return Array.isArray(effectivePermissions) && effectivePermissions.includes(permission);
}
