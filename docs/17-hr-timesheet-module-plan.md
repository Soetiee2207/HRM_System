# 17. Kế Hoạch Xây Dựng Module Bảng Chấm Công (Chỉ Phòng HCNS — Giao Cho Hydrogen)

Tài liệu này mô tả chi tiết kiến trúc, quy tắc nghiệp vụ, thiết kế CSDL, API, giao diện và danh sách task (`Task 17.1` → `Task 17.8`) để **Hydrogen** xây dựng module **Bảng Chấm Công (`Timesheet`)** cho **HRM System (Đầm Vạc Golf & Resort)**, dựa trên file mẫu thực tế `BẢN GỬI.BẢNG CHẤM CÔNG 2026.xlsx` và yêu cầu nghiệp vụ từ Phòng HCNS.

---

## 1. Phân Tích Yêu Cầu Nghiệp Vụ & Đối Chiếu File Mẫu Thực Tế

### 1.1. Phân quyền truy cập (RBAC nghiêm ngặt)
- **Chỉ Phòng Hành chính – Nhân sự (`HR_MANAGER`) và Quản trị hệ thống (`ADMIN`)** được phép xem, chỉnh sửa, đồng bộ, chốt sổ và xuất Excel module **Bảng chấm công**.
  - Backend: Bắt buộc `authenticate`, `requireNonCaddie`, **`requireAdminOrHR`** cho toàn bộ `/api/v1/timesheets/*`.
  - Frontend: Bọc route `/timesheets` bằng **`<AdminOrHRRoute>`** và chỉ hiển thị mục menu **`Bảng chấm công`** trên Sidebar / Mobile Drawer khi `isAdminOrHR === true`.
  - `DEPARTMENT_MANAGER` và `CADDIE` hoàn toàn không thấy menu và bị chặn `403 Forbidden` nếu truy cập API.

### 1.2. Chu kỳ chấm công (`21 tháng trước → 20 tháng này`) & Công tiêu chuẩn
- **Kỳ đầu tiên (Tháng 01/2027)**: Bắt đầu từ **`21/12/2026` đến `20/01/2027`** *(lưu ý: từ `21/12/2026` sang tháng sau là `20/01/2027`)*.
- **Tổng quát 12 kỳ của năm `Y` (`m = 1..12`)**:
  - Nếu `m === 1`: `startDate = (Y - 1)-12-21`, `endDate = Y-01-20` (31 ngày).
  - Nếu `m >= 2`: `startDate = Y-(m - 1)-21`, `endDate = Y-m-20` (28, 29, 30 hoặc 31 ngày tùy tháng `m - 1`).
- **Công thức tính `Công tiêu chuẩn` (`standardWorkDays`)**:
  ```text
  Công tiêu chuẩn = (Tổng số ngày trong khoảng [21 tháng trước .. 20 tháng này]) − (Số ngày Chủ Nhật trong khoảng này)
  ```
  - Ví dụ thực tế **Kỳ Tháng 01/2027 (`21/12/2026 → 20/01/2027`)**:
    - Tổng số ngày: `31` ngày (`21..31/12/2026` = 11 ngày + `01..20/01/2027` = 20 ngày).
    - Số ngày Chủ Nhật: `4` ngày (`27/12/2026`, `03/01/2027`, `10/01/2027`, `17/01/2027`).
    - **`Công tiêu chuẩn` = `31 - 4 = 27`** công.

### 1.3. Quy tắc ký hiệu chấm công & ánh xạ từ Lịch chia ca (`DailySchedule`)
Mỗi ô ngày trên Bảng chấm công hiển thị ký hiệu chuẩn gọn gàng như file `BẢN GỬI.BẢNG CHẤM CÔNG 2026.xlsx`:

| Ký hiệu hiển thị | Ý nghĩa | Mã gốc từ `DailySchedule` | Công đi làm (`workValue`) | Phép (`leaveValue`) | Tính vào `Công thực tế` |
| :---: | :--- | :--- | :---: | :---: | :---: |
| **`+`** | Đi làm đủ ngày công | `HC`, `A*`, `B*`, `C`, `G*`, `CT`, hoặc có tăng ca `+Xh` | `1.0` | `0.0` | `+1.0` |
| **`1/2`** | Làm nửa ngày công (nửa còn lại không lương/trống) | `1/2HC`, `1/2A`, `1/2B`, `1/2` | `0.5` | `0.0` | `+0.5` |
| **`P`** | Nghỉ phép năm (hưởng nguyên lương) | `NP`, `P` | `0.0` | `1.0` | `+1.0` *(gồm phép)* |
| **`1/2P`** | Đi làm nửa ngày + Nghỉ phép nửa ngày | `1/2P`, `HC 1/2P`, `P1/2` | `0.5` | `0.5` | `+1.0` (`0.5` làm + `0.5` phép) |
| **`O`** | **Không tính công** (`NT`, `BH`, `Ố`, `CỐ`, `TS`, `KL`) | `NT`, `NBH`/`BH`, `NỐ`/`Ố`, `NCỐ`/`CỐ`, `NTS`/`TS`, `NKL`/`KL`/`OL` | `0.0` | `0.0` | `0.0` |
| **`L`** | Nghỉ lễ (hưởng nguyên lương) | `NL`, `L` | `0.0` | `0.0` | `+1.0` *(hưởng công lễ)* |
| **`BL` / `BT` / `B`** | Nghỉ bù lễ (`NBL`), Bù tuần (`NBT`), Bù giờ (`NBG`) | `NBL`, `NBT`, `NBG` | `0.0` | `0.0` | `0.0` *(bù từ ngày đã dư công trước đó; hiển thị rõ để HCNS đối chiếu)* |
| *(Trống)* | Chưa chấm công / chưa xếp lịch | *(Chưa có dữ liệu)* | `0.0` | `0.0` | `0.0` |

> **Lưu chi tiết mã gốc (`sourceCode`) cho chữ `O`**:
> Khi ô hiển thị là **`O`**, hệ thống vẫn lưu kèm `sourceCode` (VD: `NT`, `NBH`, `NỐ`, `NCỐ`, `NTS`, `NKL`) để khi HCNS di chuột vào ô `O` sẽ thấy ngay tooltip `O — Nghỉ ốm (NỐ)` hoặc `O — Nghỉ tuần (NT)`, đồng thời hỗ trợ lọc/kiểm tra dễ dàng.

### 1.4. Công thức tính tổng cuối bảng & Quy tắc tô ĐỎ cả dòng để rà soát
Trên từng dòng nhân viên ở cuối bảng sẽ có các cột tổng hợp (bật `tabular-nums`):
1. **`Công tiêu chuẩn`** (`standardWorkDays`): VD `27`.
2. **`Công đi làm (+)`** (`workedDays`): Tổng `workValue` của tất cả các ngày (`+` = `1.0`, `1/2` = `0.5`, `1/2P` = `0.5`).
3. **`Tổng P (Phép)`** (`paidLeaveDays`): Tổng `leaveValue` của tất cả các ngày (`P` = `1.0`, `1/2P` = `0.5`).
4. **`Nghỉ lễ (L)`** (`holidayDays`): Tổng ngày `L` (`1.0`).
5. **`Nghỉ O (K.tính công)`** (`unpaidOffDays`): Tổng số ngày mang ký hiệu `O` (`NT/BH/Ố/CỐ/TS/KL`).
6. **`Công thực tế`** (`actualWorkDays`):
   - `actualWorkDays = workedDays + paidLeaveDays + holidayDays` (cộng hết công đi làm + phép hưởng lương + lễ hưởng lương của 1 người trong kỳ — VD làm 25 ngày `+`, nghỉ 2 ngày `P`, nghỉ 4 ngày `O (NT)` → `Công thực tế = 27` khớp `Công tiêu chuẩn = 27`).
   - *(Ghi chú: bổ sung thêm tùy chọn nhỏ trên thanh công cụ cho phép HCNS xem thêm góc độ so sánh nếu muốn chỉ cộng riêng `+` hoặc cộng `+` + `P` + `L`, mặc định là `+` + `P` + `L` chuẩn chấm công tính lương).*
7. **`Chênh lệch`** (`variance = actualWorkDays - standardWorkDays`): VD `+1.0`, `-2.0`, `0`.
8. **Quy tắc cảnh báo ĐỎ cả dòng (`isMismatch`)**:
   - Nếu **`actualWorkDays > standardWorkDays`** (thừa công) **HOẶC** **`actualWorkDays < standardWorkDays`** (thiếu công):
     - **Tô nền đỏ cả dòng nhân viên** (`bg-red-50/90 hover:bg-red-100/80` + viền trái `border-l-4 border-l-red-600`, các ô thông tin sticky bên trái cũng đồng bộ nền đỏ nhạt `bg-red-50`, riêng ô `Công thực tế` & `Chênh lệch` nhấn đậm `bg-red-100 text-red-800 font-bold`).
   - Nếu **`actualWorkDays === standardWorkDays`**: dòng bình thường (nền trắng, badge `Đủ chuẩn` màu xanh lá ở cột Chênh lệch).

---

## 2. Thiết Kế Cơ Sở Dữ Liệu (`server/prisma/schema.prisma`)

Thêm 2 model mới để lưu lớp **Bảng chấm công HCNS** (tự động đọc từ `DailySchedule` nếu chưa có override, nhưng cho phép HCNS chỉnh tay trực tiếp mà không làm xáo trộn lịch chia ca gốc của các bộ phận):

```prisma
model TimesheetEntry {
  id               String   @id @default(uuid()) @db.Uuid
  employeeId       String   @map("employee_id") @db.Uuid
  workDate         DateTime @map("work_date") @db.Date
  periodYear       Int      @map("period_year")
  periodMonth      Int      @map("period_month")
  symbol           String   @db.VarChar(20) // "+", "O", "P", "1/2", "1/2P", "L", "BL", "BT", "B"
  sourceCode       String?  @map("source_code") @db.VarChar(40) // VD: "NT", "NỐ", "NKL", "HC"...
  workValue        Decimal  @default(0.0) @map("work_value") @db.Decimal(3, 1)
  leaveValue       Decimal  @default(0.0) @map("leave_value") @db.Decimal(3, 1)
  holidayValue     Decimal  @default(0.0) @map("holiday_value") @db.Decimal(3, 1)
  isManualOverride Boolean  @default(false) @map("is_manual_override")
  note             String?  @db.VarChar(255)
  updatedById      String?  @map("updated_by_id") @db.Uuid
  createdAt        DateTime @default(now()) @map("created_at")
  updatedAt        DateTime @updatedAt @map("updated_at")

  employee  Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)
  updatedBy User?    @relation("TimesheetUpdatedBy", fields: [updatedById], references: [id], onDelete: SetNull)

  @@unique([employeeId, workDate], name: "uq_timesheet_emp_date")
  @@index([periodYear, periodMonth])
  @@index([workDate])
  @@map("timesheet_entries")
}

model TimesheetPeriodLock {
  id          String   @id @default(uuid()) @db.Uuid
  year        Int
  month       Int
  isLocked    Boolean  @default(true) @map("is_locked")
  note        String?  @db.VarChar(255)
  updatedById String?  @map("updated_by_id") @db.Uuid
  updatedAt   DateTime @updatedAt @map("updated_at")

  updatedBy User? @relation("TimesheetLockUpdatedBy", fields: [updatedById], references: [id], onDelete: SetNull)

  @@unique([year, month], name: "uq_timesheet_period_lock")
  @@map("timesheet_period_locks")
}
```

---

## 3. Danh Sách Task Chi Tiết Cho Hydrogen (`Task 17.1` → `Task 17.8`)

### Task 17.1: Cập Nhật Schema Prisma & Đồng Bộ Database
- [ ] Thêm model `TimesheetEntry`, `TimesheetPeriodLock` và các relation tương ứng trên `Employee` (`timesheetEntries`) và `User` (`updatedTimesheets`, `updatedTimesheetLocks`) trong `server/prisma/schema.prisma`.
- [ ] Chạy `npm run db:push` và `npm --workspace server run prisma:generate`.

### Task 17.2: Xây Dựng Pure Utility Tính Kỳ Chấm Công & Quy Đổi Ký Hiệu (`server/src/modules/timesheets/timesheet.util.ts`)
- [ ] Viết các hàm pure (không phụ thuộc Prisma, dễ viết Unit Test):
  - `getTimesheetPeriod(year: number, month: number)`:
    - Trả về `{ year, month, startDate, endDate, label, totalDays, sundayCount, standardWorkDays, days: TimesheetDayInfo[] }`.
    - `days`: mảng đầy đủ từng ngày trong khoảng `[startDate..endDate]` với `{ date: 'YYYY-MM-DD', dayNumber: number, monthNumber: number, dayOfWeek: 1..7, dayLabel: 'T2'..'CN', isSunday: boolean }`.
    - Đảm bảo `month = 1, year = 2027` → `startDate = '2026-12-21'`, `endDate = '2027-01-20'`, `totalDays = 31`, `sundayCount = 4`, `standardWorkDays = 27`.
  - `mapScheduleToTimesheetCell(schedule: { shiftCode: string; isWorking: boolean; workUnits: number })`:
    - Chuyển đổi chính xác theo bảng quy tắc Mục 1.3:
      - `NT`, `NBH`, `BH`, `NỐ`, `Ố`, `NO`, `NCỐ`, `CỐ`, `NCO`, `NTS`, `TS`, `NKL`, `KL`, `OL` → `{ symbol: 'O', sourceCode: shiftCode, workValue: 0, leaveValue: 0, holidayValue: 0 }`.
      - `NP`, `P` → `{ symbol: 'P', sourceCode: shiftCode, workValue: 0, leaveValue: 1.0, holidayValue: 0 }`.
      - `1/2P`, `P1/2`, hoặc chứa `1/2P` (VD `HC 1/2P`) → `{ symbol: '1/2P', sourceCode: shiftCode, workValue: 0.5, leaveValue: 0.5, holidayValue: 0 }`.
      - `NL`, `L` → `{ symbol: 'L', sourceCode: shiftCode, workValue: 0, leaveValue: 0, holidayValue: 1.0 }`.
      - `NBL`, `BL` → `{ symbol: 'BL', ... }` (`0, 0, 0`); `NBT`, `BT` → `{ symbol: 'BT', ... }`; `NBG`, `NB`, `B` → `{ symbol: 'B', ... }`.
      - `isWorking = true && workUnits === 0.5` → `{ symbol: '1/2', sourceCode: shiftCode, workValue: 0.5, leaveValue: 0, holidayValue: 0 }`.
      - `isWorking = true && workUnits >= 1` → `{ symbol: '+', sourceCode: shiftCode, workValue: 1.0, leaveValue: 0, holidayValue: 0 }`.
  - `evaluateManualTimesheetSymbol(symbol: string, sourceCode?: string | null)`:
    - Chuẩn hóa và tính đúng `workValue`, `leaveValue`, `holidayValue` khi HCNS nhập trực tiếp trên bảng (`+`, `1/2`, `P`, `1/2P`, `O`, `L`, `BL`, `BT`, `B`).
  - `computeEmployeeTimesheetTotals(cells, standardWorkDays)`:
    - Tính `workedDays`, `paidLeaveDays` (Tổng `P`), `holidayDays`, `unpaidOffDays` (Tổng `O`), `otherOffDays` (`BL/BT/B`), `actualWorkDays`, `variance` (`actualWorkDays - standardWorkDays`), và `mismatchStatus: 'MATCH' | 'UNDER' | 'OVER'`.

### Task 17.3: Xây Dựng Backend API Module `timesheets` (`server/src/modules/timesheets/timesheets.routes.ts`)
- [ ] Mount router tại `server/src/app.ts`: `app.use('/api/v1/timesheets', timesheetsRouter);`
- [ ] Khóa bảo mật cấp router: `router.use(authenticate, requireNonCaddie, requireAdminOrHR);`
- [ ] Các endpoint:
  1. **`GET /api/v1/timesheets`**:
     - Query: `year` (default `2027`), `month` (default `1`), `departmentId`, `employmentType`, `status` (default `ACTIVE`), `mismatchFilter` (`ALL` | `MISMATCH` | `UNDER` | `OVER` | `MATCH` | `HAS_LEAVE` | `MANUAL_ONLY`), `search`.
     - Truy vấn song song: `departments` + `employees` + `dailySchedules` trong `[startDate..endDate]` + `timesheetEntries` trong `[startDate..endDate]` + `overtimeRecords` (`APPROVED`) trong `[startDate..endDate]` + `timesheetPeriodLock`.
     - Merge từng ô ngày: ưu tiên `TimesheetEntry` (nếu có) → fallback `mapScheduleToTimesheetCell(dailySchedule)` → rỗng.
     - Tính sẵn `totals` cho từng nhân sự, từng bộ phận và `companySummary` (`totalEmployees`, `matchCount`, `mismatchCount`, `underCount`, `overCount`, `totalActualWorkDays`, `totalPaidLeaveDays`, `totalOvertimeHours`).
  2. **`PUT /api/v1/timesheets/cell`**:
     - Body: `{ employeeId, workDate, periodYear, periodMonth, symbol, sourceCode?, note? }`.
     - Chặn nếu kỳ đã chốt sổ (`TimesheetPeriodLock.isLocked === true`) và trả mã lỗi rõ ràng yêu cầu mở khóa kỳ trước khi sửa.
     - Nếu `symbol === ''` (xóa ô override): xóa `TimesheetEntry` để ô tự quay lại giá trị từ `DailySchedule` (hoặc lưu ký hiệu rỗng nếu `clearToBlank: true`).
     - Ngược lại: tính `workValue/leaveValue/holidayValue` bằng `evaluateManualTimesheetSymbol` và `upsert` vào `TimesheetEntry` với `isManualOverride: true`.
  3. **`POST /api/v1/timesheets/sync`**:
     - Body: `{ year, month, departmentId?, overwriteManual?: boolean }`.
     - Chốt/đồng bộ dữ liệu từ `DailySchedule` sang `TimesheetEntry` cho toàn kỳ (mặc định `overwriteManual = false` để bảo toàn các ô HCNS đã chỉnh tay!).
  4. **`PUT /api/v1/timesheets/lock`**:
     - Body: `{ year, month, isLocked: boolean, note?: string }`.
     - Chốt sổ hoặc mở khóa kỳ chấm công.
  5. **`GET /api/v1/timesheets/export`**:
     - Xuất file Excel `BANG_CHAM_CONG_T{MM}_{YYYY}.xlsx` bằng `ExcelJS` theo bố cục chuẩn `BẢN GỬI.BẢNG CHẤM CÔNG 2026.xlsx`:
       - Tiêu đề Công ty CP Khu nghỉ dưỡng và Sân golf Đầm Vạc – Phòng Hành chính Nhân sự, tên kỳ `Từ 21/MM-1 đến 20/MM`, dòng ngày + thứ (tô nền hồng nhạt cho các cột Chủ Nhật).
       - Các cột thông tin nhân sự: `STT`, `Mã NV`, `Họ và tên`, `Bộ phận`, `Chức danh`, `Loại hình`.
       - 28–31 cột ngày (`+`, `O`, `P`, `1/2`, `1/2P`, `L`, `BL`, `BT`, `B`).
       - Các cột tổng hợp có **công thức Excel sống**: `Công tiêu chuẩn`, `Công đi làm (+)`, `Tổng P`, `Lễ (L)`, `Nghỉ O`, `Công thực tế`, `Chênh lệch`, `Giờ tăng ca`.
       - Tự động **tô nền đỏ nhạt (`#FEE2E2`)** cho các dòng có `Công thực tế ≠ Công tiêu chuẩn` ngay trên file Excel xuất ra!
       - Bảng chú thích ký hiệu (`+`, `O` = `NT/BH/Ố/CỐ/TS/KL`, `P`, `1/2`, `1/2P`, `L`, `BL`, `BT`, `B`) và khối chữ ký cuối trang (`Người chấm công`, `Phòng HCNS`, `Ban Giám đốc`).

### Task 17.4: Bổ Sung TypeScript Types & Helper Phía Client
- [ ] Cập nhật `client/src/types/index.ts`: thêm `TimesheetDayInfo`, `TimesheetPeriodInfo`, `TimesheetCellData`, `TimesheetEmployeeTotals`, `TimesheetEmployeeRow`, `TimesheetDepartmentGroup`, `TimesheetResponse`.
- [ ] Tạo `client/src/lib/timesheetFormula.ts`: nhân bản hàm tính `evaluateManualTimesheetSymbol` và `computeEmployeeTimesheetTotals` để Frontend chạy **Optimistic UI 0ms** (khi HCNS sửa 1 ô `+` → `O` hoặc `P`, toàn bộ cột `Công đi làm`, `Tổng P`, `Công thực tế`, `Chênh lệch` và **trạng thái tô đỏ cả dòng** cập nhật tức thì trước khi API trả về!).

### Task 17.5: Xây Dựng Ô Chỉnh Sửa Nhanh (`client/src/components/timesheet/TimesheetCellEditor.tsx`)
- [ ] Thiết kế Popover (dùng `createPortal` + tự lật hướng thông minh giống `ShiftCellEditor.tsx`) với các nút chọn 1 chạm:
  - Nhóm Công đi làm: **`+`** (1 công), **`1/2`** (nửa công).
  - Nhóm Nghỉ phép: **`P`** (1 ngày phép), **`1/2P`** (0.5 công + 0.5 phép).
  - Nhóm Không tính công **`O`**: 6 nút chọn nhanh ghi `symbol = 'O'` kèm `sourceCode` tương ứng: `O (NT)`, `O (BH)`, `O (Ố)`, `O (CỐ)`, `O (TS)`, `O (KL)`.
  - Nhóm Nghỉ lễ / Bù: **`L`**, **`BL`**, **`BT`**, **`B`**.
  - Ô nhập ghi chú (`note`) + nút **`Khôi phục theo Lịch ca`** (xóa override tay).
- [ ] Hỗ trợ gõ tắt bằng bàn phím khi focus vào ô (`+`, `o`/`0`, `p`, `Enter`/`Tab`/phím mũi tên di chuyển giữa các ô như Excel).
- [ ] Hiển thị chấm góc nhỏ màu tím/xanh dương cho các ô đã được HCNS chỉnh tay (`isManualOverride === true`), tooltip hiện rõ `ký hiệu`, `mã gốc (sourceCode)`, `ghi chú` và nguồn (`Theo lịch ca` hay `HCNS chỉnh tay`).

### Task 17.6: Xây Dựng Màn Hình Bảng Chấm Công (`client/src/features/timesheets/TimesheetsPage.tsx`) & Điều Hướng
- [ ] Tạo `client/src/features/timesheets/TimesheetsPage.tsx`:
  - **Header & Thanh bộ lọc**:
    - Chọn **Kỳ chấm công** (hiển thị rõ `Kỳ T01/2027 (21/12/2026 – 20/01/2027)` → `Kỳ T12/2027`), kèm badge nổi bật **`Công tiêu chuẩn: 27 công`** (`31 ngày − 4 CN`).
    - Chọn **Bộ phận**, **Loại hình** (`Full-time`, `Part-time`...), **Bộ lọc rà soát công**:
      - `Tất cả nhân sự`
      - `⚠ Lệch công tiêu chuẩn (Dòng đỏ)`
      - `Thiếu công (< chuẩn)`
      - `Thừa công (> chuẩn)`
      - `Đủ công chuẩn`
      - `Có nghỉ phép (P > 0)`
      - `Có chỉnh tay HCNS`
    - Ô tìm kiếm (Họ tên, Mã NV, Chức danh, Tổ).
    - Các nút nghiệp vụ: **`Đồng bộ từ Lịch ca`**, **`Chốt sổ / Mở kỳ`**, **`Xuất Excel`**, **`In A4`**, **`Ký hiệu`**.
  - **Dải KPI trên cùng** (nhấn vào thẻ KPI có thể lọc nhanh!):
    - `Tổng nhân sự`
    - `Công tiêu chuẩn kỳ` (VD: `27 công`)
    - `Đủ công chuẩn` (xanh lá)
    - `Cần rà soát (Lệch chuẩn)` (đỏ — bấm vào tự lọc ra toàn bộ dòng đỏ!)
    - `Tổng ngày phép (P)` (cam)
    - `Tổng giờ tăng ca` (tím)
  - **Bảng lưới chấm công (chuẩn Excel, sticky left + sticky header)**:
    - Cột cố định trái: `STT`, `Mã NV`, `Họ và tên` (kèm `CaddieNumberTag` / `EmploymentTypeBadge`), `Bộ phận`, `Chức danh`.
    - 28–31 cột ngày: 2 tầng header (dòng trên `DD/MM`, dòng dưới `T2..CN`, cột `CN` nhấn nền hồng nhạt).
    - Các cột tổng hợp cố định/cuối bảng: `Công chuẩn`, `Công (+)`, `Tổng P`, `Lễ (L)`, `Nghỉ O`, `Công thực tế`, `Chênh lệch`, `Tăng ca (h)`.
    - **Dòng lệch công (`actualWorkDays !== standardWorkDays`)**: tô nền đỏ cả dòng (`bg-red-50`, viền trái `border-l-4 border-l-red-600`, badge `Thiếu -X` / `Thừa +X` màu đỏ đậm).
    - Dòng cộng theo từng bộ phận + dòng Tổng toàn công ty ở cuối bảng.
- [ ] Gắn vào `client/src/App.tsx` (lazy load, bọc `<AdminOrHRRoute>` tại path `timesheets`) và `client/src/components/layout/AppShell.tsx` (thêm mục menu **`Bảng chấm công`** với icon `ClipboardCheck`, `visible: isAdminOrHR`, đặt ngay giữa `Bảng phép năm` và `Tăng ca`, cả trên Desktop Sidebar và Mobile More Drawer).

### Task 17.7: Tích Hợp Vào Module Backup & Restore
- [ ] Cập nhật `server/src/modules/backup/backup.types.ts`, `backup.service.ts` và `client/src/components/backup/BackupRestoreModal.tsx`:
  - Bổ sung `timesheetEntries` và `timesheetPeriodLocks` (dùng `.optional().default([])` trong Zod schema để giữ tương thích ngược 100% với các file backup cũ).

### Task 17.8: Unit Test & Kiểm Thử Toàn Diện
- [ ] Tạo `server/src/modules/timesheets/timesheet.util.test.ts`:
  1. Kiểm tra `getTimesheetPeriod(2027, 1)` trả đúng `2026-12-21` → `2027-01-20`, `totalDays = 31`, `sundayCount = 4`, `standardWorkDays = 27`.
  2. Kiểm tra `getTimesheetPeriod(2027, 3)` (`2027-02-21` → `2027-03-20`, 28 ngày, 4 CN → `standardWorkDays = 24`).
  3. Kiểm tra `mapScheduleToTimesheetCell`:
     - Ca đi làm (`HC`, `A`, `B`, `C`, `G4.5`) → `+` (`workValue = 1`).
     - Ca nửa ngày (`1/2HC`, `1/2A`) → `1/2` (`workValue = 0.5`).
     - Các mã không tính công (`NT`, `NBH`, `NỐ`, `NCỐ`, `NTS`, `NKL`) → đều quy về **`O`** (`workValue = 0, leaveValue = 0`) và giữ nguyên `sourceCode`.
     - Nghỉ phép (`NP`) → **`P`** (`leaveValue = 1`); nửa phép (`1/2P`, `HC 1/2P`) → **`1/2P`** (`workValue = 0.5, leaveValue = 0.5`).
  4. Kiểm tra `computeEmployeeTimesheetTotals`:
     - Nhân sự có 25 ngày `+`, 2 ngày `P`, 4 ngày `O` trên kỳ chuẩn 27 → `workedDays = 25`, `paidLeaveDays = 2`, `unpaidOffDays = 4`, `actualWorkDays = 27`, `mismatchStatus = 'MATCH'`.
     - Nhân sự có 24 ngày `+`, 1 ngày `P`, 6 ngày `O` → `actualWorkDays = 25 < 27`, `variance = -2`, `mismatchStatus = 'UNDER'` (báo đỏ).
     - Nhân sự có 28 ngày `+`, 0 ngày `P`, 3 ngày `O` → `actualWorkDays = 28 > 27`, `variance = +1`, `mismatchStatus = 'OVER'` (báo đỏ).
- [ ] Chạy toàn bộ bộ lệnh kiểm tra:
  - `npm run db:push`
  - `.\node_modules\.bin\tsc.cmd --noEmit -p api/tsconfig.json`
  - `npm run build`
  - `npm test`
  Đảm bảo **0 lỗi TypeScript, build thành công, 100% test pass**.

---

## 4. Definition of Done (Tiêu Chí Nghiệm Thu)

- [ ] Chỉ tài khoản `HR_MANAGER` và `ADMIN` thấy menu và truy cập/chỉnh sửa được **Bảng chấm công** (`/timesheets` & `/api/v1/timesheets/*`); `DEPARTMENT_MANAGER` bị ẩn và chặn `403`.
- [ ] Kỳ đầu tiên hiển thị đúng **`21/12/2026 – 20/01/2027`** và tính đúng **`Công tiêu chuẩn = Tổng ngày − Số Chủ Nhật`**.
- [ ] Ký hiệu hiển thị chuẩn xác: **`+`** (đi làm), **`O`** (cho `NT/BH/Ố/CỐ/TS/KL`, giữ tooltip lý do gốc), **`P`** (nghỉ phép, kèm `1/2P` nửa phép), và có cột **`Tổng P`** + **`Công thực tế`** ở cuối bảng.
- [ ] Mọi nhân sự có `Công thực tế > Công tiêu chuẩn` hoặc `Công thực tế < Công tiêu chuẩn` đều được **tô đỏ cả dòng** kèm bộ lọc rà soát (Tất cả / Lệch chuẩn / Thiếu công / Thừa công / Đủ chuẩn / Có phép / Đã chỉnh tay).
- [ ] Hỗ trợ đầy đủ chỉnh sửa inline (Optimistic UI `0ms`), đồng bộ từ Lịch chia ca, chốt sổ kỳ, xuất Excel có công thức sống + tô đỏ dòng lệch chuẩn, và đưa vào Backup/Restore.
- [ ] `tsc`, `npm run build`, `npm test` đạt **0 lỗi, 100% pass**.
