# 06. Kế Hoạch Triển Khai & Danh Sách Công Việc (Playbook Cho Agent Hydrogen)

Tài liệu này là **bản giao việc chi tiết từng bước** dành cho **Hydrogen** để xây dựng hoàn chỉnh hệ thống từ đầu đến cuối dựa trên thiết kế đã chuẩn hóa theo file Excel thực tế của **Công ty CP Khu nghỉ dưỡng và Sân golf Đầm Vạc**.

---

## Nguồn Tham Chiếu Thực Tế Có Sẵn Trong Workspace

- File mẫu thực tế của công ty đã được đặt tại:
  `docs/samples/CA_TONG_MAU_TUAN_49_2026.xlsx` (`Sheet: Tuần 49.2026` — gồm **11 Bộ phận**, **174 nhân sự**, đầy đủ ký hiệu ca và công thức `COUNTIFS`).
- Hãy dùng chính file này trong `prisma/seed.ts` (để nạp đủ 11 Bộ phận, 174 nhân sự thực tế, chức vụ/tổ chuyên môn) và trong bài test kiểm chứng công thức Import/Export!
- Lưu ý: `docs/samples/*.xlsx` đã được đưa vào `.gitignore` để không đẩy dữ liệu họ tên nhân sự thật lên GitHub public. Nếu file không tồn tại trên máy khác, `seed.ts` phải có sẵn fallback tạo 11 bộ phận chuẩn + dữ liệu nhân sự mẫu để vẫn chạy độc lập 100%.

---

## Phase 1: Khởi Tạo Hạ Tầng, PostgreSQL Schema, Formula Engine & Seed Thực Tế

### Danh sách Task:
- [ ] **Task 1.1**: Tạo `docker-compose.yml` ở thư mục gốc khởi chạy PostgreSQL 16 (`port: 5432`, `db: hrm_schedule_db`) kèm hướng dẫn biến môi trường.
- [ ] **Task 1.2**: Khởi tạo Backend `server/` (Express + TypeScript + Prisma + Zod + JWT + Bcrypt + ExcelJS + Multer + Date-fns).
- [ ] **Task 1.3**: Tạo `server/prisma/schema.prisma` theo đúng `docs/02-database-design.md` (`Department`, `DepartmentShiftRule`, `User`, `Employee`, `DailySchedule`, `WeeklyEmployeeMeta`) và chạy migration.
- [ ] **Task 1.4**: Xây dựng 2 core utilities quan trọng nhất và viết Unit Test kiểm chứng:
  1. `week2027.util.ts`: Chia chuẩn 53 tuần năm 2027 (`01/01/2027` → `31/12/2027`) theo khung Thứ 2 → Chủ Nhật, xác định tuần hiện tại theo múi giờ `Asia/Ho_Chi_Minh` và kiểm tra điều kiện khóa tuần (`week.endDate < today`).
  2. `shiftFormula.util.ts`: Cài đặt đầy đủ bảng quy tắc của cả **11 Bộ phận** + bộ phân tích tiền tố thông minh theo đúng Mục 2 & Mục 3 của `docs/03-business-rules-and-excel-formulas.md`.
- [ ] **Task 1.5**: Viết `server/prisma/seed.ts`:
  - Khởi tạo 11 Bộ phận chính thức (`BP.HCNS`, `BP.Mua hàng`, `BP.TCKT` với `extraDinnerPerDay = 1`, `BP.Bảo trì`, `BP.Bảo dưỡng`, `BP.Kinh doanh`, `BP.FO`, `BP.Điều hành`, `BP.Nhà hàng`, `BP.BếpNH`, `BP.Sân tập`) và toàn bộ `DepartmentShiftRule` tương ứng.
  - Khởi tạo tài khoản `ADMIN` (`admin@damvacgolf.vn` / `Admin@2027`) và 11 tài khoản Trưởng bộ phận (`hcns@damvacgolf.vn`, `fo@damvacgolf.vn`, ... / `Dept@2027`).
  - Tự động đọc `docs/samples/CA_TONG_MAU_TUAN_49_2026.xlsx` bằng `ExcelJS` để nạp danh sách 174 nhân sự thực tế (gán cờ `includeInLunch = false` cho TBP dòng đầu `BP.HCNS` như file gốc) và khởi tạo dữ liệu mẫu cho **Tuần 01 & Tuần 02 năm 2027** (có fallback nếu không có file `.xlsx`).

### Definition of Done (Phase 1):
- Database migrate & seed thành công (11 bộ phận, 12 tài khoản, danh sách nhân sự & quy tắc ca).
- Unit test đối chiếu hàm tính `ĐI LÀM`, `BỮA TRƯA`, `BỮA TỐI` trên dữ liệu `CA_TONG_MAU_TUAN_49_2026.xlsx` chạy đúng cho cả 11 bộ phận.

---

## Phase 2: Backend — Auth, Phân Quyền Bộ Phận & Quản Trị Danh Mục

### Danh sách Task:
- [ ] **Task 2.1**: Cài đặt `auth.middleware.ts`, `rbac.middleware.ts` (`requireAdmin`, ép `departmentId = req.user.departmentId` cho `DEPARTMENT_MANAGER`) và `error.middleware.ts`.
- [ ] **Task 2.2**: Xây dựng module `auth` (`login`, `logout`, `me`, `change-password`). **Đảm bảo không có API tự đăng ký tài khoản.**
- [ ] **Task 2.3**: Xây dựng module `users` (Chỉ Admin: thêm tài khoản mới, gán bộ phận, khóa/mở khóa, reset mật khẩu).
- [ ] **Task 2.4**: Xây dựng module `departments` (CRUD bộ phận + API xem/cập nhật `DepartmentShiftRule` của từng bộ phận).
- [ ] **Task 2.5**: Xây dựng module `employees` (Admin: CRUD đầy đủ thông tin nhân sự + tùy chọn tạo tài khoản đi kèm; Trưởng bộ phận: chỉ xem nhân sự thuộc bộ phận mình).

### Definition of Done (Phase 2):
- Mọi endpoint quản trị đều chặn `403` với tài khoản không phải `ADMIN`.
- Tài khoản `fo@damvacgolf.vn` không thể đọc hay sửa bất kỳ nhân sự nào của `BP.Nhà hàng` hay các bộ phận khác.

---

## Phase 3: Backend — API Bảng Lịch Tuần 2027, Khóa Tuần Cũ & Import/Export ExcelJS

### Danh sách Task:
- [ ] **Task 3.1**: Xây dựng `GET /api/v1/schedules/weeks` và `GET /api/v1/schedules/weekly` trả về dữ liệu tuần 2027 phân nhóm theo Bộ phận kèm quy tắc ca của bộ phận đó.
- [ ] **Task 3.2**: Xây dựng `PUT /api/v1/schedules/cell`, `PUT /api/v1/schedules/weekly-meta` và `POST /api/v1/schedules/bulk-fill` (Copy tuần trước, Điền nhanh `HC`/`NT`):
  - Kiểm tra nghiêm ngặt: nếu `user.role !== 'ADMIN'` và `week.endDate < today` → trả `403 WEEK_LOCKED`; nếu `employee.departmentId !== user.departmentId` → trả `403 FORBIDDEN_DEPARTMENT`.
  - Admin chỉnh sửa được mọi bộ phận và mọi tuần (kể cả tuần đã qua).
- [ ] **Task 3.3**: Xây dựng dịch vụ `ExcelJS` (`GET /api/v1/excel/export` & `POST /api/v1/excel/import`):
  - **Export**: Xuất file `.xlsx` tái tạo chuẩn form `LỊCH CHIA CA TỔNG` của Công ty CP Khu nghỉ dưỡng và Sân golf Đầm Vạc (Header công ty, 7 cột Thứ 2 → Chủ Nhật, bảng chú giải `KÝ HIỆU`, 3 dòng `ĐI LÀM / BỮA TRƯA / BỮA TỐI` gắn công thức `COUNTIFS` chuẩn ở đầu mỗi khối bộ phận bao trùm trọn vẹn dòng nhân viên đầu → cuối, và 3 dòng tổng toàn công ty ở cuối bảng).
  - **Import**: Cho phép Admin upload file `.xlsx` theo form công ty (hỗ trợ `dryRun` xem trước số liệu bóc tách trước khi lưu).

### Definition of Done (Phase 3):
- Kiểm thử khoá tuần quá khứ: `DEPARTMENT_MANAGER` nhận `403`, `ADMIN` nhận `200`.
- Xuất thử 1 tuần ra `.xlsx`, mở kiểm tra cấu trúc XML/ExcelJS đảm bảo công thức `COUNTIFS` và cộng tổng 11 bộ phận chính xác tuyệt đối, không có `#REF!`.

---

## Phase 4: Frontend — Khung Giao Diện Tối Giản (`shadcn-admin`) & Đăng Nhập

### Danh sách Task:
- [ ] **Task 4.1**: Khởi tạo `client/` (React + Vite + TypeScript + Tailwind CSS + `shadcn/ui` bảng màu `Zinc`, viền mảnh `1px`, font `Inter`/`Geist`, `tabular-nums`).
- [ ] **Task 4.2**: Thiết lập Axios interceptor, `TanStack Query` v5, `sonner` toast tối giản và luồng quản lý phiên đăng nhập.
- [ ] **Task 4.3**: Xây dựng trang `/login` phẳng, tối giản (không có link đăng ký) và `AppShell` (Sidebar thu gọn được, ẩn/hiện menu theo `ADMIN` vs `DEPARTMENT_MANAGER`).

### Definition of Done (Phase 4):
- Tuân thủ tuyệt đối `docs/05-ui-ux-design-spec.md`: không gradient, không glassmorphism, không emoji, chỉ 1 màu nhấn `#09090B`.

---

## Phase 5: Frontend — Bảng Lịch Chia Ca Dạng Excel (`TanStack Table` + Optimistic UI)

### Danh sách Task:
- [ ] **Task 5.1**: Cài đặt `client/src/lib/week2027.ts` và `client/src/lib/shiftFormula.ts` đồng bộ 100% công thức với Backend để tính tức thì 3 dòng `ĐI LÀM`, `BỮA TRƯA`, `BỮA TỐI` trên trình duyệt.
- [ ] **Task 5.2**: Xây dựng Toolbar chọn tuần (Tuần 01 → Tuần 53 năm 2027, tự nhảy về tuần hiện tại, badge `Đã khóa` ở tuần cũ), bộ lọc Bộ phận (cho Admin), ô tìm kiếm nhanh và Popover tra cứu `Bảng ký hiệu ca`.
- [ ] **Task 5.3**: Xây dựng `WeeklyScheduleGrid` bằng `@tanstack/react-table`:
  - Giữ đúng cấu trúc 1 ô mã ca/ngày (`THỨ 2` → `CHỦ NHẬT`), sticky header và sticky cột nhân sự bên trái.
  - Hiển thị 3 dòng thống kê `ĐI LÀM`, `BỮA TRƯA`, `BỮA TỐI` ngay đầu mỗi khối Bộ phận + thanh 3 dòng `TỔNG TOÀN CÔNG TY` ở cuối bảng cho Admin.
  - Inline Cell Editor cho phép vừa chọn nhanh mã ca gợi ý theo bộ phận, vừa gõ trực tiếp + phím `Enter`/`Tab` chuyển ô mượt mà, kèm tùy chọn ghi đè suất ăn ngoại lệ.
  - **Optimistic UI**: Đổi mã ca là toàn bộ dòng tổng nhảy số trong `0ms`; tự động khóa ô đối với tuần đã qua trên tài khoản bộ phận.
- [ ] **Task 5.4**: Tích hợp chức năng `Copy lịch tuần trước`, `Điền mặc định HC`, nút `Xuất Excel (.xlsx)` và Modal `Import Excel` (dành cho Admin).

### Definition of Done (Phase 5):
- Thao tác nhập mã ca liên tục mượt như Excel, không giật lag, số liệu `tabular-nums` thẳng hàng tăm tắp.

---

## Phase 6: Frontend — Quản Trị Bộ Phận, Nhân Sự, Tài Khoản & Nghiệm Thu

### Danh sách Task:
- [ ] **Task 6.1**: Xây dựng trang **Quản lý Bộ phận & Quy tắc ca** (`/departments`) cho phép Admin quản lý 11+ bộ phận và chỉnh sửa quy tắc tính Đi làm / Bữa trưa / Bữa tối cho từng mã ca.
- [ ] **Task 6.2**: Xây dựng trang **Quản lý Nhân sự** (`/employees`) với bảng tra cứu đầy đủ và Slide-over Drawer thêm/sửa hồ sơ nhân sự chi tiết (kèm tùy chọn cấp tài khoản đăng nhập).
- [ ] **Task 6.3**: Xây dựng trang **Quản lý Tài khoản hệ thống** (`/users`) cho Admin (tạo tài khoản mới, gán bộ phận, khóa tài khoản, đặt lại mật khẩu).
- [ ] **Task 6.4**: Chạy kiểm tra tổng thể (TypeScript build `0` lỗi ở cả `server` và `client`, chạy test API + công thức, kiểm tra responsive & UI tối giản).

---

## Phase 7 (MỚI — ƯU TIÊN THỰC HIỆN NGAY): Tối Ưu Siêu Nhẹ & Deploy Miễn Phí (Bỏ Docker / VPS)

> **Chỉ thị mới nhất cho Hydrogen**: Các Phase 1–6 đã được cài đặt xong phần cốt lõi, tuy nhiên cần chuyển đổi sang kiến trúc **nhỏ nhẹ, không dùng Docker, không cần thuê VPS**, chạy mượt trên **Vercel + Neon/Supabase PostgreSQL Free Tier**.  
> Xem chi tiết đầy đủ tại **[`docs/07-lightweight-free-tier-deployment-plan.md`](./07-lightweight-free-tier-deployment-plan.md)** và hoàn thành trọn vẹn **Task 7.1 → Task 7.6**!
