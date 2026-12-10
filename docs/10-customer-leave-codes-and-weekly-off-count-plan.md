# 10. Kế Hoạch & Task Theo Yêu Cầu Khách Hàng: Chuẩn Hóa 11 Ký Hiệu Nghỉ, Ca Đêm `C` Màu Vàng & Đếm Số Ngày Nghỉ Từng Tuần (Giao Cho Hydrogen)

Tài liệu này mô tả chi tiết **Đợt 4 (Yêu cầu trực tiếp từ khách hàng HCNS)** để **Hydrogen** triển khai đồng bộ toàn bộ Backend, Database (Neon), Frontend và Xuất/Nhập Excel.

---

## 1. Tóm Tắt Yêu Cầu Khách Hàng

1. **Chuẩn hóa danh mục 11 ký hiệu nghỉ thống nhất toàn công ty**:
   | STT | Ký hiệu chuẩn | Tên hiển thị | Nhóm (`ShiftCategory`) | Mã cũ cần quy đổi từ DB/Excel cũ |
   | :-: | :---: | :--- | :--- | :--- |
   | 1 | **`NT`** | Nghỉ tuần | `WEEKLY_OFF` | `NT` |
   | 2 | **`NBT`** | Nghỉ bù tuần | `COMP_OFF` | `NBT` |
   | 3 | **`NBG`** | Nghỉ bù giờ | `COMP_OFF` | `NB`, `NB-3`, `NB-4`, `NB-5`, `NB-6`, `NB-8` |
   | 4 | **`NP`** | Nghỉ phép | `ANNUAL_LEAVE` | `NP`, `P` *(giữ hỗ trợ `1/2P` = 0.5 phép nếu Admin dùng)* |
   | 5 | **`NL`** | Nghỉ lễ | `HOLIDAY` | `L` |
   | 6 | **`NBL`** | Nghỉ bù lễ | `COMP_OFF` | `BL`, `NBL` |
   | 7 | **`NỐ`** | Nghỉ ốm | `SICK_LEAVE` | `NỐ` |
   | 8 | **`NCỐ`** | Nghỉ con ốm | `SICK_LEAVE` | *(Mới)* |
   | 9 | **`NKL`** | Nghỉ không lương | `UNPAID_LEAVE` | `OL` |
   | 10 | **`NBH`** | Nghỉ bảo hiểm | `SICK_LEAVE` | `BH` |
   | 11 | **`NTS`** | Nghỉ thai sản | `SICK_LEAVE` | `TS` |

2. **Đếm số ngày nghỉ từng tuần cho từng nhân sự**:
   - Ví dụ thực tế của khách hàng: Mỗi người mỗi tuần có **7 ngày** → nếu có **1 ngày `NT`**, **1 ngày `NP`**, **5 ngày công thực tế** → hệ thống hiển thị rõ cả **Tổng công (`5.0`)**, **Tổng ngày nghỉ (`2`)** và **Chi tiết loại nghỉ trong tuần (`1 NT, 1 NP`)**.
   - Áp dụng đồng bộ trên **Bảng lịch tuần (Web)**, **Optimistic UI (nhảy số tức thì `0ms`)**, và **File Xuất Excel Tuần (có công thức Excel sống)**.

3. **Ca đêm ký hiệu là chữ `C`, hiển thị màu vàng**:
   - Ký hiệu chuẩn: **`C`** (Ca đêm — `countsAsWork: true`, `workDaysWeight: 1.0`, `countsAsLunch: false`, `countsAsDinner: false`).
   - Có sẵn trong danh mục ca làm việc để các bộ phận có thể chọn được.
   - Hiển thị **màu vàng rõ ràng** cả trên **lưới lịch Web**, **Popover chọn ca**, **Bảng ký hiệu**, và **File Xuất Excel (`.xlsx`)** (tách biệt hẳn với màu xanh dương của ca `B` và không bị trùng màu với nhóm nghỉ phép).

---

## 2. Danh Sách Task Chi Tiết Cho Hydrogen (Task 10.1 → Task 10.6)

### Task 10.1: Cập Nhật Danh Mục Ký Hiệu Chuẩn Trong Formula Engine (Backend & Frontend)
- [ ] **Backend (`server/src/utils/shiftFormula.util.ts`)**:
  - Cập nhật `COMMON_OFF_RULES` chỉ giữ đúng **11 ký hiệu nghỉ chuẩn** của khách hàng:
    `NT`, `NBT`, `NBG`, `NP`, `NL`, `NBL`, `NỐ`, `NCỐ`, `NKL`, `NBH`, `NTS` (và giữ `CT` thuộc nhóm công tác/đi làm nếu cần).
  - Xóa các mã nghỉ cũ trùng lặp (`P`, `OL`, `NB`, `BL`, `L`, `BH`, `TS`, `CĐ`) khỏi `COMMON_OFF_RULES` để tài khoản bộ phận chỉ chọn đúng 11 mã chuẩn mới.
  - Bổ sung quy tắc ca đêm `wRule('C', false, false, 1.0, 'Ca đêm')` vào danh sách ca của các bộ phận (đặc biệt `BP.Bảo trì`, `BP.HCNS`, `BP.FO`, `BP.Điều hành`, `BP.Nhà hàng`, `BP.BếpNH`, `BP.Sân tập` — khuyến nghị thêm sẵn vào toàn bộ 11 bộ phận để bộ phận nào cần trực đêm đều chọn được ngay).
  - Thêm hàm tiện ích `mapLegacyOffCode(rawCode: string): string` dùng khi **Import Excel mẫu cũ** hoặc **chạy script đồng bộ DB**:
    - `BL` → `NBL`
    - `OL` → `NKL`
    - `L` → `NL`
    - `BH` → `NBH`
    - `TS` → `NTS`
    - `P` → `NP`
    - `NB`, `NB-3`..`NB-8` → `NBG`
  - Cập nhật `OFF_CODE_CATEGORIES` để nhận diện đầy đủ cả 11 mã mới (`NT`, `NBT`, `NBG`, `NP`, `NL`, `NBL`, `NỐ`, `NCỐ`, `NKL`, `NBH`, `NTS`).
- [ ] **Frontend (`client/src/lib/shiftFormula.ts`)**:
  - Cập nhật `OFF_SET` khớp 100% 11 mã mới (kèm tương thích fallback cho dữ liệu cũ nếu có).
  - Cập nhật `COMPANY_SHIFT_LEGEND` hiển thị đầy đủ ca đêm `C` và đúng 11 mã nghỉ chuẩn mới theo đúng tên tiếng Việt khách hàng yêu cầu.
  - Viết hàm pure TypeScript `computeEmployeeWeeklyOffSummary(emp, days)` trả về:
    ```ts
    export interface WeeklyOffSummary {
      totalOffDays: number;             // VD: 2 (hoặc 1.5 nếu có 1/2P)
      breakdown: Array<{ code: string; count: number }>; // VD: [{ code: 'NT', count: 1 }, { code: 'NP', count: 1 }]
      summaryText: string;              // VD: "1 NT, 1 NP"
    }
    ```
    *(Quy tắc: Bất kỳ ngày nào có `entry` mà `!entry.isWorking && entry.shiftCode` thì cộng `+1` vào `totalOffDays` và gom nhóm theo `entry.shiftCode`; nếu `entry.shiftCode` chứa `1/2P` như `HC 1/2P` thì cộng `+0.5` vào `NP` và `totalOffDays`!)*
  - Cập nhật `getShiftCellTone(shiftCode)`:
    - Tách riêng **`if (code === 'C')`** trả về **màu vàng nổi bật chuẩn tối giản**: `bg-yellow-200/80 text-yellow-950 font-semibold`.
    - Đảm bảo ca `B` giữ màu xanh dương (`bg-blue-50/70 text-blue-800 font-medium`).
    - Phân nhóm màu nhẹ cho 11 mã nghỉ không bị nhầm lẫn với màu vàng của ca đêm `C`:
      - `NT`: `bg-zinc-100 text-zinc-600` (xám nhẹ).
      - `NP`, `NBT`, `NBG`, `NL`, `NBL`: `bg-orange-50 text-orange-800` (cam pastel dịu, tách biệt hẳn với màu vàng tươi `yellow-200` của ca đêm `C`).
      - `NỐ`, `NCỐ`, `NKL`, `NBH`, `NTS`: `bg-red-50 text-red-700` (đỏ pastel nhẹ).

### Task 10.2: Đồng Bộ Dữ Liệu Quy Tắc & Lịch Trên Neon DB (Migration Script An Toàn)
- [ ] Tạo script `server/prisma/sync-leave-codes.ts` (và thêm script `"db:sync-leave-codes": "npm --workspace server run prisma:sync-leave-codes"` ở root `package.json`):
  1. Cập nhật lại toàn bộ `DepartmentShiftRule` của 11 bộ phận trong Neon DB theo `DEFAULT_DEPARTMENTS` mới (đủ 11 mã nghỉ chuẩn + ca đêm `C`, xóa các mã nghỉ cũ trùng lặp).
  2. Quy đổi an toàn các bản ghi đang có trong `daily_schedules` trên Neon DB từ mã cũ sang mã chuẩn mới (`BL` → `NBL`, `OL` → `NKL`, `L` → `NL`, `BH` → `NBH`, `TS` → `NTS`, `P` → `NP`, `NB*` → `NBG`) mà **không làm mất dữ liệu lịch đã nhập**!
- [ ] Cập nhật `server/prisma/seed.ts` dùng `mapLegacyOffCode` khi đọc file Excel mẫu để các lần seed sau tự động ra đúng 11 mã nghỉ chuẩn mới.
- [ ] Chạy trực tiếp `npm run db:sync-leave-codes` lên Neon DB và kiểm tra số bản ghi đã chuẩn hóa.

### Task 10.3: Hiển Thị Cột "Ngày Nghỉ Tuần" & Chi Tiết Từng Loại Nghỉ Trên Bảng Lịch Web
- [ ] Cập nhật `client/src/features/schedules/SchedulesPage.tsx`:
  - Ngay cạnh cột **`Công`** (Công thực tế tuần), bổ sung cột **`Nghỉ`** (rộng khoảng `96px–110px`, bật `tabular-nums`):
    - Hiển thị số tổng ngày nghỉ đậm (VD: `2`) kèm dòng chi tiết nhỏ gọn bên dưới (VD: `1 NT, 1 NP`) hoặc `0` nếu đi làm đủ 7 ngày.
    - Hover tooltip giải thích chi tiết từng loại nghỉ (VD: `1 ngày NT (Nghỉ tuần), 1 ngày NP (Nghỉ phép) — Công thực tế: 5.0`).
  - Cập nhật `colSpan` ở các dòng header/footer bộ phận & tổng toàn công ty (tăng thêm 1 cột khớp chính xác lưới bảng!).
  - Ở dòng `ĐI LÀM` của từng bộ phận & dòng `TỔNG TOÀN CÔNG TY`, hiển thị thêm tổng số ngày nghỉ tuần của bộ phận / toàn công ty ngay tại cột `Nghỉ` (tự động nhảy số tức thì `0ms` theo Optimistic UI khi bấm đổi bất kỳ ô nào!).
- [ ] Cập nhật Modal **`Ký hiệu`** trên `SchedulesPage.tsx`: hiển thị badge màu mẫu ngay cạnh từng mã (trong đó chữ **`C`** hiển thị đúng ô **màu vàng** và đủ 11 mã nghỉ chuẩn).

### Task 10.4: Cập Nhật Xuất & Nhập Excel (`server/src/modules/excel/excel.service.ts`)
- [ ] **Tô màu vàng cho ca đêm `C` khi Xuất Excel**:
  - Khi ghi ô ngày có `entry.shiftCode === 'C'`: áp dụng fill nền vàng (`fgColor: { argb: 'FFFEF08A' }`) và chữ đậm màu `#713F12` (`FF713F12`).
- [ ] **Thêm cột `Công thực tế` & `Tổng ngày nghỉ` + `Chi tiết nghỉ` khi Xuất Excel Tuần**:
  - Thêm cột tính công thức sống cho từng nhân viên trên Sheet Tuần (sắp xếp gọn ngay sau cột `CHỦ NHẬT`, trước `NB`, `NP`, `GHI CHÚ`):
    - `Công`: công thức đếm công thực tế trong tuần.
    - `Ngày nghỉ`: công thức Excel `=COUNTIF(D{r}:J{r},"NT")+COUNTIF(D{r}:J{r},"NBT")+COUNTIF(D{r}:J{r},"NBG")+COUNTIF(D{r}:J{r},"NP")+COUNTIF(D{r}:J{r},"NL")+COUNTIF(D{r}:J{r},"NBL")+COUNTIF(D{r}:J{r},"NỐ")+COUNTIF(D{r}:J{r},"NCỐ")+COUNTIF(D{r}:J{r},"NKL")+COUNTIF(D{r}:J{r},"NBH")+COUNTIF(D{r}:J{r},"NTS")`.
    - `Chi tiết nghỉ`: chuỗi tóm tắt `1 NT, 1 NP` (VD: để in ra hoặc gửi báo cáo là chị nhìn thấy ngay!).
  - Cập nhật khối bảng `KÝ HIỆU` (cột bên phải Excel) hiển thị đủ ca đêm `C` (tô vàng) và 11 mã nghỉ chuẩn mới.
- [ ] **Chuẩn hóa mã khi Import Excel (`importWeeklyExcel`)**:
  - Khi Admin import file Excel cũ có `BL`, `OL`, `L`, `P`, `BH`, `TS`, tự động chạy qua `mapLegacyOffCode` để lưu chuẩn 11 mã mới vào DB.

### Task 10.5: Đồng Bộ Báo Cáo Tổng Hợp Tháng (`server/src/modules/reports/reports.routes.ts` & `ReportsPage.tsx`)
- [ ] Cập nhật hàm `classifyOffMetrics(rawCode)` trong `server/src/modules/reports/reports.routes.ts` nhận diện chuẩn 100% 11 mã mới:
  - `annualLeave`: `NP`, `P`, `1/2P`
  - `compOff`: `NBT`, `NBG`, `NBL` (kèm tương thích cũ `NB`, `BL`)
  - `unpaidLeave`: `NKL` (kèm `OL`)
  - `sickLeave`: `NỐ`, `NCỐ`, `NBH`, `NTS` (kèm `BH`, `TS`)
  - `weeklyOff`: `NT`
  - `holiday`: `NL` (kèm `L`)
- [ ] Đảm bảo cột `Tổng ngày nghỉ` trên Báo cáo Tháng & file Excel xuất tháng khớp tổng của các cột nghỉ trên.

### Task 10.6: Kiểm Thử Toàn Diện & Xác Nhận
- [ ] Bổ sung Unit Test trong `server/src/utils/shiftFormula.util.test.ts` kiểm chứng:
  1. Đủ 11 mã nghỉ chuẩn (`NT`, `NBT`, `NBG`, `NP`, `NL`, `NBL`, `NỐ`, `NCỐ`, `NKL`, `NBH`, `NTS`) đều cho `isWorking = false, hasLunch = false, hasDinner = false`.
  2. Ca đêm `C` có `isWorking = true, workUnits = 1.0`.
  3. Hàm `mapLegacyOffCode` quy đổi đúng toàn bộ mã cũ (`BL→NBL`, `OL→NKL`, `L→NL`, `BH→NBH`, `TS→NTS`, `P→NP`, `NB-6→NBG`).
  4. Ví dụ thực tế của khách hàng (5 ngày `HC` + 1 ngày `NT` + 1 ngày `NP`) cho đúng `5.0` công thực tế, `2` ngày nghỉ (`1 NT, 1 NP`).
- [ ] Chạy `.\node_modules\.bin\tsc.cmd --noEmit -p api/tsconfig.json`, `npm run build` và `npm test` đảm bảo **0 lỗi, 100% test pass**.

---

## 3. Definition of Done (Tiêu Chí Nghiệm Thu)

1. Tài khoản Bộ phận mở Popover chọn ca chỉ thấy đúng **11 mã nghỉ chuẩn mới** (`NT`, `NBT`, `NBG`, `NP`, `NL`, `NBL`, `NỐ`, `NCỐ`, `NKL`, `NBH`, `NTS`) và có thể chọn ca đêm **`C`** (hiển thị **màu vàng** rõ ràng).
2. Dữ liệu đang có trên Neon DB đã được quy đổi sạch sang bộ 11 mã mới mà không mất lịch cũ.
3. Trên Bảng lịch tuần, mỗi nhân sự hiển thị rõ ràng **Công thực tế** + **Tổng ngày nghỉ tuần** + **Chi tiết từng loại nghỉ** (VD: `5.0` công · `2` nghỉ · `1 NT, 1 NP`) và nhảy số tức thì `0ms` khi đổi ô.
4. File Excel xuất ra tô **màu vàng** cho ô ca đêm `C`, có công thức Excel đếm ngày nghỉ và bảng ký hiệu mới đầy đủ.
5. `npm run build` và `npm test` pass 100%.
