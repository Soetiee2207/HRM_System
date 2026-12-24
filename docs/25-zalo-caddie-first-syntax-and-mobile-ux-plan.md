# Kế hoạch 25: Sửa cú pháp Bot Zalo theo dạng `<Mã caddie> <Lệnh> <Ngày>` (không cần lý do) & Thiết kế lại trải nghiệm Mobile toàn hệ thống

> **Mục tiêu**:
> 1. Cho phép nhắn nhóm Zalo theo cú pháp ngắn gọn tự nhiên: **`03 xnp 24/12`** (số caddie trước, lệnh nghỉ sau, **không cần lý do**), hỗ trợ nhắn nhiều dòng cho nhiều caddie, đồng thời cập nhật toàn bộ hướng dẫn, template trả lời và trang quản lý Bot.
> 2. Thiết kế lại trải nghiệm **điện thoại (`< 768px`)** cho toàn bộ các module để thao tác bằng ngón tay mượt mà, dễ đọc, không bị bảng 30–40 cột bó hẹp khó khai thác — trong khi vẫn giữ nguyên giao diện Desktop hiện tại.

---

## Phần 1: Cú pháp Bot Zalo mới — `<Mã caddie> <Lệnh> <Ngày>` (Không cần lý do)

### 1.1. Quy tắc cú pháp chuẩn mới
- **Báo nghỉ (không cần lý do)**:
  - Nghỉ phép năm: `03 xnp 24/12`
  - Nghỉ nửa ngày phép: `03 xnp 24/12 0,5` *(hỗ trợ `0,5` / `0.5` / `1/2` / `nửa`)*
  - Nghỉ nhiều ngày liên tiếp: `03 xnp 24/12-26/12`
  - Nghỉ nhiều ngày rời: `03 xnp 24/12, 26/12`
  - Nghỉ tuần / Bù tuần / Không lương / Bù giờ / Lễ / Ốm...: `03 xnt 24/12`, `03 xnbt 25/12`, `03 xnkl 26/12`, `03 xnb 27/12`, `03 xnl 01/01`, `03 xno 24/12`...
  - Nhắn nhiều caddie trong cùng 1 tin nhắn (mỗi người 1 dòng):
    ```text
    03 xnp 24/12
    12 xnt 24/12
    45 xnbt 25/12
    ```
  - *Ghi chú*: Lý do hoàn toàn **tùy chọn** — nếu không nhập lý do, bot vẫn ghi nhận bình thường (lưu mặc định `"Báo nghỉ qua nhóm Zalo"` trên đơn/lịch, trong tin nhắn phản hồi chỉ hiển thị dòng lý do nếu người nhắn có ghi thêm).
- **Hủy / Đổi / Tra cứu** (hỗ trợ cả dạng `<Mã caddie>` đứng đầu lẫn dạng cũ):
  - Hủy nghỉ: `03 huy xnp 24/12` *(cũng hỗ trợ rút gọn `03 huy 24/12` nếu ngày đó chỉ có 1 loại nghỉ, hoặc dạng cũ `huy xnp 03 24/12`)*
  - Đổi ngày nghỉ: `03 dc xnp 24/12 sang 27/12` *(cũng hỗ trợ dạng cũ `dc xnp 03 24/12 sang 27/12`)*
  - Tra cứu quỹ phép: `03 tracuu` *(cũng hỗ trợ dạng cũ `tracuu 03`)*
- **Tương thích ngược (Backward Compatibility)**:
  - Nếu người dùng vẫn quen nhắn dạng cũ (`xnp 03 24/12`), parser vẫn nhận diện được bình thường — nhưng **ưu tiên cú pháp mới `<Mã caddie> <Lệnh> <Ngày>`** trong mọi ví dụ, thông báo lỗi, lệnh `hd` và giao diện cấu hình Bot.

### 1.2. Mẫu phản hồi ngắn gọn của Bot Zalo
- Không hiển thị dài dòng nhiều dòng thông tin thừa. Định dạng mặc định ngắn gọn, rõ ràng:
  - **Ghi nhận nghỉ (Auto-approve)**:
    ```text
    BP.HCNS xác nhận:
    {{fullName}} - #{{caddieNumber}} - {{shiftLabel}} ({{shiftCode}}) - {{dates}}
    ```
    *(Ví dụ: `BP.HCNS xác nhận:\nNguyễn Văn A - #03 - Nghỉ phép năm (NP) - 24/12/2026`)*
  - **Chờ duyệt (Require approval)**:
    ```text
    BP.HCNS đã tiếp nhận (chờ duyệt):
    {{fullName}} - #{{caddieNumber}} - {{shiftLabel}} ({{shiftCode}}) - {{dates}}
    ```
  - **Hủy nghỉ (`CANCEL`)**:
    ```text
    BP.HCNS xác nhận hủy:
    {{fullName}} - #{{caddieNumber}} - {{shiftLabel}} - {{dates}}
    ```
  - **Đổi ngày nghỉ (`AMEND`)**:
    ```text
    BP.HCNS xác nhận đổi ngày:
    {{fullName}} - #{{caddieNumber}} - {{shiftLabel}} - {{oldDate}} → {{newDate}}
    ```
  - **Tin nhắn nhiều dòng cho nhiều Caddie**: gom gọn dưới **1 tiêu đề `BP.HCNS xác nhận:`** duy nhất, mỗi Caddie 1 dòng `Họ tên - #số caddie - loại nghỉ - ngày nghỉ` (tránh lặp lại header nhiều lần làm trôi khung chat nhóm!).
  - Vẫn giữ nguyên các biến mẫu (`{{fullName}}`, `{{caddieNumber}}`, `{{shiftCode}}`, `{{shiftLabel}}`, `{{dates}}`...) trong [zalo.templates.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.templates.ts) để Admin tùy chỉnh nếu muốn, nhưng đổi **mẫu mặc định** sang đúng format ngắn gọn trên.

### 1.3. Các file Backend & Frontend cần cập nhật
1. **[server/src/modules/zalo-bot/zalo.parser.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.parser.ts)**:
   - Trong `parseCaddieCommandLine(...)`:
     - Kiểm tra trước: nếu `tokens.length >= 2 && isCaddieNumberToken(tokens[0]) && !isDateLikeToken(tokens[0])`:
       - Kiểm tra `tokens[1]` xem có khớp `aliasToKey` (lệnh nghỉ, `CANCEL`, `AMEND`, `LOOKUP`) không.
       - Nếu khớp: chuẩn hóa về thứ tự nội bộ rồi parse tiếp (với `LEAVE`, `dates` bắt đầu từ `tokens[2]`, phần `reason` hoàn toàn optional — không bao giờ báo lỗi thiếu lý do).
       - Đặc biệt cho `03 huy 24/12` (không ghi tên mã nghỉ): cho phép `shiftCode: 'ANY'` hoặc tùy chọn tìm lịch nghỉ hiện có trong ngày đó để hủy cho tiện tay quản lý!
     - Nếu `tokens[0]` không phải mã caddie → giữ nguyên luồng kiểm tra `tokens[0]` là lệnh (tương thích ngược `xnp 03 24/12` và `hd`).
     - Cập nhật toàn bộ chuỗi gợi ý lỗi (`message`) sang ví dụ dạng mới `03 xnp 24/12` (bỏ `lý do` khỏi gợi ý bắt buộc).
2. **[server/src/modules/zalo-bot/zalo.processor.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.processor.ts)**:
   - Cập nhật `buildEmployeeCodeMistakeMessage`: gợi ý `VD: 03 xnp 24/12`.
   - Khi `cmd.reason` là `null` hoặc rỗng:
     - Lưu `LeaveRequest.reason` = `'Báo nghỉ qua nhóm Zalo'` (không lỗi validation).
     - `DailySchedule.cellNote` = `null` (hoặc giữ ngắn gọn `'Zalo'` thay vì ghi dài dòng).
     - Biến `{{reason}}` khi render reply template = `'Không ghi thêm'` (hoặc ẩn dòng lý do nếu mẫu mặc định cho gọn).
   - Nếu `CANCEL` có `shiftCode === 'ANY'` (từ cú pháp rút gọn `03 huy 24/12`), tự tìm bản ghi nghỉ hiện có trong ngày của caddie để hủy.
3. **[server/src/modules/zalo-bot/zalo.commands.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.commands.ts)** & **[zalo.templates.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.templates.ts)**:
   - Cập nhật `buildDynamicCommandGuide(...)`, `ZALO_COMMAND_GUIDE`, và `DEFAULT_ZALO_REPLY_TEMPLATES.HELP` sang chuẩn mới `<mã caddie> <lệnh> <ngày>` (VD: `03 xnp 24/12`, `03 xnt 25/12`, `03 huy xnp 24/12`, `03 dc xnp 24/12 sang 27/12`, `03 tracuu`), ghi rõ *"Nhắn trên nhóm không cần ghi lý do"*.
   - Rút gọn toàn bộ `DEFAULT_ZALO_REPLY_TEMPLATES` (`LEAVE_AUTO_APPROVED`, `LEAVE_PENDING`, `CANCEL`, `AMEND`) về đúng format ngắn gọn `BP.HCNS xác nhận:\n{{fullName}} - #{{caddieNumber}} - {{shiftLabel}} ({{shiftCode}}) - {{dates}}`.
   - Trong `zalo.processor.ts`: khi xử lý tin nhắn nhiều dòng cùng thành công, gom gọn dưới 1 dòng `BP.HCNS xác nhận:` và liệt kê từng dòng `Họ tên - #số caddie - loại nghỉ - ngày nghỉ`.
4. **[client/src/features/zalo-bot/ZaloBotPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/zalo-bot/ZaloBotPage.tsx)**:
   - Cập nhật placeholder ô mô phỏng (Simulator) và các ví dụ mẫu sang `03 xnp 24/12` / nhiều dòng `03 xnp 24/12\n12 xnt 24/12`.
5. **[server/src/modules/zalo-bot/zalo.parser.test.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.parser.test.ts)** (và `zalo.processor.test.ts` nếu có):
   - Bổ sung đầy đủ unit test:
     - `03 xnp 24/12` (không lý do → `reason: null`, `caddieNumber: '03'`, `shiftCode: 'NP'`).
     - `03 xnp 24/12 0,5` → `shiftCode: '1/2P'`.
     - `03 xnp 24/12-26/12` → 3 ngày liên tiếp.
     - `3 xnt 24/12` (1 chữ số tự pad thành `'03'`).
     - Tin nhắn nhiều dòng `03 xnp 24/12\n12 xnt 24/12\n45 xnbt 25/12`.
     - `03 huy xnp 24/12`, `03 huy 24/12`, `03 dc xnp 24/12 sang 27/12`, `03 tracuu`.
     - Vẫn tương thích ngược với `xnp 03 24/12` và custom command aliases.

---

## Phần 2: Thiết kế lại toàn bộ Module cho Điện thoại (Mobile-First UX Redesign)

### 2.1. Chẩn đoán vấn đề hiện tại trên Mobile (`< 768px`)
1. **Điều hướng (`AppShell.tsx`)**:
   - Thanh **More Drawer** trên điện thoại đang **thiếu nút `Lịch sự kiện`** (`/calendar`) và thiếu nút `Đổi mật khẩu` / `Đăng xuất`!
   - Nhiều trang có `<header>` chứa 6–10 nút/select/input cùng lúc, trên mobile bị xếp chồng thành khối cao 250–350px chiếm gần hết màn hình trước khi thấy dữ liệu.
2. **Các bảng siêu rộng (16–45 cột)** ở `SchedulesPage`, `LeaveLedgerPage`, `TimesheetsPage`, `OvertimePage`, `EmployeesPage`, `ReportsPage`:
   - Hiện đang ép người dùng vuốt ngang trong 1 khung nhỏ với 2–3 cột `sticky left` chiếm luôn 70% bề rộng màn hình 375px → chỉ còn lại khe hẹp ~90px để xem dữ liệu ngày, bấm chọn ô cực khó!
3. **Modal & Popover (`primitives.tsx`)**:
   - `Modal` hiện canh giữa (`items-center p-4`) với padding nhỏ, bàn phím ảo bật lên dễ che nút Lưu. Cần chuyển thành **Bottom Sheet mượt trên mobile** (`items-end sm:items-center`, `rounded-t-2xl sm:rounded-2xl`, footer nút bấm ghim dưới cùng).
4. **Lịch sự kiện (`CompanyCalendarPage.tsx`)**:
   - Lưới tháng 7 cột có thanh kéo dài trên màn hình 375px rất chật chữ; trên mobile cần chế độ **Lịch gọn + Danh sách sự kiện theo ngày ngay phía dưới** (như Google Calendar / Apple Calendar mobile).

### 2.2. Kiến trúc Mobile UX thống nhất (Không ảnh hưởng Desktop)
- **Nguyên tắc**: Giữ nguyên 100% layout bảng Desktop ở `md:` trở lên (`hidden md:block`), và hiển thị **giao diện Card / Day-Picker chuyên biệt cho Mobile** ở `< md` (`md:hidden`) với:
  - **Component dùng chung mới**: `client/src/components/ui/MobileFilterSheet.tsx`
    - Thanh tìm kiếm + nút **"Bộ lọc (N)"** gọn 1 dòng trên mobile; bấm vào mở Bottom Sheet chứa các dropdown Bộ phận / Loại hình / Trạng thái / Năm-Tháng → giải phóng 60% chiều cao màn hình!
  - **Nâng cấp `Modal` trong [primitives.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/components/ui/primitives.tsx)**:
    - Trên `< sm`: trượt sát đáy kiểu Bottom Sheet (`items-end sm:items-center p-0 sm:p-4`, `rounded-t-2xl sm:rounded-2xl`, `max-h-[92dvh]`, nút đóng to `40x40px`).
  - **Nâng cấp `AppShell.tsx`**:
    - Bổ sung **`Lịch sự kiện`** (`/calendar`) vào Mobile More Drawer (và đưa các mục phổ biến lên đầu).
    - Thêm hàng nút nhanh **`Thông báo`** / **`Đổi mật khẩu`** / **`Đăng xuất`** ở cuối Mobile More Drawer.
    - Đảm bảo `main` luôn có `pb-20 md:pb-0` để nội dung không bị thanh bottom nav che khuất.

### 2.3. Thiết kế lại từng Module trên Mobile (`< 768px`)

#### Module 1: Lịch chia ca tuần (`SchedulesPage.tsx`) — *Ưu tiên số 1*
- Thay vì ép vuốt ngang bảng 16 cột:
  - **Thanh chọn ngày trong tuần (T2 → CN)** dạng 7 pill ngang có ngày + nhãn `Lễ` + chấm số người đi làm, chạm phát đổi ngày!
  - Hiển thị danh sách **Card từng nhân sự** (gom nhóm theo Bộ phận có thể đóng/mở):
    - Trái: Tên NV, chức vụ, mã NV/caddie.
    - Phải: Nút **Ca ngày đang chọn** to rõ (`min-w-[76px] h-10`, tô đúng màu xanh lá/vàng/hồng/trắng) — chạm vào mở **Shift Picker Bottom Sheet** để đổi ca / sửa ghi chú / chọn suất ăn cực nhanh bằng 1 ngón cái!
  - Thêm nút chuyển nhanh **"Xem cả tuần (7 ngày)"** (dạng thẻ 7 ô nhỏ cho từng nhân sự) khi quản lý muốn nhìn tổng quan tuần của 1 người.

#### Module 2: Bảng phép năm (`LeaveLedgerPage.tsx`)
- Mobile Card View theo từng nhân sự (gom nhóm theo Bộ phận + dòng tổng nghỉ phép cuối bộ phận):
  - Mỗi card hiển thị rõ: Tên NV + Mã NV (`#caddie`), badge nổi bật **`Phép còn: X ngày`**, hàng KPI nhỏ `Tổng: 16 · Đã nghỉ (TN): 2 · Lũy kế (TN1x): 5`.
  - Dải chip ngang các ngày có phát sinh nghỉ trong tháng (VD: `03/01: NT`, `10/01: NP` tô đúng màu).
  - Chạm vào card mở ngay **Sheet Chi tiết 12 tháng & Chỉnh sửa ô ngày** (nếu có quyền `leave_ledger.edit`).

#### Module 3: Bảng chấm công (`TimesheetsPage.tsx`)
- Mobile Card View theo từng nhân sự:
  - Thanh KPI tổng công kỳ (`Công chuẩn`, `Đủ công`, `Lệch công`) gọn 3 ô.
  - Card nhân sự: Tên, Bộ phận, badge trạng thái (`Đủ công` xanh / `Thiếu -X` đỏ / `Dư +X` cam), tóm tắt `Đi làm (+) · Phép (P) · Lễ (L) · Nghỉ (O) · Thực tế`.
  - Lưới mini 7 cột các ngày trong kỳ (21→20) thu gọn trong card khi bấm **"Xem / Chấm chi tiết"** để chạm trực tiếp từng ngày sửa ký hiệu (`+`, `P`, `O`, `L`...) mượt mà.

#### Module 4: Tăng ca & Lịch tăng ca (`OvertimePage.tsx`)
- 3 tab (`Phiếu tăng ca`, `Tổng hợp`, `Lịch TC & Nghỉ bù`) dạng thanh pill cuộn ngang gọn 1 dòng.
- Tab **Phiếu tăng ca**: Card từng phiếu (Tên NV, ngày, `+2.0h` / `-4.0h`, lý do, nút Duyệt / Từ chối / Xóa to rõ dễ bấm).
- Tab **Lịch TC & Nghỉ bù**: Card từng nhân sự với 3 chỉ số nổi bật `Tổng TC` / `Tổng bù` / `Còn lại`, kèm danh sách ngày có phát sinh (`24/12: +2h`, `28/12: -4h`) và tổng cuối mỗi phòng ban.

#### Module 5: Duyệt & Thông báo lịch làm việc (`LeaveApprovalsPage.tsx`)
- 4 tab (`Duyệt đơn`, `TB Nghỉ`, `TB Ca làm`, `TB Tăng ca`) dạng thanh cuộn ngang có badge số đỏ gọn đẹp.
- Bộ lọc gói gọn vào nút **"Bộ lọc"** (`MobileFilterSheet`) + 2 nút nhanh `Hôm nay` / `Tuần này`.
- Card thông báo & đơn nghỉ căn lề thoáng, nút `Duyệt` / `Từ chối` / `Đánh dấu đã đọc` cao `40px` dễ bấm bằng 1 tay.

#### Module 6: Cuốn lịch Sự kiện & Ngày lễ (`CompanyCalendarPage.tsx`)
- Trên `< md`:
  - `SeasonalCalendarBanner` gọn gàng hơn (ẩn bớt padding thừa, chữ rõ nét).
  - Trong chế độ **Tháng**: hiển thị **Lịch tháng thu gọn kiểu chấm màu (Apple/Google Calendar mobile)** — mỗi ngày hiện số + chấm màu sự kiện/lễ, chạm vào ngày nào hiện ngay **Danh sách thẻ sự kiện chi tiết của ngày đó** ở phía dưới! (Không bị ép thanh chữ li ti trong 7 cột chật hẹp).
  - Tab **Cấu hình Ngày lễ**: chuyển bảng table thành **Danh sách Card ngày lễ** đẹp mắt trên mobile với nút `Điền NL` / `Sửa` / `Xóa` rõ ràng.

#### Module 7: Các trang quản trị khác (`EmployeesPage`, `ReportsPage`, `UsersPage`, `DepartmentsPage`, `ZaloBotPage`, `SystemLogsPage`)
- Chuyển các bảng danh sách rộng thành **Mobile Card List** (`md:hidden`) + giữ bảng Desktop (`hidden md:block`):
  - `EmployeesPage`: Card nhân sự (Tên, mã NV/caddie, bộ phận, chức vụ, trạng thái, nút Sửa/Chi tiết).
  - `ReportsPage`: Card tổng hợp theo bộ phận (Công, Phép, Nghỉ, Trưa, Tối, Tăng ca) mở rộng xem từng NV.
  - `UsersPage`, `DepartmentsPage`, `SystemLogsPage`, `ZaloBotPage`: header gọn 1–2 dòng, card rõ ràng, bảng log hiển thị dạng timeline card dễ đọc.

---

## Phần 3: Lộ trình thực thi đề xuất cho Helium

1. **Bước 1 (Backend Bot Zalo)**: Cập nhật `zalo.parser.ts`, `zalo.processor.ts`, `zalo.commands.ts`, `zalo.templates.ts` cho cú pháp `<Mã caddie> <Lệnh> <Ngày>` không cần lý do + thêm đầy đủ unit test trong `zalo.parser.test.ts` + cập nhật ví dụ ở `ZaloBotPage.tsx`.
2. **Bước 2 (Nền tảng Mobile UI)**: Nâng cấp `AppShell.tsx` (thêm `/calendar` + tài khoản vào Mobile Drawer), nâng cấp `Modal` Bottom-Sheet trong `primitives.tsx`, tạo `MobileFilterSheet.tsx`.
3. **Bước 3 (Mobile Views nhóm Bảng nặng)**: Implement Mobile Card/Day-Picker cho `SchedulesPage.tsx`, `LeaveLedgerPage.tsx`, `TimesheetsPage.tsx`, `OvertimePage.tsx`.
4. **Bước 4 (Mobile Views nhóm Lịch & Duyệt)**: Tối ưu `CompanyCalendarPage.tsx` (compact dot-calendar + agenda cards + holiday cards trên mobile) và `LeaveApprovalsPage.tsx`.
5. **Bước 5 (Mobile Views nhóm Quản trị)**: Tối ưu `EmployeesPage.tsx`, `ReportsPage.tsx`, `UsersPage.tsx`, `DepartmentsPage.tsx`, `SystemLogsPage.tsx`, `ZaloBotPage.tsx`.
6. **Bước 6 (Kiểm thử toàn diện)**:
   - `npm --workspace server run build` & `npm --workspace server run test` → 0 lỗi, 100% pass (bao gồm toàn bộ test cú pháp Zalo mới).
   - `npm --workspace client run build` (`tsc -b && vite build`) → 0 lỗi.
   - Kiểm tra hiển thị ở viewport mobile (`375px`, `390px`, `430px`) và desktop (`1280px+`) để đảm bảo không vỡ layout, không tràn ngang, thao tác 1 tay mượt mà.
