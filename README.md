# HRM Work Schedule System — Đầm Vạc Golf & Resort (2027)

Hệ thống Web nội bộ quản lý **`LỊCH CHIA CA TỔNG`**, quân số đi làm và suất ăn (`BỮA TRƯA`, `BỮA TỐI`) theo tuần cho toàn bộ **11 Bộ phận** của **Công ty Cổ phần Khu nghỉ dưỡng và Sân golf Đầm Vạc**, áp dụng từ ngày **`01/01/2027`** đến hết năm **`2027`**.

---

## 1. Tổng Quan Kiến Trúc & Công Nghệ

- **Mô hình**: Client-Server tách biệt (`client/` & `server/`).
- **Frontend**: React + Vite + TypeScript + Tailwind CSS + `shadcn/ui` + `TanStack Table` + `TanStack Query` (chuẩn giao diện tối giản `satnaing/shadcn-admin`).
- **Backend**: Node.js + Express.js + TypeScript + `Prisma ORM` + `Zod` + `ExcelJS`.
- **Database**: PostgreSQL 16+.

---

## 2. Đặc Điểm Nghiệp Vụ Đã Chuẩn Hóa Từ File Excel Thực Tế

Qua rà soát trực tiếp file mẫu thực tế của công ty (`CA TỔNG TUẦN 49. 30.11.2026-06.12.2026.xlsx`), hệ thống được thiết kế khớp 100% với quy trình vận hành thực tế:

1. **Đăng Nhập Nội Bộ & Phân Quyền Theo 11 Bộ Phận**:
   - Đăng nhập bằng `Email` & `Password` (JWT). **Chặn hoàn toàn tự đăng ký công khai** — chỉ tài khoản có sẵn hoặc được Admin tạo thêm mới đăng nhập được.
   - **11 Bộ phận chính thức**: `BP.HCNS`, `BP.Mua hàng`, `BP.TCKT`, `BP.Bảo trì`, `BP.Bảo dưỡng`, `BP.Kinh doanh`, `BP.FO`, `BP.Điều hành`, `BP.Nhà hàng`, `BP.BếpNH`, `BP.Sân tập`.
   - Tài khoản bộ phận nào chỉ nhìn thấy và xếp lịch cho đúng bộ phận đó. Tài khoản `ADMIN` có toàn quyền trên mọi bộ phận, quản lý phòng ban, quản lý hồ sơ nhân sự đầy đủ và cấp tài khoản.

2. **Bố Cục 1 Ô Mã Ca/Ngày & Công Thức Riêng Cho Từng Bộ Phận**:
   - Giữ nguyên cách nhập 1 mã ca/ngày từ **Thứ 2 → Chủ Nhật** với đầy đủ hệ thống ký hiệu thực tế (`HC`, `A`, `A4`..`A12`, `ALT`, `ABK`, `A7(K7)`, `B`, `B13.5`, `BBK`, `C`, `G`, `G3`, `G4.5`, `G5`, `1/2HC`, `1/2A`, `NT`, `NP`, `BL`, `NB-*`, `OL`, `NỐ`...).
   - Tự động tính **3 dòng tổng hợp ngay đầu mỗi Bộ phận** (`ĐI LÀM`, `BỮA TRƯA`, `BỮA TỐI`) và **3 dòng Tổng Toàn Công Ty** theo đúng công thức đặc thù từng bộ phận (ví dụ: `BP.Bảo dưỡng` chỉ tính ăn trưa cho ca `HC`; `BP.FO` tính `A12` ăn tối, `G5` ăn cả trưa lẫn tối; `BP.TCKT` cộng `+1` suất tối/ngày; `BP.BếpNH` tính `A11` ăn cả trưa lẫn tối...) đồng thời khắc phục triệt để lỗi sót mã ca mới hoặc sót dòng nhân viên cuối như khi làm Excel thủ công.
   - Xuất/Nhập file `.xlsx` bằng `ExcelJS` giữ nguyên định dạng bảng `LỊCH CHIA CA TỔNG` kèm công thức `COUNTIFS` sống.

3. **Lịch Tuần Năm 2027 & Tự Động Khóa Tuần Đã Qua**:
   - Phân chia tuần theo số thứ tự từ **Tuần 01 (`01/01/2027`) đến Tuần 53 (`31/12/2027`)**.
   - Tự động chuyển sang tuần mới khi kết thúc tuần hiện tại; tự động khóa chỉnh sửa các tuần đã qua (`week_end_date < today` → `403 Forbidden` + khóa ô trên UI) đối với tài khoản các bộ phận, trong khi `ADMIN` vẫn giữ toàn quyền xử lý.

4. **Giao Diện Tối Giản Mượt Mà**:
   - Tuân thủ phong cách tối giản hiện đại (nền `Zinc` trung tính, viền mảnh `1px`, font `Inter`/`Geist` bật `tabular-nums`, 1 màu nhấn `#09090B`, Optimistic UI nhảy số `0ms`, tuyệt đối không gradient tím/xanh, không glassmorphism, không emoji thừa).

---

## 3. Bộ Tài Liệu Thiết Kế & Kế Hoạch Cho Hydrogen (`docs/`)

| STT | Tài liệu | Mô tả nội dung |
| :-: | :--- | :--- |
| 01 | [`docs/01-architecture-and-tech-stack.md`](./docs/01-architecture-and-tech-stack.md) | Kiến trúc hệ thống, phân tích 4 lỗi thực tế từ file Excel cũ và cách giải quyết, cấu trúc thư mục `client/` & `server/`. |
| 02 | [`docs/02-database-design.md`](./docs/02-database-design.md) | ERD & `schema.prisma` chuẩn (`Department`, `DepartmentShiftRule`, `User`, `Employee`, `DailySchedule`, `WeeklyEmployeeMeta`) và dữ liệu seed 11 bộ phận. |
| 03 | [`docs/03-business-rules-and-excel-formulas.md`](./docs/03-business-rules-and-excel-formulas.md) | Bảng ký hiệu ca chuẩn, **bảng đối chiếu công thức `ĐI LÀM / BỮA TRƯA / BỮA TỐI` của từng bộ phận trong 11 bộ phận**, thuật toán đánh giá mã ca 3 tầng, khóa tuần 2027 và cấu trúc xuất `ExcelJS`. |
| 04 | [`docs/04-api-specification.md`](./docs/04-api-specification.md) | Đặc tả chi tiết toàn bộ REST API, cấu trúc JSON bảng tuần và kiểm soát bảo mật RBAC / Week Lock. |
| 05 | [`docs/05-ui-ux-design-spec.md`](./docs/05-ui-ux-design-spec.md) | Thiết kế giao diện tối giản chuẩn `shadcn-admin`, bố cục lưới bảng lịch khớp 100% form công ty và trải nghiệm nhập liệu nhanh như Excel. |
| 06 | [`docs/06-implementation-plan-and-tasks.md`](./docs/06-implementation-plan-and-tasks.md) | **Playbook 6 Phases & Checklist công việc chi tiết** dành cho **Hydrogen** thực thi hoàn thiện dự án. |
| 07 | [`docs/07-lightweight-free-tier-deployment-plan.md`](./docs/07-lightweight-free-tier-deployment-plan.md) | **Kế hoạch tối ưu nhỏ nhẹ (Phase 7)**: Loại bỏ Docker/VPS, tối ưu Batch SQL chống timeout 10s, Code-splitting < 200KB và cấu hình All-in-One trên **Vercel + Neon/Supabase PostgreSQL**. |
| 08 | [`docs/08-free-deployment-guide.md`](./docs/08-free-deployment-guide.md) | **Hướng dẫn deploy miễn phí từng bước** lên **Neon.tech PostgreSQL** và **Vercel** (kèm tùy chọn Render/Koyeb). |
| 09 | [`docs/09-system-audit-and-improvement-plan.md`](./docs/09-system-audit-and-improvement-plan.md) | **Kế hoạch rà soát & cải thiện hệ thống (Đợt 1–3)**: UX điều hướng bàn phím, chốt suất ăn nhà bếp, báo cáo tháng, Audit Log, khóa tuần linh hoạt & khóa quyền sửa ký hiệu nghỉ cho Trưởng bộ phận. |
| 10 | [`docs/10-customer-leave-codes-and-weekly-off-count-plan.md`](./docs/10-customer-leave-codes-and-weekly-off-count-plan.md) | **Kế hoạch & Task theo yêu cầu khách hàng (Phase 10)**: Chuẩn hóa đúng 11 mã nghỉ (`NT`, `NBT`, `NBG`, `NP`, `NL`, `NBL`, `NỐ`, `NCỐ`, `NKL`, `NBH`, `NTS`), đếm số ngày nghỉ & chi tiết mã nghỉ theo tuần (7 ngày = Công + Nghỉ), và tô màu vàng cho ca đêm `C` trên Web + Excel. |

*(File mẫu thực tế đã được lưu cục bộ tại `docs/samples/CA_TONG_MAU_TUAN_49_2026.xlsx` và được cấu hình trong `.gitignore` để phục vụ seed/kiểm thử an toàn).*

---

## 4. Hướng Dẫn Khởi Chạy Nhỏ Nhẹ (Không Cần Docker)

### Yêu cầu môi trường
- Chỉ cần **Node.js v20+ / v22+**
- 1 Database PostgreSQL miễn phí trên **[Neon.tech](https://neon.tech)** hoặc **[Supabase](https://supabase.com)** (hoặc PostgreSQL cài sẵn trên máy).

### Các bước chạy từ thư mục gốc

```powershell
# 1. Cài đặt toàn bộ dependencies (client + server) & sinh Prisma Client
npm install

# 2. Dán chuỗi DATABASE_URL & DIRECT_URL của Neon/Supabase vào server/.env
Copy-Item server\.env.example server\.env

# 3. Tạo bảng & nạp dữ liệu thực tế 11 bộ phận + nhân sự
npm run db:push
npm run db:seed

# 4. Chạy đồng thời cả Backend (:4000) và Frontend (:5173) bằng 1 lệnh duy nhất
npm run dev
```

Truy cập ứng dụng tại: **`http://localhost:5173`** (Vite tự proxy `/api/*` sang Express tại `:4000`).  
Để đưa lên mạng miễn phí cho cả công ty dùng thử, xem chi tiết tại [`docs/08-free-deployment-guide.md`](./docs/08-free-deployment-guide.md).

### Tài khoản mặc định sau khi chạy `prisma db seed`
- **Admin toàn hệ thống**: `admin@damvacgolf.vn` / `Admin@2027`
- **11 Tài khoản Trưởng bộ phận** (mật khẩu chung `Dept@2027`):
  - `hcns@damvacgolf.vn` (`BP.HCNS`), `muahang@damvacgolf.vn` (`BP.Mua hàng`), `tckt@damvacgolf.vn` (`BP.TCKT`), `baotri@damvacgolf.vn` (`BP.Bảo trì`), `baoduong@damvacgolf.vn` (`BP.Bảo dưỡng`), `kinhdoanh@damvacgolf.vn` (`BP.Kinh doanh`), `fo@damvacgolf.vn` (`BP.FO`), `dieuhanh@damvacgolf.vn` (`BP.Điều hành`), `nhahang@damvacgolf.vn` (`BP.Nhà hàng`), `bepnh@damvacgolf.vn` (`BP.BếpNH`), `santap@damvacgolf.vn` (`BP.Sân tập`).
