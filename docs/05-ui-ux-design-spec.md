# 05. Đặc Tả Thiết Kế Giao Diện Tối Giản (UI/UX Design Spec)

Giao diện tuân thủ chuẩn mực của **`satnaing/shadcn-admin`** (phong cách Linear / Vercel / Notion) kết hợp **100% bố cục bảng quen thuộc từ file `LỊCH CHIA CA TỔNG` của Công ty CP Khu nghỉ dưỡng và Sân golf Đầm Vạc** để cán bộ nhân sự và các Trưởng bộ phận sử dụng được ngay mà không cần học lại từ đầu.

---

## 1. Nguyên Tắc Thị Giác Bắt Buộc (Anti-"AI UI" Rules)

1. **Tuyệt đối loại bỏ**:
   - Mọi loại gradient tím/xanh, hiệu ứng `backdrop-blur` (glassmorphism), bóng đổ loang (`shadow-xl`), viền sáng màu mè.
   - Mọi emoji hoặc icon trang trí không mang chức năng thực tế.
2. **Bảng màu trung tính chuẩn Doanh nghiệp (`Zinc`)**:
   - Nền trang & bảng: `#FFFFFF`, nền header/sidebar/dòng tổng: `#FAFAFA` (`zinc-50`) & `#F4F4F5` (`zinc-100`).
   - Đường kẻ bảng (Gridlines): `1px solid #E4E4E7` (`zinc-200`) sắc mảnh giống trang tính Excel.
   - Màu nhấn hành động chính duy nhất: Đen `#09090B` (`zinc-950`, chữ trắng `#FAFAFA`).
   - Badge/Màu nền nhẹ phân biệt nhóm mã ca trên lưới:
     - Nhóm Đi làm Hành chính (`HC`, `HCNH`, `1/2HC`): Chữ `#09090B`, nền trắng sạch (giữ bảng thoáng mắt vì `HC` chiếm đa số).
     - Nhóm Ca sáng (`A`, `A4`..`A12`, `ALT`, `ABK`...): Nền `#F0FDF4` (`emerald-50`), chữ `#166534`.
     - Nhóm Ca chiều / Đêm (`B`, `B13.5`, `BBK`..., `C`): Nền `#EFF6FF` (`blue-50`), chữ `#1E40AF`.
     - Nhóm Ca gãy (`G`, `G3`, `G4.5`, `G5`...): Nền `#FAF5FF` cực nhạt hoặc `#F8FAFC` (`slate-50`), chữ `#334155`.
     - Nhóm Nghỉ tuần (`NT`): Nền `#F4F4F5` (`zinc-100`), chữ `#71717A` (`zinc-500`).
     - Nhóm Nghỉ phép / Nghỉ bù / Lễ (`NP`, `P`, `1/2P`, `NB*`, `BL`, `NBL`, `L`): Nền `#FFFBEB` (`amber-50`), chữ `#B45309`.
     - Nhóm Nghỉ ốm / Không lương / Chế độ (`OL`, `NỐ`, `BH`, `TS`, `CĐ`): Nền `#FEF2F2` (`red-50`), chữ `#B91C1C`.
3. **Typography & Số Liệu Thẳng Hàng (`tabular-nums`)**:
   - Font chữ: `'Inter'` hoặc `'Geist'`, cỡ chữ bảng `13px` (`text-[13px]`), chiều cao dòng gọn `34px–36px` để hiển thị được nhiều nhân sự trên một màn hình giống Excel.
   - Bắt buộc áp dụng `tabular-nums` trên toàn bộ cột ngày, các dòng `ĐI LÀM`, `BỮA TRƯA`, `BỮA TỐI`, cột `Tổng Công`, `NB`, `NP`.

---

## 2. Bố Cục Khung Ứng Dụng (App Shell)

- **Sidebar trái (`220px`, thu gọn được còn `56px`)**:
  - Header thương hiệu tối giản: `ĐẦM VẠC HRM` · phụ đề nhỏ `Lịch chia ca 2027`.
  - Điều hướng theo quyền:
    - `Lịch chia ca tuần` (`/schedules`) — Mọi tài khoản.
    - `Quản lý Bộ phận & Ca` (`/departments`) — Chỉ `ADMIN`.
    - `Quản lý Nhân sự` (`/employees`) — `ADMIN` toàn quyền (Trưởng bộ phận chỉ xem danh sách bộ phận mình).
    - `Tài khoản đăng nhập` (`/users`) — Chỉ `ADMIN`.
  - Footer Sidebar: Tên người dùng, badge bộ phận (`Admin` hoặc `BP.FO`, `BP.Nhà hàng`...), nút Đổi mật khẩu & Đăng xuất.

---

## 3. Chi Tiết Màn Hình Bảng Lịch Chia Ca Tuần (`/schedules`)

### 3.1. Thanh Công Cụ (Toolbar 1 hàng gọn gàng)
- **Cụm chọn Tuần năm 2027**:
  - Nút `[ < ]` | Select `Tuần 02 · 04/01/2027 – 10/01/2027` (tự động mở tuần hiện tại; tuần đã qua có nhãn `Đã khóa` cho tài khoản bộ phận) | Nút `[ > ]` | Nút `Tuần hiện tại`.
- **Cụm Lọc & Tra cứu**:
  - Select `Bộ phận`: Với `ADMIN` có `Tất cả 11 bộ phận` hoặc nhảy nhanh tới 1 bộ phận (`BP.HCNS`, `BP.Bảo dưỡng`, `BP.FO`...); với tài khoản bộ phận hiển thị cố định tên bộ phận của mình.
  - Ô tìm kiếm `Tìm họ tên / chức vụ...`.
  - Nút `Bảng ký hiệu` (mở Popover/Drawer tra cứu nhanh bảng ký hiệu chuẩn `HC`, `A`, `B`, `G`, `NT`, `NP`, `BL`... giống cột `O..T` trên Excel).
- **Cụm Hành động (Bên phải)**:
  - Dropdown `Điền nhanh`: `Copy lịch từ tuần trước` / `Điền mặc định HC (T2-T7)`.
  - Nút `Import Excel` (`outline`, chỉ `ADMIN`).
  - Nút chính `Xuất Excel (.xlsx)` (`bg-zinc-950 text-white`).

### 3.2. Cấu Trúc Lưới Bảng Lịch (`TanStack Table` — Khớp 100% Bố Cục File Mẫu)

Khác với bảng 3 cột con gây rối mắt, mỗi ngày từ **Thứ 2 → Chủ Nhật chỉ dùng ĐÚNG 1 CỘT MÃ CA** giống hệt file Excel thực tế của công ty, kèm **3 dòng tổng hợp (`ĐI LÀM`, `BỮA TRƯA`, `BỮA TỐI`) đặt ngay đầu mỗi khối Bộ phận**:

```text
+----+------------------------+--------------+----------------------+--------+--------+--------+--------+--------+--------+----------+------+-----+-----+------------+
| #  | HỌ VÀ TÊN              | BỘ PHẬN      | CHỨC VỤ              | THỨ 2  | THỨ 3  | THỨ 4  | THỨ 5  | THỨ 6  | THỨ 7  | CHỦ NHẬT | Công | NB  | NP  | GHI CHÚ    |
|    | (Sticky Left)          |              |                      | 04/01  | 05/01  | 06/01  | 07/01  | 08/01  | 09/01  | 10/01    | tuần |     |     |            |
+----+------------------------+--------------+----------------------+--------+--------+--------+--------+--------+--------+----------+------+-----+-----+------------+
| ▼ BỘ PHẬN HÀNH CHÍNH - NHÂN SỰ (BP.HCNS · 11 nhân sự)                                                                                                              |
|    ĐI LÀM                                                         |     7  |     7  |    10  |    11  |    10  |     9  |       8  | 62.0 |     |     |            |
|    BỮA TRƯA                                                       |     5  |     4  |     7  |     7  |     7  |     6  |       6  |   42 |     |     |            |
|    BỮA TỐI                                                        |     1  |     2  |     2  |     3  |     2  |     2  |       2  |   14 |     |     |            |
+----+------------------------+--------------+----------------------+--------+--------+--------+--------+--------+--------+----------+------+-----+-----+------------+
|  1 | Nguyễn Thị Thu Huyền   | BP.HCNS      | TBP                  |   HC   |   HC   |   HC   |   HC   |   HC   |   HC   |    NT    |  6.0 |     |     |            |
|  2 | Đào Thị Nụ             | BP.HCNS      | PBP                  |  HC ·T |  HC ·T |  HC ·T |  HC ·T |  HC ·T |  HC ·T |    NT    |  6.0 |     |     |            |
|  3 | Phạm Thị Thùy Ninh     | BP.HCNS      | Nhân viên Nhân sự    | 1/2HC  | 1/2HC  |  HC ·T |  HC ·T |  HC ·T |   NT   |   HC ·T  |  5.0 |     |     |            |
|  4 | Nguyễn Văn Thuần       | BP.HCNS      | Nhân viên Bảo vệ     |  B ·Đ  |  B ·Đ  |  B ·Đ  |  B ·Đ  |  B ·Đ  |  B ·Đ  |    NT    |  6.0 |     |     |            |
+----+------------------------+--------------+----------------------+--------+--------+--------+--------+--------+--------+----------+------+-----+-----+------------+
... (Các bộ phận tiếp theo: BP.Mua hàng -> BP.TCKT -> BP.Bảo trì -> BP.Bảo dưỡng -> ... -> BP.Sân tập) ...
+===================================================================+========+========+========+========+========+========+==========+======+=====+=====+============+
| TỔNG TOÀN CÔNG TY (Sticky Bottom cho Admin) — ĐI LÀM              |   142  |   139  |   141  |   141  |   145  |   138  |     112  |  958 |     |     |            |
|                                             — BỮA TRƯA            |    70  |    68  |    75  |    74  |    79  |    86  |      78  |  530 |     |     |            |
|                                             — BỮA TỐI             |    26  |    26  |    26  |    26  |    26  |    25  |      17  |  172 |     |     |            |
+===================================================================+========+========+========+========+========+========+==========+======+=====+=====+============+
```

*(Ghi chú tinh tế trên ô: Chấm/chữ siêu nhỏ `T` hoặc `Đ` ở góc dưới phải ô hoặc hiển thị trong Tooltip cho biết ô đó đang được tính ăn Trưa / Tối theo công thức bộ phận, giúp người xếp lịch kiểm tra trực quan ngay vì sao tổng Bữa trưa ra con số đó!)*

### 3.3. Trải Nghiệm Nhập Liệu Mượt Như Excel (Inline Editing + Optimistic UI)
- **Click đơn / Gõ trực tiếp vào ô ngày**:
  - Mở Combobox/Input gọn ngay trong lòng ô: vừa cho phép **chọn 1-click** các mã ca phổ biến của chính bộ phận đó (VD ở `BP.FO` gợi ý ngay `HC`, `ALT`, `ABK`, `BBK`, `A12`, `B13.5`, `G5`, `NT`, `BL`, `NP`), vừa cho phép **gõ trực tiếp từ bàn phím** mã biến thể bất kỳ rồi nhấn `Enter` hoặc `Tab` để nhảy sang ô ngày kế tiếp!
  - Click chuột phải (hoặc bấm biểu tượng tùy chỉnh nhỏ trong popover ô) để bật/tắt ngoại lệ `Ăn trưa` / `Ăn tối` hoặc thêm ghi chú ngày nếu trường hợp đặc biệt.
- **Nhảy số tức thì (`0ms` Latency)**:
  - Ngay khi chọn/nhấn `Enter`, `TanStack Query` cập nhật Optimistic cache, hàm `shiftFormula.ts` tính lại ngay lập tức 3 dòng `ĐI LÀM`, `BỮA TRƯA`, `BỮA TỐI` của bộ phận đó + cột `Công tuần` của nhân viên + 3 dòng `TỔNG TOÀN CÔNG TY` ở đáy bảng mà không cần đợi mạng phản hồi.
- **Trạng thái Khóa tuần cũ**:
  - Khi tuần có `endDate < serverToday` và tài khoản không phải `ADMIN`: Các ô chuyển sang nền `#FAFAFA` nhẹ, con trỏ `cursor-default`, không cho sửa; Admin vẫn click và gõ sửa bình thường ở mọi tuần.

---

## 4. Các Trang Quản Trị Của Admin

1. **Trang Quản Lý Bộ Phận & Quy Tắc Ca (`/departments`)**:
   - Quản lý danh sách 11+ bộ phận (`Mã BP.*`, `Tên bộ phận`, `Thứ tự hiển thị`, `Suất ăn cộng thêm cố định/ngày` như `+1` bữa tối của `BP.TCKT`).
   - Drawer **Cấu hình Công thức Mã ca của Bộ phận**: Cho phép Admin xem và chỉnh sửa trực quan bảng mã ca của từng bộ phận (Mã nào tính `ĐI LÀM`, mã nào tính `BỮA TRƯA`, mã nào tính `BỮA TỐI`) mà không cần sửa code.

2. **Trang Quản Lý Nhân Sự (`/employees`)**:
   - Bảng danh sách nhân sự đầy đủ bộ lọc (`Bộ phận`, `Tổ chuyên môn`, `Trạng thái`, `Tìm kiếm`).
   - Slide-over Sheet thêm/sửa hồ sơ nhân sự đầy đủ: Mã NV, Họ tên, Bộ phận, Tổ chuyên môn (`Tổ Kỹ thuật`, `Tổ Lái máy`...), Chức vụ, SĐT, Email, Giới tính, Ngày sinh, CCCD, Địa chỉ, Ngày vào làm, Loại hợp đồng, Cờ `Tính suất ăn trưa mặc định` / `Tính suất ăn tối mặc định`, Số dư `NB` / `NP`, và tùy chọn cấp luôn tài khoản đăng nhập.

3. **Trang Quản Lý Tài Khoản Hệ Thống (`/users`)**:
   - Quản lý danh sách email được phép đăng nhập, phân quyền `ADMIN` hoặc `DEPARTMENT_MANAGER` gắn với từng `Bộ phận`, khóa tài khoản hoặc đặt lại mật khẩu.
