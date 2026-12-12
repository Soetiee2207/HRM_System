# Kế hoạch Nâng cấp Hệ thống HRM — Giao cho Hydrogen triển khai

> **Tài liệu số:** `13`  
> **Đối tượng thực hiện:** Hydrogen (Dev/AI Agent)  
> **Phạm vi:** 5 Phase nâng cấp toàn diện cho **HRM_System** (React 19 + Vite + TailwindCSS v4 + Express + Prisma + PostgreSQL trên Vercel/Neon), tham chiếu cấu trúc nghiệp vụ từ file mẫu `PHÉP NĂM 2026.xlsx`.  
> **Nguyên tắc:** Không làm phá vỡ dữ liệu lịch chia ca hiện có, giữ kiến trúc vận hành miễn phí (0đ/tháng), đồng bộ 1 nguồn dữ liệu duy nhất (*Single Source of Truth*) giữa **Lịch chia ca tuần ↔ Duyệt nghỉ 2 cấp ↔ Bảng Phép ↔ Dashboard ↔ PWA Mobile**.

---

## 1. Tổng quan 5 Phase triển khai

| Phase | Hạng mục | Nội dung cốt lõi | Phụ thuộc |
| :---: | :--- | :--- | :---: |
| **Phase 1** | **Phân quyền Phòng HCNS (`HR_MANAGER`) & Khóa tuần** | Thêm role `HR_MANAGER` (xem/thêm/sửa nhân sự toàn công ty, dùng module Công thức, sửa trực tiếp lịch mọi bộ phận như Admin); Tự động khóa tuần quá khứ khi sang tuần mới (chỉ `ADMIN` & `HR_MANAGER` sửa được); Chặn tối đa **1 ngày `NT`/tuần**. | Nền tảng |
| **Phase 2** | **Quy trình Duyệt lịch nghỉ 2 cấp** | Chọn mã nghỉ khác `NT` trên lịch tuần bắt buộc hiện Popup nhập lý do (không có lý do = vô hiệu) -> **Chờ Trưởng bộ phận duyệt (Cấp 1)** -> **Đẩy lên Phòng HCNS duyệt cuối (Cấp 2)** -> Mới ghi chính thức lên hệ thống. | Phase 1 |
| **Phase 3** | **Module Bảng Phép Năm (`/leave-ledger`)** | Theo dõi phép theo từng tháng với đủ cột `TN, PC, NL, NBL, NT, NBT, NỐ, NCỐ, NBH, NTS, NKL`; Engine tính phép chuẩn: **Phép tồn năm trước (tối đa 2 ngày, hết hạn 31/03) → Phép thâm niên → Phép năm cộng dồn (1 ngày/tháng)**; Import/Export Excel & Chốt tồn cuối năm. | Phase 1, 2 |
| **Phase 4** | **Dashboard Bộ phận (`/dashboard`)** | Lời chào theo khung giờ + Thời tiết/Nhiệt độ Đầm Vạc + 4 KPI hôm nay (Đi làm / Nghỉ / Ăn trưa / Ăn tối) + Thanh tra cứu nhanh phép còn lại (nối thẳng Engine Phase 3) + Danh sách ai nghỉ lý do gì / ai đi làm. | Phase 2, 3 |
| **Phase 5** | **Tái cấu trúc Web thành PWA (Mobile-First)** | Cấu hình PWA cài lên màn hình chính iOS/Android, Bottom Navigation trên điện thoại, tập trung nắm nhanh ai nghỉ lý do gì / ai đi làm / tra phép nhanh / duyệt đơn 2 chạm; rút gọn bảng lịch tuần trên mobile. | Phase 2, 3, 4 |

```mermaid
flowchart LR
    P1["Phase 1<br/>HR_MANAGER + Khóa tuần + Luật 1 NT/tuần"] --> P2["Phase 2<br/>Duyệt nghỉ 2 cấp<br/>(Popup lý do -> TBP -> HCNS)"]
    P2 --> P3["Phase 3<br/>Module Bảng Phép Năm<br/>(Tồn 31/03 -> Thâm niên -> Cộng dồn)"]
    P3 --> P4["Phase 4<br/>Dashboard Bộ phận<br/>(KPI + Tra phép + Thời tiết)"]
    P4 --> P5["Phase 5<br/>PWA & Mobile-First<br/>(App + Bottom Nav + Mobile Views)"]
```

---

## 2. Phase 1: Phân quyền Phòng HCNS (`HR_MANAGER`), Khóa tuần quá khứ & Luật 1 `NT`/tuần

### 2.1. Thay đổi Database (`server/prisma/schema.prisma`)
1. Cập nhật `enum Role`:
   ```prisma
   enum Role {
     ADMIN
     HR_MANAGER
     DEPARTMENT_MANAGER
   }
   ```
2. Bổ sung trường ngày ký HĐLĐ chính thức cho `Employee` (phục vụ tính thâm niên ở Phase 3, tách bạch với `joinDate` nếu cần hoặc fallback về `joinDate`):
   ```prisma
   contractDate DateTime? @map("contract_date") @db.Date
   ```
3. Tạo migration `add_hr_manager_role_and_contract_date`.
4. Cập nhật seed: gán tài khoản đại diện `BP.HCNS` với `role = HR_MANAGER`.

### 2.2. Ma trận phân quyền Backend (`server/src/middlewares/rbac.middleware.ts`)
Bổ sung middleware & helper:
- `requireAdminOrHR`: cho phép `ADMIN` và `HR_MANAGER`.
- `resolveScopedDepartmentId(req, requestedDepartmentId)`:
  - `ADMIN` và `HR_MANAGER`: xem/chọn được **tất cả các bộ phận** (`requestedDepartmentId || undefined`).
  - `DEPARTMENT_MANAGER`: khóa chặt về `req.user.departmentId`.

| Chức năng / API | `ADMIN` | `HR_MANAGER` (Phòng HCNS) | `DEPARTMENT_MANAGER` |
| :--- | :---: | :---: | :---: |
| `GET /departments` | Tất cả | Tất cả | Bộ phận mình |
| `GET / PUT /departments/:id/shift-rules` (**Công thức ca/nghỉ**) | **Có** | **Có (mọi bộ phận)** | Chỉ `GET` bộ phận mình |
| `POST / PATCH / DELETE /departments` | Có | `PATCH` suất ăn cộng thêm (nếu cần), không xóa bộ phận | Không |
| `GET /employees`, `GET /employees/:id` | Tất cả | **Tất cả phòng ban** | Bộ phận mình |
| `POST / PATCH /employees`, `PATCH /employees/reorder` | Có | **Có (Thêm/Sửa hồ sơ nhân sự)** | Không |
| `DELETE /employees/:id` | Xóa mềm + cứng | Chỉ chuyển trạng thái `RESIGNED` (không xóa cứng) | Không |
| `GET /schedules/*`, `PUT /schedules/cell`, `POST /row-fill`, `bulk-fill` | **Mọi bộ phận, mọi tuần** | **Mọi bộ phận, mọi tuần (như Admin)** | Chỉ bộ phận mình & tuần chưa khóa |
| `PUT /schedules/week-lock` (Chốt/Mở khóa tuần) | Có | **Có** | Không |
| `GET /reports/*`, `GET /excel/export`, `POST /excel/import` | Tất cả | Tất cả | Bộ phận mình (chỉ xem/xuất) |
| `GET / POST / PATCH /users` & `/backup/*` | **Chỉ Admin** | Không | Không |

### 2.3. Quy tắc Khóa tuần tự động khi bước sang tuần mới
- Nghiệp vụ: Ví dụ Tuần 1 là từ ngày 1–6 (hoặc Thứ 2–Chủ Nhật của Tuần 1). Khi đồng hồ hệ thống (múi giờ Việt Nam `Asia/Ho_Chi_Minh`) bước sang ngày đầu tiên của Tuần 2 (`todayYMD > week.endDate`), **Tuần 1 tự động chuyển sang trạng thái `AUTO_PAST` (Đã khóa)**.
- Kiểm tra & cập nhật `server/src/utils/weekLock.util.ts`:
  ```ts
  const isPrivileged = params.role === 'ADMIN' || params.role === 'HR_MANAGER';
  const canEdit = isPrivileged ? true : !isLockedForManager;
  ```
- Cập nhật `assertDeptWeekEditable()` trong `server/src/modules/schedules/schedules.routes.ts`:
  - Cho phép `ADMIN` và `HR_MANAGER` bỏ qua khóa tuần tự động/thủ công (vẫn ghi `isPastWeekEdit = true` vào `ScheduleAuditLog` để kiểm toán minh bạch).
  - `DEPARTMENT_MANAGER` bị chặn hoàn toàn (`403 WEEK_LOCKED`) khi tuần đã kết thúc hoặc bị chốt sổ.

### 2.4. Luật "Mỗi tuần chỉ được tối đa 1 ngày Nghỉ tuần (`NT`)"
- Tạo helper dùng chung `assertMaxOneWeeklyOffPerWeek(tx, employeeId, workDate, newShiftCode)`:
  - Nếu `normalizeShiftCode(newShiftCode).toUpperCase() === 'NT'`:
    - Xác định tuần chứa `workDate` (`gridStartDate` .. `gridEndDate`).
    - Đếm số bản ghi `DailySchedule` của `employeeId` trong tuần đó có `shiftCode = 'NT'` và `workDate != currentWorkDate`.
    - Nếu đã có `>= 1` -> ném lỗi `400 Bad Request`: *"Mỗi tuần mỗi nhân sự chỉ được tối đa 1 ngày Nghỉ tuần (NT). Nhân sự này đã có NT vào ngày DD/MM."*
- Áp dụng kiểm tra này ở tất cả điểm ghi lịch: `PUT /schedules/cell`, `POST /schedules/row-fill`, `POST /schedules/bulk-fill`, và cả Frontend (cảnh báo ngay khi chọn `NT` thứ 2 trong cùng 1 tuần).

### 2.5. Thay đổi Frontend (Phase 1)
- `client/src/App.tsx`: Thêm `<AdminOrHRRoute>` cho `/departments`, giữ `<AdminRoute>` cho `/users`.
- `client/src/components/layout/AppShell.tsx`: Hiện menu **Bộ phận & Công thức** cho `ADMIN` & `HR_MANAGER`; hiển thị badge `Phòng HCNS`.
- `client/src/features/departments/DepartmentsPage.tsx`: Cho `HR_MANAGER` sửa bảng công thức ca/nghỉ của mọi bộ phận, ẩn nút xóa bộ phận.
- `client/src/features/employees/EmployeesPage.tsx`, `SchedulesPage.tsx`, `ReportsPage.tsx`: Mở bộ lọc toàn bộ phòng ban và quyền thêm/sửa cho `HR_MANAGER`.
- `client/src/features/users/UsersPage.tsx`: Cho `ADMIN` chọn role `HR_MANAGER` khi tạo/sửa tài khoản.

---

## 3. Phase 2: Quy trình Duyệt lịch nghỉ 2 cấp (Popup lý do -> TBP -> HCNS)

### 3.1. Luồng nghiệp vụ chuẩn
1. **Mã nghỉ điền trực tiếp (không cần duyệt):** Chỉ duy nhất **`NT`** (Nghỉ tuần — vẫn phải thỏa luật tối đa 1 ngày `NT`/tuần).
2. **Tất cả các mã nghỉ còn lại:** `NP`, `1/2P`, `NBT`, `NBG`, `NL`, `NBL`, `NỐ`, `NCỐ`, `NKL`, `NBH`, `NTS` (và các mã nghỉ cũ tương thích nếu có).
   - Khi người dùng chọn/nhập một mã nghỉ khác `NT` trên bảng lịch chia ca tuần:
     - **Bắt buộc bật Popup nhập lý do nghỉ** (`LeaveReasonModal`).
     - Nếu người dùng bấm **Hủy / Đóng popup / Không nhập lý do** -> **Vô hiệu thay đổi**, ô lịch giữ nguyên giá trị cũ.
     - Nếu nhập lý do hợp lệ (không rỗng, tối thiểu 3 ký tự) và bấm **Gửi duyệt**:
       - **KHÔNG ghi đè vào `DailySchedule`** (chưa hiển thị chính thức trên hệ thống, chưa tính vào Bếp ăn / Báo cáo tháng / Bảng Phép).
       - Tạo đơn `LeaveRequest` ở trạng thái **`PENDING_DEPT_MANAGER`** (*Chờ Trưởng bộ phận duyệt*).
       - Trên lưới lịch tuần hiển thị badge trạng thái chờ duyệt nhỏ ngay tại ô đó (ví dụ chấm cam *"Chờ TBP: NP"*).
3. **Cấp 1 — Trưởng bộ phận duyệt (`DEPARTMENT_MANAGER`):**
   - Xem danh sách đơn `PENDING_DEPT_MANAGER` thuộc bộ phận mình.
   - Bấm **Duyệt** -> chuyển trạng thái thành **`PENDING_HR`** (*Chờ Phòng HCNS duyệt cuối*), lưu người duyệt & thời gian duyệt Cấp 1.
   - Bấm **Từ chối** (bắt buộc lý do từ chối) -> chuyển thành **`REJECTED`**, `DailySchedule` giữ nguyên.
4. **Cấp 2 — Phòng HCNS duyệt cuối (`HR_MANAGER` hoặc `ADMIN`):**
   - Xem danh sách đơn `PENDING_HR` của tất cả các bộ phận.
   - Bấm **Duyệt cuối** -> chạy trong `prisma.$transaction`:
     1. Cập nhật `LeaveRequest.status = 'APPROVED'`, lưu `hrReviewedById`, `hrReviewedAt`, `hrReviewNote`.
     2. Tính công & suất ăn qua `evaluateShift()` và **`upsert` chính thức vào `DailySchedule`** (lưu `cellNote = reason`).
     3. Ghi `ScheduleAuditLog` (`action = 'LEAVE_APPROVED'`).
     4. Lúc này lịch nghỉ **mới chính thức hiển thị trên toàn hệ thống** (Lịch tuần, Bảng Phép, Dashboard hôm nay, Bếp ăn, Báo cáo tháng, Xuất Excel).
   - Bấm **Từ chối** (bắt buộc lý do từ chối) -> chuyển thành **`REJECTED`**, `DailySchedule` giữ nguyên.

> [!NOTE]
> Với `ADMIN` hoặc `HR_MANAGER` khi thao tác sửa lịch trực tiếp cho các tình huống đặc biệt/quá khứ: vẫn nên mặc định mở popup lý do khi chọn mã nghỉ khác `NT` để lưu vết lý do nghỉ cho Dashboard/Mobile, kèm tùy chọn *"Duyệt & áp dụng ngay (quyền HCNS/Admin)"* nếu cần xử lý nhanh.

```mermaid
stateDiagram-v2
    [*] --> PopupReason: Chọn mã nghỉ ≠ NT
    PopupReason --> Cancelled: Hủy / Trống lý do (Vô hiệu)
    PopupReason --> PENDING_DEPT_MANAGER: Nhập lý do & Gửi duyệt
    PENDING_DEPT_MANAGER --> REJECTED: Trưởng bộ phận từ chối
    PENDING_DEPT_MANAGER --> CANCELLED: Người tạo hủy đơn
    PENDING_DEPT_MANAGER --> PENDING_HR: Trưởng bộ phận duyệt (Cấp 1)
    PENDING_HR --> REJECTED: Phòng HCNS từ chối
    PENDING_HR --> APPROVED: Phòng HCNS duyệt cuối (Cấp 2)
    APPROVED --> [*]: Transaction ghi DailySchedule + AuditLog + Cập nhật Bảng Phép
```

### 3.2. Thiết kế Database (`server/prisma/schema.prisma`)
- Thêm `enum LeaveRequestStatus { PENDING_DEPT_MANAGER, PENDING_HR, APPROVED, REJECTED, CANCELLED }`.
- Thêm `LEAVE_APPROVED` vào `enum AuditAction`.
- Tạo model `LeaveRequest`:
  - `id`, `employeeId`, `departmentId`, `workDate`, `year`, `weekNumber`
  - `requestedShiftCode`, `previousShiftCode`, `reason` (Text, bắt buộc)
  - `status` (`LeaveRequestStatus`, default `PENDING_DEPT_MANAGER`)
  - `requestedById`
  - `deptReviewedById`, `deptReviewedAt`, `deptReviewNote`
  - `hrReviewedById`, `hrReviewedAt`, `hrReviewNote`
  - `createdAt`, `updatedAt`
  - Index: `[departmentId, status]`, `[status, workDate]`, `[employeeId, workDate]`.

### 3.3. API Backend (`server/src/modules/leave-requests/`)
- `POST /api/v1/leave-requests` — Tạo yêu cầu nghỉ (chặn trùng đơn pending cho cùng `(employeeId, workDate)`, kiểm tra khóa tuần, nếu mã là `NP`/`1/2P` trả kèm cảnh báo số phép khả dụng hiện tại của nhân viên).
- `GET /api/v1/leave-requests` — Danh sách đơn lọc theo `status`, `departmentId`, `weekNumber`, `fromDate`, `toDate`; trả kèm `pendingForMeCount`.
- `PATCH /api/v1/leave-requests/:id/dept-approve` — Trưởng bộ phận duyệt Cấp 1 (`PENDING_DEPT_MANAGER -> PENDING_HR`).
- `PATCH /api/v1/leave-requests/:id/hr-approve` — HCNS/Admin duyệt cuối Cấp 2 (`PENDING_HR -> APPROVED` + Transaction ghi `DailySchedule` + `ScheduleAuditLog`).
- `PATCH /api/v1/leave-requests/:id/reject` — Từ chối (bắt buộc `reviewNote`).
- `PATCH /api/v1/leave-requests/:id/cancel` — Hủy đơn khi chưa `APPROVED`.
- **Chống lách luật trong `schedules.routes.ts`:**
  - `PUT /schedules/cell`: nếu user là `DEPARTMENT_MANAGER` và gửi mã nghỉ ≠ `NT` -> từ chối `400` bắt buộc đi qua `/leave-requests`.
  - `GET /schedules/weekly`: trả kèm `pendingLeaveRequests` để hiển thị badge chờ duyệt trên lưới.

### 3.4. Giao diện Frontend (Phase 2)
- `client/src/components/schedule/LeaveReasonModal.tsx`: Popup nhập lý do nghỉ bắt buộc + hiển thị nhanh số phép còn lại (nếu chọn `NP`/`1/2P`).
- `client/src/features/leave-approvals/LeaveApprovalsPage.tsx` (route `/leave-approvals`):
  - Tab **Chờ tôi duyệt** (kèm badge đếm), Tab **Chờ HCNS duyệt** (cho TBP theo dõi tiến độ), Tab **Lịch sử đã xử lý**.
  - Hiển thị timeline 2 bước (`TBP -> HCNS`), nút **Duyệt** / **Từ chối** nhanh.

---

## 4. Phase 3: Module Bảng Phép Năm (`/leave-ledger`)

> Tham chiếu trực tiếp file mẫu `PHÉP NĂM 2026.xlsx` (sheet `FULL`, `PART`, `OUT`).

### 4.1. Luật tính phép chuẩn (Core Leave Calculation Engine)
Xây dựng thuần hàm có unit test đầy đủ tại `server/src/utils/leaveBalance.util.ts`:

1. **Cấu phần Tổng phép của năm `Y` cho mỗi nhân viên:**
   - **Phép năm (`annualEntitlement`):** Mặc định **12 ngày/năm** (**1 ngày/tháng**).
     - Nếu nhân viên ký HĐLĐ giữa năm `Y` (ví dụ ký từ `01/05/Y`), số tháng được cấp phép năm trong năm `Y` tính từ tháng ký HĐLĐ đến tháng 12 (8 tháng = 8 ngày; làm tròn/cấu hình cho phép HCNS chỉnh tay nếu cần).
   - **Phép thâm niên (`seniorityDays`):**
     - Tự động tính từ `contractDate` (hoặc fallback `joinDate`): `Math.floor(soNamLamViec / 5)` (khớp công thức Excel `=INT(DATEDIF(J6, TODAY(), "Y")/5)`).
     - Cho phép HCNS override thủ công nếu có trường hợp đặc biệt.
   - **Phép tồn năm trước (`carryOverDays`):**
     - Lấy từ số phép còn dư của năm `Y - 1`, **tối đa `2.0` ngày** (`0 <= carryOverDays <= 2.0`, hỗ trợ bước `0.5`).
     - **Hạn sử dụng phép tồn:** Mặc định **`31/03/Y`** (ví dụ `31/03/2026` cho năm 2026, `31/03/2027` cho năm 2027).
   - **Tổng phép đầu năm (`totalEntitlement`):**
     - `totalEntitlement = annualEntitlement + seniorityDays + carryOverDays`.

2. **Quy tắc trừ phép theo từng tháng (`m = 1 .. 12`) & Cộng dồn phép năm:**
   - Định nghĩa số ngày nghỉ phép tiêu hao quỹ phép trong ngày `d`:
     - `NP` (hoặc mã cũ `P`) = **`1.0` ngày**
     - `1/2P` = **`0.5` ngày**
     - Các mã nghỉ khác (`NT`, `NL`, `NBL`, `NBT`, `NBG`, `NỐ`, `NCỐ`, `NBH`, `NTS`, `NKL`) **KHÔNG trừ vào quỹ phép năm**, chỉ đếm vào các cột thống kê riêng tương ứng.
   - Trạng thái quỹ phép chạy tuần tự từ **Tháng 1 -> Tháng 12**:
     - Khởi tạo đầu năm:
       - `remCarryOver = min(carryOverDays, 2.0)`
       - `remSeniority = seniorityDays`
       - `remAccruedAnnual = 0` (chưa cấp tháng nào)
       - `expiredCarryOver = 0`
     - Với từng tháng `m = 1 .. 12`:
       1. **Cộng dồn phép năm đầu tháng `m`:**
          - Nếu nhân viên đủ điều kiện hưởng phép tháng `m` -> `remAccruedAnnual += 1.0`.
          - *(Ví dụ: Tháng 1 chưa dùng phép năm -> `remAccruedAnnual = 1`; sang Tháng 2 cộng thêm 1 -> `2`; Tháng 2 chưa dùng -> Tháng 3 thành `3`, cứ thế cộng dồn!)*
       2. **Hết hạn phép tồn sau 31/03:**
          - Nếu ngày hiện tại của tháng đã qua `carryOverExpiryDate` (tức bước sang **Tháng 4**, từ `01/04/Y` trở đi):
            - Nếu `remCarryOver > 0` -> ghi nhận `expiredCarryOver = remCarryOver`, đặt **`remCarryOver = 0`**.
       3. **Trừ phép theo từng ngày nghỉ phép trong tháng `m` (theo thứ tự ngày tăng dần):**
          - Với mỗi ngày nghỉ phép có trọng số `used` (`1.0` hoặc `0.5`):
            - **Ưu tiên 1 — Trừ Phép tồn (`remCarryOver`)** *(chỉ khi `workDate <= 31/03/Y`)*:
              - `deductCarry = min(remCarryOver, used)` -> `remCarryOver -= deductCarry`; `used -= deductCarry`.
            - **Ưu tiên 2 — Trừ Phép thâm niên (`remSeniority`)**:
              - `deductSeniority = min(remSeniority, used)` -> `remSeniority -= deductSeniority`; `used -= deductSeniority`.
            - **Ưu tiên 3 — Trừ Phép năm cộng dồn (`remAccruedAnnual`)**:
              - `remAccruedAnnual -= used` *(nếu vượt quá số tích lũy đến tháng `m`, cho phép âm tạm để cảnh báo ứng trước phép, đánh dấu cờ `isOverdrawn = true`)*.
       4. **Tính số liệu cuối tháng `m`:**
          - `availableRemainingAtMonthM` (**PC khả dụng đến tháng `m`**) = `remCarryOver + remSeniority + remAccruedAnnual`.
          - `annualRemainingFullYear` (**PC còn lại cả năm**) = `remCarryOver + remSeniority + remAccruedAnnual + remainingFutureMonthsEntitlement`.
          - `usedCarryOverInMonth`, `usedSeniorityInMonth`, `usedAnnualInMonth`, `expiredCarryOverInMonth`.

   > [!TIP]
   > **Ví dụ minh họa kiểm chứng logic (để Hydrogen viết Unit Test):**
   > - Nhân viên A năm 2026 có: Phép tồn 2025 = `2`, Thâm niên = `1`, Phép năm = `12` (Tổng phép = `15`).
   > - **Tháng 1:** Nghỉ `1` ngày `NP` (ngày 15/01) -> Trừ `1` Phép tồn (còn `1` tồn, `1` thâm niên, `1` phép năm tích lũy).
   > - **Tháng 2:** Không nghỉ phép -> Cộng dồn phép năm thành `2` (còn `1` tồn, `1` thâm niên, `2` phép năm tích lũy).
   > - **Tháng 3:** Không nghỉ phép -> Cộng dồn phép năm thành `3` (còn `1` tồn, `1` thâm niên, `3` phép năm tích lũy).
   > - **Sang 01/04 (Tháng 4):** `1` ngày Phép tồn chưa dùng hết **bị hủy về `0`** (`expiredCarryOver = 1`). Cộng dồn phép năm thành `4`.
   > - **Tháng 4:** Nghỉ `2` ngày `NP` (ngày 10/04, 11/04) -> Không còn phép tồn -> Trừ `1` Thâm niên (còn `0`) -> Trừ `1` Phép năm (còn `3` phép năm tích lũy tính đến cuối tháng 4).

### 4.2. Thiết kế Database cho Bảng Phép (`server/prisma/schema.prisma`)
Thêm bảng cấu hình quỹ phép hàng năm cho từng nhân viên `EmployeeAnnualLeaveConfig`:
```prisma
model EmployeeAnnualLeaveConfig {
  id                     String    @id @default(uuid()) @db.Uuid
  employeeId             String    @map("employee_id") @db.Uuid
  year                   Int       @default(2027)
  annualEntitlement      Decimal   @default(12.0) @map("annual_entitlement") @db.Decimal(4, 1)
  seniorityDaysOverride  Decimal?  @map("seniority_days_override") @db.Decimal(4, 1)
  carryOverDays          Decimal   @default(0.0) @map("carry_over_days") @db.Decimal(3, 1) // Tối đa 2.0
  carryOverExpiryDate    DateTime  @map("carry_over_expiry_date") @db.Date // Mặc định YYYY-03-31
  notes                  String?   @db.VarChar(255)
  updatedById            String?   @map("updated_by_id") @db.Uuid
  createdAt              DateTime  @default(now()) @map("created_at")
  updatedAt              DateTime  @updatedAt @map("updated_at")

  employee  Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)
  updatedBy User?    @relation("LeaveConfigUpdatedBy", fields: [updatedById], references: [id], onDelete: SetNull)

  @@unique([employeeId, year], name: "uq_employee_leave_year")
  @@index([year])
  @@map("employee_annual_leave_configs")
}
```
- **Dữ liệu nghỉ từng ngày** đọc trực tiếp từ `DailySchedule` (các ngày nghỉ đã được duyệt chính thức) -> **Không bị trùng lặp dữ liệu**, đồng bộ 100% với lịch chia ca tuần!

### 4.3. Các chức năng cơ bản của Module Bảng Phép (`/leave-ledger`)
1. **Giao diện Bảng Phép theo Tháng (tương tự Excel `PHÉP NĂM 2026.xlsx` nhưng đẹp & không lỗi công thức):**
   - Bộ lọc trên cùng: **Năm** (`2026`, `2027`...), **Tháng** (`Tháng 01` .. `Tháng 12`, hoặc **Tổng hợp cả năm**), **Bộ phận**, **Trạng thái NV** (`Đang làm / Thai sản / Đã nghỉ việc`), **Tìm tên / Mã NV**.
   - **Cột cố định bên trái:**
     - `STT`, `Họ và tên`, `Mã NV`, `Bộ phận`, `Ngày ký HĐLĐ`
     - `Phép năm` | `Thâm niên` | `Phép tồn (hạn 31/03)` | **`Tổng phép`**
   - **Lưới ngày trong tháng (01 .. 28/29/30/31):**
     - Hiển thị ký hiệu nghỉ của từng ngày (`NP`, `1/2P`, `NT`, `NL`, `NBL`, `NBT`, `NỐ`, `NCỐ`, `NBH`, `NTS`, `NKL`) có tô màu theo nhóm; hover xem lý do nghỉ đã duyệt.
   - **Khối cột Tổng hợp bên phải (đúng đủ các cột yêu cầu):**
     - **`TN`** (Tổng ngày nghỉ phép đã dùng trong tháng / lũy kế)
     - **`PC`** (Phép còn lại khả dụng đến cuối tháng — tooltip hiện chi tiết: Tồn + Thâm niên + Phép năm cộng dồn + Tổng còn cả năm)
     - **`NL`** (Nghỉ lễ)
     - **`NBL`** (Nghỉ bù lễ)
     - **`NT`** (Nghỉ tuần)
     - **`NBT`** (Nghỉ bù tuần)
     - **`NỐ`** (Nghỉ ốm)
     - **`NCỐ`** (Nghỉ con ốm)
     - **`NBH`** (Nghỉ bảo hiểm)
     - **`NTS`** (Nghỉ thai sản)
     - **`NKL`** (Nghỉ không lương)
     - *(Gợi ý thêm cột `NBG` — Nghỉ bù giờ để khớp đủ bộ 11 mã nghỉ chuẩn của hệ thống)*.
2. **Drawer Chi tiết Quỹ Phép từng nhân viên (Audit & Giải trình):**
   - Click vào 1 nhân viên -> mở bảng 12 tháng cho thấy rõ từng tháng: Phép tồn đầu tháng -> Trừ tồn -> Hết hạn sau 31/03 -> Trừ thâm niên -> Phép năm cộng dồn -> Trừ phép năm -> Số dư cuối tháng. Giúp HCNS và nhân viên đối chiếu 100% minh bạch, không bao giờ tranh cãi.
3. **Quản trị Quỹ phép đầu năm (dành cho `HR_MANAGER` & `ADMIN`):**
   - Chỉnh sửa trực tiếp `Ngày ký HĐLĐ`, `Phép tồn năm trước` (validate `<= 2.0`), `Hạn phép tồn` (mặc định `31/03/YYYY`), `Phép năm`, `Thâm niên` cho từng nhân viên.
   - **Chốt chuyển phép tồn cuối năm (Year-End Rollover):** 1 nút bấm tính tự động `carryOverNextYear = min(phép_năm_còn_lại, 2.0)` để khởi tạo nhanh quỹ phép năm `Y + 1`.
4. **Import & Export Excel:**
   - **Import khởi tạo từ `PHÉP NĂM 2026.xlsx`** (đọc Mã NV, Ngày ký HĐLĐ, Phép tồn đầu năm) có bước xem trước (preview) trước khi lưu.
   - **Xuất Excel Bảng Phép** (theo tháng đang chọn hoặc xuất workbook cả năm 12 tháng, có sẵn công thức/giá trị chuẩn).
5. **Phân quyền Module Bảng Phép:**
   - `ADMIN` & `HR_MANAGER`: Xem toàn công ty, chỉnh sửa quỹ phép đầu năm, Import/Export, Chốt tồn cuối năm.
   - `DEPARTMENT_MANAGER`: Xem & Xuất Excel bảng phép của **bộ phận mình** (Read-only).

### 4.4. API Backend (`server/src/modules/leave-ledger/`)
- `GET /api/v1/leave-ledger?year=2027&month=3&departmentId=&status=&search=` — Bảng phép theo tháng.
- `GET /api/v1/leave-ledger/employee/:employeeId?year=2027` — Chi tiết diễn biến quỹ phép 12 tháng của 1 nhân viên.
- `PUT /api/v1/leave-ledger/config/:employeeId` — HCNS/Admin cập nhật phép tồn (max 2), hạn 31/03, phép năm/thâm niên.
- `POST /api/v1/leave-ledger/rollover` — HCNS/Admin chốt chuyển phép tồn sang năm kế tiếp (`min(remaining, 2)`).
- `POST /api/v1/leave-ledger/import-excel` — HCNS/Admin import file Excel phép đầu năm.
- `GET /api/v1/leave-ledger/export-excel?year=2027&month=` — Xuất file Excel Bảng Phép.

---

## 5. Phase 4: Dashboard cho các bộ phận (`/dashboard`)

### 5.1. API Backend (`server/src/modules/dashboard/dashboard.routes.ts`)
1. `GET /api/v1/dashboard/today?departmentId=&date=`
   - `date` mặc định là `getTodayVN()`.
   - Trả về:
     - `summary`: `totalActiveEmployees`, `workingCount`, `offCount`, `unscheduledCount`, `lunchCount` (đã cộng `extraLunchPerDay`), `dinnerCount` (đã cộng `extraDinnerPerDay`), `pendingApprovalsCount`.
     - `offList`: danh sách nhân sự nghỉ hôm nay (tên, mã NV, bộ phận, mã nghỉ, tên loại nghỉ, **lý do nghỉ**).
     - `workingList`: danh sách nhân sự đi làm hôm nay (tên, bộ phận, ca làm việc, ăn trưa/tối).
2. `GET /api/v1/dashboard/leave-lookup?q=&departmentId=&year=`
   - Tìm nhanh theo tên / mã NV (scope theo bộ phận với TBP; toàn công ty với HCNS/Admin).
   - **Gọi trực tiếp `leaveBalance.util.ts` từ Phase 3** để trả về con số chính xác theo thời điểm hiện tại:
     - `availableNow` (Phép khả dụng tính đến tháng hiện tại)
     - `remCarryOver` (Phép tồn còn lại & ngày hết hạn 31/03)
     - `remSeniority` (Phép thâm niên còn lại)
     - `remAccruedAnnual` (Phép năm tích lũy đến tháng hiện tại)
     - `totalRemainingYear` (Tổng phép còn lại cả năm)
     - `compOffBalance` (Nghỉ bù còn lại)
3. `GET /api/v1/dashboard/weather`
   - Proxy nhẹ gọi **Open-Meteo API** (miễn phí 100%, không cần API key) cho tọa độ **Đầm Vạc, Vĩnh Yên** (`lat=21.3089, lon=105.6049`), cache in-memory 30 phút.
   - Trả về: nhiệt độ hiện tại (`°C`), mô tả tiếng Việt theo mã WMO, nhiệt độ thấp/cao trong ngày, xác suất mưa (`%`). Lỗi mạng -> trả `null` để ẩn gọn widget, không ảnh hưởng Dashboard.

### 5.2. Giao diện `DashboardPage.tsx` (Đặt làm trang mặc định sau đăng nhập)
1. **Header Lời chào + Thời tiết:**
   - *"Chào buổi sáng / chiều / tối, [Họ tên]!"* + Thứ, ngày hiện tại, Tuần số mấy, Bộ phận (ADMIN/HR_MANAGER có dropdown chọn "Toàn công ty" hoặc từng bộ phận).
   - **Widget Thời tiết Đầm Vạc** (icon thời tiết + nhiệt độ hiện tại + biên độ nhiệt & khả năng mưa).
2. **Banner nhắc duyệt nhanh** (nếu `pendingApprovalsCount > 0`): bấm nhảy ngay sang `/leave-approvals`.
3. **4 Thẻ KPI Hôm nay** (2x2 trên Mobile, 4 cột trên Desktop):
   - **Đi làm hôm nay** | **Nghỉ hôm nay** | **Suất ăn trưa** | **Suất ăn tối**.
4. **Thanh tra cứu nhanh phép còn lại:**
   - Ô tìm kiếm debounce 250ms theo Tên / Mã NV -> hiện ngay thẻ chi tiết phép còn lại (Phép khả dụng hiện tại, Tồn 31/03, Thâm niên, Phép năm cộng dồn).
5. **Danh sách nhanh "Hôm nay" (2 Tab):**
   - **Ai nghỉ hôm nay** (hiện tên, mã nghỉ, **lý do nghỉ** rõ ràng).
   - **Ai đi làm hôm nay** (hiện tên, ca làm việc, ăn trưa/tối).

---

## 6. Phase 5: Tái cấu trúc Web thành PWA (Mobile-First)

### 6.1. Cấu hình kỹ thuật PWA
1. Cài `vite-plugin-pwa` trong `client/package.json`.
2. Tạo bộ icon chuẩn tại `client/public/icons/` (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`).
3. Cấu hình Manifest trong `client/vite.config.ts`:
   - `name`: `"Đầm Vạc HRM"`, `short_name`: `"Đầm Vạc HRM"`, `start_url`: `"/dashboard"`, `display`: `"standalone"`, `theme_color`: `"#064e3b"`, `background_color`: `"#ffffff"`.
4. Cập nhật `client/index.html`: thêm `viewport-fit=cover`, `theme-color`, `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-touch-icon`.
5. **Service Worker (Workbox) an toàn:**
   - Precache tài nguyên tĩnh (HTML/JS/CSS/Icons).
   - API `/api/v1/*`: cấu hình `NetworkOnly` (không cache dữ liệu lịch/phép/duyệt đơn gây hiển thị sai lệch); hiện banner *"Đang ngoại tuyến"* khi mất mạng.
6. Cập nhật `vercel.json`: thêm header `Cache-Control: no-cache, no-store, must-revalidate` cho `/sw.js` và `/manifest.webmanifest`.
7. Tạo `PwaInstallBanner.tsx`: hỗ trợ cài app 1 chạm trên Android/Chrome (`beforeinstallprompt`) và hướng dẫn ngắn 2 bước trên iOS Safari.

### 6.2. Tái cấu trúc giao diện Responsive (`AppShell.tsx` & Mobile Views)
- **Desktop (`>= 768px`):** Sidebar xanh Emerald đầy đủ các mục: `Tổng quan`, `Lịch chia ca tuần`, `Duyệt lịch nghỉ` (có badge), `Bảng phép năm`, `Báo cáo tháng`, `Hồ sơ nhân sự`, `Bộ phận & Công thức` (Admin/HCNS), `Tài khoản` (Admin).
- **Mobile / PWA (`< 768px`):**
  - Ẩn Sidebar trái (`hidden md:flex`), thay bằng **Top Header gọn** + **Bottom Navigation Bar** cố định đáy (`pb-safe`):
    1. **Tổng quan** (`/dashboard`): Lời chào, thời tiết, 4 KPI hôm nay, tra cứu phép nhanh.
    2. **Hôm nay** (`/dashboard?tab=today`): Danh sách dạng Card nắm cực nhanh **ai nghỉ lý do gì** & **ai đi làm ca nào**.
    3. **Duyệt nghỉ** (`/leave-approvals`): Badge đỏ đếm đơn chờ, TBP & HCNS bấm **Duyệt / Từ chối** trong 2 chạm.
    4. **Lịch tuần** (`/schedules` — chế độ rút gọn): Mặc định hiển thị **Mobile Day-Card View** (chọn ngày T2..CN -> xem danh sách nhân viên & ca làm việc dạng thẻ dễ đọc, hạn chế thao tác sửa lưới Excel phức tạp trên điện thoại và có ghi chú gợi ý mở máy tính để xếp ca hàng loạt / xuất Excel).
    5. **Thêm**: Drawer mở nhanh `Bảng phép năm`, `Hồ sơ nhân sự`, `Báo cáo tháng`, `Đổi mật khẩu`, `Đăng xuất`.

---

## 7. Checklist kiểm thử bàn giao cho Hydrogen (Definition of Done)

- [ ] **Phase 1 — Phân quyền HCNS & Khóa tuần & Luật 1 `NT`/tuần:**
  - [ ] Tài khoản `HR_MANAGER` xem/thêm/sửa được nhân sự toàn công ty, dùng được module Công thức (`/departments`), sửa trực tiếp được lịch mọi bộ phận, bị chặn `403` khi gọi `/users` và `/backup`.
  - [ ] Sang tuần mới, tuần cũ tự động khóa đối với `DEPARTMENT_MANAGER`, nhưng `ADMIN` và `HR_MANAGER` vẫn chỉnh sửa được (có ghi `ScheduleAuditLog`).
  - [ ] Chọn ngày `NT` thứ 2 trong cùng 1 tuần cho cùng nhân viên -> hệ thống chặn và báo lỗi rõ ràng.
- [ ] **Phase 2 — Duyệt nghỉ 2 cấp:**
  - [ ] Chọn `NT` -> lưu trực tiếp không hiện popup.
  - [ ] Chọn mã nghỉ khác `NT` -> bắt buộc hiện popup nhập lý do; bấm Hủy hoặc để trống -> ô lịch giữ nguyên.
  - [ ] Gửi đơn -> `DailySchedule` **chưa đổi** -> TBP duyệt (`PENDING_HR`) -> HCNS duyệt cuối (`APPROVED`) -> `DailySchedule` mới cập nhật chính thức & đồng bộ sang Bảng Phép / Báo cáo / Bếp ăn.
- [ ] **Phase 3 — Bảng Phép Năm:**
  - [ ] Unit test vượt qua 100% các tình huống: Phép tồn tối đa 2 ngày, tự hủy về 0 từ `01/04`, thứ tự trừ `Phép tồn -> Thâm niên -> Phép năm`, cộng dồn phép năm `1 ngày/tháng`, nghỉ nửa ngày `1/2P`.
  - [ ] Bảng phép theo tháng hiển thị đủ cột `TN, PC, NL, NBL, NT, NBT, NỐ, NCỐ, NBH, NTS, NKL` và khớp 100% với lịch chia ca đã duyệt.
  - [ ] Hoạt động tốt các chức năng: xem chi tiết 12 tháng, chỉnh sửa quỹ đầu năm, chốt tồn cuối năm, Import/Export Excel.
- [ ] **Phase 4 — Dashboard Bộ phận:**
  - [ ] Lời chào + Thời tiết Đầm Vạc hiển thị đúng (có fallback khi offline).
  - [ ] 4 KPI hôm nay khớp với dữ liệu lịch; thanh tra cứu nhanh phép trả số liệu chính xác từ Engine Phase 3; danh sách ai nghỉ hiển thị đủ lý do.
- [ ] **Phase 5 — PWA & Mobile:**
  - [ ] Cài được lên màn hình chính điện thoại (Manifest + Service Worker hợp lệ, không cache nhầm API).
  - [ ] Trên màn hình `390x844`, Bottom Nav mượt, xem nhanh được ai nghỉ lý do gì, ai đi làm, tra phép nhanh và duyệt nghỉ dễ dàng.
