# Kế hoạch 24: Tối ưu UI/UX toàn hệ thống, Xóa nút trùng & subtitle dư, Chấm công `O` cho Caddie (`XNT`/`NT`/`NBT`) và Tô màu chuẩn file Excel xuất ra

> **Mục tiêu**: Khắc phục triệt để các điểm rối mắt/trùng lặp trên giao diện, sửa nghiệp vụ chấm công `O` cho bộ phận Caddie (`XNT`, `NT`, `NBT`), và đồng bộ bảng màu các ô trên toàn bộ file Excel xuất ra giống hệt như khi xem trên web.

---

## Phần 1: Sửa lỗi 2 nút trùng "+ Thêm ngày lễ" & Rà soát trùng lặp CTA

### Vấn đề hiện tại
- Trong [CompanyCalendarPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/calendar/CompanyCalendarPage.tsx):
  - Khi ở tab **Cấu hình Ngày lễ**, nút **`+ Thêm ngày lễ`** xuất hiện **2 lần** (dòng ~459 ở header trên cùng cạnh tab switcher, và dòng ~1135 ở thanh công cụ ngay phía dưới cạnh nút `Khởi tạo lễ VN`).
- Khi ở tab **Cuốn lịch sự kiện**, nút **`+ Thêm sự kiện`** đã nằm trong `SeasonalCalendarBanner`, không bị lặp nhưng cần đảm bảo không có nút trùng ở mobile/empty state gây rối.

### Giải pháp
1. **Xóa bỏ hoàn toàn** nút `+ Thêm ngày lễ` ở header trên cùng của [CompanyCalendarPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/calendar/CompanyCalendarPage.tsx) (dòng ~458–463); chỉ giữ **duy nhất 1 nút `+ Thêm ngày lễ`** trong thanh công cụ tab Cấu hình Ngày lễ (ngay cạnh `Khởi tạo lễ VN {year}`).
2. Rà soát nhanh tất cả các trang có nhiều tab (`OvertimePage.tsx`, `LeaveApprovalsPage.tsx`, `ZaloBotPage.tsx`, `EmployeesPage.tsx`, `DepartmentsPage.tsx`, `UsersPage.tsx`) để đảm bảo **không có 2 nút cùng chức năng hiển thị đồng thời trên cùng 1 màn hình**.

---

## Phần 2: Rà soát & Lược bỏ Subtitle dư thừa trên toàn hệ thống

> **Nguyên tắc**: Tiêu đề trang (`<h1>`) và tên tab/nút đã tự giải thích rõ chức năng; chỉ giữ lại các câu thông báo thực sự quan trọng (cảnh báo khóa kỳ, trạng thái chỉ xem, thông báo lỗi) — bỏ toàn bộ các dòng `<p className="text-xs text-zinc-500">` giải thích dài dòng dưới tiêu đề.

### Danh sách cần lược bỏ / tinh gọn
1. [DepartmentsPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/departments/DepartmentsPage.tsx): bỏ subtitle dưới `<h1>` (dòng ~129) và các dòng mô tả thừa trong card công thức ca nếu đã rõ nghĩa.
2. [ReportsPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/reports/ReportsPage.tsx): bỏ subtitle dưới `<h1>` (dòng ~98).
3. [SystemLogsPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/system-logs/SystemLogsPage.tsx): bỏ subtitle dưới `<h1>` (dòng ~172).
4. [ProfilePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/profile/ProfilePage.tsx): bỏ subtitle dưới `<h1>` (dòng ~204) và rút gọn các dòng mô tả thừa trong card Theme / Web Push.
5. [DashboardPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/dashboard/DashboardPage.tsx): bỏ dòng giải thích công thức trừ phép dưới `Tra cứu nhanh phép còn lại` (dòng ~300).
6. [CompanyCalendarPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/calendar/CompanyCalendarPage.tsx) & [SeasonalCalendarBanner.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/calendar/SeasonalCalendarBanner.tsx): giữ tagline ngắn gọn, bỏ các câu dẫn thừa ở trạng thái trống.
7. [CaddieLeaveRequestPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/caddie/CaddieLeaveRequestPage.tsx), [ZaloBotPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/zalo-bot/ZaloBotPage.tsx), [LeaveLedgerPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/leave-ledger/LeaveLedgerPage.tsx), [TimesheetsPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/timesheets/TimesheetsPage.tsx), [OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx), [SchedulesPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/schedules/SchedulesPage.tsx): rà soát lại lần cuối các banner chữ dài không cần thiết dưới header, chỉ giữ thông số/ký hiệu ngắn gọn.

---

## Phần 3: Tối ưu UI/UX & Chống chồng chéo (Overlap / Z-Index / Sticky Audit)

### Các điểm cần kiểm tra & gia cố
1. **Lưới tháng kéo liền nhiều ngày (`MonthSpanningGrid.tsx`)**:
   - Đảm bảo lớp thanh sự kiện (`top-9 sm:top-10`) **không bao giờ đè lên số ngày hoặc nhãn `Lễ` / nút `+`**, kể cả khi ngày có cả nhãn `Lễ` lẫn nút `+` (tăng `top-10` ổn định và thêm `padding-bottom` cho nút `+N thêm` không bị thanh lane 3 che khuất).
   - Khi thu nhỏ màn hình (`< 640px`), tránh thanh sự kiện bị cắt chữ xấu hoặc tràn ra ngoài ô: ẩn bớt badge phụ và đảm bảo `overflow-hidden` + `min-w-0`.
2. **Các bảng dữ liệu lớn có cột ghim (`SchedulesPage`, `LeaveLedgerPage`, `TimesheetsPage`, `OvertimePage`)**:
   - Đảm bảo thứ tự `z-index` chuẩn thống nhất toàn hệ thống:
     - Cột body thường: `z-0`
     - Cột sticky trái/phải (body): `z-10` (nền đục `bg-white` / màu cụ thể, không dùng độ mờ bán trong suốt khiến chữ phía sau xuyên qua!)
     - Header bảng (`thead`): `z-20`
     - Góc giao sticky trái/phải × `thead`: `z-30`
     - Popover chỉnh sửa ô (Portal): `z-50`
     - Modal: `z-50` (trên tất cả)
   - Kiểm tra `AppShell.tsx` mobile drawer & sticky top bar không đè lên popover/modal.
3. **Banner & Bộ lọc responsive**:
   - Kiểm tra `SeasonalCalendarBanner` trên màn hình hẹp không bị chữ đè lên artwork SVG (đảm bảo lớp scrim `bg-gradient-to-r from-black/30 via-black/15 to-transparent` đủ tương phản).
   - Kiểm tra nút bấm trong toolbar không bị vỡ dòng chồng lấn khi màn hình 1280px–1366px.

---

## Phần 4: Nghiệp vụ Caddie — `XNT`, `NT`, `NBT` ghi nhận `O` trong Bảng chấm công

### Hiện trạng & Nguyên nhân
- Trong [server/src/modules/timesheets/timesheet.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheet.util.ts):
  - `NT` hiện map sang `'O'`.
  - `XNT` chưa có tường minh trong `UNPAID_O_CODES` (chỉ rơi vào fallback).
  - **`NBT` đang bị map sang `'BT'` (dòng 162–164)** thay vì `'O'` đối với nhân sự Caddie!
- Trong [server/src/modules/timesheets/timesheets.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheets.routes.ts):
  - Khi dựng dữ liệu bảng chấm công (`GET /timesheets`) và khi đồng bộ từ lịch (`POST /timesheets/sync`), `mapScheduleToTimesheetCell(...)` chưa truyền ngữ cảnh nhân sự thuộc bộ phận Caddie (`departmentCode` / `isCaddie`).

### Thay đổi cần làm
1. **[server/src/modules/timesheets/timesheet.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheet.util.ts)**:
   - Thêm `'XNT'`, `'XNBT'` vào `UNPAID_O_CODES`.
   - Mở rộng tham số `mapScheduleToTimesheetCell` thêm tùy chọn `isCaddie?: boolean` (hoặc `departmentCode?: string`):
     - Nếu `isCaddie` là `true` (thuộc `BP.Caddie` hoặc nhân sự có `caddieNumber`) **và** mã ca thuộc nhóm `NT`, `XNT`, `NBT`, `XNBT` → **luôn trả về**:
       ```ts
       { symbol: 'O', sourceCode: raw, workValue: 0, leaveValue: 0, holidayValue: 0 }
       ```
     - Các bộ phận khác giữ nguyên quy tắc hiện tại (`NBT` → `'BT'`, `NT`/`XNT` → `'O'`).
2. **[server/src/modules/timesheets/timesheets.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheets.routes.ts)**:
   - Truyền `isCaddie: dept.code === 'BP.Caddie' || Boolean(emp.caddieNumber)` vào **mọi lời gọi** `mapScheduleToTimesheetCell(...)` (cả ở `buildTimesheetData` lẫn `POST /sync`).
   - Kiểm tra cả trường hợp đã có bản ghi `TimesheetEntry` cũ chưa chỉnh sửa thủ công (`isManualOverride === false`) có `symbol === 'BT'` từ `NBT` của Caddie: khi đồng bộ lại hoặc hiển thị từ `schedules`, đảm bảo ghi nhận đúng `'O'`.
3. **[client/src/lib/timesheetFormula.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/lib/timesheetFormula.ts)**:
   - Trong `getTimesheetCellTone(...)`:
     - `s === 'O'` với `src === 'NT' || src === 'XNT'` → `bg-green-600 text-white font-bold` (xanh lá đậm đồng bộ với NT).
     - `s === 'O'` với `src === 'NBT' || src === 'XNBT'` → `bg-amber-200 text-amber-950 font-semibold` (vàng cam đồng bộ với NBT, hoặc giữ dễ phân biệt với nghỉ ốm/KL).
     - `s === 'O'` khác (`NỐ`, `NCỐ`, `NKL`, `NBH`, `NTS`...) → `bg-rose-200 text-rose-950 font-semibold`.
   - Thêm tùy chọn `O (NBT)` vào `TIMESHEET_O_OPTIONS` để HCNS chọn nhanh khi cần chỉnh tay.
4. **[server/src/modules/timesheets/timesheet.util.test.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheet.util.test.ts)**:
   - Thêm unit test kiểm chứng Caddie có `XNT`, `NT`, `NBT` đều trả về `symbol: 'O'`, `workValue: 0`, `unpaidOffDays` tăng đúng; còn bộ phận thường `NBT` vẫn trả về `'BT'`.

---

## Phần 5: Tô màu chuẩn các ô trong TẤT CẢ file Excel xuất ra giống hệt trên Web

### Bảng quy chuẩn màu ARGB dùng chung (khớp 1-1 với Tailwind trên Web)

Tạo mới helper dùng chung: **[server/src/utils/excelColors.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/excelColors.util.ts)**

| Nhóm mã / Ký hiệu | Trên Web (Tailwind) | Excel Fill (`fgColor.argb`) | Excel Font (`color.argb` + `bold`) |
| :--- | :--- | :--- | :--- |
| Đi làm bình thường (`HC`, `A*`, `B*`, `C`, `AB`, `G*`, `CT`, `+`, `1/2`, ô trống) | `bg-white text-slate-900` | `FFFFFFFF` (trắng sạch) | `FF0F172A` (`bold: false`) |
| `NT`, `XNT`, `NP`, `P`, `O` (nguồn `NT`/`XNT`) | `bg-green-600 text-white font-bold` | `FF16A34A` (xanh lá đậm) | `FFFFFFFF` (`bold: true`) |
| `1/2P`, `HC 1/2P` | `bg-green-500 text-white font-bold` | `FF22C55E` (xanh lá vừa) | `FFFFFFFF` (`bold: true`) |
| `NL`, `NBL`, `L`, `BL` | `bg-sky-200 text-sky-950 font-semibold` | `FFBAE6FD` (xanh dương nhạt) | `FF082F49` (`bold: true`) |
| `NBT`, `XNBT`, `NBG`, `NB`, `BT`, `B`, `O` (nguồn `NBT`) | `bg-amber-200 text-amber-950 font-semibold` | `FFFDE68A` (vàng cam nhạt) | `FF451A03` (`bold: true`) |
| `NỐ`, `NO`, `NCỐ`, `NCO`, `NKL`, `NBH`, `NTS`, `OL`, `BH`, `TS`, `O` (nguồn khác) | `bg-rose-200 text-rose-950 font-semibold` | `FFFECDD3` (hồng đỏ nhạt) | `FF4C0519` (`bold: true`) |
| Tăng ca (`+Nh` trên Lịch Tăng ca) | `bg-blue-100 text-blue-900 font-bold` | `FFDBEAFE` (xanh lam nhạt) | `FF1E3A8A` (`bold: true`) |
| Trừ bù giờ (`-Nh` trên Lịch Tăng ca) | `bg-amber-100 text-amber-900 font-bold` | `FFFEF3C7` (vàng cam nhạt) | `FF78350F` (`bold: true`) |
| Cột/ô Chủ Nhật (ô trống) | `bg-rose-50 text-rose-700` | `FFFFF1F2` (hồng rất nhạt) | `FFBE123C` |
| Dòng lệch công (Bảng chấm công — chỉ áp dụng cho cột cố định & ô trống/đi làm; **không ghi đè màu ô nghỉ**) | `bg-red-50` | `FFFEE2E2` | `FF991B1B` |

### Áp dụng đồng bộ cho toàn bộ 5 file Excel xuất ra
1. **Lịch chia ca tuần** — [server/src/modules/excel/excel.service.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/excel/excel.service.ts):
   - Tô màu từng ô ngày (`D..J`) bằng `getScheduleExcelCellStyle(shiftCode)`.
   - Giữ màu header Chủ Nhật hồng nhạt (`FFFCE7F3`), dòng tên bộ phận xanh ngọc nhạt (`FFECFDF5`), dòng tổng cộng có màu nhấn rõ ràng.
2. **Bảng phép năm** — [server/src/modules/leave-ledger/leave-ledger.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/leave-ledger/leave-ledger.routes.ts):
   - Tô màu toàn bộ các ô ngày `1..31` bằng `getScheduleExcelCellStyle(code)` (NT/NP xanh lá đậm chữ trắng, 1/2P xanh lá, NL/NBL xanh dương, NBT/NBG vàng cam, NỐ/NKL/NTS hồng đỏ, đi làm/trống nền trắng).
   - Tô màu nhẹ cột tổng `TỔNG PHÉP`, `TN`, `TN1x`, `PC (THÁNG)`, `PC (CẢ NĂM)` và dòng tổng nghỉ phép cuối mỗi phòng ban (đồng bộ giao diện web).
3. **Bảng chấm công** — [server/src/modules/timesheets/timesheets.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheets.routes.ts):
   - Tô màu từng ô ngày bằng `getTimesheetExcelCellStyle(symbol, sourceCode, isSunday, isMismatch)`.
   - Quan trọng: khi nhân sự bị lệch công (`isMismatch`), chỉ tô nền đỏ nhạt cho các cột thông tin/ô trống/ô `+`, **vẫn giữ nguyên màu xanh lá / vàng / xanh dương / hồng đỏ của các ô nghỉ (`P`, `1/2P`, `O`, `L`, `BL`, `BT`, `B`)** giống hệt trên web!
4. **Tăng ca & Lịch tăng ca/nghỉ bù** — [server/src/modules/overtime/overtime.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/overtime/overtime.routes.ts):
   - Tô màu ô tăng ca (`+Nh` xanh lam nhạt), ô trừ bù giờ (`-Nh` vàng cam nhạt), ô vừa tăng ca vừa trừ bù (`+Nh/-Mh` tím nhạt `FFEDE9FE`), và tô màu 3 cột tổng cuối (`Tổng giờ TC` xanh lam, `Tổng giờ bù` vàng cam, `Tổng giờ còn` xanh ngọc / đỏ nếu âm) + dòng tổng phòng ban.
5. **Báo cáo tháng** — [server/src/modules/reports/reports.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/reports/reports.routes.ts):
   - Đảm bảo tiêu đề cột, dòng nhóm bộ phận, cột Công / Nghỉ phép / Nghỉ lễ / Tăng ca có nền nhẹ đồng bộ với bảng trên web.

---

## Phần 6: Thứ tự thực thi & Kiểm thử

1. **Bước 1**: Tạo [server/src/utils/excelColors.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/excelColors.util.ts) + unit test [excelColors.util.test.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/excelColors.util.test.ts).
2. **Bước 2**: Cập nhật nghiệp vụ Caddie (`XNT`, `NT`, `NBT` → `'O'`) trong `timesheet.util.ts`, `timesheets.routes.ts`, `client/src/lib/timesheetFormula.ts` + cập nhật `timesheet.util.test.ts`.
3. **Bước 3**: Áp dụng tô màu Excel đồng bộ trên cả 5 file export (`excel.service.ts`, `leave-ledger.routes.ts`, `timesheets.routes.ts`, `overtime.routes.ts`, `reports.routes.ts`).
4. **Bước 4**: Sửa lỗi 2 nút `+ Thêm ngày lễ` trong `CompanyCalendarPage.tsx`, rà soát bỏ subtitle thừa trên toàn bộ các trang, và gia cố z-index / sticky / overlap UI.
5. **Bước 5**: Chạy `npm --workspace server run build`, `npm --workspace server run test`, `npm --workspace client run build` → 0 lỗi, 100% test pass.
6. **Bước 6**: Kiểm tra thực tế bằng cách xuất thử các file Excel (Lịch tuần, Bảng phép, Chấm công, Lịch tăng ca) và mở kiểm tra trên giao diện dev.
