# Kế hoạch 27: Khắc phục lỗi hệ thống, Đổi quy chế khóa Thứ 3, Duyệt nghỉ bắt buộc HCNS, Tăng ca tồn năm trước, Sửa hàng loạt Lịch tuần, Phân quyền đầy đủ & Tinh giản Mobile UX

> **Phạm vi**: Giải quyết triệt để 9 hạng mục lỗi & nâng cấp nghiệp vụ thực tế mà người dùng vừa phát hiện trên cả môi trường Dev và Production (Vercel + Neon PostgreSQL).

---

## Phần 1: Sửa các lỗi kỹ thuật nghiêm trọng (DB, Service Worker, Modal Tăng ca)

### 1.1. Sửa lỗi `prisma:error Error in PostgreSQL connection: Error { kind: Closed, cause: None }`
- **Nguyên nhân**: Neon PostgreSQL tự ngủ (suspend) khi idle ~5 phút; Prisma connection pool giữ socket cũ không tự kiểm tra lại nên báo `Closed` ở terminal dev và đôi khi gây lỗi lạnh trên serverless.
- **Giải pháp** ([server/src/config/db.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/config/db.ts) & [server/src/middlewares/error.middleware.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/middlewares/error.middleware.ts)):
  - Chuẩn hóa URL kết nối trong `db.ts`: tự động bổ sung `connect_timeout=15&pool_timeout=20` nếu `DATABASE_URL` chưa có.
  - Đăng ký `SIGINT`/`SIGTERM` gọi `prisma.$disconnect()` sạch sẽ khi tắt server.
  - Thêm cơ chế tự retry 1 lần khi gặp lỗi kết nối tạm thời (`P1017` / `Closed` / `Server has closed the connection`) hoặc trả về mã `503` kèm thông báo dễ hiểu thay vì văng lỗi thô.

### 1.2. Sửa lỗi `sw.js: Uncaught (in promise) no-response` trên `/api/v1/realtime/pulse` & cảnh báo `<meta>`
- **Nguyên nhân** (Ảnh 1): Trong [client/src/sw.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/sw.ts), dòng `registerRoute(({ url }) => url.pathname.startsWith('/api/'), new NetworkOnly())` ép Workbox chặn mọi request `/api/*`. Khi tab ngủ hoặc mạng chập chờn, Workbox ném lỗi `no-response` không bắt được trong console!
- **Giải pháp**:
  - **Xóa bỏ** `registerRoute` cho `/api/` (và bỏ import `NetworkOnly` không còn dùng) trong [client/src/sw.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/sw.ts) — để trình duyệt xử lý trực tiếp mọi request `/api/*` mà Service Worker không can thiệp (vẫn giữ `denylist: [/^\/api\//]` ở `NavigationRoute`).
  - Trong [client/index.html](file:///D:/Projects_code/Heron_Lake/HRM_System/client/index.html): thêm `<meta name="mobile-web-app-capable" content="yes" />` cạnh `apple-mobile-web-app-capable` để hết cảnh báo deprecated trên Chrome.

### 1.3. Sửa lỗi **Tạo phiếu tăng ca** & **Tạo trừ bù giờ** không search được nhân sự (Ảnh 2)
- **Nguyên nhân gốc đã tìm ra**:
  - API `GET /api/v1/employees` ([employees.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/employees/employees.routes.ts#L109)) trả về `res.data.data` là **mảng trực tiếp (`Employee[]`)**.
  - Nhưng cả `OvertimeFormModal` và `CompOffDeductModal` trong [OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx#L1293) lại đọc `.data.data.items` → luôn là `undefined` → `empList` luôn rỗng (`Chọn nhân sự (0)`)!
- **Giải pháp**:
  - Sửa `queryFn` của cả 2 modal trong [OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx) thành đọc đúng mảng `res.data.data` (hỗ trợ cả `Array.isArray(d) ? d : d?.items ?? []`).
  - Bổ sung tìm kiếm không dấu tiếng Việt + tìm theo **Mã NV**, **Số Caddie**, **Họ tên**, **Bộ phận**, kèm trạng thái `Đang tải danh sách nhân sự...` và nút `Chọn tất cả đang lọc` / `Bỏ chọn`.

---

## Phần 2: Đổi quy chế khóa tuần — Khóa vào Thứ 3 tuần sau (chỉ HCNS sửa được)

### Quy chế mới
- Tuần làm việc `W` (Thứ 2 → Chủ Nhật `endDate`):
  - **Thứ 2 tuần sau (`endDate + 1`)**: Các bộ phận **vẫn được chỉnh sửa bình thường** để hoàn thiện chốt lịch tuần vừa qua.
  - **Từ 00:00 Thứ 3 tuần sau (`todayYMD >= endDate + 2`)**: Hệ thống **tự động khóa (`AUTO_PAST`)** — **không ai chỉnh sửa được ngoài tài khoản Phòng HCNS / Admin** (`HR_MANAGER`, `ADMIN`, hoặc user được cấp riêng quyền `schedules.edit_past_week`).

### File cần cập nhật
1. [server/src/utils/week2027.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/week2027.util.ts):
   - Sửa `isPastWeek(week, todayYMD)`: tính `lockDateYMD = addDays(week.endDate, 2)` (Thứ 3 tuần sau) → trả về `todayYMD >= lockDateYMD`.
2. [server/src/utils/permissions.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/permissions.util.ts) & [client/src/lib/permissions.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/lib/permissions.ts):
   - Cập nhật `schedules.edit_past_week`: `defaultRoles: ['ADMIN', 'HR_MANAGER']`, đổi nhãn thành **"Sửa lịch tuần đã khóa (sau Thứ 3 tuần sau)"**.
3. [server/src/utils/weekLock.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/weekLock.util.ts) & [week2027.util.test.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/week2027.util.test.ts):
   - Cập nhật unit test kiểm chứng: Chủ Nhật mở · Thứ 2 tuần sau vẫn mở · Thứ 3 tuần sau tự khóa (`AUTO_PAST`) · `DEPARTMENT_MANAGER` bị chặn · `HR_MANAGER` và `ADMIN` vẫn sửa được.
4. Cập nhật nhãn thông báo khóa trên `SchedulesPage.tsx` từ *"sau Chủ Nhật"* → *"từ Thứ 3 tuần sau (chỉ HCNS chỉnh được)"*.

---

## Phần 3: Trừ `NT`, mọi loại nghỉ khác đều cần Phòng HCNS bấm xác nhận mới được duyệt

### Luồng duyệt chuẩn hóa
- **`NT` (Nghỉ tuần)**: Ghi nhận trực tiếp trên lịch tuần (tối đa 1 buổi/tuần), **KHÔNG cần HCNS xác nhận**.
- **Tất cả các mã nghỉ khác** (`NP`, `1/2P`, `NKL`, `NBG`, `NL`, `NBL`, `NBT`, `NỐ`, `NCỐ`, `NBH`, `NTS`):
  - **Trưởng / Quản lý bộ phận** tạo đề xuất nghỉ (từ Lịch tuần hoặc trang Duyệt) → tạo đơn trạng thái **`PENDING_HR`** (*Chờ HCNS xác nhận*), **chưa ghi chính thức lên lịch công** và **chưa trừ phép**.
  - Nếu đơn từ Caddie đang ở `PENDING_DEPT_MANAGER` → Trưởng bộ phận bấm **"Chuyển HCNS xác nhận"** (chuyển sang `PENDING_HR`, KHÔNG chốt `APPROVED`).
  - **Chỉ tài khoản Phòng HCNS / Admin** (có quyền `leave_requests.hr_confirm`) bấm **"Xác nhận duyệt (HCNS)"** thì đơn mới chuyển sang **`APPROVED`** và ghi chính thức mã nghỉ lên `DailySchedule`!
  - Cấm tuyệt đối API `PATCH /leave-requests/:id/approve` và `POST /leave-requests/batch-approve` cho phép `DEPARTMENT_MANAGER` tự duyệt `PENDING_HR → APPROVED` (trả `403 Forbidden`).

### File cần cập nhật
- [server/src/modules/leave-requests/leave-requests.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/leave-requests/leave-requests.routes.ts):
  - Siết chặt `POST /` (chỉ user có `leave_requests.hr_confirm` mới được `approveImmediately`), `PATCH /:id/approve`, `POST /batch-approve`.
- [server/src/modules/schedules/schedules.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/schedules/schedules.routes.ts):
  - Kiểm tra `PUT /cell`, `POST /row-fill`, `POST /bulk-fill`, `POST /batch-cells`: nếu mã nghỉ khác `NT` và user không có `leave_requests.hr_confirm` → chặn ghi thẳng, yêu cầu gửi đơn chờ HCNS xác nhận.
- [client/src/features/leave-approvals/LeaveApprovalsPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/leave-approvals/LeaveApprovalsPage.tsx):
  - Phân biệt rõ nút **"Chuyển HCNS duyệt"** (cho Trưởng BP ở đơn `PENDING_DEPT_MANAGER`) và nút **"Xác nhận duyệt (HCNS)"** (chỉ hiện với tài khoản có quyền `leave_requests.hr_confirm`).

---

## Phần 4: Rà soát Phân quyền toàn bộ Bảng biểu & Thêm Quyền Nhận Thông Báo chi tiết

### 4.1. Bổ sung bộ Quyền Nhận Thông Báo tách biệt
Thêm vào [permissions.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/permissions.util.ts) & [permissions.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/lib/permissions.ts) (nhóm **1. Tổng quan & Thông báo**):
- `notifications.receive_leave` — **Nhận thông báo Lịch nghỉ** (default: `ADMIN`, `HR_MANAGER`, `DEPARTMENT_MANAGER`)
- `notifications.receive_work_shift` — **Nhận thông báo Ca đi làm** (default: `ADMIN`, `HR_MANAGER`, `DEPARTMENT_MANAGER`)
- `notifications.receive_overtime` — **Nhận thông báo Tăng ca & Nghỉ bù** (default: `ADMIN`, `HR_MANAGER`, `DEPARTMENT_MANAGER`)
- `notifications.view_all_depts` — **Xem thông báo tất cả bộ phận** (default: `ADMIN`, `HR_MANAGER`)
- `notifications.mark_read` — **Đánh dấu đã đọc / chưa đọc thông báo** (default: `ADMIN`, `HR_MANAGER`, `DEPARTMENT_MANAGER`)
- `leave_requests.hr_confirm` — **Xác nhận duyệt cuối đơn nghỉ (HCNS)** (default: `ADMIN`, `HR_MANAGER`)
- `overtime.manage_carryover` — **Chỉnh sửa giờ Tăng ca tồn năm trước** (default: `ADMIN`, `HR_MANAGER`)

### 4.2. Áp dụng quyền thông báo đồng bộ ở cả 3 lớp
1. **API `GET /leave-requests/hr-notifications`**: chỉ trả các danh mục (`LEAVE`, `WORK_SHIFT`, `OVERTIME`) mà user có quyền nhận tương ứng; phạm vi phòng ban dựa vào `notifications.view_all_depts`.
2. **Web Push (`push.service.ts`)**: `shouldDeliverPushToSubscription` kiểm tra đúng 3 quyền `notifications.receive_*` và `notifications.view_all_depts` trước khi gửi popup!
3. **Frontend (`LeaveApprovalsPage.tsx` & `AppShell.tsx`)**: chỉ hiện các tab thông báo mà user có quyền nhận; badge đếm số chưa đọc chỉ tính đúng các tab được phép xem.

### 4.3. Rà soát toàn bộ phân quyền các bảng biểu
Kiểm tra & khóa chặt mọi endpoint + nút thao tác ở FE/BE:
- **Lịch chia ca tuần**: `schedules.view` / `view_all_depts` / `edit` / `edit_all_depts` / `edit_past_week` / `lock_unlock` / `excel_io`
- **Duyệt nghỉ**: `leave_requests.submit` / `approve` (chuyển HCNS) / `hr_confirm` (chốt duyệt) / `approve_all_depts`
- **Tăng ca**: `overtime.view` / `view_calendar` / `submit` / `deduct_comp_off` / `approve` / `approve_all_depts` / `lock` / `manage_carryover`
- **Bảng phép năm**: `leave_ledger.view` / `view_all_depts` / `edit` / `manage`
- **Bảng chấm công**: `timesheets.view` / `edit` / `lock`
- **Lịch sự kiện**: `calendar.view` / `calendar.manage`
- **Báo cáo & Nhân sự**: `reports.view` / `employees.view` / `employees.view_all_depts` / `employees.manage` / `employees.delete`
- *(Kiểm tra legacy expansion để tài khoản đã cấp quyền tùy chỉnh trước đó không bị mất quyền đột ngột).*

---

## Phần 5: Tăng ca — Thêm cột `TC tồn` (Tăng ca tồn năm trước)

### 5.1. Schema DB (`server/prisma/schema.prisma`)
Thêm model mới `EmployeeOvertimeCarryOver` (`@@map("employee_overtime_carryovers")`):
- `id String @id @default(uuid()) @db.Uuid`
- `employeeId String @map("employee_id") @db.Uuid`
- `year Int` (VD: `2027` = giờ TC tồn từ năm `2026` chuyển sang áp dụng cho năm `2027`)
- `carryOverHours Decimal @default(0) @map("carry_over_hours") @db.Decimal(6, 2)`
- `note String? @db.VarChar(255)`
- `updatedById String? @map("updated_by_id") @db.Uuid`
- `updatedAt DateTime @updatedAt @map("updated_at")`
- `@@unique([employeeId, year], name: "uq_emp_ot_carryover_year")`

### 5.2. Backend API (`server/src/modules/overtime/overtime.routes.ts`)
- `PUT /api/v1/overtime/carryover` (yêu cầu quyền `overtime.manage_carryover`): cập nhật `carryOverHours` & `note` cho 1 nhân sự theo `(employeeId, year)`, ghi `SystemLog`.
- Cập nhật `GET /api/v1/overtime/summary`, `GET /api/v1/overtime/calendar`, và `GET /api/v1/overtime/calendar/export`:
  - Trả thêm `carryOverHours` cho từng nhân sự + tổng `totalCarryOverHours` của từng phòng ban và toàn công ty.
  - Cập nhật công thức hiển thị:
    - **`Tổng giờ còn = TC tồn + Tổng giờ TC − Tổng giờ bù`**
  - File Excel xuất ra bổ sung cột **`TC tồn`** ngay trước `Tổng giờ TC`, tô màu đồng bộ.

### 5.3. Frontend (`OvertimePage.tsx`)
- Trên cả tab **Bảng tổng hợp giờ tăng ca** và tab **Lịch tăng ca & nghỉ bù**:
  - Thêm cột **`TC tồn`** (màu tím/chàm nhẹ) ngay trước `Tổng giờ TC`.
  - Tài khoản có quyền `overtime.manage_carryover` bấm trực tiếp vào ô `TC tồn` (inline edit nhanh như bảng phép năm) để nhập số giờ tồn từ năm trước chuyển sang (VD: `12.5`), lưu tức thì và tự động cộng lại `Tổng giờ còn` cho nhân sự & cả phòng!

---

## Phần 6: Thiết kế tính năng **Sửa hàng loạt** trên Lịch chia ca tuần

### Ý tưởng UX trực quan, nhanh như Excel (3 cách dùng gọn trong 1 thanh công cụ)
1. **Nút bật/tắt `Sửa hàng loạt`** trên thanh công cụ của `SchedulesPage.tsx` (chỉ hiện với người có quyền `schedules.edit`):
   - Khi bật: mỗi dòng nhân sự hiện thêm **checkbox chọn NV**, đồng thời trên mỗi ô ngày có thể **click chọn nhiều ô** (hoặc **giữ Shift + Click** chọn cả vùng hình chữ nhật giống Excel!).
   - Có nút chọn nhanh trên header từng bộ phận (`Chọn cả phòng`) và nút chọn nhanh các thứ (`T2–T6`, `T2–T7`, `Cả tuần`).
2. **Thanh tác vụ nổi dưới đáy màn hình (Floating Batch Bar)** khi có `≥ 1` ô hoặc nhân sự được chọn:
   - Hiển thị: **`Đã chọn N ô`** (hoặc `M nhân sự × K ngày`).
   - Dropdown / nút chọn nhanh **Mã ca** (`HC`, `A`, `B`, `C`, `NT`, `1/2HC`...) + ô **Ghi chú chung** (tùy chọn).
   - 2 nút hành động rõ ràng:
     - **`Áp dụng cho N ô`** (tô màu xanh lá)
     - **`Xóa ca N ô`** (màu đỏ nhạt)
     - **`Hủy chọn`**
3. **Backend API mới**: `POST /api/v1/schedules/batch-cells` ([schedules.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/schedules/schedules.routes.ts)):
   - Nhận `{ items: Array<{ employeeId, workDate }>, shiftCode, cellNote? }` (tối đa 350 ô / lần).
   - Tự kiểm tra quyền từng bộ phận, kiểm tra khóa tuần (Thứ 3 tuần sau), kiểm tra luật **tối đa 1 NT/tuần**, kiểm tra luật **không cho non-HCNS ghi thẳng mã nghỉ khác NT**.
   - Chạy `prisma.$transaction` cập nhật đồng loạt trong < 300ms, ghi 1 `ScheduleAuditLog` + 1 thông báo gộp (`WORK_SHIFT` / `LEAVE`) tránh spam chuông, trả về `{ updatedCount, skippedCount, skippedReasons }`.

---

## Phần 7: Tinh giản & Thiết kế lại Mobile UI/UX cho gọn, sạch, dễ dùng thực sự

### Chẩn đoán vì sao Mobile hiện tại vẫn khó dùng
- Quá nhiều nút, dropdown, KPI cards và badge xếp chồng lên nhau ở phần đầu trang khiến người dùng phải cuộn 2–3 màn hình mới thấy nội dung.
- Các card nhân sự chứa quá nhiều số nhỏ li ti (5–6 ô nhỏ chật chội, khó chạm).
- Chưa có chế độ lọc gọn 1 dòng ở các trang chính (`LeaveLedgerPage`, `TimesheetsPage`, `OvertimePage`, `SchedulesPage`).

### Nguyên tắc thiết kế lại Mobile (Tối giản – 1 Chạm – Không tràn lan)
1. **Header Mobile chuẩn 1 dòng duy nhất (`h-12`)**:
   - Chỉ gồm: **Tiêu đề ngắn** + **1 nút hành động chính** (nếu có) + **1 nút `Lọc` (`MobileFilterSheet`)**.
   - Toàn bộ các dropdown phụ (Bộ phận, Loại hình, Trạng thái, Xuất Excel, In A4...) gom gọn vào trong `MobileFilterSheet` — trả lại **80% diện tích màn hình** cho dữ liệu thật!
2. **Bỏ bớt KPI cards rườm rà trên mobile**:
   - Chỉ giữ **1 thanh tóm tắt 3 số gọn 1 hàng** (VD: `Đi làm 28 · Nghỉ 4 · Trưa 24`), không xếp 4–5 box to trên mobile.
3. **Card nhân sự tối giản đúng 2 dòng (không nhồi 6 ô nhỏ)**:
   - **Dòng 1**: Tên NV (chữ `14px` đậm) + `#Mã` bên trái | **1 con số/trạng thái quan trọng nhất** bên phải (VD: Lịch tuần → nút Ca to `44x36px`; Phép năm → `Còn 12 ngày`; Chấm công → `26/27` hoặc `Đủ`; Tăng ca → `Còn +4.5h`).
   - **Dòng 2**: Chức vụ / thông tin phụ ngắn gọn 1 dòng. Chạm vào card mới mở Bottom Sheet chi tiết đầy đủ!
4. **Lịch chia ca tuần trên Mobile**:
   - Thanh chọn ngày `T2 → CN` gọn 1 hàng cố định trên đầu, chạm vào nhân sự mở Bottom Sheet chọn ca 1 chạm (các nút mã ca to `44px`, chia 2 nhóm: *Đi làm* / *Nghỉ*).
5. **Thanh Bottom Nav (`AppShell.tsx`) sạch đẹp**:
   - Giữ đúng 4 tab cốt lõi + `Thêm` (cao `56px`, icon rõ, không nhồi chữ tràn), đảm bảo mọi trang có `overflow-x-hidden` không bao giờ bị kéo lệch ngang toàn trang!

---

## Phần 8: Rà soát tối ưu toàn hệ thống (Đề xuất đi kèm)

1. **Performance & DB**:
   - Thêm composite index kiểm tra cho `OvertimeRecord(employeeId, status, workDate)` và `DailySchedule(workDate, employeeId)` (đã có `workDate` & `(employeeId, workDate)`).
   - Giảm polling `/api/v1/realtime/pulse` khi tab đang ẩn (`document.hidden`) và tự backoff khi mạng offline để không spam request và không làm Neon DB bị thức dậy vô ích.
2. **An toàn dữ liệu & Trải nghiệm**:
   - Cảnh báo khi user chuẩn bị rời modal có dữ liệu chưa lưu hoặc bấm xóa.
   - Đồng bộ lại cache React Query khi chỉnh `TC tồn` và `Sửa hàng loạt`.

---

## Thứ tự triển khai đề xuất cho Helium

1. **Bước 1 (Fix lỗi khẩn)**: Sửa `OvertimePage.tsx` (`employees-for-overtime` đọc đúng mảng + search không dấu), sửa `client/src/sw.ts` (bỏ `NetworkOnly` cho `/api/`), sửa `client/index.html` (`mobile-web-app-capable`), và hardening `server/src/config/db.ts` (Neon reconnect/timeout).
2. **Bước 2 (Schema & Quy chế mới)**:
   - Thêm `EmployeeOvertimeCarryOver` vào `schema.prisma`, push Neon DB & regenerate client.
   - Đổi `isPastWeek` sang **khóa vào Thứ 3 tuần sau** (`endDate + 2`) + quyền `schedules.edit_past_week` mặc định cho `ADMIN` & `HR_MANAGER`.
   - Áp dụng luật **trừ `NT`, mọi lịch nghỉ khác phải có HCNS xác nhận (`leave_requests.hr_confirm`) mới được `APPROVED`**.
3. **Bước 3 (Phân quyền đầy đủ + Quyền nhận thông báo)**:
   - Thêm `notifications.receive_leave`, `notifications.receive_work_shift`, `notifications.receive_overtime`, `notifications.view_all_depts`, `notifications.mark_read`, `leave_requests.hr_confirm`, `overtime.manage_carryover` ở cả Server & Client.
   - Áp dụng đồng bộ vào `hr-notifications`, `push.service.ts`, `LeaveApprovalsPage.tsx`, `AppShell.tsx`, và rà soát toàn bộ route bảng biểu.
4. **Bước 4 (Cột `TC tồn` năm trước)**:
   - API `PUT /overtime/carryover`, tích hợp vào `summary`, `calendar`, `calendar/export` (Excel có cột `TC tồn`), và inline edit trên `OvertimePage.tsx`.
5. **Bước 5 (Sửa hàng loạt Lịch chia ca tuần)**:
   - API `POST /api/v1/schedules/batch-cells` + UI chế độ `Sửa hàng loạt` (checkbox NV / chọn nhiều ô / Shift+Click + Floating Batch Bar) trên `SchedulesPage.tsx`.
6. **Bước 6 (Tinh giản Mobile UX)**:
   - Rút gọn header + gom filter vào `MobileFilterSheet` trên các trang chính (`SchedulesPage`, `LeaveLedgerPage`, `TimesheetsPage`, `OvertimePage`, `LeaveApprovalsPage`, `CompanyCalendarPage`), tinh giản `MobileCards.tsx` xuống dạng 2 dòng sạch sẽ + Bottom Sheet chi tiết.
7. **Bước 7 (Kiểm thử toàn diện)**:
   - Cập nhật & bổ sung unit test (`week2027.util.test.ts`, `permissions.util.test.ts`, `push.service.test.ts`, `overtime.util.test.ts`).
   - Chạy `npm --workspace server run build`, `npm --workspace server run test`, `npm --workspace client run build` → 0 lỗi, 100% test pass.
