# Kế hoạch 36 — Bảng chấm công: Chỉ tích `+` đến tuần hiện tại, ký hiệu `NBG` tính công bình thường & bỏ phần Tăng ca

## 1. Bối cảnh & Yêu cầu
Trên trang **Bảng Chấm Công HCNS** ([TimesheetsPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/timesheets/TimesheetsPage.tsx)):
1. **Chưa đến tuần làm việc đã bị tự động tích `+`:** Hiện tại `buildTimesheetReport()` và `POST /timesheets/sync` lấy toàn bộ `DailySchedule` trong kỳ (`21/12/2026 – 20/01/2027`) để chấm `+`, `O`, `P`... kể cả các tuần tương lai chưa diễn ra (ví dụ `04/01–10/01`, `11/01–17/01`, `18/01–20/01`).
   - **Yêu cầu:** **Đến tuần nào mới tích `+` tuần đấy** (tự động ánh xạ/đồng bộ tối đa đến hết **Chủ Nhật của tuần hiện tại** theo giờ VN; các tuần chưa đến để trống). Giai đoạn `21/12/2026 – 27/12/2026` HCNS sẽ chủ động nhập chấm công tay vào sau.
2. **Nghỉ bù giờ (`NBG`) & Tăng ca:**
   - Hiện tại Nghỉ bù giờ đang ghi ký hiệu `B` và bị tính `0` công (`workValue: 0`), đồng thời Bảng chấm công vẫn còn thẻ KPI **Tổng giờ tăng ca** và cột **Tăng ca (h)**.
   - **Yêu cầu:**
     - Nghỉ bù giờ ghi rõ là **`NBG`** (thay vì `B`) và **tính công như bình thường (`workValue = 1.0`)**.
     - **Bỏ phần Tăng ca** (thẻ KPI Tổng giờ tăng ca + cột Tăng ca trên Web, In A4 và Excel) khỏi Bảng chấm công HCNS vì Tăng ca & Nghỉ bù giờ đã có bảng riêng quản lý.

---

## 2. Chi tiết triển khai

### Bước 1: Logic giới hạn tuần hiện tại & quy tắc `NBG` ([timesheet.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheet.util.ts))
1. **Thêm helper `getCurrentWeekEndYMD(todayYMD = getTodayVN()): string`:**
   - Tính ngày **Chủ Nhật** cuối tuần chứa `todayYMD` (tuần Thứ 2 → Chủ Nhật theo giờ VN).
   - Ví dụ: hôm nay Thứ 2 `28/12/2026` → tuần hiện tại `28/12/2026 – 03/01/2027` → `currentWeekEndYMD = '2027-01-03'`.
   - Khi sang Thứ 2 tuần mới (`04/01/2027`), `currentWeekEndYMD` tự động chuyển thành `'2027-01-10'` và tuần mới tự hiện chấm công từ lịch ca.
2. **Cập nhật `mapScheduleToTimesheetCell`:**
   - Các mã `NBG`, `NB`, `B` (khi không phải ca làm việc `isWorking`), `NB-4`, `NB 8`...:
     - Trả về `{ symbol: 'NBG', sourceCode: raw, workValue: 1.0, leaveValue: 0, holidayValue: 0 }`.
3. **Cập nhật `evaluateManualTimesheetSymbol`:**
   - Chấp nhận `NBG` (và vẫn nhận `B` để tương thích ngược, chuẩn hóa thành `symbol: 'NBG'`, `sourceCode: cleanSource ?? 'NBG'`, **`workValue: 1.0`**, `leaveValue: 0`, `holidayValue: 0`).
   - Cập nhật thông báo lỗi danh sách ký hiệu hợp lệ: `+, 1/2, P, 1/2P, O, L, 1/2L, BL, 1/2BL, BT, NBG`.
4. **Cập nhật `computeEmployeeTimesheetTotals`:**
   - Vì `NBG` có `workValue = 1.0`, nó tự động cộng vào `workedDays` và `actualWorkDays` (tính công như đi làm bình thường, không làm hụt công chuẩn).
   - Không cộng `NBG` vào `otherOffDays` (chỉ giữ `BT` cho `otherOffDays`).

---

### Bước 2: Cập nhật API, Sync & Export Excel ([timesheets.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheets.routes.ts), [excelColors.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/excelColors.util.ts))
1. **Trong `buildTimesheetReport()`:**
   - Tính `const currentWeekEndYMD = getCurrentWeekEndYMD();`.
   - Với mỗi ngày `d` trong kỳ:
     - **Nếu `d.date > currentWeekEndYMD` (tuần tương lai chưa đến):**
       - Chỉ hiển thị nếu có bản ghi `manual` với `manual.isManualOverride === true`.
       - **Bỏ qua** `DailySchedule` và bỏ qua `TimesheetEntry` có `isManualOverride === false` → ô tương lai luôn để trống cho đến khi tới tuần đó.
     - **Nếu `d.date <= currentWeekEndYMD` (tuần hiện tại & các tuần đã qua, gồm cả `21/12–27/12/2026`):**
       - Giữ nguyên logic ưu tiên `manual` (`TimesheetEntry`) rồi mới tới `sched` (`DailySchedule`).
       - Nếu `manual` cũ trong DB đang có `symbol === 'B'` (từ trước bản cập nhật), tự chuẩn hóa hiển thị `symbol = 'NBG'` và `workValue = 1.0`.
   - **Gỡ truy vấn `approvedOvertimes` thừa** khỏi `buildTimesheetReport()` (không còn cần `otHoursByEmp`, giúp API chấm công chạy nhanh hơn).
   - Trả thêm `currentWeekEndDate: currentWeekEndYMD` trong `period` (hoặc top-level response) để Frontend đánh dấu trực quan các cột tuần tương lai.
2. **Trong `POST /timesheets/sync`:**
   - Chỉ đồng bộ các bản ghi `DailySchedule` có `workDate <= parseYMD(currentWeekEndYMD)`.
   - Tự động xóa các bản ghi `TimesheetEntry` có `workDate > parseYMD(currentWeekEndYMD)` và `isManualOverride: false` trong kỳ (dọn sạch các ô tuần tương lai nếu từng bị sync trước đó).
3. **Trong `GET /timesheets/export` (Xuất Excel) & [excelColors.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/excelColors.util.ts):**
   - Bỏ cột **Tăng ca (h)** khỏi bảng Excel xuất ra (cập nhật lại vị trí cột `Ghi chú` & merge header cho khớp).
   - Trong `getTimesheetExcelCellStyle`: nhận cả `s === 'NBG' || s === 'B'` với màu vàng hổ phách (`amber200` / `amber950`, in đậm) khớp 1-1 với Web.
4. **Dọn dữ liệu 1 lần trên DB (nếu có):**
   - Xóa các `TimesheetEntry` có `workDate > '2027-01-03'` và `isManualOverride = false`, và cập nhật mọi `TimesheetEntry` có `symbol = 'B'` sang `symbol = 'NBG'`, `workValue = 1.0`.

---

### Bước 3: Cập nhật Frontend ([timesheetFormula.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/lib/timesheetFormula.ts), [TimesheetsPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/timesheets/TimesheetsPage.tsx), [types/index.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/types/index.ts))
1. **[timesheetFormula.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/lib/timesheetFormula.ts):**
   - Đổi `B` → `NBG` trong `TIMESHEET_LEGEND`: `NBG — Nghỉ bù giờ (tính 1.0 công như bình thường)`.
   - Cập nhật `evaluateManualTimesheetSymbolClient`: `NBG` (và `B`) → `{ symbol: 'NBG', sourceCode: cleanSource ?? 'NBG', workValue: 1, leaveValue: 0, holidayValue: 0 }`.
   - Cập nhật `computeEmployeeTimesheetTotalsClient`: không cộng `NBG` vào `otherOffDays`.
   - Cập nhật `getTimesheetCellTone`: nhận `s === 'NBG' || s === 'B' || s === 'BT'` → `bg-amber-200 text-amber-950 font-semibold`.
2. **[TimesheetsPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/timesheets/TimesheetsPage.tsx):**
   - **Gỡ thẻ KPI `Tổng giờ tăng ca`** (chỉnh grid KPI thành 5 cột đều đẹp) và **gỡ cột `Tăng ca (h)`** trên bảng chính + bản In A4.
   - Đổi nút chọn nhanh `B` thành `NBG` trong popover sửa ô chấm công.
   - Các cột ngày thuộc **tuần tương lai (`d.date > currentWeekEndDate`)** hiển thị sắc thái nhẹ (`bg-zinc-50/70`) trên header để HCNS dễ phân biệt trực quan *"chưa đến tuần làm việc"*, trong khi giai đoạn `21/12/2026 – 27/12/2026` vẫn bấm vào từng ô để nhập chấm công tay bình thường.

---

## 3. Phạm vi file thay đổi
- **Backend:**
  - [server/src/modules/timesheets/timesheet.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheet.util.ts)
  - `server/src/modules/timesheets/timesheet.util.test.ts` (cập nhật/bổ sung unit tests cho `getCurrentWeekEndYMD`, `NBG` = `1.0` công)
  - [server/src/modules/timesheets/timesheets.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheets.routes.ts)
  - [server/src/utils/excelColors.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/excelColors.util.ts)
- **Frontend:**
  - [client/src/lib/timesheetFormula.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/lib/timesheetFormula.ts)
  - [client/src/features/timesheets/TimesheetsPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/timesheets/TimesheetsPage.tsx)
  - [client/src/types/index.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/types/index.ts) (nếu cần thêm `currentWeekEndDate`)

---

## 4. Kế hoạch kiểm thử
1. **Unit tests (`npm test --workspace=server`):**
   - `getCurrentWeekEndYMD('2026-12-28') === '2027-01-03'`, `getCurrentWeekEndYMD('2027-01-03') === '2027-01-03'`, `getCurrentWeekEndYMD('2027-01-04') === '2027-01-10'`.
   - `mapScheduleToTimesheetCell` với `NBG` / `NB` trả về `symbol: 'NBG'`, `workValue: 1.0`.
   - `evaluateManualTimesheetSymbol('NBG')` và `'B'` trả về `symbol: 'NBG'`, `workValue: 1.0`.
   - `computeEmployeeTimesheetTotals` cộng `NBG` vào `workedDays` & `actualWorkDays` đúng như `+`.
2. **Build (`server` & `client`):** Đạt 0 lỗi TypeScript và bundle Vite/PWA sạch.
3. **Kiểm tra trực quan trên Bảng chấm công HCNS (Kỳ T01/2027):**
   - Tuần `28/12/2026 – 03/01/2027` hiện đầy đủ chấm công; các tuần từ `04/01/2027` trở đi để trống (chưa tích `+`).
   - Giai đoạn `21/12/2026 – 27/12/2026` cho phép nhập tay bình thường.
   - Ô `NBG` hiển thị chữ `NBG`, nền vàng hổ phách, tính `1.0` công vào tổng công thực tế.
   - Không còn thẻ KPI **Tổng giờ tăng ca** và không còn cột **Tăng ca (h)** trên Web / In A4 / Excel.
