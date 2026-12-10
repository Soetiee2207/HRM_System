# 09. Đánh Giá Hệ Thống & Kế Hoạch Cải Thiện (Audit & Roadmap)

Tài liệu rà soát trực tiếp mã nguồn hiện tại của **HRM Work Schedule System (2027)** và phân loại các hạng mục cải thiện theo 4 mức độ ưu tiên (`P0` → `P3`) để hệ thống đạt chuẩn vận hành thực tế cho 11 Bộ phận (~174+ nhân sự).

---

## P0 — Lỗi UX Thực Tế & Bảo Mật Cần Sửa Ngay (ĐÃ HOÀN THÀNH ĐỢT 1)

1. **[x] Lỗi giữ nguyên dữ liệu cũ ở 3 cột `NB`, `NP`, `Ghi chú` khi chuyển tuần** (`client/src/features/schedules/SchedulesPage.tsx`).
2. **[x] Lỗi bị khuất Popover chọn mã ca ở các dòng cuối bảng & cột Chủ Nhật** (`client/src/components/schedule/ShiftCellEditor.tsx` — đã chuyển sang `createPortal` + tự lật hướng thông minh).
3. **[x] Lưu tuần & bộ phận đang chọn lên URL (`?week=02&dept=...`)** (`SchedulesPage.tsx` dùng `useSearchParams`).
4. **[x] Hoàn thiện các nút quản trị bị thiếu trên UI**:
   - `UsersPage.tsx`: Nút **Sửa tài khoản** (`PATCH /api/v1/users/:id`).
   - `EmployeesPage.tsx`: Nút **Cho nghỉ việc / Xóa** (`DELETE /api/v1/employees/:id`) và hiển thị badge tài khoản liên kết.
   - `SchedulesPage.tsx`: Nút **Xóa tuần** (`CLEAR_WEEK`) có xác nhận.
5. **[x] Tăng cường bảo mật & độ ổn định cho Vercel + Neon**:
   - Rate Limiting chống brute-force cho `POST /api/v1/auth/login` (`server/src/middlewares/rateLimit.middleware.ts`).
   - Biến môi trường `SEED_ADMIN_PASSWORD` / `SEED_DEPT_PASSWORD` trong `seed.ts` + thanh nhắc đổi mật khẩu khi đăng nhập bằng mật khẩu mặc định.
   - Tự động retry `GET` / `PUT` trên `axios` (`client/src/api/http.ts`) khi gặp `502`/`503`/`504` lúc Neon DB thức dậy.

---

## P1 — Nâng Cấp Trải Nghiệm Xếp Lịch Nhanh Như Excel (ĐÃ HOÀN THÀNH ĐỢT 2)

1. **[x] Điều hướng bàn phím chuẩn Excel (`Tab`, `Enter`, phím mũi tên, `Delete`/`Backspace`, gõ thẳng ký tự)** (`ShiftCellEditor.tsx`, `SchedulesPage.tsx`).
2. **[x] Thao tác nhanh theo hàng nhân sự (Quick Row Fill)** (`QuickRowMenu.tsx` + API `POST /api/v1/schedules/row-fill`).
3. **[x] Đồng bộ ngoại lệ suất ăn thủ công trong ExcelJS** (`excel.service.ts`): tự tính delta điều chỉnh vào công thức `COUNTIFS` + gắn note giải thích trên ô bị chỉnh tay.

---

## P2 — Tính Năng Nghiệp Vụ Thực Tế Cho Vận Hành Năm 2027 (ĐÃ HOÀN THÀNH ĐỢT 2 & ĐỢT 3)

1. **[x] Màn hình Báo Bếp & Tổng Hợp Quân Số Gọn + In A4 (Đợt 2)** (`KitchenSummaryView.tsx`, `@media print`, và Sheet 2 `'Báo bếp & Quân số'` trong file Excel xuất ra).
2. **[x] Báo Cáo Tổng Hợp Tháng / Năm 2027 (`/reports`) + Xuất Excel Bảng Công Tháng (Đợt 3)** (`reports.routes.ts`, `ReportsPage.tsx`).
3. **[x] Lịch Sử Chỉnh Sửa (Audit Log — Truy Vết Đổi Ca) (Đợt 3)** (`ScheduleAuditLog`, `GET /schedules/audit-logs`, `AuditLogDrawer.tsx`).
4. **[x] Chốt Sổ Chủ Động & Mở Khóa Tạm Thời Theo Bộ Phận (`WeekDepartmentLock`) (Đợt 3)** (`PUT /schedules/week-lock`, `WeekLockModal.tsx`).
5. **[x] Phân Quyền Chặt Chẽ Ký Hiệu Ca/Nghỉ (Đợt 3)**: Tài khoản Bộ phận chỉ được chọn từ danh mục ký hiệu chuẩn của bộ phận mình (không tự gõ sửa mã mới, không tùy chỉnh suất ăn ngoại lệ — chỉ Admin toàn quyền).

---

## P3 — Vận Hành & An Toàn Dữ Liệu Lâu Dài (ĐÃ HOÀN THÀNH ĐỢT 3)

1. **[x] Sao lưu dữ liệu định kỳ (Backup Export)** (`GET /api/v1/reports/backup` + nút `Backup 2027` cho Admin).
2. **[x] Sắp xếp thứ tự nhân sự (`↑ / ↓`)** (`PATCH /api/v1/employees/reorder` + nút mũi tên trên `EmployeesPage.tsx`).
3. **Ẩn danh dữ liệu mẫu trong tài liệu `docs/`** (tùy chọn nếu giữ repo GitHub ở chế độ Public; khuyến nghị chuyển repo sang Private).
