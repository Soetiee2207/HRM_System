# Kế hoạch 31: Bổ sung 6 mã nghỉ nửa ngày & cập nhật công thức tính công cho nhóm Nghỉ (không ăn trưa/tối)

## 1. Mục tiêu
- **Thêm 6 mã ca mới vào Nhóm Nghỉ cho toàn bộ các bộ phận** (tất cả đều **không tính ăn trưa, không tính ăn tối** — `countsAsLunch: false`, `countsAsDinner: false`, `countsAsWork: false`):
  - `1/2 NP` — Nửa ngày nghỉ phép (**1.0 công**)
  - `1/2 NT` — Nửa ngày nghỉ tuần (**0 công**)
  - `1/2 NBT` — Nửa ngày nghỉ bù tuần (**0 công**)
  - `1/2 NL` — Nửa ngày nghỉ lễ (**1.0 công**)
  - `1/2 NBL` — Nửa ngày nghỉ bù lễ (**1.0 công**)
  - `1/2 NKL` — Nửa ngày nghỉ không lương (**0.5 công**)
- **Cập nhật công thức tính công hưởng lương cho các mã nghỉ cả ngày** (vẫn thuộc Nhóm Nghỉ, **không ăn trưa, không ăn tối**):
  - `NP` (Nghỉ phép) → **1.0 công**
  - `NL` (Nghỉ lễ) → **1.0 công**
  - `NBL` (Nghỉ bù lễ) → **1.0 công**
- **Đồng bộ xuyên suốt toàn hệ thống**: Bảng Lịch làm việc tuần, Bảng Chấm công tháng, Sổ Phép năm, Báo cáo tháng, Xuất Excel (kèm tô màu), Ràng buộc tối đa 1 ngày NT/tuần, và dữ liệu `DepartmentShiftRule` + `DailySchedule` trên Neon DB.

---

## 2. Bảng quy chuẩn công thức mã nhóm Nghỉ (áp dụng cho TẤT CẢ bộ phận)

| Mã ca | Nhóm (`category`) | Đi làm (`countsAsWork`) | Số công (`workDaysWeight`) | Ăn trưa | Ăn tối | Trừ phép năm (`TN`) | Ký hiệu Chấm công |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `NP` | `ANNUAL_LEAVE` | `false` | **1.0** | `false` | `false` | `1.0` | `P` (0 làm + 1.0 phép) |
| `NL` | `HOLIDAY` | `false` | **1.0** | `false` | `false` | `0` | `L` (0 làm + 1.0 lễ) |
| `NBL` | `COMP_OFF` | `false` | **1.0** | `false` | `false` | `0` | `BL` (0 làm + 1.0 lễ/bù lễ) |
| `1/2 NP` | `ANNUAL_LEAVE` | `false` | **1.0** | `false` | `false` | `0.5` | `1/2P` (0.5 làm + 0.5 phép) |
| `1/2 NT` | `WEEKLY_OFF` | `false` | **0.0** | `false` | `false` | `0` | `O` (0 công) |
| `1/2 NBT` | `COMP_OFF` | `false` | **0.0** | `false` | `false` | `0` | `BT` (Caddie: `O`, 0 công) |
| `1/2 NL` | `HOLIDAY` | `false` | **1.0** | `false` | `false` | `0` | `1/2L` (0.5 làm + 0.5 lễ) |
| `1/2 NBL` | `COMP_OFF` | `false` | **1.0** | `false` | `false` | `0` | `1/2BL` (0.5 làm + 0.5 bù lễ) |
| `1/2 NKL` | `UNPAID_LEAVE` | `false` | **0.5** | `false` | `false` | `0` | `1/2` (0.5 làm) |
| `NT`, `NBT`, `NBG`, `NỐ`, `NCỐ`, `NKL`, `NBH`, `NTS` | *(giữ nguyên)* | `false` | **0.0** | `false` | `false` | `0` | *(giữ nguyên)* |

> [!NOTE]
> `countsAsWork: false` giúp các mã trên **vẫn hiển thị trong Nhóm Nghỉ** ở popup chọn ca (`ShiftCellEditor`) và **không cộng nhầm vào quân số ĐI LÀM / bữa ăn trưa-tối**, nhưng cột **Công** của nhân sự (cộng theo `workUnits`) vẫn hưởng đủ `1.0` hoặc `0.5` công đúng quy định.

---

## 3. Chi tiết các bước triển khai

### Bước 1 — Backend Core: Cập nhật danh mục & công thức mã ca (`shiftFormula.util.ts`)
**File:** `server/src/utils/shiftFormula.util.ts`

1. Mở rộng `STANDARD_OFF_CODES`, `OFF_CODE_CATEGORIES`, và `LEGACY_OFF_MAP` (hỗ trợ cả biến thể có hoặc không có dấu cách như `1/2 NP` / `1/2NP`, `1/2 NT` / `1/2NT`, `1/2 NBT` / `1/2NBT`, `1/2 NL` / `1/2NL`, `1/2 NBL` / `1/2NBL`, `1/2 NKL` / `1/2NKL` chuẩn hóa về dạng có dấu cách `1/2 XX`).
2. Cập nhật `COMMON_OFF_RULES`:
   - Sửa `workDaysWeight` của `NP`, `NL`, `NBL` từ `0` → `1.0` (giữ `countsAsWork: false`, `countsAsLunch: false`, `countsAsDinner: false`).
   - Bổ sung 6 rule mới vào `COMMON_OFF_RULES`:
     - `1/2 NP` (`ANNUAL_LEAVE`, `countsAsWork: false`, `workDaysWeight: 1.0`, `countsAsLunch: false`, `countsAsDinner: false`)
     - `1/2 NT` (`WEEKLY_OFF`, `countsAsWork: false`, `workDaysWeight: 0`, `countsAsLunch: false`, `countsAsDinner: false`)
     - `1/2 NBT` (`COMP_OFF`, `countsAsWork: false`, `workDaysWeight: 0`, `countsAsLunch: false`, `countsAsDinner: false`)
     - `1/2 NL` (`HOLIDAY`, `countsAsWork: false`, `workDaysWeight: 1.0`, `countsAsLunch: false`, `countsAsDinner: false`)
     - `1/2 NBL` (`COMP_OFF`, `countsAsWork: false`, `workDaysWeight: 1.0`, `countsAsLunch: false`, `countsAsDinner: false`)
     - `1/2 NKL` (`UNPAID_LEAVE`, `countsAsWork: false`, `workDaysWeight: 0.5`, `countsAsLunch: false`, `countsAsDinner: false`)
3. Cập nhật Tầng 2 (Smart Fallback Parser) trong `evaluateShift`:
   - Khi không khớp rule trong DB, vẫn tính đúng `workUnits` mặc định cho nhóm nghỉ hưởng công (`NP`, `NL`, `NBL`, `1/2 NP`, `1/2 NL`, `1/2 NBL` → `1.0`; `1/2 NKL` → `0.5`; các mã nghỉ khác → `0`) và luôn ép `hasLunch: false`, `hasDinner: false`.
4. Cập nhật helper `getWeeklyOffWeight(rawCode)` (`NT` → `1.0`, `1/2 NT` → `0.5`, khác → `0`), `isWeeklyOffCode(rawCode)` (true cho cả `NT` và `1/2 NT`), và `requiresLeaveApprovalCode(rawCode)` (bỏ qua cả `NT` và `1/2 NT` để điền nhanh trực tiếp trên bảng tuần).

---

### Bước 2 — Backend: Đồng bộ Ràng buộc NT tuần, Sổ Phép Năm, Chấm công & Báo cáo
**Files:**
- `server/src/utils/weeklyOffGuard.util.ts`
- `server/src/utils/leaveBalance.util.ts`
- `server/src/modules/leave-ledger/leave-ledger.routes.ts`
- `server/src/modules/timesheets/timesheet.util.ts`
- `server/src/modules/reports/reports.routes.ts`
- `server/src/utils/excelColors.util.ts`

1. **`weeklyOffGuard.util.ts`**:
   - Nâng cấp kiểm tra tổng trọng số nghỉ tuần (`NT` = `1.0`, `1/2 NT` = `0.5`) trong cùng 1 tuần không vượt quá `1.0` (cho phép `2` buổi `1/2 NT` = `1.0` hoặc `1` ngày `NT`, nhưng chặn `NT + 1/2 NT` = `1.5` hoặc `3` buổi `1/2 NT`).
2. **`leaveBalance.util.ts` & `leave-ledger.routes.ts`**:
   - `classifyLeaveLedgerCode`: nhận diện `1/2 NP` / `1/2NP` giống `1/2P` → `{ TN: 0.5 }` (trừ nửa ngày phép năm).
   - `getAnnualLeaveDayWeight` trong `leave-ledger.routes.ts`: bổ sung khớp `1/2 NP` / `1/2NP` → `0.5`.
3. **`timesheet.util.ts`**:
   - `mapScheduleToTimesheetCell`:
     - `NBL` / `BL` → `symbol: 'BL'`, `workValue: 0, leaveValue: 0, holidayValue: 1.0` (tổng = 1.0 công).
     - `1/2 NP` / `1/2NP` / `1/2P` → `symbol: '1/2P'`, `workValue: 0.5, leaveValue: 0.5, holidayValue: 0` (tổng = 1.0 công).
     - `1/2 NL` / `1/2NL` → `symbol: '1/2L'`, `workValue: 0.5, leaveValue: 0, holidayValue: 0.5` (tổng = 1.0 công).
     - `1/2 NBL` / `1/2NBL` → `symbol: '1/2BL'`, `workValue: 0.5, leaveValue: 0, holidayValue: 0.5` (tổng = 1.0 công).
     - `1/2 NKL` / `1/2NKL` → `symbol: '1/2'`, `workValue: 0.5, leaveValue: 0, holidayValue: 0` (tổng = 0.5 công).
     - `1/2 NT` / `1/2NT` → `symbol: 'O'`, `workValue: 0, leaveValue: 0, holidayValue: 0` (tổng = 0 công).
     - `1/2 NBT` / `1/2NBT` → `symbol: isCaddie ? 'O' : 'BT'`, `workValue: 0, leaveValue: 0, holidayValue: 0` (tổng = 0 công).
   - `evaluateManualTimesheetSymbol`: cập nhật `BL` có `holidayValue: 1.0`, bổ sung `1/2L` và `1/2BL`.
   - `computeEmployeeTimesheetTotals`: `BL` đã tính vào `holidayDays` (công hưởng lương) nên không đếm nhầm vào `otherOffDays` không lương.
4. **`reports.routes.ts`**:
   - Cập nhật `classifyOffMetrics` để nhận diện chính xác 6 mã `1/2 ...` với trọng số nghỉ `0.5`:
     - `1/2 NP` → `annualLeave: 0.5`
     - `1/2 NT` → `weeklyOff: 0.5`
     - `1/2 NBT` → `compOff: 0.5`
     - `1/2 NL` → `holiday: 0.5`
     - `1/2 NBL` → `compOff: 0.5`
     - `1/2 NKL` → `unpaidLeave: 0.5`
5. **`excelColors.util.ts`**:
   - Cập nhật `getScheduleExcelCellStyle` và `getTimesheetExcelCellStyle` tô màu khớp 1-1 với web:
     - `1/2 NP`, `1/2 NT` → `green500` (chữ trắng đậm)
     - `1/2 NL`, `1/2 NBL`, `1/2L`, `1/2BL` → `sky200` (chữ `sky950` đậm)
     - `1/2 NBT` → `amber200` (chữ `amber950` đậm)
     - `1/2 NKL` → `rose200` (chữ `rose950` đậm)

---

### Bước 3 — Frontend: Đồng bộ công thức Optimistic UI, nhãn hiển thị & màu sắc
**Files:**
- `client/src/lib/shiftFormula.ts`
- `client/src/features/schedules/SchedulesPage.tsx`
- `client/src/features/timesheets/TimesheetsPage.tsx` (kiểm tra bảng màu/chú thích ký hiệu chấm công nếu có `1/2L`, `1/2BL`)

1. **`client/src/lib/shiftFormula.ts`**:
   - Thêm 6 mã `1/2 NP`, `1/2 NT`, `1/2 NBT`, `1/2 NL`, `1/2 NBL`, `1/2 NKL` vào `STANDARD_OFF_CODES`, `OFF_CODE_LABELS`, `OFF_SET`, `COMPANY_SHIFT_LEGEND`.
   - Đồng bộ `evaluateShiftClient` (Tầng fallback) trả đúng `workUnits` (`1.0` cho `NP`, `NL`, `NBL`, `1/2 NP`, `1/2 NL`, `1/2 NBL`; `0.5` cho `1/2 NKL`; `0` cho các mã nghỉ còn lại) và `hasLunch: false`, `hasDinner: false`.
   - Cập nhật `isWeeklyOffCodeClient`, `getWeeklyOffWeightClient`, `requiresLeaveApprovalClient` (không yêu cầu popup cho `1/2 NT`).
   - Cập nhật `computeEmployeeWeeklyOffSummary`: 6 mã `1/2 ...` cộng **`0.5`** vào `totalOffDays` và hiển thị rõ breakdown (VD: `0.5 1/2 NP` hoặc gom `0.5 NP` rõ ràng).
   - Cập nhật `getShiftCellTone` tô màu chuẩn cho 6 mã `1/2 ...` khớp với `excelColors.util.ts`.
2. **`client/src/features/schedules/SchedulesPage.tsx`**:
   - Cập nhật kiểm tra giới hạn nghỉ tuần phía client theo tổng trọng số (`<= 1.0`, cho phép `1/2 NT + 1/2 NT`, chặn `NT + 1/2 NT`).

---

### Bước 4 — Đồng bộ dữ liệu Neon DB (Script Migration Idempotent)
**File mới:** `server/src/scripts/syncHalfDayAndPaidLeaveRules.ts`

1. Duyệt toàn bộ các bộ phận (`Department`) đang có trong DB (tất cả 12 bộ phận):
   - Upsert 6 mã mới (`1/2 NP`, `1/2 NT`, `1/2 NBT`, `1/2 NL`, `1/2 NBL`, `1/2 NKL`) vào `department_shift_rules` với `countsAsWork: false`, `countsAsLunch: false`, `countsAsDinner: false`, và đúng `workDaysWeight`.
   - Cập nhật `workDaysWeight = 1.0`, `countsAsLunch = false`, `countsAsDinner = false` cho các rule `NP`, `NL`, `NBL` hiện có trong `department_shift_rules`.
2. Đồng bộ `daily_schedules` hiện có (2026–2027) cho các mã `NP`, `NL`, `NBL` đang có `workUnits = 0` → cập nhật thành `workUnits = 1.0`, `hasLunch = false`, `hasDinner = false` (chỉ áp dụng khi `!isManualMealOverride`) để bảng lịch tuần và báo cáo hiện tại lập tức hiển thị đúng số công.
3. Chạy thử `--dry-run` trước, sau đó chạy `--apply` để áp dụng sạch sẽ lên Neon DB.

---

### Bước 5 — Kiểm thử & Xác minh (Verification)
1. **Cập nhật & bổ sung unit tests**:
   - `server/src/utils/shiftFormula.util.test.ts`: kiểm tra 6 mã `1/2 ...` mới + `NP`/`NL`/`NBL` (đúng `workUnits`, `isWorking: false`, `hasLunch: false`, `hasDinner: false`). Lưu ý cập nhật test cũ `"Customer weekly example: 5 HC + 1 NT + 1 NP"` (giờ `5 HC (5.0) + 1 NT (0) + 1 NP (1.0) = 6.0 công`!) và test đếm số mã chuẩn (`11 → 17` mã nghỉ chuẩn).
   - `server/src/modules/timesheets/timesheet.util.test.ts`: kiểm tra chấm công cho `NBL` (1.0), `1/2 NP` (1.0), `1/2 NL` (1.0), `1/2 NBL` (1.0), `1/2 NKL` (0.5), `1/2 NT` (0), `1/2 NBT` (0).
   - `server/src/utils/weeklyOffGuard.util.test.ts`: kiểm tra `1/2 NT + 1/2 NT` hợp lệ (`1.0`), `NT + 1/2 NT` bị chặn (`1.5`).
   - `server/src/utils/leaveBalance.util.test.ts`: kiểm tra `1/2 NP` trừ `0.5` ngày phép năm.
   - `server/src/utils/excelColors.util.test.ts`: kiểm tra màu 6 mã `1/2 ...`.
2. **Build & Test toàn diện**:
   - `npm --workspace server run build` → 0 errors.
   - `npm --workspace server run test` → 100% pass.
   - `npm --workspace client run build` → 0 errors.
