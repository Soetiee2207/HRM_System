# Kế hoạch Import Caddie (Full-Time & Part-Time) & Cổng Đăng nhập Tự phục vụ cho Caddie

> **Tài liệu số:** `15`  
> **Đối tượng thực hiện:** Hydrogen (Dev/AI Agent)  
> **File nguồn:** `C:\Users\HRL.IT02\Downloads\PHÉP NĂM 2026.xlsx` (Sheet `FULL` & Sheet `PART`)  
> **Mục tiêu:**
> 1. Import toàn bộ **Caddie Full-Time** (sheet `FULL`) và **Caddie Part-Time** (sheet `PART`) vào hệ thống, hiển thị và lọc rõ **Full-time / Part-time** trên tất cả các bảng.
> 2. Xây dựng **luồng đăng nhập & tự đăng ký riêng cho Caddie** bằng **Mã Caddie + Mã PIN 4 số** (tối ưu 100% cho điện thoại/PWA).
> 3. Xây dựng **Cổng Caddie Self-Service (`/caddie`)** giúp Caddie tự xem lịch đi làm/nghỉ, xem số phép khả dụng trong tháng kèm **cảnh báo hết phép chuyển sang Nghỉ không lương (`NKL`)**, và gửi đơn xin nghỉ đẩy thẳng vào quy trình duyệt 2 cấp (**Trưởng BP Caddie → Phòng HCNS**).
> 4. Khởi tạo sẵn tài khoản mẫu **`Mã Caddie: 01` — `PIN: 1234`** để kiểm thử ngay.

---

## 1. Kết quả khảo sát thực tế dữ liệu Caddie trong `PHÉP NĂM 2026.xlsx`

| Nhóm Caddie | Nguồn Excel | Số lượng thực tế | Mã NV / Số Caddie | Quỹ phép năm |
| :--- | :--- | :---: | :--- | :--- |
| **Quản lý `BP.Caddie`** | Sheet `FULL` (dòng 179–180) | `2` người *(đã import)* | `9001` (TBP), `9002` (PBP) | `12` + Thâm niên + Tồn |
| **Caddie Full-Time** | Sheet `FULL` (dòng 181–247) | **`67` người** | Mã NV: `9004`, `9068`... · **Số Cad (cột E):** `01`, `02`, `05`, `06`... | `12` + Thâm niên (theo HĐLĐ) + Tồn (`0..2`) |
| **Caddie Part-Time** | Sheet `PART` (dòng 5–151) | **`147` người** | **Số CAD (cột D):** `3`, `7`, `10`, `13`... `246` → chuẩn hóa `03`, `07`, `10`...; Mã NV tự sinh `CAD-03`, `CAD-07`... | Cột E (`TP`): `12` (`117` người), `6` (`5` người), `0` (`25` người để trống) |
| **Độ trùng lặp Số Caddie** | So sánh `FULL` vs `PART` | **`0` trùng lặp** | Tập số Caddie giữa Full-Time và Part-Time **hoàn toàn tách biệt**, tổng cộng **`214` Caddie** | — |

> **Caddie mẫu `01` trong dữ liệu thật:** Dòng `181` sheet `FULL` — **`Hoàng Thị Phương`**, Mã NV `9004`, Số Caddie **`01`**, Loại **`Full-time`**, Ngày ký HĐLĐ `2010-02-01` (16 năm → `+3` ngày thâm niên, Tổng phép `15` ngày).

---

## 2. Phase 1: Cập nhật Schema, Import 214 Caddie & Hiển thị rõ Full-Time / Part-Time

### 2.1. Thay đổi Database (`server/prisma/schema.prisma`)
1. Thêm `CADDIE` vào `enum Role`:
   ```prisma
   enum Role {
     ADMIN
     HR_MANAGER
     DEPARTMENT_MANAGER
     CADDIE
   }
   ```
2. Thêm trường `caddieNumber` trên `model Employee`:
   ```prisma
   caddieNumber String? @unique @map("caddie_number") @db.VarChar(20)
   ```
   - Lưu số Caddie đã chuẩn hóa 2+ chữ số (`"01"`, `"02"`, `"03"`, `"07"`, `"10"`, ..., `"246"`).
   - Khi Caddie nhập `"1"` hay `"01"` lúc đăng nhập/đăng ký, hệ thống tự chuẩn hóa `normalizeCaddieNumber(raw)` → `"01"`.
3. Tạo tài khoản `User` cho Caddie tái sử dụng hạ tầng bảo mật sẵn có:
   - `role = 'CADDIE'`
   - `employeeId = employee.id` (liên kết 1-1)
   - `departmentId = bpCaddie.id`
   - `email = 'caddie-01@damvacgolf.local'` (email nội bộ tự sinh, Caddie không cần nhớ)
   - `passwordHash = bcrypt.hash(pin4Digits, 10)` (tái sử dụng JWT + Rate Limit chống dò PIN!).
4. Chạy `prisma db push` (thuần mở rộng, không ảnh hưởng dữ liệu cũ).

### 2.2. Script Import Caddie (`server/src/utils/caddieImport.util.ts` & `server/src/scripts/import-caddies-2026.ts`)
- Thêm lệnh npm: `"db:import-caddies-2026": "tsx server/src/scripts/import-caddies-2026.ts"`.
- Hỗ trợ `--dry-run` (mặc định) và `--apply`.
- Quy tắc import:
  1. Đảm bảo bộ phận `BP.Caddie` đã có trong DB (kèm bộ `DepartmentShiftRule` chuẩn + tài khoản Trưởng BP Caddie nếu chưa có).
  2. **Đọc 67 Caddie Full-Time từ sheet `FULL`:**
     - `employmentType = 'FULL_TIME'`
     - `employeeCode = cột D` (`9004`, `9068`...)
     - `caddieNumber = normalizeCaddieNumber(cột E)` (`01`, `02`, `05`...)
     - `position = 'Caddie (Full-time)'`
     - `contractDate = cột G/H/I hoặc J`
     - Upsert `EmployeeAnnualLeaveConfig` cho `2026` & `2027` (`annualEntitlement = cột L`, `carryOverDays = cột N` cho 2026, max 2.0).
  3. **Đọc 147 Caddie Part-Time từ sheet `PART`:**
     - `employmentType = 'PART_TIME'`
     - `caddieNumber = normalizeCaddieNumber(cột D)` (`03`, `07`, `10`... `246`)
     - `employeeCode = 'CAD-' + caddieNumber`
     - `position = 'Caddie (Part-time)'`
     - `contractDate = null` (Part-time không tự tính thâm niên trừ khi HCNS nhập thêm sau)
     - Upsert `EmployeeAnnualLeaveConfig` cho `2026` & `2027` (`annualEntitlement = cột E` hoặc `0` nếu trống, `seniorityDaysOverride = 0`, `carryOverDays = 0`).
  4. **Khởi tạo tài khoản Caddie mẫu:**
     - Gắn tài khoản `User` cho Caddie **`01`** (`Hoàng Thị Phương`, `employeeCode: 9004`) với `role = 'CADDIE'`, **PIN `1234`**.

### 2.3. Hiển thị rõ `Full-time` / `Part-time` trên các bảng quản lý
1. **Hồ sơ nhân sự ([EmployeesPage.tsx](file:///D:/Projects/Heron_Lake/HRM_System/client/src/features/employees/EmployeesPage.tsx)):**
   - Thêm badge phân biệt rõ **`Full-time`** (xanh emerald) / **`Part-time`** (cam/hổ phách) + hiển thị tag **`Cad #01`** cho nhân sự có `caddieNumber`.
   - Thêm bộ lọc dropdown `Loại hình: Tất cả / Full-time / Part-time` (hỗ trợ lọc trên API `GET /api/v1/employees?employmentType=...`).
   - Cho phép Admin/HCNS/TBP Caddie xem trạng thái đã kích hoạt PIN chưa và có nút **Đặt lại PIN 4 số** khi Caddie quên PIN.
2. **Bảng Phép Năm ([LeaveLedgerPage.tsx](file:///D:/Projects/Heron_Lake/HRM_System/client/src/features/leave-ledger/LeaveLedgerPage.tsx)):**
   - Hiện rõ badge `Full-time` / `Part-time` + `Cad #01` cạnh tên nhân sự.
   - Thêm dropdown lọc `Loại hình (Tất cả / Full-time / Part-time)` (truyền `employmentType` xuống `GET /api/v1/leave-ledger`).
3. **Lịch chia ca tuần ([SchedulesPage.tsx](file:///D:/Projects/Heron_Lake/HRM_System/client/src/features/schedules/SchedulesPage.tsx)) & Báo cáo tháng ([ReportsPage.tsx](file:///D:/Projects/Heron_Lake/HRM_System/client/src/features/reports/ReportsPage.tsx)):**
   - Hiển thị tag gọn `FT` / `PT` + `#01` cạnh tên nhân sự `BP.Caddie`.
   - Thêm bộ lọc nhanh `Tất cả / Full-time / Part-time` trên thanh công cụ để quản lý dễ theo dõi khi `BP.Caddie` có 216 nhân sự.

---

## 3. Phase 2: Đăng nhập & Tự đăng ký cho Caddie (Mã Caddie + Mã PIN 4 số)

### 3.1. Luồng đăng nhập & tự đăng ký trên [LoginPage.tsx](file:///D:/Projects/Heron_Lake/HRM_System/client/src/features/auth/LoginPage.tsx)
Thiết kế **2 Tab trực quan** ngay đầu trang đăng nhập:
- **Tab 1 — `Quản lý / Văn phòng`:** Email + Mật khẩu (giữ nguyên).
- **Tab 2 — `Dành cho Caddie` (Tối ưu điện thoại, nút lớn dễ bấm):**
  - **Màn hình Đăng nhập Caddie:**
    - Nhập **Mã Caddie** (VD: `01`, `03`, `22` — chấp nhận cả `1` hay `01`).
    - Nhập **Mã PIN 4 số** (`inputMode="numeric"`, `maxLength={4}`, có nút hiện/ẩn PIN).
    - Nút lớn **`Đăng nhập Caddie`**.
    - Liên kết nổi bật bên dưới: **`Chưa có tài khoản? Đăng ký ngay`** → chuyển sang form Đăng ký Caddie.
  - **Màn hình Đăng ký tài khoản Caddie (Đối chiếu xác thực với hồ sơ nhân sự):**
    1. **Mã Caddie \*** (VD: `01`) — có thể bấm kiểm tra nhanh xem mã hợp lệ & chưa đăng ký.
    2. **Họ và tên đầy đủ \*** (đối chiếu chính xác với `Employee.fullName` sau chuẩn hóa tiếng Việt NFC + không phân biệt hoa thường để xác thực đúng người, tránh đăng ký hộ/chiếm mã).
    3. **Loại hình làm việc \*** (`Full-time` hoặc `Part-time`) — đối chiếu khớp với `Employee.employmentType` trong DB (tăng thêm 1 lớp xác thực mà Caddie nào cũng biết!).
    4. **Đặt mã PIN 4 chữ số \*** (`0000`–`9999`) + **Nhập lại mã PIN 4 số \***.
    5. Bấm **`Hoàn tất đăng ký & Vào hệ thống`** → tạo tài khoản `CADDIE` và tự động đăng nhập thẳng vào `/caddie`.

### 3.2. Backend API Auth & Bảo mật cho Caddie (`server/src/modules/auth/auth.routes.ts`)
- `POST /api/v1/auth/caddie/check`:
  - Input: `{ caddieNumber }`
  - Output: `{ exists, isRegistered, employmentTypeHint? }` *(tuyệt đối KHÔNG trả `fullName` để tránh lộ thông tin xác thực!)*.
- `POST /api/v1/auth/caddie/register`:
  - Input: `{ caddieNumber, fullName, employmentType, pin }` (validate `pin` đúng regex `/^\d{4}$/`).
  - Kiểm tra:
    - Tìm `Employee` theo `caddieNumber` đã chuẩn hóa (`status === 'ACTIVE'`).
    - So sánh `normalizePersonName(fullName) === normalizePersonName(emp.fullName)` và `emp.employmentType === employmentType`.
    - Kiểm tra chưa có `User` gắn `employeeId`.
  - Tạo `User` (`role: 'CADDIE'`, `passwordHash: bcrypt(pin)`, `employeeId`, `departmentId`) → ký JWT & trả về phiên đăng nhập.
- `POST /api/v1/auth/caddie/login`:
  - Input: `{ caddieNumber, pin }`.
  - Áp dụng **Rate Limit** (`assertLoginAllowed` / `recordLoginFailure`) chống dò mã PIN 4 số!
  - Xác thực `bcrypt.compare(pin, user.passwordHash)` → ký JWT & trả về user kèm `employee` (`caddieNumber`, `employmentType`).
- `PATCH /api/v1/auth/caddie/reset-pin/:employeeId`:
  - Cho phép `ADMIN`, `HR_MANAGER`, hoặc `DEPARTMENT_MANAGER` của `BP.Caddie` đặt lại mã PIN 4 số mới cho Caddie khi quên.
- **Cô lập quyền (`rbac.middleware.ts`):**
  - Chặn cứng `role === 'CADDIE'` trên tất cả router quản trị (`/users`, `/departments`, `/employees`, `/schedules`, `/reports`, `/leave-ledger`, `/leave-requests`, `/dashboard`, `/backup`, `/excel`) → trả `403`.
  - Chỉ cho phép `role === 'CADDIE'` truy cập `/api/v1/caddie/*` và `/api/v1/auth/*`.

---

## 4. Phase 3: Cổng Caddie Self-Service (`/caddie`) — Mobile-First UX

### 4.1. Backend API riêng cho Caddie (`server/src/modules/caddie/caddie.routes.ts`)
Gắn tại `/api/v1/caddie`, bắt buộc `authenticate` + `requireRoles('CADDIE')`, mọi truy vấn tự động khóa cứng vào `req.user.employeeId` (Caddie chỉ xem & thao tác trên dữ liệu của chính mình):

1. `GET /api/v1/caddie/overview?year=2027`
   - Trả về:
     - `profile`: `{ employeeId, employeeCode, caddieNumber, fullName, employmentType, departmentCode, contractDate }`
     - `today`: `{ date, weekNumber, shiftCode, isWorking, shiftLabel, cellNote, pendingRequest }`
     - `leaveBalance`: tính trực tiếp từ **`leaveBalance.util.ts`** (`availableNow`, `fullYearRemaining`, `remCarryOver`, `carryOverExpiryDate`, `remSeniority`, `remAccruedAnnual`, `usedTotalYtd`, `totalEntitlement`, `isOutOfLeave: availableNow <= 0`)
     - `pendingRequestsCount`
     - `weather`: tái sử dụng cache thời tiết Đầm Vạc.
2. `GET /api/v1/caddie/schedule?year=2027&month=`
   - Trả về danh sách ngày trong tháng của chính Caddie: ngày đi làm (`isWorking`, `shiftCode`), ngày nghỉ chính thức (`shiftCode`, `shiftLabel`, `reason`), và các đơn đang chờ duyệt (`pendingRequest`).
3. `POST /api/v1/caddie/leave-requests`
   - Input: `{ workDate, requestedShiftCode, reason, autoConvertToUnpaid?: boolean }`
   - Kiểm tra khóa tuần quá khứ (không cho xin nghỉ lùi vào tuần đã qua).
   - Kiểm tra chống trùng đơn đang chờ duyệt cùng ngày.
   - Nếu chọn **`NT` (Nghỉ tuần)**: kiểm tra luật tối đa 1 ngày `NT`/tuần (`assertMaxOneWeeklyOffPerWeek`).
   - Nếu chọn **`NP` hoặc `1/2P`** (Nghỉ phép):
     - Tính số phép khả dụng trong tháng từ `leaveBalance.util.ts`.
     - Nếu **`availableNow < requestedDays`** (hết phép khả dụng trong tháng):
       - Nếu `autoConvertToUnpaid === true`: tự động chuyển `requestedShiftCode` sang **`NKL` (Nghỉ không lương)** và gắn ghi chú `[Tự chuyển NKL do hết phép tháng]` vào lý do.
       - Nếu không bật cờ: trả mã cảnh báo rõ ràng để UI hiển thị xác nhận chuyển sang `NKL`.
   - Tạo bản ghi `LeaveRequest` với `status: 'PENDING_DEPT_MANAGER'` → tự động xuất hiện ngay trên trang **Duyệt lịch nghỉ** của **Trưởng BP Caddie (Cấp 1)** → sau đó đẩy lên **Phòng HCNS (Cấp 2)**.
4. `GET /api/v1/caddie/leave-requests` & `PATCH /api/v1/caddie/leave-requests/:id/cancel`
   - Xem danh sách đơn đã gửi (kèm tiến độ TBP duyệt / HCNS duyệt / lý do từ chối) và hủy đơn khi chưa duyệt cuối.

### 4.2. Giao diện Mobile-First cho Caddie (`client/src/features/caddie/`)
- **Layout riêng `CaddieShell.tsx`:**
  - Header gọn xanh Emerald: `Đầm Vạc Caddie` · Badge `#01 · Full-time` (hoặc `Part-time`) · Nút Đổi PIN / Đăng xuất.
  - **Bottom Navigation Bar 4 tab lớn (dễ bấm bằng ngón cái trên điện thoại):**
    1. **Trang chủ (`/caddie`):**
       - Lời chào + Thời tiết sân golf Đầm Vạc.
       - **Card Hôm nay:** Báo cực rõ hôm nay **Đi làm** hay **Nghỉ** (màu xanh lá / cam).
       - **Card Quỹ Phép Tháng Này:** Số lớn nổi bật **`Còn X ngày phép`** (kèm chi tiết Tồn 31/03, Thâm niên, Phép năm cộng dồn).
       - **Banner Cảnh báo đỏ/cam khi `availableNow <= 0`:** *"Bạn đã hết phép khả dụng trong tháng này — nếu đăng ký nghỉ thêm sẽ tự động chuyển sang **Nghỉ không lương (NKL)**."*
       - Nút CTA lớn **`+ Viết đơn xin nghỉ`** dẫn thẳng sang tab Xin nghỉ.
    2. **Lịch (`/caddie/schedule`):**
       - Bộ chọn Tháng + danh sách dạng **Lịch lưới nhỏ gọn / Danh sách ngày** có chấm màu xanh (Đi làm), cam (Nghỉ phép/Nghỉ tuần), vàng (Chờ duyệt). Chạm vào ngày bất kỳ để xem chi tiết hoặc bấm xin nghỉ ngay ngày đó.
    3. **Xin nghỉ (`/caddie/request`):**
       - Form từng bước rõ ràng: Chọn ngày → Chọn loại nghỉ (dạng các nút thẻ dễ chạm: `Nghỉ phép (NP)`, `Nửa ngày phép (1/2P)`, `Nghỉ tuần (NT)`, `Nghỉ không lương (NKL)`, `Nghỉ ốm (NỐ)`, `Khác`) → Hiện **hộp cảnh báo hết phép chuyển sang NKL** ngay lập tức nếu chọn `NP`/`1/2P` khi hết phép → Nhập lý do nghỉ → Nút lớn **`Gửi Trưởng bộ phận duyệt`**.
    4. **Đơn của tôi (`/caddie/requests`):**
       - Danh sách đơn đã gửi, hiển thị rõ 2 bước duyệt (`1. Trưởng BP Caddie` → `2. Phòng HCNS duyệt cuối`), badge trạng thái rõ màu, lý do từ chối (nếu có) và nút **Hủy đơn**.
- **Cập nhật điều hướng trong `App.tsx` & `LoginPage.tsx`:**
  - Nếu `user.role === 'CADDIE'`: mọi route `/` hoặc `/dashboard` tự động điều hướng về `/caddie` (chặn truy cập nhầm vào giao diện quản trị).
  - Nếu `user.role !== 'CADDIE'`: truy cập `/caddie` tự động điều hướng về `/dashboard`.

---

## 5. Phase 4: Kiểm thử & Tiêu chí bàn giao (Definition of Done)

- [ ] **Phase 1 — Import & Badge FT/PT:**
  - [ ] Chạy `npm run db:import-caddies-2026 -- --apply` thành công: `67` Caddie Full-Time + `147` Caddie Part-Time = `214` Caddie (+ `2` quản lý = `216` nhân sự trong `BP.Caddie`).
  - [ ] Các bảng Hồ sơ nhân sự, Lịch chia ca tuần, Bảng Phép Năm, Báo cáo hiển thị rõ `Full-time` / `Part-time` + Số Caddie và lọc được theo loại hình.
- [ ] **Phase 2 — Đăng nhập & Đăng ký Caddie:**
  - [ ] Đăng nhập thành công bằng tài khoản mẫu: **Mã Caddie `01`**, **PIN `1234`** → tự động vào `/caddie`.
  - [ ] Test tự đăng ký cho một Caddie chưa có tài khoản (VD: nhập sai tên → bị chặn; nhập đúng mã + họ tên + loại hình + đặt PIN 4 số → tạo tài khoản và vào được `/caddie`).
  - [ ] Token `CADDIE` bị chặn `403` khi cố gọi API quản trị.
- [ ] **Phase 3 — Cổng Caddie Mobile-First & Luồng duyệt 2 cấp:**
  - [ ] Xem được lịch đi làm / ngày nghỉ, số phép khả dụng tháng này.
  - [ ] Khi hết phép (`availableNow <= 0`), hiện cảnh báo rõ ràng và tự động chuyển/đề xuất sang `NKL` (Nghỉ không lương).
  - [ ] Gửi đơn xin nghỉ từ tài khoản Caddie `01` → hiện lên hàng đợi duyệt Cấp 1 của **Trưởng BP Caddie** → duyệt xong đẩy tiếp lên **Phòng HCNS** → HCNS duyệt cuối xong tự động cập nhật lên Lịch tuần & Bảng Phép & Lịch của Caddie.
- [ ] **Phase 4 — Test & Build:**
  - [ ] Thêm unit test `caddieImport.util.test.ts` (chuẩn hóa số Caddie `1 -> 01`, đọc `FULL` vs `PART`, không trùng lặp).
  - [ ] `npm test` và `npm run build` xanh 100%, kiểm tra giao diện mobile `390x844` gọn đẹp, dễ dùng.
