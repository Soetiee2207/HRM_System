# Kế hoạch 23: Nâng cấp Cuốn Lịch Sự Kiện "Màu Mẽ & Minh Họa Vẽ Tay" (Colorful Illustrated Calendar)

> **Mục tiêu**: Biến trang **Lịch Sự kiện & Ngày lễ** (`/calendar`) từ giao diện bảng lịch tối giản thành một **cuốn lịch sống động, nhiều màu sắc, có tranh minh họa 4 mùa, sticker/icon trang trí, thanh sự kiện kéo liền nhiều ngày và chế độ Lịch Năm 12 tháng** — giữ nguyên nguyên tắc toàn bộ phòng ban đều xem được và chỉ phòng HCNS/Admin mới chỉnh sửa được.

---

## 1. Tham khảo các Repo Open-Source thiết kế Lịch (React + Tailwind)

| Repo / Dự án | Điểm nổi bật học hỏi áp dụng vào HRM |
| :--- | :--- |
| **`htmlstreamofficial/cilo`** *(Cilo Event Calendar — Preline/Tailwind)* | Thuật toán **Week-Row Lane Packing** giúp sự kiện kéo dài nhiều ngày hiển thị thành **1 thanh liền mạch xuyên qua các cột ngày** (`grid-column: start / end`), tự động cắt mượt khi vắt qua cuối tuần và có popover `+N thêm`. |
| **`charlietlamb/calendar`** *(Shadcn Full Calendar)* | Bộ bảng màu phong phú, cho phép chọn màu nổi bật theo sự kiện/loại lịch, nhiều chế độ xem (Tháng / Danh sách / Năm) với UX mượt mà. |
| **`origin-space/ui-experiments`** *(Origin UI Calendar)* | Micro-interactions tinh tế, đổ bóng/bo góc sắc nét, pill sự kiện có độ tương phản cao, bấm trực tiếp vào ô ngày để xem chi tiết hoặc tạo nhanh. |
| **`dayflow-js/calendar`** *(DayFlow — cảm hứng macOS Calendar)* | Bố cục có **Mini Calendar + Bộ lọc màu danh mục** ở thanh bên giúp điều hướng nhanh giữa các tháng/ngày. |

> **Chiến lược triển khai**: Không cài thêm thư viện lịch nặng nề (tránh phình bundle & khó tùy biến theo theme hệ thống); viết trực tiếp engine **Week-Row Spanning Bars + Illustrated Seasonal Banner + Sticker Picker** bằng React + Tailwind + SVG vẽ tay nhẹ (< 8KB), tận dụng 100% API `/api/v1/calendar` đã có.

---

## 2. Những nâng cấp trực quan ("Màu mẽ & Vẽ vời")

### A. Bìa minh họa SVG vẽ tay theo 4 Mùa / 12 Tháng (`SeasonalCalendarBanner.tsx`)
- Thay tiêu đề đơn điệu bằng **Header cuốn lịch có tranh minh họa SVG vẽ tay** tự động đổi theo tháng đang xem:
  - **Tháng 1–3 (Xuân & Tết)**: Gradient hồng đào – san hô ấm, cành hoa đào/hoa mai, đèn lồng đỏ, cánh hoa rơi nhẹ.
  - **Tháng 4–6 (Hè & Sân Golf Đầm Vạc)**: Gradient xanh ngọc – vàng nắng, đồi cỏ golf uốn lượn, lá cờ hố golf, mây trắng & mặt trời.
  - **Tháng 7–9 (Thu & Quốc khánh)**: Gradient hổ phách – cam đào, lá thu rơi, ánh hoàng hôn ấm áp.
  - **Tháng 10–12 (Đông & Lễ hội cuối năm)**: Gradient chàm – tím sao đêm, cây thông Noel / bông tuyết / pháo hoa rực rỡ.
- Hiển thị nổi bật **Tháng & Năm cỡ lớn**, nút lật tháng `← / Hôm nay / →`, thanh thống kê nhanh số Ngày lễ & Sự kiện trong tháng, và các chấm màu trang trí kiểu gáy lò xo cuốn lịch bàn.

### B. Thanh sự kiện nhiều ngày kéo liền mạch (`MonthSpanningGrid.tsx`)
- Học theo kiến trúc `htmlstreamofficial/cilo`:
  - Chia lưới tháng thành 5–6 **hàng tuần (Week Row)** độc lập.
  - Mỗi hàng tuần gồm 2 lớp:
    1. **Lớp nền 7 ô ngày**: số ngày, nhãn `Lễ` rực rỡ, nền pastel/hoa văn nhẹ cho ngày lễ & Chủ Nhật, góc ô có sticker nhỏ nếu ngày có sự kiện ghim, nút `+` khi hover (dành cho HCNS).
    2. **Lớp thanh sự kiện (Overlay 7 cột CSS Grid)**:
       - Thuật toán `packWeekEvents(weekCells, events)` sắp xếp sự kiện kéo dài trước → gán tầng (`lane 0, 1, 2`) để **không bao giờ đè nhau**.
       - Sự kiện nhiều ngày (VD: Tết 5 ngày, Giải Golf 3 ngày, 30/4–1/5) chạy thành **1 thanh gradient liền mạch** xuyên qua các cột ngày, bo tròn 2 đầu hoặc cắt thẳng kèm dấu `▸` khi nối sang tuần sau.
       - Tối đa 3 tầng hiển thị trực tiếp mỗi tuần; nếu nhiều hơn hiển thị nút `+N sự kiện khác` mở popover/panel ngày đó.

### C. Bảng màu rực rỡ (8 Tone Gradient) + Sticker / Emoji trang trí ("Vẽ vời")
- **Schema mở rộng nhẹ** (`server/prisma/schema.prisma`):
  - Thêm cột `sticker String? @db.VarChar(16)` vào `CompanyCalendarEvent` (tùy chọn, mặc định `null`, không ảnh hưởng dữ liệu cũ).
  - Mở rộng `color` từ 6 màu lên **8 màu rực rỡ** (`rose`, `emerald`, `violet`, `sky`, `amber`, `indigo`, `pink`, `teal`), mỗi màu có cả style **Gradient Bar đậm nổi bật** (chữ trắng rõ nét) và **Pastel Soft Card** (cho panel chi tiết).
- **Bộ chọn Sticker trong Modal Tạo/Sửa** (`CalendarEventModal.tsx`):
  - HCNS có thể chọn nhanh 1 trong ~20 sticker vui mắt: `⛳`, `🏆`, `🎉`, `🏮`, `🎆`, `🎂`, `📢`, `🌴`, `☀️`, `🌸`, `🍁`, `🎄`, `🤝`, `📚`, `⏰`, `🔥`, `⭐`, `🎁`, `🥂`, `📌`.
  - Nếu không chọn, hệ thống tự gán sticker mặc định theo loại sự kiện (`HOLIDAY → 🏮`, `TOURNAMENT → ⛳`, `COMPANY_EVENT → 🎉`, `MEETING → 🤝`, `DEADLINE → ⏰`).
- **Họa tiết vẽ tay nhẹ (Doodle Accents)**:
  - Đường gạch chân uốn lượn SVG vẽ tay dưới tiêu đề ngày đang chọn, nét hoa văn chấm bi / confetti nhẹ trên các ô Ngày lễ và sự kiện được Ghim (`isPinned`), viền màu sinh động nhưng vẫn đảm bảo **độ tương phản chữ ≥ 4.5:1** trên mọi theme hệ thống (Light, Dark, Hồng, Xanh lá, Xanh dương, Đỏ).

### D. Chế độ xem thứ 3: **Lịch Năm 12 Tháng** (`YearOverviewGrid.tsx`)
- Bên cạnh 2 chế độ `Lưới tháng` và `Danh sách`, thêm nút **`Cả năm`** (12 ô tháng mini xếp lưới 3×4 hoặc 4×3 giống cuốn lịch treo tường):
  - Mỗi tháng có dải màu header theo 4 mùa (Xuân / Hè / Thu / Đông).
  - Các ngày có **Ngày lễ** tô chấm đỏ nổi bật, ngày có **Sự kiện** tô chấm màu tương ứng, di chuột vào hiện tooltip tên sự kiện/lễ.
  - Bấm vào bất kỳ tháng hoặc ngày nào sẽ nhảy thẳng vào chế độ **Lưới tháng** tại đúng ngày đó!

### E. Mini Calendar tương tác ở cột phải
- Thêm 1 **Mini Calendar** gọn đẹp ở đầu cột phải (hoặc ngay trên phần "Sắp diễn ra") có chấm màu dưới các ngày có sự kiện, giúp chuyển nhanh ngày mà không cần cuộn.

---

## 3. Các bước triển khai chi tiết cho Helium

### Bước 1: Schema & Backend mở rộng nhẹ (`sticker` + 8 màu + API cả năm)
1. [server/prisma/schema.prisma](file:///D:/Projects_code/Heron_Lake/HRM_System/server/prisma/schema.prisma):
   - Thêm `sticker String? @db.VarChar(16)` vào `CompanyCalendarEvent`.
   - Chạy `npm --workspace server run prisma:push` và `prisma:generate`.
2. [server/src/modules/calendar/calendar.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/calendar/calendar.routes.ts):
   - Mở rộng zod schema `color` hỗ trợ 8 màu: `'rose' | 'emerald' | 'violet' | 'sky' | 'amber' | 'indigo' | 'pink' | 'teal'`.
   - Thêm `sticker: z.string().trim().max(16).nullable().optional()` vào `calendarEventBodySchema`, lưu vào DB và trả về trong `serializeCalendarEvent`.
   - Gán sẵn sticker đẹp khi chạy `POST /holidays/seed-vn` (`🎆` Tết Dương lịch, `🏮` Tết Nguyên Đán, `🪷` Giỗ Tổ, `🇻🇳` 30/4 & 2/9, `🎉` 1/5).
3. [client/src/types/index.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/types/index.ts):
   - Cập nhật `CalendarEventColor` (8 màu) và thêm `sticker: string | null` vào `CompanyCalendarEvent`.

### Bước 2: Thuật toán Week-Row Lane Packing & Metadata màu sắc mới
1. [client/src/features/calendar/calendarMeta.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/calendar/calendarMeta.ts):
   - Nâng cấp `COLOR_STYLES` lên **8 màu rực rỡ** có thêm `bar` (gradient bar chữ trắng nổi bật cho thanh kéo dài nhiều ngày) và `ring`.
   - Thêm danh sách `CALENDAR_STICKERS` (20 emoji/sticker) + helper `getEventSticker(ev)`.
   - Thêm helper `splitGridIntoWeeks(cells)` và `packWeekEventBars(weekCells, events)`:
     - Tính `colStart` (1..7), `colSpan` (1..7), `continuesBefore` (boolean), `continuesAfter` (boolean), và `lane` (0, 1, 2...) cho mỗi sự kiện giao với hàng tuần.
     - Trả về danh sách thanh hiển thị + map số sự kiện bị ẩn (`overflowByDayIndex`) để hiện `+N thêm`.
   - Viết unit test (hoặc kiểm tra kỹ edge-case sự kiện 1 ngày, sự kiện 3 ngày, sự kiện vắt qua 2 tuần, 5 sự kiện trùng ngày).

### Bước 3: Bìa minh họa 4 mùa SVG (`SeasonalCalendarBanner.tsx`)
- Tạo mới `client/src/features/calendar/SeasonalCalendarBanner.tsx`:
  - Nhận `month`, `year`, `eventCount`, `holidayCount`, `canManage`, các callback `onPrev`, `onNext`, `onToday`, `onAddEvent`, `onMonthChange`, `onYearChange`.
  - Render artwork SVG vẽ tay theo 4 mùa (Xuân: hoa đào & đèn lồng; Hè: sân golf Đầm Vạc & mặt trời; Thu: lá vàng & hoàng hôn; Đông: thông Noel & pháo hoa) với nền gradient mượt, họa tiết gáy lịch lò xo trên đỉnh và chữ trắng có độ tương phản cao.

### Bước 4: Lưới Tháng kéo liền nhiều ngày (`MonthSpanningGrid.tsx`) & Lịch Năm 12 Tháng (`YearOverviewGrid.tsx`)
- Tạo mới `client/src/features/calendar/MonthSpanningGrid.tsx`:
  - Render từng hàng tuần với nền ô ngày nhiều sắc thái (ngày lễ nền hoa văn/pastel hồng đỏ + badge `Lễ` + sticker, Chủ Nhật nền ấm nhẹ, hôm nay vòng tròn gradient nổi bật) + lớp thanh sự kiện kéo dài liền mạch gradient (`gridColumnStart / span`).
  - Hiệu ứng hover nâng nhẹ (`hover:-translate-y-0.5 hover:shadow-md`), bấm vào thanh mở Modal chi tiết, bấm vào `+N thêm` hoặc ô ngày chọn ngày ở cột phải, HCNS double-click hoặc bấm `+` tạo nhanh sự kiện.
- Tạo mới `client/src/features/calendar/YearOverviewGrid.tsx`:
  - Hiển thị đủ 12 tháng mini của năm đang chọn (gọi `GET /api/v1/calendar/events?year={currentYear}` không truyền `month`).
  - Mỗi ô tháng có dải màu header theo mùa, chấm đỏ cho Ngày lễ, chấm màu cho Sự kiện, tooltip nhanh, bấm vào tháng/ngày chuyển sang `GRID` tại đúng tháng/ngày đó.

### Bước 5: Cập nhật Modal Tạo/Sửa (`CalendarEventModal.tsx`) & Trang chính (`CompanyCalendarPage.tsx`)
1. [CalendarEventModal.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/calendar/CalendarEventModal.tsx):
   - Thêm mục **Chọn Sticker / Biểu tượng trang trí** (lưới nút emoji chọn nhanh + nút bỏ chọn).
   - Nâng cấp bảng chọn màu lên 8 chấm màu rực rỡ kèm preview thanh sự kiện trực tiếp (`Live Preview`) ngay trong modal để HCNS thấy trước sự kiện sẽ lên màu đẹp thế nào!
2. [CompanyCalendarPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/calendar/CompanyCalendarPage.tsx):
   - Tích hợp `SeasonalCalendarBanner`, `MonthSpanningGrid`, `YearOverviewGrid` (nút chuyển 3 chế độ `Lưới tháng` / `Danh sách` / `Cả năm`).
   - Thêm nét gạch chân vẽ tay SVG trang trí ở panel **Chi tiết ngày đang chọn**, hiển thị sticker to rõ ở thẻ sự kiện & danh sách sắp tới.
   - Đảm bảo kiểm tra hiển thị tốt trên cả màn hình máy tính & mobile, và đọc rõ chữ trên tất cả 6 theme hệ thống.

### Bước 6: Kiểm thử & Verification
- Chạy `npm --workspace server run build` (`tsc`) → 0 lỗi.
- Chạy `npm --workspace server run test` → toàn bộ unit test pass.
- Chạy `npm --workspace client run build` (`tsc -b && vite build`) → 0 lỗi.
- Mở dev server (`http://localhost:5173/calendar`) kiểm tra thực tế cả 4 mùa (chuyển tháng 2, 5, 9, 12), kiểm tra sự kiện nhiều ngày kéo liền mạch (Tết 5 ngày, 30/4–1/5), chế độ `Cả năm`, và quyền chỉ-xem của Trưởng bộ phận.
