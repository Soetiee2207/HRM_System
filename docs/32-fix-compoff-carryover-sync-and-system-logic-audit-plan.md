# Kế hoạch 32: Sửa lỗi Quỹ bù giờ không tính `TC tồn` & Khắc phục toàn bộ lỗi logic phát hiện qua kiểm toán hệ thống

## 1. Nguyên nhân gốc của lỗi người dùng báo cáo
- **Hiện tượng**: Trên bảng **Tổng hợp giờ tăng ca**, nhân sự **Đỗ Thị Thúy Lợi (`1004`)** có `TC tồn = 1.5h`, `Tổng giờ còn = 1.5h`, nhưng cột **Quỹ bù lũy kế = `0h`** và khi mở modal **Tạo trừ bù giờ** báo **`Quỹ: 0h`** nên không thể trừ bù (tương tự `Nguyễn Thị Ngọc Ánh` có `TC tồn 37.5h + TC 6h = 43.5h` nhưng Quỹ bù lũy kế chỉ hiện `6h`).
- **Nguyên nhân gốc trong code**:
  1. `PUT /api/v1/overtime/carryover` chỉ ghi bảng `EmployeeOvertimeCarryOver`, **không cập nhật `Employee.compOffBalance`**.
  2. `POST /api/v1/overtime/deduct`, `POST /api/v1/leave-requests` (`NBG`), `GET /api/v1/overtime/comp-off-balance/:employeeId` và modal **Tạo trừ bù giờ** đều kiểm tra số dư theo `Employee.compOffBalance` — bỏ quên hoàn toàn `carryOverHours`.
  3. Modal **Tạo trừ bù giờ** đọc `emp.compOffBalance` từ query `['employees']` vốn không được invalidate sau khi sửa `TC tồn` hoặc tạo/duyệt tăng ca.

---

## 2. Danh sách các lỗi logic khác phát hiện khi kiểm toán toàn hệ thống

| # | Mức độ | Module | Lỗi logic phát hiện | Hậu quả thực tế |
| :---: | :---: | --- | --- | --- |
| **1** | 🔴 Cao | Tăng ca & Nghỉ bù | `PUT /overtime/carryover` không đồng bộ `Employee.compOffBalance`; không có hàm recompute chuẩn 1 nguồn sự thật. | Có `TC tồn` nhưng `Quỹ bù lũy kế = 0h`, không trừ bù được và không đăng ký `NBG` được. |
| **2** | 🔴 Cao | Tăng ca & Nghỉ bù | `GET /overtime/summary` & `GET /overtime/calendar` cộng cố định `TC tồn đầu năm` vào **mọi tháng** (T01..T12) thay vì tính **Tồn đầu kỳ lũy kế** từ đầu năm đến trước kỳ đang xem. | Nếu T01 đã dùng hết 1.5h TC tồn, sang T02 bảng vẫn hiện `Tổng giờ còn = 1.5h` (số dư ảo!). |
| **3** | 🔴 Cao | Tăng ca & Nghỉ bù | `PATCH /overtime/:id/approve` & `POST /overtime/batch-approve` **không kiểm tra số dư** khi duyệt phiếu `COMP_OFF_DEDUCT`; `POST /overtime/deduct` **không trừ các phiếu trừ bù / NBG đang `PENDING`**. | Dễ bị trừ âm quỹ ngầm hoặc tạo nhiều phiếu trừ bù song song vượt quỹ. |
| **4** | 🟠 Trung bình | Phân quyền (RBAC) | `POST /overtime`, `POST /overtime/deduct`, `PATCH /overtime/:id`, `DELETE /overtime/:id`, `GET /comp-off-balance/:id` đang dùng `resolveScopedDepartmentId` thay vì `resolveOvertimeDeptScope`. | Tài khoản chỉ có quyền xem lịch/nhân sự toàn công ty (không có `overtime.approve_all_depts`) vẫn có thể gọi API tạo/sửa/xóa tăng ca của bộ phận khác. |
| **5** | 🟠 Trung bình | Thông báo Tăng ca | `overtime.routes.ts` chỉ gửi `HrNotification` khi `autoApprove && isDeptMgr` — bỏ sót khi Admin/HCNS tạo phiếu hoặc khi Trưởng BP tạo phiếu chờ duyệt `PENDING_HR`. | Tab **Thông báo Tăng ca & Nghỉ bù** bị thiếu sự kiện. |
| **6** | 🟡 Nhẹ | Công thức mã ca | `1/2P` (cũ / từ Bot Zalo Caddie `03 xnp 24/12 0,5`) chưa nằm trong `OFF_DEFAULT_WORK_UNITS` (đang tính `workUnits = 0` thay vì `1.0` giống `1/2 NP`). | Lệch 1 công trên bảng tuần/báo cáo giữa `1/2P` và `1/2 NP`. |
| **7** | 🟡 Nhẹ | Cache Frontend | Sau khi cập nhật `TC tồn`, duyệt/tạo/xóa tăng ca/trừ bù, `OvertimePage.tsx` chưa invalidate query `['employees']` và `['comp-off-balance']`. | Modal **Tạo trừ bù giờ** và popup `NBG` hiện số dư cũ cho đến khi F5. |

---

## 3. Chi tiết kế hoạch sửa chữa (6 bước)

### Bước 1 — Tạo 1 nguồn sự thật cho Quỹ bù giờ (`compOffBalance`)
**File mới:** `server/src/modules/overtime/compOffBalance.util.ts` (+ unit test `compOffBalance.util.test.ts`)

1. Viết hàm `recomputeEmployeeCompOffBalance(tx, employeeId)`:
   - Truy vấn trong cùng transaction `tx`:
     - `SUM(carryOverHours)` từ `EmployeeOvertimeCarryOver` của `employeeId`
     - `SUM(hours)` các `OvertimeRecord` có `status = 'APPROVED'` (`entryType = 'OVERTIME'` cộng `+hours`, `entryType = 'COMP_OFF_DEDUCT'` trừ `-hours`)
     - `SUM(compOffHours)` các `LeaveRequest` có `requestedShiftCode = 'NBG'` và `status = 'APPROVED'` (trừ `-compOffHours`)
   - Cập nhật chính xác `tx.employee.update({ where: { id: employeeId }, data: { compOffBalance: total } })` và trả về `total`.
2. Viết hàm `getEmployeeAvailableCompOff(tx, employeeId)` trả về:
   - `carryOverHours`, `earnedApprovedHours`, `earnedPendingHours`, `usedApprovedHours`, `usedPendingHours`, `currentBalance` (sau khi đồng bộ đủ `carryOver`), `availableHours = Math.max(0, round2(currentBalance - usedPendingHours))`.

---

### Bước 2 — Tích hợp `recomputeEmployeeCompOffBalance` & sửa toàn bộ lỗi ở `overtime.routes.ts` và `leave-requests.routes.ts`
**Files:**
- `server/src/modules/overtime/overtime.routes.ts`
- `server/src/modules/leave-requests/leave-requests.routes.ts`
- `server/src/utils/leaveCancel.util.ts`

1. **`PUT /api/v1/overtime/carryover`**:
   - Bọc trong `prisma.$transaction`: upsert `EmployeeOvertimeCarryOver` **và gọi ngay `recomputeEmployeeCompOffBalance(tx, body.employeeId)`**.
   - Trả thêm `compOffBalance` mới trong response.
2. **Tất cả route làm thay đổi quỹ bù giờ** (`POST /overtime`, `POST /overtime/deduct`, `PATCH /overtime/:id`, `DELETE /overtime/:id`, `PATCH /overtime/:id/approve`, `POST /overtime/batch-approve`, `POST /leave-requests` (`NBG`), `cancelActiveLeaveRequestsForCells`):
   - Gọi `recomputeEmployeeCompOffBalance(tx, employeeId)` thay cho cộng/trừ rời rạc (tránh mọi nguy cơ trôi/lệch số dư).
3. **Chặn trừ âm & kiểm tra số dư khả dụng (`availableHours`)**:
   - `POST /overtime/deduct`: kiểm tra `hours > availableHours` (đã trừ cả `usedPendingHours`) trừ khi `req.user.role === 'ADMIN' && body.allowNegative`.
   - `PATCH /overtime/:id/approve` và `POST /overtime/batch-approve`: với phiếu `COMP_OFF_DEDUCT`, kiểm tra `Number(rec.hours) > currentBalance` (trừ khi Admin) trước khi cho duyệt.
4. **Siết đúng phân quyền bộ phận (`resolveOvertimeDeptScope`)**:
   - Thay `resolveScopedDepartmentId` bằng `resolveOvertimeDeptScope` tại `POST /overtime`, `POST /overtime/deduct`, `PATCH /overtime/:id`, `DELETE /overtime/:id`, `GET /overtime/comp-off-balance/:employeeId`.
5. **Tính đúng Tồn đầu kỳ lũy kế cho các kỳ `T01..T12`** trong `GET /overtime/summary` và `GET /overtime/calendar`:
   - `Tồn đầu kỳ m` = `TC tồn đầu năm + Σ(TC đã duyệt từ đầu chu kỳ T01 đến trước ngày bắt đầu kỳ m) − Σ(Trừ bù & NBG đã duyệt từ đầu chu kỳ T01 đến trước ngày bắt đầu kỳ m)`.
   - Riêng kỳ `T01`: `Tồn đầu kỳ = TC tồn đầu năm`.
   - `Tổng giờ còn (cuối kỳ m) = Tồn đầu kỳ m + Tổng giờ TC kỳ m − Tổng giờ bù kỳ m`.
   - Vẫn trả riêng `carryOverHours` (TC tồn đầu năm, cho phép sửa inline) và `openingBalanceHours` (Tồn đầu kỳ m) để giao diện hiển thị minh bạch, không bao giờ cộng đúp `TC tồn` sang các tháng sau!
6. **Gửi đầy đủ thông báo `OVERTIME` (non-blocking)**:
   - Bỏ điều kiện `&& isDeptMgr` khi gọi `createHrNotification` cho tăng ca & trừ bù (và đẩy `createHrNotification` ra ngoài transaction để chạy non-blocking kèm Web Push).
7. **Cập nhật `GET /overtime/comp-off-balance/:employeeId`**:
   - Trả thêm `carryOverHours` để modal `NBG` và modal **Tạo trừ bù giờ** hiển thị rõ nguồn quỹ (`TC tồn + Tăng ca đã duyệt − Đã dùng`).

---

### Bước 3 — Đồng bộ công thức `1/2P` và Frontend `OvertimePage.tsx` + `LeaveReasonModal.tsx`
**Files:**
- `server/src/utils/shiftFormula.util.ts` & `client/src/lib/shiftFormula.ts`
- `client/src/features/overtime/OvertimePage.tsx`
- `client/src/components/schedule/LeaveReasonModal.tsx`
- `client/src/types/index.ts`

1. Thêm `'1/2P': 1.0` vào `OFF_DEFAULT_WORK_UNITS` ở cả backend & frontend cho đồng bộ 100% với `1/2 NP`.
2. **`OvertimePage.tsx`**:
   - Invalidate thêm `['employees']`, `['overtime-employees-picker']`, `['comp-off-balance']` sau mọi mutation (`carryOverMutation`, `createOvertime`, `createDeduct`, `approve`, `batchApprove`, `delete`).
   - Khi mở modal **Tạo trừ bù giờ**, refetch nhẹ danh sách nhân sự (hoặc truyền `staleTime: 0`) để `Quỹ: Xh` luôn là số mới nhất (đã bao gồm `TC tồn`!).
   - Ở bảng Tổng hợp (khi xem kỳ `T02..T12`), hiển thị rõ tooltip/sublabel `Đầu kỳ: Xh` bên cạnh `TC tồn` nếu `openingBalanceHours !== carryOverHours`.
3. **`LeaveReasonModal.tsx`**:
   - Hiển thị thêm `TC tồn năm trước: Xh` (nếu `> 0`) trong khung kiểm tra quỹ giờ nghỉ bù `NBG`.

---

### Bước 4 — Script đồng bộ lại toàn bộ `compOffBalance` trên Neon DB
**File mới:** `server/src/scripts/syncCompOffBalances.ts`

1. Chạy `--dry-run` để liệt kê mọi nhân sự đang bị lệch giữa `Employee.compOffBalance` hiện tại và công thức chuẩn (`TC tồn + TC đã duyệt − Trừ bù đã duyệt − NBG đã duyệt`) — kiểm tra đích danh `Đỗ Thị Thúy Lợi (1004)`, `Phùng Quỳnh Trang (1003)`, `Nguyễn Thị Ngọc Ánh (1005)`, `Nguyễn Thị Hương Quỳnh (1006)`.
2. Chạy `--apply` để cập nhật lại toàn bộ `Employee.compOffBalance` trên Neon DB khớp 100%.

---

### Bước 5 — Kiểm thử & Xác minh (Verification)
1. Bổ sung unit test `compOffBalance.util.test.ts` (kiểm tra `TC tồn` + `OT` − `Deduct` − `NBG`, trừ âm bị chặn, tồn đầu kỳ T01 vs T02).
2. Chạy `npm --workspace server run build` → 0 lỗi.
3. Chạy `npm --workspace server run test` → 100% pass.
4. Chạy `npm --workspace client run build` → 0 lỗi.
