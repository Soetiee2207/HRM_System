# 09. Đánh Giá Hệ Thống & Kế Hoạch Cải Thiện (Audit & Roadmap)

Tài liệu rà soát trực tiếp mã nguồn hiện tại của **HRM Work Schedule System (2027)** và phân loại các hạng mục cải thiện theo 4 mức độ ưu tiên (`P0` → `P3`) để hệ thống đạt chuẩn vận hành thực tế cho 11 Bộ phận (~174+ nhân sự).

---

## P0 — Lỗi UX Thực Tế & Bảo Mật Cần Sửa Ngay (ĐÃ HOÀN THÀNH ĐỢT 1)

Những lỗi đã xác minh và khắc phục trực tiếp trong mã nguồn:

1. **[x] Lỗi giữ nguyên dữ liệu cũ ở 3 cột `NB`, `NP`, `Ghi chú` khi chuyển tuần** (`client/src/features/schedules/SchedulesPage.tsx`).
2. **[x] Lỗi bị khuất Popover chọn mã ca ở các dòng cuối bảng & cột Chủ Nhật** (`client/src/components/schedule/ShiftCellEditor.tsx` — đã chuyển sang `createPortal` + tự lật hướng thông minh).
3. **[x] Lưu tuần & bộ phận đang chọn lên URL (`?week=02&dept=...`)** (`SchedulesPage.tsx` dùng `useSearchParams`).
4. **[x] Hoàn thiện các nút quản trị bị thiếu trên UI**:
   - `UsersPage.tsx`: Nút **Sửa tài khoản** (`PATCH /api/v1/users/:id`).
   - `EmployeesPage.tsx`: Nút **Cho nghỉ việc / Xóa** (`DELETE /api/v1/employees/:id`) và hiển thị badge tài khoản liên kết.
   - `SchedulesPage.tsx`: Nút **Xóa tuần** (`CLEAR_WEEK`) có xác nhận.
5. **[x] Tăng cường bảo mật & độ ổn định cho Vercel + Neon**:
   - Rate Limiting chống brute-force cho `POST /api/v1/auth/login` (`server/src/middlewares/rateLimit.middleware.ts`).
   - Biến môi trường `SEED_ADMIN_PASSWORD` / `SEED_DEPT_PASSWORD` trong `seed.ts` + thanh nhắc đổi mật khẩu khi đăng nhập bằng mật khẩu mặc định.
   - Tự động retry `GET` / `PUT` trên `axios` (`client/src/api/http.ts`) khi gặp `502`/`503`/`504` lúc Neon DB thức dậy.

---

## P1 — Nâng Cấp Trải Nghiệm Xếp Lịch Nhanh Như Excel (Cho Các Bộ Phận Đông Người)

Với các bộ phận 20–50 người (`BP.Bảo dưỡng` 50 NV, `BP.Nhà hàng` 22 NV, `BP.Bảo trì` 26 NV), nhập từng ô bằng chuột mất nhiều thời gian:

1. **Điều hướng bàn phím chuẩn Excel (`Tab`, `Enter`, phím mũi tên)**:
   - Nhấn `Enter` hoặc `Tab` trong `ShiftCellEditor` sẽ tự lưu ô hiện tại và **nhảy thẳng sang ô ngày kế tiếp** (hoặc xuống dòng dưới) không cần chạm chuột.
   - Gõ nhanh ký hiệu rồi nhấn `Delete`/`Backspace` để xóa ô ngay lập tức.
2. **Thao tác nhanh theo hàng nhân sự (Quick Row Fill)**:
   - Thêm menu nhỏ bên tên nhân sự: *"Điền nhanh T2–T7 ca `HC`/`G4.5`, CN `NT`"* hoặc *"Copy lịch tuần trước cho riêng nhân sự này"*.
3. **Sửa lỗi đồng bộ hiển thị công thức Excel khi có ghi đè suất ăn thủ công**:
   - Trong `excel.service.ts`: Đánh dấu ghi chú ô khi nhân sự có `isManualMealOverride = true` hoặc chênh lệch giữa công thức `COUNTIFS` thuần và số suất thực tế để kế toán/bếp không bao giờ bị lệch số.

---

## P2 — Tính Năng Nghiệp Vụ Thực Tế Cho Vận Hành Năm 2027 (Giá Trị Cao)

1. **Màn hình Báo Bếp & Tổng Hợp Quân Số Gọn (Kitchen & Daily Headcount View)**:
   - Một tab/chế độ xem siêu gọn chỉ hiển thị **11 dòng Bộ phận × 7 ngày** (`Đi làm` / `Bữa trưa` / `Bữa tối`) + nút **In A4 (Print View)** để bộ phận Bếp & HCNS xem nhanh trên điện thoại hoặc in ra đặt cơm mỗi ngày mà không cần cuộn qua 174 dòng nhân sự.
2. **Báo Cáo Tổng Hợp Tháng / Năm 2027 (`/reports`) + Xuất Excel Bảng Công Tháng**:
   - Hiện mới có xem/xuất theo tuần. Bổ sung trang tổng hợp theo **Tháng 01 → 12/2027**:
     - Tổng ngày công thực tế (`workUnits`), số ngày `NP`, `NB`, `BL`, `OL`, `NỐ`, tổng suất `Bữa trưa` và `Bữa tối` theo từng nhân sự và từng bộ phận.
     - Xuất file `.xlsx` tổng hợp tháng để bàn giao trực tiếp cho `BP.TCKT` tính lương và thanh toán bếp ăn.
3. **Lịch Sử Chỉnh Sửa (Audit Log — Truy Vết Đổi Ca)**:
   - Thêm bảng `ScheduleAuditLog` (`employeeId`, `workDate`, `oldShiftCode`, `newShiftCode`, `changedById`, `changedAt`, `isPastWeekEdit`).
   - Giúp Admin kiểm tra lịch sử ai đã sửa ca của nhân viên nào (đặc biệt quan trọng khi đối chiếu sai lệch công cuối tháng hoặc khi Admin mở sửa lại tuần quá khứ).
4. **Khóa Sổ Chủ Động & Mở Khóa Tạm Thời Theo Bộ Phận (`WeekDepartmentLock`)**:
   - Ngoài quy tắc tự động khóa tuần đã qua (`endDate < today`), cho phép Admin bấm **"Chốt sổ tuần này"** sớm (VD: chốt lịch tuần tới vào chiều Thứ 7 để báo bếp) hoặc **"Mở khóa riêng cho 1 bộ phận"** khi có phát sinh thay ca đột xuất.

---

## P3 — Vận Hành & An Toàn Dữ Liệu Lâu Dài (Free Tier)

1. **Sao lưu dữ liệu định kỳ (Backup Export)**:
   - Nút **Tải bản sao lưu toàn bộ năm 2027 (.json / .xlsx)** cho Admin (do Neon Free chỉ giữ lịch sử khôi phục 24 giờ gần nhất).
2. **Sắp xếp thứ tự nhân sự & Import danh sách nhân sự hàng loạt**:
   - Thêm nút mũi tên `↑ / ↓` sắp xếp nhanh vị trí nhân sự trong bộ phận thay vì gõ tay số `sortOrder`.
   - Hỗ trợ cập nhật hàng loạt thông tin hồ sơ (SĐT, CCCD, Ngày sinh, Ngày vào làm) từ file Excel nhân sự công ty.
3. **Ẩn danh dữ liệu mẫu trong tài liệu `docs/`** (nếu giữ repo GitHub ở chế độ Public; nếu chuyển sang Private thì không bắt buộc).

---

## Lộ Trình Thực Hiện Đề Xuất (3 Đợt Ngắn Gọn)

| Đợt | Nội dung | Thời lượng ước tính |
| :--- | :--- | :--- |
| **Đợt 1 (Nên làm ngay)** | Toàn bộ **P0** (Sửa bug `NB/NP/Ghi chú` chuyển tuần, sửa Popover bị khuất, URL `?week=`, thêm nút Sửa User / Xóa NV, Rate limit Login + Retry Neon) | 1 phiên triển khai |
| **Đợt 2 (Tăng tốc nhập liệu & Báo bếp)** | **P1** (Phím `Tab`/`Enter` như Excel, Điền nhanh theo hàng) + **Tab Báo Bếp gọn 11 bộ phận** | 1 phiên triển khai |
| **Đợt 3 (Chốt công & Kiểm soát cuối tháng)** | **P2** (Báo cáo tổng hợp Tháng + Xuất Excel tháng, Audit Log lịch sử sửa ca, Chốt/Mở khóa tuần theo bộ phận) | 1–2 phiên triển khai |
