import type { AuthUser, Role } from '@/types';

export const PERMISSION_KEYS = [
  // 1. Tổng quan & Thông báo
  'dashboard.view_all_depts',
  'notifications.view_hr',
  'notifications.receive_leave',
  'notifications.receive_work_shift',
  'notifications.receive_overtime',
  'notifications.view_all_depts',
  'notifications.mark_read',
  'calendar.view',
  'calendar.manage',
  // 2. Lịch chia ca tuần
  'schedules.view',
  'schedules.view_other_depts',
  'schedules.view_all_depts',
  'schedules.edit',
  'schedules.edit_all_depts',
  'schedules.edit_past_week',
  'schedules.lock_unlock',
  'schedules.excel_io',
  // 3. Duyệt & Thông báo lịch làm việc
  'leave_requests.submit',
  'leave_requests.approve',
  'leave_requests.hr_confirm',
  'leave_requests.approve_all_depts',
  // 4. Tăng ca & Nghỉ bù giờ
  'overtime.view',
  'overtime.view_calendar',
  'overtime.submit',
  'overtime.deduct_comp_off',
  'overtime.approve',
  'overtime.approve_all_depts',
  'overtime.lock',
  'overtime.manage_carryover',
  // 5. Bảng phép năm
  'leave_ledger.view',
  'leave_ledger.view_all_depts',
  'leave_ledger.edit',
  'leave_ledger.manage',
  // 6. Bảng chấm công
  'timesheets.view',
  'timesheets.edit',
  'timesheets.lock',
  // 7. Báo cáo tháng
  'reports.view',
  // 8. Hồ sơ nhân sự & Bộ phận
  'employees.view',
  'employees.view_all_depts',
  'employees.manage',
  'employees.delete',
  'departments.manage',
  // 9. Quản trị hệ thống & Bot Zalo
  'users.manage',
  'zalo_bot.manage',
  'system.backup_restore',
  'system.view_logs',
  // Cổng Caddie
  'caddie.self_service',
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type PermissionLevel = 'view' | 'edit' | 'approve' | 'admin';

export interface PermissionDefinition {
  key: PermissionKey;
  groupKey: string;
  groupLabel: string;
  label: string;
  description: string;
  level: PermissionLevel;
  requires?: PermissionKey[];
  defaultRoles: Role[];
}

export interface PermissionGroupDefinition {
  groupKey: string;
  groupLabel: string;
  items: PermissionDefinition[];
}

export interface PermissionPreset {
  id: string;
  label: string;
  description: string;
  permissions: PermissionKey[];
}

export const LEGACY_PERMISSION_EXPANSION: Record<string, PermissionKey[]> = {
  'timesheets.manage': ['timesheets.view', 'timesheets.edit', 'timesheets.lock'],
  'approvals.submit_leave': ['leave_requests.submit', 'overtime.view', 'overtime.submit'],
  'approvals.approve_leave_ot': ['leave_requests.approve', 'overtime.view', 'overtime.approve'],
  'approvals.approve_all_depts': [
    'leave_requests.approve',
    'leave_requests.approve_all_depts',
    'overtime.view',
    'overtime.view_calendar',
    'overtime.approve',
    'overtime.approve_all_depts',
  ],
  'overtime.submit': ['overtime.view', 'overtime.submit'],
  'overtime.approve': ['overtime.view', 'overtime.approve'],
  'notifications.view_hr': [
    'notifications.view_hr',
    'notifications.receive_leave',
    'notifications.receive_work_shift',
    'notifications.receive_overtime',
    'notifications.view_all_depts',
    'notifications.mark_read',
  ],
  'leave_ledger.manage': [
    'leave_ledger.view',
    'leave_ledger.view_all_depts',
    'leave_ledger.edit',
    'leave_ledger.manage',
  ],
};

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  // 1. Tổng quan & Thông báo
  {
    key: 'dashboard.view_all_depts',
    groupKey: 'dashboard',
    groupLabel: '1. Tổng quan & Thông báo',
    label: 'Xem Tổng quan toàn công ty',
    description: 'Xem số liệu nhân sự, suất ăn, tra cứu phép của tất cả bộ phận trên Dashboard.',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'notifications.view_hr',
    groupKey: 'dashboard',
    groupLabel: '1. Tổng quan & Thông báo',
    label: 'Xem & xử lý Thông báo HCNS (gộp)',
    description: 'Quyền tổng hợp chuông thông báo HCNS cho tất cả bộ phận.',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'notifications.receive_leave',
    groupKey: 'dashboard',
    groupLabel: '1. Tổng quan & Thông báo',
    label: 'Nhận thông báo Lịch nghỉ',
    description: 'Nhận thông báo trên web & push khi có đơn xin nghỉ, chọn ngày nghỉ, hủy hoặc đổi lịch nghỉ.',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'notifications.receive_work_shift',
    groupKey: 'dashboard',
    groupLabel: '1. Tổng quan & Thông báo',
    label: 'Nhận thông báo Ca đi làm',
    description: 'Nhận thông báo trên web & push khi có thay đổi ca đi làm trên lịch tuần.',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'notifications.receive_overtime',
    groupKey: 'dashboard',
    groupLabel: '1. Tổng quan & Thông báo',
    label: 'Nhận thông báo Tăng ca & Nghỉ bù',
    description: 'Nhận thông báo trên web & push khi phát sinh phiếu tăng ca hoặc trừ bù giờ.',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'notifications.view_all_depts',
    groupKey: 'dashboard',
    groupLabel: '1. Tổng quan & Thông báo',
    label: 'Xem thông báo tất cả bộ phận',
    description: 'Nếu tắt, tài khoản chỉ nhận thông báo trong phạm vi bộ phận mình quản lý.',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'notifications.mark_read',
    groupKey: 'dashboard',
    groupLabel: '1. Tổng quan & Thông báo',
    label: 'Đánh dấu đã đọc / chưa đọc thông báo',
    description: 'Cho phép đánh dấu trạng thái xử lý thông báo.',
    level: 'edit',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'calendar.view',
    groupKey: 'dashboard',
    groupLabel: '1. Tổng quan & Thông báo',
    label: 'Xem Lịch sự kiện & Ngày lễ công ty',
    description: 'Xem cuốn lịch sự kiện chung của công ty và danh sách ngày lễ áp dụng theo bộ phận.',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'calendar.manage',
    groupKey: 'dashboard',
    groupLabel: '1. Tổng quan & Thông báo',
    label: 'Quản lý Lịch sự kiện & Cấu hình Ngày lễ (HCNS)',
    description: 'Thêm, sửa, xóa sự kiện công ty và cấu hình ngày lễ cho từng bộ phận (chỉ phòng HCNS).',
    level: 'admin',
    requires: ['calendar.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },

  // 2. Lịch chia ca tuần
  {
    key: 'schedules.view',
    groupKey: 'schedules',
    groupLabel: '2. Lịch chia ca tuần',
    label: 'Xem Lịch chia ca (bộ phận mình)',
    description: 'Mở và xem bảng chia ca tuần trong phạm vi bộ phận phụ trách.',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'schedules.view_other_depts',
    groupKey: 'schedules',
    groupLabel: '2. Lịch chia ca tuần',
    label: 'Xem lịch của bộ phận khác (Chỉ xem)',
    description: 'Chọn các bộ phận cụ thể bên dưới để tài khoản được xem lịch chia ca (chỉ đọc, không được sửa).',
    level: 'view',
    requires: ['schedules.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'schedules.view_all_depts',
    groupKey: 'schedules',
    groupLabel: '2. Lịch chia ca tuần',
    label: 'Xem Lịch chia ca mọi bộ phận',
    description: 'Xem bảng chia ca tuần của tất cả các bộ phận trong công ty.',
    level: 'view',
    requires: ['schedules.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'schedules.edit',
    groupKey: 'schedules',
    groupLabel: '2. Lịch chia ca tuần',
    label: 'Chỉnh sửa ca & Ghi chú lịch (bộ phận mình)',
    description: 'Chấm ca, điền nhanh, sao chép, xóa ô và sửa ghi chú lịch trong bộ phận quản lý.',
    level: 'edit',
    requires: ['schedules.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'schedules.edit_all_depts',
    groupKey: 'schedules',
    groupLabel: '2. Lịch chia ca tuần',
    label: 'Chỉnh sửa ca & Ghi chú mọi bộ phận',
    description: 'Sửa trực tiếp bảng chia ca tuần của bất kỳ bộ phận nào như Admin.',
    level: 'edit',
    requires: ['schedules.view_all_depts', 'schedules.edit'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'schedules.edit_past_week',
    groupKey: 'schedules',
    groupLabel: '2. Lịch chia ca tuần',
    label: 'Sửa lịch tuần đã khóa (từ Thứ 3 tuần sau)',
    description: 'Chỉ HCNS/Admin được phép chỉnh sửa lịch tuần cũ sau khi tự động khóa vào Thứ 3 tuần sau.',
    level: 'admin',
    requires: ['schedules.edit'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'schedules.lock_unlock',
    groupKey: 'schedules',
    groupLabel: '2. Lịch chia ca tuần',
    label: 'Khóa / Mở khóa tuần',
    description: 'Khóa hoặc mở khóa thủ công bảng chia ca theo từng tuần và bộ phận.',
    level: 'admin',
    requires: ['schedules.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'schedules.excel_io',
    groupKey: 'schedules',
    groupLabel: '2. Lịch chia ca tuần',
    label: 'Xuất / Nhập Excel lịch tuần',
    description: 'Import và Export bảng chia ca định dạng Excel.',
    level: 'edit',
    requires: ['schedules.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },

  // 3. Duyệt & Thông báo lịch làm việc
  {
    key: 'leave_requests.submit',
    groupKey: 'leave_requests',
    groupLabel: '3. Duyệt & Thông báo lịch làm việc',
    label: 'Gửi đề xuất nghỉ phép',
    description: 'Tạo đơn xin nghỉ phép (NP, NKL, NBG, NỐ...) cho nhân sự.',
    level: 'edit',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'leave_requests.approve',
    groupKey: 'leave_requests',
    groupLabel: '3. Duyệt & Thông báo lịch làm việc',
    label: 'Duyệt bước bộ phận / Từ chối đơn nghỉ',
    description: 'Trưởng BP duyệt bước 1 để chuyển đơn lên Phòng HCNS xác nhận (không tự chốt cuối trừ NT).',
    level: 'approve',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'leave_requests.hr_confirm',
    groupKey: 'leave_requests',
    groupLabel: '3. Duyệt & Thông báo lịch làm việc',
    label: 'Xác nhận duyệt cuối đơn nghỉ (HCNS)',
    description: 'Bắt buộc cho mọi loại nghỉ khác NT. Chỉ tài khoản có quyền này mới chốt APPROVED và ghi vào lịch.',
    level: 'admin',
    requires: ['leave_requests.approve'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'leave_requests.approve_all_depts',
    groupKey: 'leave_requests',
    groupLabel: '3. Duyệt & Thông báo lịch làm việc',
    label: 'Duyệt đơn nghỉ mọi bộ phận',
    description: 'Duyệt hoặc từ chối đơn xin nghỉ phép của tất cả các bộ phận.',
    level: 'approve',
    requires: ['leave_requests.approve'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },

  // 4. Tăng ca & Nghỉ bù giờ
  {
    key: 'overtime.view',
    groupKey: 'overtime',
    groupLabel: '4. Tăng ca & Nghỉ bù giờ',
    label: 'Xem Tăng ca & Bảng tổng hợp',
    description: 'Xem danh sách phiếu tăng ca, trừ bù giờ và bảng tổng hợp trong phạm vi phụ trách.',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'overtime.view_calendar',
    groupKey: 'overtime',
    groupLabel: '4. Tăng ca & Nghỉ bù giờ',
    label: 'Xem Lịch tăng ca & nghỉ bù toàn công ty',
    description: 'Xem bảng ma trận khóa cứng (21→20) của toàn bộ nhân sự và phòng ban.',
    level: 'view',
    requires: ['overtime.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'overtime.submit',
    groupKey: 'overtime',
    groupLabel: '4. Tăng ca & Nghỉ bù giờ',
    label: 'Tạo phiếu tăng ca',
    description: 'Tạo phiếu ghi nhận giờ tăng ca (auto hệ số 1, cộng quỹ bù giờ).',
    level: 'edit',
    requires: ['overtime.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'overtime.deduct_comp_off',
    groupKey: 'overtime',
    groupLabel: '4. Tăng ca & Nghỉ bù giờ',
    label: 'Tạo trừ bù giờ',
    description: 'Tạo phiếu trừ trực tiếp quỹ giờ nghỉ bù của nhân sự.',
    level: 'edit',
    requires: ['overtime.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'overtime.approve',
    groupKey: 'overtime',
    groupLabel: '4. Tăng ca & Nghỉ bù giờ',
    label: 'Duyệt / Từ chối tăng ca & trừ bù (bộ phận mình)',
    description: 'Phê duyệt hoặc từ chối phiếu tăng ca, trừ bù giờ trong phạm vi bộ phận quản lý.',
    level: 'approve',
    requires: ['overtime.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'overtime.approve_all_depts',
    groupKey: 'overtime',
    groupLabel: '4. Tăng ca & Nghỉ bù giờ',
    label: 'Xem & duyệt tăng ca / trừ bù mọi bộ phận',
    description: 'Duyệt hoặc từ chối phiếu tăng ca và trừ bù giờ của tất cả các bộ phận.',
    level: 'approve',
    requires: ['overtime.approve'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'overtime.lock',
    groupKey: 'overtime',
    groupLabel: '4. Tăng ca & Nghỉ bù giờ',
    label: 'Chốt / Mở khóa kỳ Tăng ca & Nghỉ bù (21→20)',
    description: 'Khóa cứng hoặc mở khóa kỳ tăng ca để chặn tạo/sửa/xóa/duyệt phiếu.',
    level: 'admin',
    requires: ['overtime.view_calendar'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'overtime.manage_carryover',
    groupKey: 'overtime',
    groupLabel: '4. Tăng ca & Nghỉ bù giờ',
    label: 'Chỉnh sửa giờ Tăng ca tồn năm trước (TC tồn)',
    description: 'Nhập và cập nhật số giờ tăng ca tồn từ năm trước chuyển sang áp dụng cho năm mới.',
    level: 'admin',
    requires: ['overtime.view_calendar'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },

  // 5. Bảng phép năm
  {
    key: 'leave_ledger.view',
    groupKey: 'leave_ledger',
    groupLabel: '5. Bảng phép năm',
    label: 'Xem Bảng phép năm (bộ phận mình)',
    description: 'Xem và xuất Excel bảng phép năm trong phạm vi bộ phận quản lý.',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'leave_ledger.view_all_depts',
    groupKey: 'leave_ledger',
    groupLabel: '5. Bảng phép năm',
    label: 'Xem Bảng phép năm mọi bộ phận',
    description: 'Xem và lọc Bảng phép năm của tất cả bộ phận trong công ty.',
    level: 'view',
    requires: ['leave_ledger.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'leave_ledger.edit',
    groupKey: 'leave_ledger',
    groupLabel: '5. Bảng phép năm',
    label: 'Chỉnh sửa ô phép, quỹ phép & Ghi chú',
    description: 'Bấm sửa ô ngày, chỉnh ngày HĐLĐ/phép năm/thâm niên/phép tồn và thêm/xóa ghi chú.',
    level: 'edit',
    requires: ['leave_ledger.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'leave_ledger.manage',
    groupKey: 'leave_ledger',
    groupLabel: '5. Bảng phép năm',
    label: 'Import Excel & Chốt chuyển phép tồn năm mới',
    description: 'Chạy thao tác hàng loạt Import Excel bảng phép và chốt phép tồn sang năm mới.',
    level: 'admin',
    requires: ['leave_ledger.view_all_depts', 'leave_ledger.edit'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },

  // 6. Bảng chấm công
  {
    key: 'timesheets.view',
    groupKey: 'timesheets',
    groupLabel: '6. Bảng chấm công',
    label: 'Xem & Xuất Excel Bảng chấm công',
    description: 'Mở xem, lọc và xuất file Excel Bảng chấm công hàng tháng (chỉ đọc).',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'timesheets.edit',
    groupKey: 'timesheets',
    groupLabel: '6. Bảng chấm công',
    label: 'Chấm công tay, Đồng bộ lịch & Ghi chú',
    description: 'Sửa ký hiệu ô công, đồng bộ từ lịch chia ca và thêm/xóa ghi chú chấm công.',
    level: 'edit',
    requires: ['timesheets.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'timesheets.lock',
    groupKey: 'timesheets',
    groupLabel: '6. Bảng chấm công',
    label: 'Chốt sổ / Mở khóa kỳ chấm công',
    description: 'Khóa sổ sau khi hoàn tất kỳ công hoặc mở lại để điều chỉnh.',
    level: 'admin',
    requires: ['timesheets.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },

  // 7. Báo cáo tháng
  {
    key: 'reports.view',
    groupKey: 'reports',
    groupLabel: '7. Báo cáo tháng',
    label: 'Xem & Xuất Báo cáo tháng',
    description: 'Xem và xuất các báo cáo tổng hợp công, ngày nghỉ & suất ăn theo tháng.',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },

  // 8. Hồ sơ nhân sự & Bộ phận
  {
    key: 'employees.view',
    groupKey: 'employees',
    groupLabel: '8. Hồ sơ nhân sự & Bộ phận',
    label: 'Xem Hồ sơ nhân sự (bộ phận mình)',
    description: 'Xem danh sách nhân sự trong phạm vi bộ phận quản lý.',
    level: 'view',
    defaultRoles: ['ADMIN', 'HR_MANAGER', 'DEPARTMENT_MANAGER'],
  },
  {
    key: 'employees.view_all_depts',
    groupKey: 'employees',
    groupLabel: '8. Hồ sơ nhân sự & Bộ phận',
    label: 'Xem Hồ sơ nhân sự mọi bộ phận',
    description: 'Xem danh sách và thông tin hồ sơ nhân viên toàn công ty.',
    level: 'view',
    requires: ['employees.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'employees.manage',
    groupKey: 'employees',
    groupLabel: '8. Hồ sơ nhân sự & Bộ phận',
    label: 'Thêm, Sửa hồ sơ & Ghi chú nhân sự',
    description: 'Tạo mới, sửa thông tin cá nhân, hợp đồng, thứ tự hiển thị và ghi chú nhân sự.',
    level: 'edit',
    requires: ['employees.view'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'employees.delete',
    groupKey: 'employees',
    groupLabel: '8. Hồ sơ nhân sự & Bộ phận',
    label: 'Cho nghỉ việc / Xóa hồ sơ nhân sự',
    description: 'Chuyển trạng thái Đã nghỉ việc hoặc xóa hồ sơ nhân sự.',
    level: 'admin',
    requires: ['employees.manage'],
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'departments.manage',
    groupKey: 'employees',
    groupLabel: '8. Hồ sơ nhân sự & Bộ phận',
    label: 'Quản lý Bộ phận & Công thức ca',
    description: 'Tạo/sửa phòng ban, cấu hình mã ca làm việc và định mức suất ăn.',
    level: 'admin',
    defaultRoles: ['ADMIN', 'HR_MANAGER'],
  },

  // 9. Quản trị hệ thống & Bot Zalo
  {
    key: 'users.manage',
    groupKey: 'admin',
    groupLabel: '9. Quản trị hệ thống & Bot Zalo',
    label: 'Quản lý Tài khoản & Phân quyền',
    description: 'Cấp tài khoản, khóa/mở tài khoản, đặt lại mật khẩu và phân quyền chi tiết.',
    level: 'admin',
    defaultRoles: ['ADMIN'],
  },
  {
    key: 'zalo_bot.manage',
    groupKey: 'admin',
    groupLabel: '9. Quản trị hệ thống & Bot Zalo',
    label: 'Quản lý Bot Zalo Caddie',
    description: 'Cấu hình token, webhook/polling, nhóm Zalo, liên kết Caddie và xem log bot.',
    level: 'admin',
    defaultRoles: ['ADMIN'],
  },
  {
    key: 'system.backup_restore',
    groupKey: 'admin',
    groupLabel: '9. Quản trị hệ thống & Bot Zalo',
    label: 'Sao lưu & Khôi phục dữ liệu',
    description: 'Xuất file sao lưu toàn bộ cơ sở dữ liệu và khôi phục hệ thống.',
    level: 'admin',
    defaultRoles: ['ADMIN'],
  },
  {
    key: 'system.view_logs',
    groupKey: 'admin',
    groupLabel: '9. Quản trị hệ thống & Bot Zalo',
    label: 'Xem Nhật ký hệ thống',
    description: 'Theo dõi toàn bộ hoạt động đăng nhập, sửa đổi dữ liệu và duyệt đơn.',
    level: 'admin',
    defaultRoles: ['ADMIN'],
  },

  // Cổng Caddie tự phục vụ
  {
    key: 'caddie.self_service',
    groupKey: 'caddie',
    groupLabel: 'Cổng Caddie tự phục vụ',
    label: 'Sử dụng cổng tự đăng ký lịch Caddie',
    description: 'Đăng nhập bằng mã PIN để xem lịch cá nhân, phép còn và gửi đơn xin nghỉ.',
    level: 'view',
    defaultRoles: ['CADDIE'],
  },
];

const PERMISSION_DEF_MAP = new Map<PermissionKey, PermissionDefinition>(
  PERMISSION_CATALOG.map((item) => [item.key, item])
);

export const PERMISSION_PRESETS: PermissionPreset[] = [
  {
    id: 'dept_manager',
    label: 'Trưởng bộ phận chuẩn',
    description: 'Xem & sửa lịch, duyệt nghỉ/OT, xem phép & hồ sơ của riêng bộ phận mình.',
    permissions: [
      'schedules.view',
      'schedules.edit',
      'schedules.excel_io',
      'leave_requests.submit',
      'leave_requests.approve',
      'overtime.view',
      'overtime.view_calendar',
      'overtime.submit',
      'overtime.deduct_comp_off',
      'overtime.approve',
      'leave_ledger.view',
      'reports.view',
      'employees.view',
    ],
  },
  {
    id: 'hr_attendance',
    label: 'HCNS Chấm công & Phép',
    description: 'Xem toàn công ty, sửa Bảng phép năm, xem & chấm công tay, nhận thông báo HCNS.',
    permissions: [
      'dashboard.view_all_depts',
      'notifications.view_hr',
      'schedules.view',
      'schedules.view_all_depts',
      'leave_ledger.view',
      'leave_ledger.view_all_depts',
      'leave_ledger.edit',
      'timesheets.view',
      'timesheets.edit',
      'reports.view',
      'employees.view',
      'employees.view_all_depts',
    ],
  },
  {
    id: 'hr_full',
    label: 'HCNS Toàn nghiệp vụ',
    description: 'Toàn bộ quyền nghiệp vụ HCNS (trừ Quản lý tài khoản, Backup & Nhật ký hệ thống).',
    permissions: [
      'dashboard.view_all_depts',
      'notifications.view_hr',
      'schedules.view',
      'schedules.view_all_depts',
      'schedules.edit',
      'schedules.edit_all_depts',
      'schedules.lock_unlock',
      'schedules.excel_io',
      'leave_requests.submit',
      'leave_requests.approve',
      'leave_requests.approve_all_depts',
      'overtime.view',
      'overtime.view_calendar',
      'overtime.submit',
      'overtime.deduct_comp_off',
      'overtime.approve',
      'overtime.approve_all_depts',
      'overtime.lock',
      'leave_ledger.view',
      'leave_ledger.view_all_depts',
      'leave_ledger.edit',
      'leave_ledger.manage',
      'timesheets.view',
      'timesheets.edit',
      'timesheets.lock',
      'reports.view',
      'employees.view',
      'employees.view_all_depts',
      'employees.manage',
      'employees.delete',
      'departments.manage',
    ],
  },
  {
    id: 'executive_readonly',
    label: 'Ban Giám Đốc (Chỉ xem)',
    description: 'Xem toàn bộ dữ liệu toàn công ty, không có quyền sửa/xóa hay chốt sổ.',
    permissions: [
      'dashboard.view_all_depts',
      'notifications.view_hr',
      'schedules.view',
      'schedules.view_all_depts',
      'leave_ledger.view',
      'leave_ledger.view_all_depts',
      'timesheets.view',
      'reports.view',
      'employees.view',
      'employees.view_all_depts',
    ],
  },
];

export function applyPermissionDependencies(keys: Iterable<PermissionKey>): PermissionKey[] {
  const result = new Set<PermissionKey>();
  const stack = Array.from(keys);
  while (stack.length > 0) {
    const key = stack.pop()!;
    if (result.has(key)) continue;
    result.add(key);
    const def = PERMISSION_DEF_MAP.get(key);
    if (def?.requires) {
      for (const reqKey of def.requires) {
        if (!result.has(reqKey)) stack.push(reqKey);
      }
    }
  }
  return PERMISSION_KEYS.filter((k) => result.has(k));
}

export function togglePermissionWithDependencies(
  current: readonly PermissionKey[],
  key: PermissionKey
): PermissionKey[] {
  const next = new Set<PermissionKey>(current);
  if (next.has(key)) {
    // Cascade-disable every permission that depends on `key`
    const queue: PermissionKey[] = [key];
    while (queue.length > 0) {
      const target = queue.shift()!;
      if (!next.has(target)) continue;
      next.delete(target);
      for (const item of PERMISSION_CATALOG) {
        if (item.requires?.includes(target) && next.has(item.key)) {
          queue.push(item.key);
        }
      }
    }
  } else {
    next.add(key);
  }
  return applyPermissionDependencies(next);
}

export function getDefaultPermissionsForRole(role: Role): PermissionKey[] {
  if (role === 'ADMIN') {
    return PERMISSION_KEYS.filter((k) => k !== 'caddie.self_service');
  }
  const base = PERMISSION_CATALOG.filter((item) => item.defaultRoles.includes(role)).map(
    (item) => item.key
  );
  return applyPermissionDependencies(base);
}

export function resolveEffectivePermissions(
  role: Role,
  useCustomPermissions?: boolean | null,
  customPermissions?: readonly string[] | null
): PermissionKey[] {
  if (role === 'ADMIN') {
    return getDefaultPermissionsForRole('ADMIN');
  }
  if (useCustomPermissions && Array.isArray(customPermissions)) {
    const valid = new Set<PermissionKey>();
    for (const raw of customPermissions) {
      const legacy = LEGACY_PERMISSION_EXPANSION[raw];
      if (legacy) {
        for (const mapped of legacy) valid.add(mapped);
      }
      if ((PERMISSION_KEYS as readonly string[]).includes(raw)) {
        valid.add(raw as PermissionKey);
      }
    }
    return applyPermissionDependencies(valid);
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

export function hasPermission(user: AuthUser | null | undefined, perm: PermissionKey): boolean {
  if (!user) return false;
  if (user.role === 'ADMIN') return perm !== 'caddie.self_service';
  const effective =
    user.effectivePermissions ??
    resolveEffectivePermissions(user.role, user.useCustomPermissions, user.permissions);
  return effective.includes(perm);
}

export const PERMISSION_LABEL_MAP: Record<PermissionKey, string> = PERMISSION_CATALOG.reduce(
  (acc, item) => {
    acc[item.key] = item.label;
    return acc;
  },
  {} as Record<PermissionKey, string>
);
