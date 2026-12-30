# Kế hoạch 37 — Bảng Phép Năm: Hiển thị theo tuần hiện tại (không trải hết cả tháng)

## 1. Bối cảnh & Yêu cầu
Trên trang **Bảng Phép Năm** ([LeaveLedgerPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/leave-ledger/LeaveLedgerPage.tsx)):
- **Hiện trạng:** Bảng luôn hiển thị toàn bộ `28–31` cột ngày của cả tháng (`1..daysInMonth`), kết hợp với 10 cột thông tin/quỹ phép bên trái và 12–13 cột tổng hợp bên phải (tổng cộng ~53 cột). Đồng thời `buildLeaveLedgerRows()` ở backend đang nạp toàn bộ `DailySchedule` của cả tháng/cả năm (kể cả các tuần tương lai chưa diễn ra). Khi mới ở đầu hoặc giữa tháng, bảng quá rộng, nhiều cột tương lai gây rối và rất khó theo dõi.
- **Yêu cầu:** **Đến tuần nào thì hiển thị tuần đó**, không hiển thị dàn trải hết tất cả các tuần chưa đến trong tháng; vẫn đảm bảo HCNS có thể chủ động chuyển sang xem từng tuần cụ thể hoặc xem cả tháng khi cần đối chiếu/nhập trước.

---

## 2. Thiết kế hành vi hiển thị

### 2.1. Quy ước tuần & mốc cắt tuần hiện tại
- Dùng chung quy ước tuần **Thứ 2 → Chủ Nhật** theo múi giờ Việt Nam (`Asia/Ho_Chi_Minh`, `getTodayVN()`), đồng bộ với Kế hoạch 36 (`getCurrentWeekEndYMD`).
- Mốc cắt: `currentWeekEndDate = getCurrentWeekEndYMD()` (Chủ Nhật cuối tuần hiện tại).
  - Ví dụ hôm nay Thứ 4 `30/12/2026` → tuần hiện tại `28/12/2026 – 03/01/2027` → `currentWeekEndDate = '2027-01-03'`.
  - Khi xem **Tháng 01/2027**:
    - Tuần 1 (`28/12 – 03/01`): chỉ hiển thị ngày **`1, 2, 3`** (3 cột thay vì 31 cột).
    - Sang Thứ 2 `04/01/2027` (`currentWeekEndDate = '2027-01-10'`): tự động mở đến ngày **`1..10`** (hoặc chỉ xem Tuần 2 `4..10`).
    - Sang các tuần tiếp theo: tự động mở dần `1..17` → `1..24` → `1..31`.
  - Khi xem **tháng đã qua** (`monthEndYMD <= currentWeekEndDate`, VD: các tháng năm 2026): hiển thị đầy đủ `1..daysInMonth`.
  - Khi xem **tháng tương lai chưa đến** (`monthStartYMD > currentWeekEndDate`, VD: Tháng 02/2027 khi đang ở 30/12/2026): ở chế độ mặc định không trải 28–31 cột ngày trống (`visibleDays = []`), hiện banner gợi ý kèm nút bấm nhanh **"Xem cả tháng"** nếu HCNS cần xem/nhập trước.

### 2.2. Ba chế độ phạm vi ngày trên thanh công cụ (Toolbar)
Thêm bộ lọc phạm vi ngày gọn gàng ngay cạnh chọn `Năm / Tháng` (trên cả Desktop Header và `MobileFilterSheet`):
1. **`Đến tuần này`** *(Mặc định)*: Hiển thị các cột ngày trong tháng thỏa `ymd <= currentWeekEndDate`.
2. **`Từng tuần`** *(chọn nhanh 1 tuần trong tháng, VD: `Tuần 1 (01–03/01)`, `Tuần 2 (04–10/01)`, `Tuần 3 (11–17/01)`, `Tuần 4 (18–24/01)`, `Tuần 5 (25–31/01)`)*: Chỉ hiển thị tối đa 7 cột ngày của tuần đang chọn (mặc định trỏ vào tuần chứa hôm nay nếu nằm trong tháng, hoặc tuần 1), cực kỳ gọn khi tháng đã sang tuần 3–5.
3. **`Cả tháng`**: Hiển thị đủ `1..daysInMonth` như trước đây để HCNS đối chiếu cuối tháng hoặc nhập phép trước cho tuần sau.

---

## 3. Chi tiết triển khai

### Bước 1: Dùng chung helper `getCurrentWeekEndYMD` & cập nhật Backend
1. **[week2027.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/week2027.util.ts) & [timesheet.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheet.util.ts):**
   - Đưa `getCurrentWeekEndYMD(todayYMD: string = getTodayVN()): string` vào `week2027.util.ts` và re-export lại trong `timesheet.util.ts` để giữ tương thích 100% với module chấm công và unit test hiện có.
2. **[leave-ledger.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/leave-ledger/leave-ledger.routes.ts):**
   - Trong `buildLeaveLedgerRows(params)`:
     - Tính `const currentWeekEndYMD = getCurrentWeekEndYMD(todayYMD);`.
     - Thêm tùy chọn `includeFuture?: boolean` (mặc định `false` cho `GET /leave-ledger`, và **`true`** cho `POST /leave-ledger/rollover` để chốt tồn cuối năm luôn đủ dữ liệu cả năm).
     - Khi `includeFuture === false`: chỉ nạp và tính các `DailySchedule` có `workDate <= parseYMD(currentWeekEndYMD)` (tránh việc lịch làm việc/auto-copy tuần tương lai bị hiện sớm và cộng vào `TN`, `NT`, `PC`... trước khi đến tuần đó).
     - Khi `includeFuture === true` (khi người dùng chọn chế độ **"Cả tháng"** hoặc nhập phép trước): nạp đầy đủ `DailySchedule` trong năm/tháng như cũ.
     - Trả thêm `currentWeekEndDate: currentWeekEndYMD` và `todayDate: todayYMD` trong payload trả về của `GET /leave-ledger`.
   - Trong `PUT /leave-ledger/cell`:
     - Nhận thêm optional `includeFuture?: boolean` trong body (hoặc tự động bật `includeFuture: true` nếu `body.workDate > currentWeekEndYMD`) để `updatedRow` trả về phản ánh đúng chế độ đang xem trên Frontend.
   - Trong `GET /leave-ledger/export-excel`:
     - Hỗ trợ query params tùy chọn `includeFuture` (`'true' | 'false'`), `startDay`, `endDay` (mặc định xuất đúng các ngày đang hiển thị trên Web — hoặc toàn tháng nếu không truyền `startDay/endDay`).
     - Cập nhật tiêu đề sheet Excel ghi rõ phạm vi ngày xuất (VD: `BẢNG THEO DÕI PHÉP NĂM 2027 — THÁNG 01/2027 (01/01 – 03/01/2027)` khi xuất theo tuần / đến tuần hiện tại, hoặc `THÁNG 01/2027` khi xuất cả tháng).

---

### Bước 2: Helper chia tuần theo tháng & tính danh sách ngày hiển thị ở Frontend
1. **Tạo/bổ sung helper trong [leaveLedgerGroup.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/leave-ledger/leaveLedgerGroup.util.ts)** (kèm unit test hoặc hàm thuần dễ kiểm thử):
   - `export type LeaveLedgerDateScope = 'UP_TO_CURRENT_WEEK' | 'SINGLE_WEEK' | 'FULL_MONTH';`
   - `export interface MonthWeekBucket { index: number; label: string; shortLabel: string; days: number[]; startYMD: string; endYMD: string; isCurrentWeek: boolean; isFutureWeek: boolean; }`
   - `buildMonthWeeks(year: number, month: number, daysInMonth: number, currentWeekEndYMD?: string): MonthWeekBucket[]`:
     - Chia các ngày `1..daysInMonth` thành các tuần theo ranh giới **Thứ 2 → Chủ Nhật** (dùng UTC để tránh lệch múi giờ).
     - Đánh dấu `isCurrentWeek` (tuần chứa `currentWeekEndYMD` hoặc kết thúc bằng `currentWeekEndYMD`) và `isFutureWeek` (`startYMD > currentWeekEndYMD`).
   - `getVisibleDaysForScope(params: { year: number; month: number; daysInMonth: number; scope: LeaveLedgerDateScope; selectedWeekIndex: number; currentWeekEndYMD?: string }): number[]`:
     - `'FULL_MONTH'` → `[1, 2, ..., daysInMonth]`.
     - `'SINGLE_WEEK'` → `weeks[selectedWeekIndex]?.days ?? []`.
     - `'UP_TO_CURRENT_WEEK'` → lọc các ngày `d` có `ymd <= currentWeekEndYMD` (nếu `currentWeekEndYMD` chưa có thì fallback dùng `serverToday` hoặc full month).
   - `getDayMeta(year: number, month: number, day: number)`: trả về `{ ymd, weekdayLabel: 'T2'..'CN', isSunday: boolean }` để hiển thị thứ trên header cột ngày và kẻ viền phân cách tuần sau mỗi ngày Chủ Nhật.

---

### Bước 3: Cập nhật Frontend ([LeaveLedgerPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/leave-ledger/LeaveLedgerPage.tsx), [MobileCards.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/components/mobile/MobileCards.tsx), [types/index.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/types/index.ts))
1. **[client/src/types/index.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/types/index.ts):**
   - Bổ sung `currentWeekEndDate?: string;` và `todayDate?: string;` vào `LeaveLedgerResponse`.
2. **[LeaveLedgerPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/leave-ledger/LeaveLedgerPage.tsx):**
   - Thêm state:
     - `const [dateScope, setDateScope] = useState<LeaveLedgerDateScope>('UP_TO_CURRENT_WEEK');`
     - `const [selectedWeekIdx, setSelectedWeekIdx] = useState<number>(0);`
   - Tự động reset `selectedWeekIdx` về tuần hiện tại (hoặc tuần 0 nếu tháng khác) mỗi khi đổi `year` / `month` hoặc khi `currentWeekEndDate` tải xong.
   - Truyền `includeFuture: dateScope === 'FULL_MONTH' || (dateScope === 'SINGLE_WEEK' && activeWeek?.isFutureWeek)` vào `GET /leave-ledger` (kèm trong `ledgerQueryKey`), `PUT /leave-ledger/cell`, và `GET /leave-ledger/export-excel` (kèm `startDay` / `endDay` của `visibleDays`).
   - Thay `daysArray` bằng `visibleDays` (từ `getVisibleDaysForScope`) ở **tất cả các vị trí**:
     - `groupLeaveLedgerByDepartment(rows, visibleDays, year, month, summaryMode)`
     - `totalColCount` (tự co giãn đúng theo `visibleDays.length`)
     - `navigateCell` (phím mũi tên / Tab di chuyển đúng trong `visibleDays.length`)
     - `<thead>`, `LeaveLedgerDepartmentSection`, `LeaveLedgerRowItem`, `<tfoot>`
     - `MobileLeaveLedgerList`
   - **Cải thiện header cột ngày:**
     - Mỗi cột ngày hiển thị 2 dòng gọn: số ngày (`1`) + thứ ngắn (`T6`, `T7`, `CN` màu cam/đỏ nhạt).
     - Thêm viền phải đậm nhẹ (`border-r-2 border-r-emerald-300/80`) sau mỗi ngày **Chủ Nhật** (trừ cột ngày cuối cùng) để phân tách rõ ràng từng tuần.
   - **UI chọn phạm vi hiển thị:**
     - Trên Desktop Header & MobileFilterSheet: thêm nhóm nút chuyển nhanh **`Đến tuần này`** | **`Tuần`** (kèm `<Select>` chọn `T1..T5` khi đang ở chế độ `SINGLE_WEEK`) | **`Cả tháng`**.
     - Trên thanh thông tin (Info bar): hiển thị rõ trạng thái đang xem, VD: `Phạm vi: Đến hết tuần hiện tại (01/01 – 03/01 · 3/31 ngày)`.
     - Khi đang xem tháng tương lai và `visibleDays.length === 0`: hiển thị badge/nút bấm nhanh ngay thanh info bar: *"Tháng MM/YYYY chưa đến tuần làm việc — [Hiện cả tháng]"*.
   - **Drawer chi tiết 12 tháng (`EmployeeLeaveDetailDrawer`):** Giữ nguyên hiển thị đủ 12 tháng để HCNS luôn tra cứu được tổng quan quỹ phép cả năm.

---

## 4. Phạm vi file thay đổi
- **Backend:**
  - [server/src/utils/week2027.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/week2027.util.ts)
  - [server/src/modules/timesheets/timesheet.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheet.util.ts)
  - [server/src/modules/leave-ledger/leave-ledger.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/leave-ledger/leave-ledger.routes.ts)
  - `server/src/utils/week2027.util.test.ts` (bổ sung unit test `getCurrentWeekEndYMD`)
- **Frontend:**
  - [client/src/types/index.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/types/index.ts)
  - [client/src/features/leave-ledger/leaveLedgerGroup.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/leave-ledger/leaveLedgerGroup.util.ts)
  - [client/src/features/leave-ledger/LeaveLedgerPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/leave-ledger/LeaveLedgerPage.tsx)
  - [client/src/components/mobile/MobileCards.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/components/mobile/MobileCards.tsx) (nếu cần hiển thị thêm nhãn phạm vi ngày đang lọc)

---

## 5. Kế hoạch kiểm thử
1. **Unit tests (`npm test --workspace=server`):**
   - Toàn bộ test cũ của `timesheet.util.test.ts`, `week2027.util.test.ts`, `leaveBalance.util.test.ts` đều pass.
   - Kiểm tra `getCurrentWeekEndYMD` cho các mốc đầu tuần, giữa tuần, Chủ Nhật và giao năm (`2026-12-30` → `2027-01-03`, `2027-01-04` → `2027-01-10`).
2. **Build (`server` & `client`):**
   - `npm run build --workspace=server` và `npm run build --workspace=client` đạt 0 lỗi TypeScript/Vite.
3. **Kiểm tra trực quan trên Bảng Phép Năm:**
   - **Tháng 01/2027 (với hôm nay 30/12/2026):** Mặc định ở chế độ `Đến tuần này` chỉ hiện 3 cột ngày `1 (T6)`, `2 (T7)`, `3 (CN)` — bảng gọn gàng, nhìn thấy ngay cột `TN`, `PC`, `Ghi chú` không cần kéo ngang dài.
   - **Chuyển sang `Từng tuần`:** Chọn được từng tuần `T1 (01–03/01)`, `T2 (04–10/01)`... mỗi lần chỉ hiện ≤ 7 cột ngày.
   - **Chuyển sang `Cả tháng`:** Hiện đủ `1..31` ngày, có vạch ngăn cách rõ sau mỗi Chủ Nhật, bấm sửa ô ở tuần tương lai lưu và cập nhật đúng `TN`/`PC`.
   - **Xem Tháng 12/2026 (tháng đã qua):** Hiện đủ `1..31` ngày bình thường.
   - **Xem Tháng 02/2027 (tháng tương lai):** Mặc định không trải 28 cột trống, hiện nút bấm nhanh chuyển sang `Cả tháng`.
   - **Xuất Excel:** File xuất ra khớp phạm vi ngày đang chọn (hoặc cả tháng) và tiêu đề ghi rõ khoảng ngày.
   - **Chốt tồn năm (`rollover`):** Vẫn tính đủ dữ liệu cả 12 tháng, không bị ảnh hưởng bởi `currentWeekEndYMD`.
