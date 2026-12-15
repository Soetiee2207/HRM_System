# 16. Kế Hoạch Nâng Cấp: Ẩn Tạm Cổng Caddie, Duyệt Nghỉ 1 Cấp HCNS (Đỏ → Xanh Trên Lịch) & Phân Hệ Tăng Ca (Giao Cho Hydrogen)

Tài liệu này mô tả chi tiết kế hoạch và danh sách task (`Task 16.1` → `Task 16.8`) để **Hydrogen** thực hiện đồng bộ 3 yêu cầu nghiệp vụ mới cho **HRM System (Đầm Vạc Golf & Resort)**:

1. **Tạm thời ẩn phần đăng nhập Caddie** (không xóa code/CSDL để dễ bật lại sau) và **bỏ bước duyệt cấp Trưởng bộ phận** trong luồng xin nghỉ.
2. **Chuẩn hóa luồng xin nghỉ 1 cấp (Tổ trưởng/TBP sửa trực tiếp trên lịch → Ô đỏ nổi bật → HCNS duyệt → Ô chuyển xanh lá)**.
3. **Xây dựng phân hệ Ghi nhận Tăng ca làm việc** theo từng bộ phận (Tổ trưởng/TBP tạo khung giờ tăng ca cho nhân sự, HCNS kiểm duyệt, tổng hợp báo cáo & xuất Excel).

---

## 1. Tóm Tắt Luồng Nghiệp Vụ Mới

### 1.1. Tạm ẩn Cổng Caddie & Chuyển duyệt nghỉ sang 1 cấp (HCNS)
- **Cổng Caddie (`CADDIE` portal)**:
  - Dùng feature flag `ENABLE_CADDIE_PORTAL = false` (ở Frontend `client/src/config/features.ts` và Backend `server/src/config/env.ts` hoặc hằng số).
  - Ẩn hoàn toàn tab đăng nhập/đăng ký Caddie trên `LoginPage.tsx`; chặn điều hướng `/caddie/*` về `/login`.
  - **Không xóa** dữ liệu nhân sự `BP.Caddie` hay mã nguồn `server/src/modules/caddie/`, `client/src/features/caddie/` — `BP.Caddie` vẫn được quản lý và xếp lịch như một bộ phận bình thường bởi tài khoản Quản lý bộ phận.
- **Luồng xin nghỉ mới (1 cấp — HCNS duyệt)**:
  ```text
  Tổ trưởng / Trưởng BP đăng nhập (DEPARTMENT_MANAGER)
    └─► Xem đúng chức năng & nhân sự bộ phận mình
    └─► Nhân viên xin nghỉ → Tổ trưởng bấm sửa ô lịch đi làm thành mã nghỉ trên Lịch chia ca tuần
         └─► Hệ thống tạo LeaveRequest với status = PENDING_HR (bỏ qua PENDING_DEPT_MANAGER)
         └─► Ô lịch trên bảng đổi thành MÀU ĐỎ NỔI BẬT ("Chờ HCNS duyệt")
    └─► Phòng HCNS (HR_MANAGER / ADMIN) xem danh sách đơn chờ duyệt & bấm DUYỆT
         └─► LeaveRequest.status = APPROVED, tự động cập nhật DailySchedule + AuditLog + Bảng phép
         └─► Ô lịch trên bảng chuyển sang MÀU XANH LÁ ("Đã được duyệt ✓")
  ```

### 1.2. Luồng Ghi nhận Tăng ca (Overtime)
```text
Nhân viên tăng ca báo Tổ trưởng / Trưởng BP
  └─► Tổ trưởng / Trưởng BP đăng nhập → Vào mục "Tăng ca" → Bấm "+ Tạo tăng ca"
       └─► Chọn 1 hoặc nhiều nhân sự trong bộ phận, chọn ngày, nhập Giờ bắt đầu – Giờ kết thúc (VD: 17:30 – 20:30)
       └─► Hệ thống tự tính số giờ tăng ca (hỗ trợ qua đêm), kiểm tra trùng khung giờ, lưu trạng thái PENDING_HR
  └─► Phòng HCNS (HR_MANAGER / ADMIN) kiểm tra & Duyệt / Từ chối
       └─► Khi duyệt: ghi nhận vào tổng giờ tăng ca tháng (hiển thị ở Báo cáo tháng & Xuất Excel)
       └─► Nếu chọn hình thức "Quy đổi nghỉ bù (COMP_OFF)": tự động cộng giờ vào quỹ compOffBalance của nhân sự
```

---

## 2. Danh Sách Task Chi Tiết Cho Hydrogen (`Task 16.1` → `Task 16.8`)

### Task 16.1: Tạm Thời Ẩn Phần Đăng Nhập Caddie (Feature Flag An Toàn)
- [ ] Tạo file `client/src/config/features.ts`:
  ```ts
  export const FEATURES = {
    ENABLE_CADDIE_PORTAL: false,
  } as const;
  ```
- [ ] Cập nhật `client/src/features/auth/LoginPage.tsx`:
  - Khi `!FEATURES.ENABLE_CADDIE_PORTAL`: ẩn hoàn toàn thanh tab chuyển đổi `Nhân sự / Quản lý` vs `Caddie`, không hiển thị form đăng nhập/đăng ký mã PIN Caddie, chỉ hiển thị form đăng nhập Email & Password (`STAFF`).
- [ ] Cập nhật `client/src/App.tsx`:
  - Khi `!FEATURES.ENABLE_CADDIE_PORTAL`: các route `/caddie/*` chuyển hướng về `/login` (hoặc `/dashboard` nếu đã đăng nhập tài khoản quản trị).
- [ ] Cập nhật `server/src/modules/caddie/` hoặc `server/src/modules/auth/auth.routes.ts`:
  - Thêm kiểm tra biến môi trường `ENABLE_CADDIE_PORTAL` (mặc định `'false'` trong `server/src/config/env.ts`): nếu chưa bật, trả `403` với thông báo `"Cổng đăng nhập Caddie đang tạm đóng."` ở các endpoint `/auth/caddie/*` để đồng bộ bảo mật giữa FE và BE.

---

### Task 16.2: Bỏ Bước Duyệt Cấp Trưởng Bộ Phận — Chuyển Sang Duyệt 1 Cấp Bởi HCNS
- [ ] Cập nhật `server/src/modules/leave-requests/leave-requests.routes.ts`:
  - Tại `POST /api/v1/leave-requests`:
    - Khi `DEPARTMENT_MANAGER` tạo đơn nghỉ, tạo thẳng với **`status: 'PENDING_HR'`** (thay vì `'PENDING_DEPT_MANAGER'`), đồng thời điền sẵn `deptReviewedById: req.user!.id`, `deptReviewedAt: new Date()`, `deptReviewNote: 'Tổ trưởng/TBP tạo trực tiếp trên lịch'`.
    - Giữ nguyên cơ chế `applyImmediately: true` cho `ADMIN` / `HR_MANAGER` khi cần duyệt/điền ngay.
  - Tại `GET /api/v1/leave-requests`:
    - Cập nhật `pendingForMeCount`:
      - Với `HR_MANAGER` / `ADMIN`: đếm `PENDING_HR` (cộng thêm `PENDING_DEPT_MANAGER` nếu còn tồn đọng dữ liệu cũ để không sót đơn).
      - Với `DEPARTMENT_MANAGER`: đặt `pendingForMeCount = 0` (vì TBP không còn bước tự duyệt, TBP chỉ tạo đơn và theo dõi trạng thái HCNS duyệt).
  - Tại `PATCH /api/v1/leave-requests/:id/hr-approve` (và `reject`):
    - Cho phép `HR_MANAGER` / `ADMIN` duyệt hoặc từ chối cả đơn đang ở `PENDING_HR` (và cả `PENDING_DEPT_MANAGER` nếu còn đơn cũ trong DB trước khi nâng cấp).
  - Cho phép `DEPARTMENT_MANAGER` hủy (`PATCH /:id/cancel`) đơn do bộ phận mình gửi khi đơn đang ở trạng thái `PENDING_HR`.
- [ ] Cập nhật `client/src/components/layout/AppShell.tsx`:
  - Sửa query badge thông báo ở dòng 48: gọi `/leave-requests` với `status: 'PENDING_HR'` (chỉ hiển thị badge số đơn chờ duyệt trên menu `Duyệt lịch nghỉ` khi `isAdminOrHR` và `pendingBadgeCount > 0`).
- [ ] Cập nhật `client/src/features/leave-approvals/LeaveApprovalsPage.tsx`:
  - Ẩn hoàn toàn nút **"TBP duyệt"** và nhãn/tab `Chờ Trưởng BP duyệt` (`PENDING_DEPT_MANAGER`).
  - Với `HR_MANAGER` / `ADMIN`:
    - Tab mặc định là **`Chờ HCNS duyệt`** (`PENDING_HR`) có nút **Duyệt** & **Từ chối** ngay trên từng dòng.
    - Các tab còn lại: **`Đã duyệt`** (`APPROVED`), **`Từ chối / Đã hủy`** (`HISTORY`).
  - Với `DEPARTMENT_MANAGER`:
    - Đổi tiêu đề / nhãn hiển thị rõ ràng hơn (VD: **`Đơn xin nghỉ bộ phận`**), tab mặc định là **`Đang chờ HCNS duyệt`** (`PENDING_HR`, có nút **Hủy đơn**), **`Đã được duyệt`** (`APPROVED`), **`Từ chối / Đã hủy`** (`HISTORY`).

---

### Task 16.3: Đổi Màu Ô Lịch Trực Quan Trên Bảng Chia Ca (Chờ HCNS = Đỏ Nổi Bật → Đã Duyệt = Xanh Lá)
- [ ] Cập nhật `server/src/modules/schedules/schedules.routes.ts` (`GET /api/v1/schedules/weekly`):
  - Ngoài truy vấn `pendingLeaves` (`status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR'] }`), truy vấn thêm `approvedLeaves` (`status: 'APPROVED'`) trong cùng `year`, `weekNumber` (và `departmentId` nếu scoped):
    ```ts
    prisma.leaveRequest.findMany({
      where: {
        year,
        weekNumber: week.weekNumber,
        status: 'APPROVED',
        ...(scopedDeptId ? { departmentId: scopedDeptId } : {}),
      },
      select: {
        id: true,
        employeeId: true,
        workDate: true,
        requestedShiftCode: true,
        previousShiftCode: true,
        reason: true,
        hrReviewedAt: true,
        hrReviewedBy: { select: { fullName: true } },
      },
    })
    ```
  - Trả thêm trường `approvedLeaves: Record<string, ApprovedLeaveCell>` trên từng `employee` trong response (song song với `pendingLeaves`).
- [ ] Cập nhật `client/src/types/index.ts`:
  - Bổ sung interface `ApprovedLeaveCell` và trường `approvedLeaves?: Record<string, ApprovedLeaveCell>` trên `WeeklyEmployeeRow`.
- [ ] Cập nhật `client/src/features/schedules/SchedulesPage.tsx`:
  - Truyền `approvedLeave={emp.approvedLeaves?.[d.date]}` xuống `<ShiftCellEditor />`.
  - Cập nhật chú thích màu sắc (legend/banner nhỏ phía trên bảng lịch) giải thích trực quan:
    - Ô **Đỏ**: `Chờ HCNS duyệt nghỉ`
    - Ô **Xanh lá**: `HCNS đã duyệt nghỉ ✓`
- [ ] Cập nhật `client/src/components/schedule/ShiftCellEditor.tsx`:
  - **Khi ô có `pendingLeave` (đang chờ HCNS duyệt)**:
    - Hiển thị nổi bật màu đỏ: `bg-red-600 text-white font-bold ring-2 ring-inset ring-red-800 hover:bg-red-700` (ưu tiên đè lên `getShiftCellTone` thông thường để "đỏ lòm" nhìn phát thấy ngay!).
    - Nội dung ô: hiển thị mã nghỉ đang xin (`pendingLeave.requestedShiftCode`, hoặc `ca cũ → mã nghỉ` khi hover) + nhãn nhỏ góc trên `Chờ HCNS` (`bg-red-900/80 text-white`).
    - Tooltip ghi rõ: `Chờ HCNS duyệt nghỉ: ${entry?.shiftCode || 'Trống'} → ${pendingLeave.requestedShiftCode} · Lý do: ${pendingLeave.reason}`.
  - **Khi ô có `approvedLeave` (HCNS đã duyệt và không có đơn pending mới đè lên)**:
    - Hiển thị nổi bật màu xanh lá: `bg-emerald-600 text-white font-bold ring-2 ring-inset ring-emerald-800 hover:bg-emerald-700` kèm dấu tích nhỏ `✓` ở góc trên (`bg-emerald-900/70 text-white`).
    - Tooltip ghi rõ: `Đã được HCNS duyệt (${approvedLeave.hrReviewedByName || 'HCNS'}) · Lý do: ${approvedLeave.reason}`.
  - *(Kiểm tra tương thích)*: Khi Tổ trưởng bấm vào ô ca đi làm và chọn mã nghỉ (vd `NP`, `NBG`, `NỐ`...), `LeaveRequestModal` mở ra nhập lý do → bấm Gửi → gọi `POST /api/v1/leave-requests` → invalidate `weekly-schedule` → ô đó lập tức chuyển sang **Đỏ**! Khi HCNS duyệt xong → invalidate/refetch → ô đó chuyển sang **Xanh lá**!

---

### Task 16.4: Thiết Kế Database & Migration Cho Phân Hệ Tăng Ca (`OvertimeRecord`)
- [ ] Cập nhật `server/prisma/schema.prisma`:
  - Thêm 2 enum mới:
    ```prisma
    enum OvertimeStatus {
      PENDING_HR
      APPROVED
      REJECTED
      CANCELLED
    }

    enum OvertimeCompensationType {
      COMP_OFF   // Quy đổi sang giờ nghỉ bù (cộng vào compOffBalance)
      PAID_OT    // Tính lương tăng ca
    }
    ```
  - Thêm model `OvertimeRecord`:
    ```prisma
    model OvertimeRecord {
      id               String                   @id @default(uuid()) @db.Uuid
      employeeId       String                   @map("employee_id") @db.Uuid
      departmentId     String                   @map("department_id") @db.Uuid
      workDate         DateTime                 @map("work_date") @db.Date
      year             Int                      @default(2027)
      weekNumber       Int                      @map("week_number")
      startTime        String                   @map("start_time") @db.VarChar(5) // "HH:mm"
      endTime          String                   @map("end_time") @db.VarChar(5)   // "HH:mm"
      hours            Decimal                  @db.Decimal(4, 2)
      multiplier       Decimal                  @default(1.5) @db.Decimal(3, 1)
      compensationType OvertimeCompensationType @default(COMP_OFF) @map("compensation_type")
      reason           String                   @db.Text
      status           OvertimeStatus           @default(PENDING_HR)

      createdById  String    @map("created_by_id") @db.Uuid
      reviewedById String?   @map("reviewed_by_id") @db.Uuid
      reviewedAt   DateTime? @map("reviewed_at")
      reviewNote   String?   @map("review_note") @db.VarChar(255)

      createdAt DateTime @default(now()) @map("created_at")
      updatedAt DateTime @updatedAt @map("updated_at")

      employee   Employee   @relation(fields: [employeeId], references: [id], onDelete: Cascade)
      department Department @relation(fields: [departmentId], references: [id], onDelete: Cascade)
      createdBy  User       @relation("OvertimeCreatedBy", fields: [createdById], references: [id], onDelete: Restrict)
      reviewedBy User?      @relation("OvertimeReviewedBy", fields: [reviewedById], references: [id], onDelete: SetNull)

      @@index([departmentId, workDate])
      @@index([employeeId, workDate])
      @@index([status, workDate])
      @@index([year, weekNumber])
      @@map("overtime_records")
    }
    ```
  - Bổ sung relation tương ứng trên `Department`, `Employee`, `User` (`createdOvertimes`, `reviewedOvertimes`).
- [ ] Chạy `npm run db:push` (hoặc tạo migration + `prisma generate`) để đồng bộ lên PostgreSQL.

---

### Task 16.5: Xây Dựng Backend Module Tăng Ca (`server/src/modules/overtime/`)
- [ ] Tạo `server/src/modules/overtime/overtime.util.ts` (hàm pure dễ viết unit test):
  - `calculateOvertimeHours(startTime: string, endTime: string): number`:
    - Validate định dạng `HH:mm` (`00:00` → `23:59`).
    - Nếu `endMinutes <= startMinutes`, tự hiểu tăng ca **qua đêm** (`endMinutes + 24 * 60 - startMinutes`).
    - Chặn ca tăng ca không hợp lệ (`<= 0` hoặc `> 16` giờ).
    - Làm tròn 2 chữ số thập phân (VD: `17:30` → `20:00` = `2.5`, `22:00` → `00:30` = `2.5`).
  - `hasOvertimeOverlap(existingRanges, startTime, endTime): boolean`:
    - Kiểm tra trùng khung giờ tăng ca cho cùng 1 nhân sự trong cùng 1 ngày (xử lý chuẩn cả khoảng qua đêm).
- [ ] Tạo `server/src/modules/overtime/overtime.routes.ts` (mount `/api/v1/overtime` trong `server/src/app.ts`, dùng `authenticate, requireNonCaddie`):
  - `GET /api/v1/overtime`:
    - Query: `year` (default `2027`), `month` (optional `1..12`), `weekNumber` (optional), `departmentId` (bị khóa cứng theo `resolveScopedDepartmentId`), `status`, `search`.
    - Trả về `items` (kèm `employee`, `department`, `createdBy`, `reviewedBy`) và `summary` (`totalRecords`, `pendingCount`, `approvedCount`, `approvedHours`, `pendingHours`, `compOffHours`, `paidOtHours`).
  - `POST /api/v1/overtime`:
    - Hỗ trợ tạo cho **1 hoặc nhiều nhân sự cùng lúc**:
      ```ts
      {
        employeeIds: string[], // min 1, max 50
        workDate: "YYYY-MM-DD",
        startTime: "17:30",
        endTime: "20:00",
        multiplier?: 1.5 | 2.0 | 3.0,
        compensationType?: "COMP_OFF" | "PAID_OT",
        reason: string,
        approveImmediately?: boolean // chỉ có tác dụng với ADMIN / HR_MANAGER
      }
      ```
    - Kiểm tra quyền bộ phận cho toàn bộ `employeeIds`, kiểm tra trùng khung giờ trong ngày, tự tính `hours` & `weekNumber`.
    - Nếu `DEPARTMENT_MANAGER` tạo → `status = 'PENDING_HR'`. Nếu `ADMIN`/`HR_MANAGER` chọn `approveImmediately = true` → `status = 'APPROVED'` và cộng `compOffBalance` nếu `COMP_OFF`.
  - `PATCH /api/v1/overtime/:id`:
    - Cho phép `DEPARTMENT_MANAGER` sửa khi bản ghi thuộc bộ phận mình và `status === 'PENDING_HR'`.
    - Cho phép `ADMIN`/`HR_MANAGER` sửa và tự tính lại `hours` (nếu bản ghi đã `APPROVED` và `COMP_OFF`, tự điều chỉnh phần chênh lệch `compOffBalance`).
  - `DELETE /api/v1/overtime/:id`:
    - `DEPARTMENT_MANAGER` chỉ được xóa khi `status === 'PENDING_HR'`; `ADMIN`/`HR_MANAGER` xóa được mọi trạng thái (nếu đã `APPROVED` + `COMP_OFF` thì tự hoàn trừ `compOffBalance`).
  - `PATCH /api/v1/overtime/:id/approve` (`requireAdminOrHR`):
    - Chuyển `PENDING_HR` → `APPROVED`, lưu `reviewedById`, `reviewedAt`, `reviewNote`.
    - Nếu `compensationType === 'COMP_OFF'`, cộng `hours` vào `Employee.compOffBalance` trong cùng `prisma.$transaction`.
  - `PATCH /api/v1/overtime/:id/reject` (`requireAdminOrHR`):
    - Chuyển `PENDING_HR` → `REJECTED`, bắt buộc nhập `reviewNote` (tối thiểu 3 ký tự).
  - `GET /api/v1/overtime/export`:
    - Xuất file Excel `BANG_TANG_CA_THANG_{MM}_{YYYY}.xlsx` bằng `ExcelJS` (gồm danh sách chi tiết từng lượt tăng ca + tổng giờ theo nhân sự/bộ phận).

---

### Task 16.6: Xây Dựng Giao Diện Quản Lý Tăng Ca (`OvertimePage.tsx`) & Tích Hợp Điều Hướng
- [ ] Tạo `client/src/features/overtime/OvertimePage.tsx` (lazy load trong `App.tsx`, route `/overtime`):
  - **Thanh lọc trên cùng**: Chọn Tháng (`01/2027`..`12/2027`), Bộ phận (nếu `ADMIN`/`HR_MANAGER`), Trạng thái (`Tất cả`, `Chờ HCNS duyệt`, `Đã duyệt`, `Từ chối`), ô tìm kiếm nhân sự, nút **`Xuất Excel`** và nút nổi bật **`+ Tạo tăng ca`**.
  - **Dải KPI**: Tổng lượt tăng ca, Chờ HCNS duyệt, Tổng giờ đã duyệt, Giờ quy đổi nghỉ bù (`COMP_OFF`) / Tính lương (`PAID_OT`).
  - **Bảng danh sách tăng ca**:
    - Cột: `Ngày`, `Nhân sự`, `Bộ phận`, `Khung giờ` (VD: `17:30 – 20:30`), `Số giờ` (`3.0h`), `Hệ số` (`1.5x`), `Hình thức`, `Lý do / Công việc`, `Người tạo`, `Trạng thái`, `Thao tác`.
    - `DEPARTMENT_MANAGER`: Thấy nút **Sửa** / **Xóa** với dòng đang `Chờ HCNS duyệt`.
    - `HR_MANAGER` / `ADMIN`: Thấy nút **Duyệt** (xanh) / **Từ chối** (đỏ) trực tiếp trên dòng `PENDING_HR`.
  - **Modal `+ Tạo tăng ca` (`OvertimeFormModal`)**:
    - Cho phép chọn **1 hoặc nhiều nhân sự** thuộc bộ phận (có checkbox + tìm nhanh theo tên/mã NV).
    - Chọn ngày (`input type="date"`), nhập `Giờ bắt đầu` (`input type="time"`, VD `17:30`) và `Giờ kết thúc` (`input type="time"`, VD `20:30`).
    - Tự động hiển thị live badge số giờ tăng ca (`Tổng: 3.00 giờ`, có chú thích `(qua đêm)` nếu giờ kết thúc < giờ bắt đầu).
    - Chọn hệ số (`1.5x Ngày thường`, `2.0x Ngày nghỉ tuần`, `3.0x Ngày lễ`), hình thức (`Quy đổi nghỉ bù giờ`, `Tính công tăng ca`) và nhập lý do/nội dung công việc tăng ca.
- [ ] Cập nhật `client/src/components/layout/AppShell.tsx`:
  - Thêm mục menu **`Tăng ca`** (icon `Clock`) trên Sidebar (ngay dưới `Bảng phép năm`) và trong Mobile Navigation / Mobile More Drawer cho cả `DEPARTMENT_MANAGER`, `HR_MANAGER`, `ADMIN`.
  - Hiển thị badge số lượng đơn tăng ca đang chờ HCNS duyệt (khi `isAdminOrHR`).

---

### Task 16.7: Tích Hợp Tăng Ca Vào Báo Cáo Tháng, Lịch Tuần & Module Backup
- [ ] Cập nhật `server/src/modules/reports/reports.routes.ts` & `client/src/features/reports/ReportsPage.tsx`:
  - Truy vấn tổng giờ tăng ca đã `APPROVED` trong tháng theo `employeeId` và bổ sung cột **`Giờ tăng ca`** (`overtimeHours`) vào bảng Báo cáo tháng trên Web và file Excel `BAO_CAO_THANG_*.xlsx`.
- [ ] Cập nhật `server/src/modules/schedules/schedules.routes.ts` & `client/src/components/schedule/ShiftCellEditor.tsx`:
  - Hiển thị tag nhỏ gọn `+2.5h` (màu tím/cam nhạt) ở góc ô ngày trên `Lịch chia ca tuần` nếu nhân sự có bản ghi tăng ca (`PENDING_HR` hoặc `APPROVED`) trong ngày đó, hover xem khung giờ chi tiết.
- [ ] Cập nhật `server/src/modules/backup/backup.types.ts` & `backup.service.ts`:
  - Bổ sung bảng `overtimeRecords` vào `createBackupSnapshot`, `getCurrentDbCounts` và `executeBackupRestore` (giữ tương thích ngược với các file backup cũ chưa có trường `overtimeRecords` bằng `.optional().default([])`).

---

### Task 16.8: Unit Test & Kiểm Thử Toàn Diện
- [ ] Tạo `server/src/modules/overtime/overtime.util.test.ts`:
  1. Tính giờ tăng ca trong ngày (`17:30` → `20:00` = `2.5`, `18:00` → `19:45` = `1.75`).
  2. Tính giờ tăng ca qua đêm (`22:00` → `01:30` = `3.5`).
  3. Chặn thời gian không hợp lệ (`start === end`, `> 16` giờ, sai định dạng `HH:mm`).
  4. Phát hiện trùng khung giờ tăng ca trong cùng ngày (`17:30–20:00` trùng với `19:00–21:00`, không trùng với `20:00–22:00`).
- [ ] Cập nhật/bổ sung test trong `backup.service.test.ts` xác nhận file backup cũ không có `overtimeRecords` vẫn parse hợp lệ.
- [ ] Chạy toàn bộ bộ lệnh kiểm tra:
  - `npm run db:push` (hoặc `prisma generate`)
  - `.\node_modules\.bin\tsc.cmd --noEmit -p api/tsconfig.json`
  - `npm run build`
  - `npm test`
  Đảm bảo **0 lỗi TypeScript, build thành công, 100% test pass**.

---

## 3. Definition of Done (Tiêu Chí Nghiệm Thu)

- [ ] Trang đăng nhập chỉ còn đăng nhập Email & Mật khẩu cho quản trị/bộ phận; cổng đăng nhập Caddie đã được ẩn gọn qua feature flag (không mất code/data).
- [ ] Tổ trưởng/TBP sửa ô lịch đi làm thành mã nghỉ trên `Lịch chia ca tuần` → đơn đi thẳng tới Phòng HCNS (`PENDING_HR`), ô lịch đổi **màu đỏ nổi bật**.
- [ ] Phòng HCNS vào `Duyệt lịch nghỉ` bấm **Duyệt** → ô lịch trên `Lịch chia ca tuần` tự động chuyển sang **màu xanh lá (đã duyệt ✓)**, đồng bộ công/suất ăn/bảng phép.
- [ ] Tổ trưởng/TBP tạo được tăng ca cho 1 hoặc nhiều nhân sự trong bộ phận theo khung giờ `từ mấy giờ đến mấy giờ`, tự tính số giờ, chống trùng giờ.
- [ ] Phòng HCNS duyệt/từ chối được tăng ca, xuất Excel tăng ca tháng và thấy tổng giờ tăng ca trong Báo cáo tháng.
- [ ] `overtimeRecords` được bao phủ trong Backup & Restore (vẫn đọc được file backup cũ).
- [ ] `tsc`, `npm run build`, `npm test` đạt **0 lỗi, 100% pass**.
