# Kế hoạch Nâng cấp Hệ thống HRM — Phân quyền Chi tiết, Duyệt 1 Cấp + Thông báo HCNS, Tự động Copy Tuần sau & Nhật ký Hệ thống

> **Tài liệu số:** `16`  
> **Đối tượng thực hiện:** Hydrogen (Dev/AI Agent)  
> **Phạm vi:** 4 Phase nâng cấp trọng tâm cho quản trị & vận hành thực tế:
> 1. **Trang Quản trị Tài khoản (`/users`) có Ma trận Phân quyền chi tiết** (Admin xem được quyền & tích chọn từng quyền cho từng tài khoản).
> 2. **Duyệt Nghỉ & Tăng ca 1 cấp (Trưởng bộ phận duyệt = Ghi nhận ngay)**, tự động gửi **Thông báo sang Phòng HCNS** (HCNS không cần bấm duyệt).
> 3. **Tự động sao chép lịch tuần hiện tại sang tuần kế tiếp** khi tuần sau đang trống (giữ nguyên luật **khóa cứng sau hết Chủ Nhật tuần hiện tại** đối với Trưởng bộ phận để chống gian lận).
> 4. **Module Nhật ký Hệ thống (`/system-logs`)** đầy đủ chức năng cơ bản cho Admin giám sát toàn bộ hoạt động.

---

## 1. Tổng quan 4 Phase triển khai

| Phase | Hạng mục | Trọng tâm chính |
| :---: | :--- | :--- |
| **Phase 1** | **Phân quyền chi tiết trên `/users`** | Thêm `permissions` & `useCustomPermissions` trên `User`; định nghĩa 19 quyền rõ ràng theo 6 nhóm; Admin tích chọn/bỏ chọn quyền trực tiếp trên `/users`; áp dụng kiểm tra quyền thực tế ở Backend & Frontend. |
| **Phase 2** | **Duyệt Nghỉ & Tăng ca 1 cấp + Thông báo HCNS** | Hỗ trợ cả đơn **Nghỉ (`LEAVE`)** và **Tăng ca (`OVERTIME`)**; Trưởng bộ phận duyệt là **ghi nhận chính thức ngay** vào lịch/hệ thống; tự động tạo **Thông báo (`HrNotification`)** đẩy sang chuông/tab thông báo của Phòng HCNS. |
| **Phase 3** | **Tự động Copy lịch sang tuần kế tiếp + Khóa sau Chủ Nhật** | Khi mở tuần kế tiếp mà bộ phận chưa có lịch (và chưa bị xóa trắng chủ động), tự động copy nguyên văn lịch tuần trước sang để chỉnh sửa; giữ chặt khóa tự động sau hết Chủ Nhật (`AUTO_PAST`) trên cả sửa lịch lẫn duyệt đơn. |
| **Phase 4** | **Module Nhật ký Hệ thống (`/system-logs`)** | Bảng `SystemLog` ghi vết Đăng nhập (thành công/thất bại), Tài khoản, Phân quyền, Nhân sự, Lịch ca, Sửa tuần cũ, Duyệt nghỉ/OT, Backup/Restore; trang quản trị cho Admin lọc, tìm kiếm, xem chi tiết metadata, xuất Excel và dọn log cũ. |

---

## 2. Phase 1: Phân quyền chi tiết theo từng tài khoản (`/users`)

### 2.1. Thay đổi Database (`server/prisma/schema.prisma`)
Bổ sung 2 cột trên `model User`:
```prisma
useCustomPermissions Boolean  @default(false) @map("use_custom_permissions")
permissions          String[] @default([])
```
- **Tương thích ngược 100%:** Khi `useCustomPermissions = false`, hệ thống tự động suy ra bộ quyền mặc định theo `role` (`ADMIN`, `HR_MANAGER`, `DEPARTMENT_MANAGER`, `CADDIE`).
- Khi Admin tùy chỉnh checkbox phân quyền cho tài khoản nào → đặt `useCustomPermissions = true` và lưu danh sách mã quyền vào `permissions`.

### 2.2. Danh mục 19 Quyền chuẩn (Chia 6 nhóm rõ ràng — `server/src/utils/permissions.util.ts` & `client/src/lib/permissions.ts`)

| Nhóm quyền | Mã quyền | Mô tả hiển thị cho Admin | `ADMIN` | `HR_MANAGER` | `DEPT_MANAGER` |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **1. Lịch chia ca** | `schedules.view_all_depts` | Xem lịch chia ca toàn công ty | ✓ | ✓ | — |
| | `schedules.edit` | Chỉnh sửa lịch chia ca tuần | ✓ | ✓ | ✓ |
| | `schedules.edit_past_week` | Sửa lịch tuần đã qua (sau Chủ Nhật) | ✓ | ✓ | — |
| | `schedules.lock_week` | Chốt sổ / Mở khóa tuần | ✓ | ✓ | — |
| | `schedules.import_export` | Import / Xuất Excel lịch tuần | ✓ | ✓ | ✓ *(xuất)* |
| **2. Nghỉ & Tăng ca** | `approvals.approve_leave_ot` | Duyệt đơn nghỉ & tăng ca (ghi nhận ngay) | ✓ | ✓ | ✓ |
| | `approvals.view_hr_notifications` | Nhận thông báo duyệt nghỉ/tăng ca toàn công ty | ✓ | ✓ | — |
| **3. Bảng Phép Năm** | `leave_ledger.view_all_depts` | Xem Bảng Phép toàn công ty | ✓ | ✓ | — |
| | `leave_ledger.manage_config` | Chỉnh quỹ phép đầu năm, Import, Chốt tồn | ✓ | ✓ | — |
| **4. Hồ sơ Nhân sự** | `employees.view_all_depts` | Xem hồ sơ nhân sự toàn công ty | ✓ | ✓ | — |
| | `employees.manage` | Thêm / Sửa / Sắp xếp hồ sơ nhân sự | ✓ | ✓ | — |
| | `employees.hard_delete` | Xóa vĩnh viễn hồ sơ nhân sự | ✓ | — | — |
| | `caddie.reset_pin` | Cấp / Đặt lại mã PIN 4 số cho Caddie | ✓ | ✓ | ✓ *(BP.Caddie)* |
| **5. Bộ phận & Công thức** | `departments.manage_rules` | Chỉnh sửa Công thức ca/nghỉ & suất ăn | ✓ | ✓ | — |
| | `departments.manage` | Thêm / Sửa / Xóa bộ phận | ✓ | — | — |
| **6. Báo cáo & Hệ thống** | `reports.view_all_depts` | Xem & Xuất Báo cáo tháng toàn công ty | ✓ | ✓ | — |
| | `system.users_manage` | Quản lý Tài khoản & Phân quyền (`/users`) | ✓ | — | — |
| | `system.backup_restore` | Sao lưu & Khôi phục dữ liệu | ✓ | — | — |
| | `system.audit_logs` | Xem Nhật ký Hệ thống (`/system-logs`) | ✓ | — | — |

### 2.3. Backend & Frontend
- **Backend:**
  - `resolveEffectivePermissions(user)` trong `permissions.util.ts` gắn sẵn `effectivePermissions: string[]` lên `req.user` (trong `auth.middleware.ts`) và trả về trong `/auth/login`, `/auth/me`, `/users`.
  - Middleware `requirePermission(perm)` trong `rbac.middleware.ts`.
  - API mới:
    - `GET /api/v1/users/permissions-catalog` — trả danh sách 6 nhóm quyền + bộ quyền mặc định từng vai trò.
    - `PATCH /api/v1/users/:id/permissions` — Admin lưu `{ useCustomPermissions, permissions }` (chặn tự tước `system.users_manage` của chính tài khoản Admin đang đăng nhập) + ghi `SystemLog`.
- **Frontend ([UsersPage.tsx](file:///D:/Projects/Heron_Lake/HRM_System/client/src/features/users/UsersPage.tsx)):**
  - Thêm cột **`QUYỀN HẠN`** trên bảng: hiển thị rõ số quyền đang có (VD: `6/19 quyền · Mặc định` hoặc `9/19 quyền · Đã tùy chỉnh`) + 2–3 tag tóm tắt quyền nổi bật.
  - Thêm nút **`Phân quyền`** trên từng dòng → mở **SlideOver Ma trận Phân quyền**:
    - 6 nhóm quyền rõ ràng với checkbox bật/tắt từng quyền.
    - Nút nhanh: **"Khôi phục mặc định theo Vai trò"**, **"Chọn tất cả"**, **"Bỏ chọn tất cả"**, **"Lưu phân quyền"**.
  - Cập nhật `AppShell.tsx` & các trang con dùng `hasPermission(user, ...)` để ẩn/hiện menu và nút chức năng khớp 100% với những gì Admin đã tích!

---

## 3. Phase 2: Duyệt Nghỉ & Tăng ca 1 Cấp (Trưởng BP duyệt = Ghi nhận ngay) + Thông báo HCNS

### 3.1. Thay đổi Database (`server/prisma/schema.prisma`)
1. Mở rộng `LeaveRequest`:
   ```prisma
   enum RequestType {
     LEAVE
     OVERTIME
   }
   ```
   Thêm trên `model LeaveRequest`:
   - `requestType RequestType @default(LEAVE) @map("request_type")`
   - `overtimeHours Decimal? @map("overtime_hours") @db.Decimal(4, 1)`
   - Thêm `OVERTIME_APPROVED` vào `enum AuditAction`.
2. Thêm bảng thông báo cho Phòng HCNS (`HrNotification`):
   ```prisma
   model HrNotification {
     id              String   @id @default(uuid()) @db.Uuid
     type            String   @db.VarChar(40) // LEAVE_APPROVED, OVERTIME_APPROVED
     title           String   @db.VarChar(200)
     message         String   @db.Text
     departmentId    String?  @map("department_id") @db.Uuid
     employeeId      String?  @map("employee_id") @db.Uuid
     leaveRequestId  String?  @map("leave_request_id") @db.Uuid
     actorName       String?  @map("actor_name") @db.VarChar(150)
     isRead          Boolean  @default(false) @map("is_read")
     readAt          DateTime? @map("read_at")
     readById        String?  @map("read_by_id") @db.Uuid
     createdAt       DateTime @default(now()) @map("created_at")

     @@index([isRead, createdAt(sort: Desc)])
     @@index([createdAt(sort: Desc)])
     @@map("hr_notifications")
   }
   ```

### 3.2. Luồng nghiệp vụ mới (1 Cấp duyệt → Ghi nhận ngay → Báo HCNS)
```mermaid
flowchart LR
    A["Tạo đơn Nghỉ (≠ NT)<br/>hoặc Tăng ca (OT + số giờ)"] --> B["PENDING_DEPT_MANAGER<br/>(Chờ Trưởng bộ phận duyệt)"]
    B -->|Trưởng BP Từ chối| C["REJECTED<br/>(Giữ nguyên lịch)"]
    B -->|Trưởng BP Duyệt| D["APPROVED ngay lập tức!<br/>1. Ghi DailySchedule + AuditLog<br/>2. Cập nhật Bảng Phép / Báo cáo<br/>3. Đẩy HrNotification sang Phòng HCNS"]
```

- **Khi Trưởng bộ phận bấm "Duyệt"** (`PATCH /api/v1/leave-requests/:id/dept-approve`):
  - **Kiểm tra khóa sau Chủ Nhật:** Nếu ngày của đơn thuộc tuần đã kết thúc (`isPastWeek`) và người duyệt không có quyền `schedules.edit_past_week` → **chặn `403 WEEK_LOCKED`** (chống duyệt lùi gian lận!).
  - Trong cùng 1 `prisma.$transaction`:
    1. Chuyển `status` thẳng thành **`APPROVED`** (không đẩy sang `PENDING_HR` nữa!).
    2. Nếu `requestType === 'LEAVE'`: `upsert` ngay vào `DailySchedule` (tính công, suất ăn, `cellNote = reason`) + ghi `ScheduleAuditLog` (`LEAVE_APPROVED`).
    3. Nếu `requestType === 'OVERTIME'`: cập nhật ghi chú tăng ca `+Xh OT: [lý do]` trên `DailySchedule` (nếu đã có ca làm việc thì giữ nguyên ca, nối thêm ghi chú OT; nếu chưa có thì ghi nhận) + ghi `ScheduleAuditLog` (`OVERTIME_APPROVED`).
    4. **Tạo `HrNotification`** gửi sang Phòng HCNS: tiêu đề rõ ràng (*"[BP.FO] Duyệt Nghỉ phép (NP) — Nguyễn Văn A (15/01)"* hoặc *"[BP.Nhà hàng] Duyệt Tăng ca (+2.5h) — Trần Thị B"*), kèm tên Trưởng bộ phận duyệt và lý do.
    5. Ghi `SystemLog`.
- **Hỗ trợ tạo đơn Tăng ca (`OVERTIME`):**
  - Thêm nút **"+ Đăng ký Tăng ca"** ngay trên `/leave-approvals` (và cho phép tạo qua `POST /api/v1/leave-requests` với `requestType: 'OVERTIME'`, `overtimeHours: 0.5..12`, `reason`).
- **Thông báo cho Phòng HCNS:**
  - API mới:
    - `GET /api/v1/leave-requests/hr-notifications` — danh sách thông báo (lọc chưa đọc / tất cả) + `unreadCount`.
    - `PATCH /api/v1/leave-requests/hr-notifications/:id/read` & `PATCH /api/v1/leave-requests/hr-notifications/read-all`.
  - UI:
    - Biểu tượng **Thông báo HCNS** (kèm badge số chưa đọc) trên Sidebar / Header cho `HR_MANAGER` & `ADMIN` (người có quyền `approvals.view_hr_notifications`).
    - Tab **"Thông báo HCNS"** ngay trong [LeaveApprovalsPage.tsx](file:///D:/Projects/Heron_Lake/HRM_System/client/src/features/leave-approvals/LeaveApprovalsPage.tsx) để Phòng HCNS theo dõi mọi lịch nghỉ & tăng ca đã được Trưởng bộ phận duyệt mà không cần thao tác duyệt lại.
  - Cập nhật text mô tả luồng trên [LeaveReasonModal.tsx](file:///D:/Projects/Heron_Lake/HRM_System/client/src/components/schedule/LeaveReasonModal.tsx) và [CaddieLeaveRequestPage.tsx](file:///D:/Projects/Heron_Lake/HRM_System/client/src/features/caddie/CaddieLeaveRequestPage.tsx) thành: *"Trưởng bộ phận duyệt → Ghi nhận chính thức ngay & gửi thông báo cho Phòng HCNS"*.

---

## 4. Phase 3: Tự động Copy lịch tuần hiện tại sang tuần kế tiếp & Giữ khóa sau Chủ Nhật

### 4.1. Logic Tự động Copy sang tuần kế tiếp (`server/src/modules/schedules/schedules.routes.ts`)
- Trong `GET /api/v1/schedules/weekly` (khi `weekNumber > 1` và `weekNumber >= activeWeekNumber`):
  - Kiểm tra từng bộ phận trong danh sách đang truy vấn:
    - Nếu bộ phận đó **có `0` bản ghi `DailySchedule` trong tuần `weekNumber`**:
      - Kiểm tra xem bộ phận đó có vừa bị chủ động bấm `CLEAR_WEEK` trong tuần `weekNumber` hay không (nếu vừa bị `CLEAR_WEEK` thì tôn trọng thao tác xóa, không tự copy đè lại).
      - Nếu **chưa bị xóa trắng**, kiểm tra tuần liền trước `weekNumber - 1`: nếu tuần `weekNumber - 1` có lịch → **tự động sao chép nguyên văn** toàn bộ lịch từ `weekNumber - 1` sang `weekNumber` (khớp theo Thứ 2→Thứ 2 .. Chủ Nhật→Chủ Nhật, giữ nguyên mã ca `shiftCode`, tự tính lại `isWorking`, `workUnits`, `hasLunch`, `hasDinner` theo `evaluateShift`).
      - Ghi 1 dòng `SystemLog` (`action: 'AUTO_COPY_WEEK'`).
      - Trả về `autoCopiedDepartments: string[]` trong JSON response để Frontend hiển thị 1 thông báo toast nhẹ nhàng: *"Đã tự động sao chép lịch từ Tuần X sang Tuần Y cho [Tên BP] — bạn có thể chỉnh sửa trực tiếp."*
  - **Không bao giờ ghi đè** nếu tuần kế tiếp đã có ít nhất 1 ô lịch được nhập/chỉnh sửa!

### 4.2. Bảo toàn khóa cứng sau hết Chủ Nhật tuần hiện tại
- Giữ nguyên logic `isPastWeek(week, todayYMD)` (`todayYMD > week.endDate` theo giờ Việt Nam `Asia/Ho_Chi_Minh`):
  - Hết Chủ Nhật (`23:59:59`), sang Thứ 2 tuần mới, tuần cũ tự động khóa (`AUTO_PAST`).
  - Trưởng bộ phận **không thể sửa ô lịch, không thể điền hàng/tuần, và không thể duyệt đơn lùi** cho tuần đã qua.
  - Chỉ tài khoản có quyền `schedules.edit_past_week` (mặc định `ADMIN` & `HR_MANAGER`) mới được phép sửa, và hệ thống tự động gắn cờ `isPastWeekEdit: true` + ghi `SystemLog` mức `WARNING`.

---

## 5. Phase 4: Module Nhật ký Hệ thống cho Admin (`/system-logs`)

### 5.1. Database & Helper (`server/prisma/schema.prisma`, `server/src/utils/systemLog.util.ts`)
- Tạo `enum LogSeverity { INFO, WARNING, ERROR }` và `model SystemLog` (cột: `module`, `action`, `severity`, `actorId`, `actorName`, `actorEmail`, `actorRole`, `targetType`, `targetId`, `summary`, `metadata`, `ipAddress`, `userAgent`, `createdAt`).
- Tạo helper `recordSystemLog(req, payload)` (non-blocking, tự bắt lỗi không ảnh hưởng luồng chính) và tích hợp vào:
  - `auth.routes.ts`: `LOGIN_SUCCESS`, `LOGIN_FAILED` (`WARNING`), `CADDIE_LOGIN_SUCCESS`, `CADDIE_LOGIN_FAILED` (`WARNING`), `CADDIE_REGISTERED`, `PASSWORD_CHANGED`, `PIN_CHANGED`, `CADDIE_PIN_RESET`.
  - `users.routes.ts`: `USER_CREATED`, `USER_UPDATED`, `USER_PERMISSIONS_UPDATED` (`WARNING`), `USER_PASSWORD_RESET`, `USER_DELETED` (`WARNING`).
  - `employees.routes.ts`: `EMPLOYEE_CREATED`, `EMPLOYEE_UPDATED`, `EMPLOYEE_RESIGNED`, `EMPLOYEE_HARD_DELETED` (`WARNING`).
  - `departments.routes.ts`: `DEPARTMENT_CREATED`, `DEPARTMENT_UPDATED`, `SHIFT_RULES_UPDATED`.
  - `schedules.routes.ts`: `WEEK_LOCK_UPDATED`, `AUTO_COPY_WEEK`, `PAST_WEEK_EDITED` (`WARNING`), `BULK_CLEAR_WEEK` (`WARNING`).
  - `leave-requests.routes.ts`: `LEAVE_APPROVED`, `OVERTIME_APPROVED`, `REQUEST_REJECTED`.
  - `leave-ledger.routes.ts` & `backup.routes.ts`: `LEAVE_CONFIG_UPDATED`, `LEAVE_ROLLOVER`, `LEAVE_IMPORT_EXCEL`, `BACKUP_EXPORTED`, `BACKUP_RESTORED` (`WARNING`).

### 5.2. API & Giao diện Admin (`server/src/modules/system-logs/`, `client/src/features/system-logs/SystemLogsPage.tsx`)
- **API (`/api/v1/system-logs`, bảo vệ bằng `requirePermission('system.audit_logs')`):**
  - `GET /api/v1/system-logs` — Phân trang + lọc `module`, `severity`, `fromDate`, `toDate`, `search`.
  - `GET /api/v1/system-logs/stats` — Thống kê nhanh: Tổng bản ghi, Sự kiện hôm nay, Cảnh báo (`WARNING`), Đăng nhập thất bại hôm nay.
  - `GET /api/v1/system-logs/export` — Xuất Excel nhật ký theo bộ lọc hiện tại.
  - `DELETE /api/v1/system-logs/purge` — Dọn log cũ hơn `N` ngày (mặc định 90 ngày, chỉ `ADMIN`).
- **Frontend (`/system-logs`):**
  - Mục **Nhật ký hệ thống** trên Sidebar (chỉ hiển thị cho tài khoản có quyền `system.audit_logs`).
  - 4 thẻ thống kê nhanh + thanh lọc (Tìm kiếm, Phân hệ, Mức độ, Từ ngày → Đến ngày) + nút **Xuất Excel** + nút **Dọn log cũ**.
  - Bảng danh sách log có phân trang rõ ràng + nút **Xem chi tiết** mở Modal xem JSON `metadata` (dữ liệu trước/sau, IP, trình duyệt).

---

## 6. Checklist kiểm thử bàn giao cho Hydrogen (Definition of Done)

- [ ] **Phase 1 — Phân quyền chi tiết:**
  - [ ] Trang `/users` hiển thị cột Quyền hạn và mở được SlideOver tích chọn từng quyền trong 6 nhóm.
  - [ ] Tích/bỏ tích 1 quyền cho tài khoản Trưởng bộ phận (VD: bật `departments.manage_rules` hoặc tắt `schedules.edit`) → đăng nhập lại bằng tài khoản đó thấy giao diện & API phản ánh đúng quyền ngay lập tức.
- [ ] **Phase 2 — Duyệt 1 cấp (Nghỉ & Tăng ca) + Thông báo HCNS:**
  - [ ] Trưởng bộ phận duyệt đơn nghỉ (`NP`, `NỐ`...) → chuyển thẳng `APPROVED`, ghi ngay vào `DailySchedule` & Bảng Phép, tạo `HrNotification` hiện badge thông báo bên Phòng HCNS.
  - [ ] Tạo & duyệt đơn Tăng ca (`OT` + số giờ) → ghi nhận ngay & gửi thông báo sang Phòng HCNS.
- [ ] **Phase 3 — Tự động Copy tuần kế tiếp & Khóa sau Chủ Nhật:**
  - [ ] Mở tuần kế tiếp đang trống → tự động copy nguyên văn từ tuần trước (không ghi đè tuần đã có dữ liệu, không tự copy lại nếu vừa bấm Xóa tuần).
  - [ ] Tuần đã qua (hết Chủ Nhật) vẫn bị khóa chặt đối với Trưởng bộ phận ở cả sửa lịch lẫn duyệt đơn.
- [ ] **Phase 4 — Nhật ký Hệ thống (`/system-logs`):**
  - [ ] Đăng nhập sai, đổi phân quyền, duyệt nghỉ/OT, khóa tuần đều ghi vào `SystemLog`.
  - [ ] Admin vào `/system-logs` lọc theo phân hệ/mức độ/ngày, xem chi tiết metadata, xuất Excel và dọn log cũ hoạt động mượt.
- [ ] **Test & Build:** Viết unit test cho `permissions.util.test.ts` + chạy `npm test` và `npm run build` xanh 100%.
