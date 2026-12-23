# Kế hoạch Sửa lỗi 20 — Lỗi hiển thị Sticky Table trên `Lịch tăng ca & nghỉ bù`

## 1. Phân tích Nguyên nhân Gốc rễ (từ ảnh chụp thực tế)
Trên tab **`Lịch tăng ca & nghỉ bù`** trong [OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx) đang có 3 lỗi CSS sticky table:

1. **Khe hở giữa 3 cột sticky bên phải làm lộ cột ngày (`12 T3`, `14 T5`) xuyên qua**:
   - 3 cột `Tổng giờ TC`, `Tổng giờ bù`, `Tổng giờ còn` chỉ đặt `w-[72px]` mà **không khóa cứng `min-w-[72px] max-w-[72px]`** trong `table` dùng `border-collapse`. Trình duyệt tự co bề rộng thực của cột xuống ~50px theo chữ `'0'`, trong khi offset `right-[72px]` và `right-[144px]` vẫn dịch đúng 72px/144px → hở khe ~20px giữa các cột sticky.
   - Ngoài ra, ô sticky ở `tbody` đang dùng màu nền bán trong suốt (`bg-emerald-50/70`, `bg-amber-50/70`) khiến nội dung cuộn bên dưới mờ xuyên qua.
2. **Mất nhãn `Tổng phòng BP.HCNS (11 người)` và `TỔNG TOÀN CÔNG TY`**:
   - Dòng tổng phòng & dòng tổng công ty đang gộp `<td colSpan={3 + dayCount} className="text-right">`, đẩy nhãn chữ sang tận mép phải (ngày 20) nên bị cuộn khuất khỏi khung nhìn.
3. **Nguy cơ lệch cột sticky bên trái & mất viền khi cuộn**:
   - Cột `Họ và tên` chỉ đặt `min-w-[175px]` không đặt `w-[175px] max-w-[175px]` nên nếu tên dài sẽ giãn rộng hơn 175px, khiến cột `Mã NV` (`left-[211px]`) bị đè lệch.
   - `border-collapse` trên Chrome/Edge thường làm mất viền của các ô `position: sticky`.

---

## 2. Danh sách Task sửa chi tiết

### Task 1: Chuẩn hóa cấu trúc Sticky Table cho tab `CALENDAR`
**File:** [OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx)

1. Đổi `<table>` của tab `CALENDAR` từ `border-collapse` sang **`border-separate border-spacing-0`** (giữ trọn đường viền khi cuộn sticky).
2. Khóa cứng kích thước tuyệt đối (`w` + `min-w` + `max-w` + `box-border`) và offset khớp từng pixel cho **cả `<thead>`, `<tbody>`, dòng tổng phòng và dòng tổng công ty**:
   - **3 cột sticky trái (tổng 292px)**:
     - Cột 1 (`TT`): `left-0 w-[40px] min-w-[40px] max-w-[40px]`
     - Cột 2 (`Họ và tên`): `left-[40px] w-[180px] min-w-[180px] max-w-[180px]`
     - Cột 3 (`Mã NV`): `left-[220px] w-[72px] min-w-[72px] max-w-[72px]` + bóng nhẹ phân tách `shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]`
   - **3 cột sticky phải (tổng 216px)**:
     - `Tổng giờ TC`: `right-[144px] w-[72px] min-w-[72px] max-w-[72px]` + bóng nhẹ phân tách `shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.08)]`
     - `Tổng giờ bù`: `right-[72px] w-[72px] min-w-[72px] max-w-[72px]`
     - `Tổng giờ còn`: `right-0 w-[72px] min-w-[72px] max-w-[72px]`
3. **Bắt buộc dùng màu nền đục 100%** (không dùng `/70`, `/90`) cho mọi ô sticky (`bg-white`, `bg-emerald-50`, `bg-amber-50`, `bg-zinc-50`, `bg-emerald-100`, `bg-amber-100`, `bg-zinc-200`, `bg-emerald-900`, `bg-emerald-950`) để tuyệt đối không xuyên thấu khi cuộn ngang.
4. **Sửa dòng tiêu đề phòng ban, dòng tổng phòng và dòng tổng toàn công ty**:
   - Dòng tiêu đề phòng ban: chia 2 ô hoặc đặt `<span className="sticky left-3 inline-block">` để tên phòng ban luôn nằm gọn trong màn hình khi cuộn ngang.
   - Dòng **Tổng phòng** & **TỔNG TOÀN CÔNG TY**:
     - Tách ô bên trái **`colSpan={3}`** đặt **`sticky left-0 z-20 text-left`** hiển thị rõ chữ **`Tổng phòng {dept.code} ({dept.employeeCount} người)`** và **`TỔNG TOÀN CÔNG TY ({count} nhân sự)`** — luôn nhìn thấy ở góc trái bất kể cuộn ngang tới ngày nào.
     - Ô giữa **`colSpan={dayCount}`** nền đồng bộ (trống, không sticky).
     - 3 ô bên phải giữ nguyên **`sticky right-[144px]` / `right-[72px]` / `right-0`** với `w-[72px] min-w-[72px] max-w-[72px]` và màu nền đục 100%.

### Task 2: Kiểm tra Build & Xác minh
- Chạy `npm run build` trong `client/` đảm bảo 0 lỗi TypeScript / Vite.
- Xác nhận không còn khe hở giữa 3 cột sticky phải, không xuyên chữ ngày bên dưới, và dòng `Tổng phòng ...` / `TỔNG TOÀN CÔNG TY` hiển thị rõ nét ở bên trái ngay cả khi cuộn ngang.
