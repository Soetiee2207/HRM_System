# Kế hoạch 33 — Lọc bộ phận trong popup Tăng ca/Trừ bù & Cho phép mọi tài khoản Sửa đầy đủ / Xóa phiếu

## 1. Bối cảnh & Yêu cầu
Trong module **Tăng ca & Nghỉ bù giờ**, hiện có 2 bất tiện lớn khi thao tác hàng ngày:
1. **Thiếu bộ lọc Bộ phận khi chọn nhân sự:** Trong 2 popup **Tạo phiếu tăng ca** (`OvertimeFormModal`) và **Tạo trừ bù giờ** (`DeductCompOffModal`) tại [OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx), chỉ có ô tìm kiếm tự do trên toàn bộ ~391 nhân sự, thiếu dropdown lọc theo bộ phận để chọn nhanh.
2. **Không sửa được Ngày / Nhân sự và bị chặn Sửa / Xóa phiếu:**
   - Khi nhập sai **ngày tháng năm**, **khung giờ / số giờ**, hoặc **nhầm nhân sự**, popup sửa hiện đang khóa cứng trường **Ngày** (`disabled={Boolean(editingItem)}`) và không cho đổi **Nhân sự**; API `PATCH /api/v1/overtime/:id` cũng chưa nhận `workDate` và `employeeId`.
   - Backend hiện chặn tài khoản không phải Admin/HCNS sửa hoặc xóa phiếu nếu phiếu không ở trạng thái `PENDING_HR` (`!isPrivileged && existing.status !== 'PENDING_HR'`), khiến người dùng nhập nhầm không tự sửa hoặc xóa được.

**Mục tiêu:**
- **Phần A:** Khôi phục và tối ưu dropdown lọc **Bộ phận** (kèm tìm kiếm + chọn tất cả cộng dồn) trong cả 2 popup.
- **Phần B:** Cho phép **mọi tài khoản** (trong phạm vi bộ phận được phân quyền và khi kỳ tăng ca chưa bị khóa) đều có thể **Sửa đầy đủ** (đổi nhân sự, đổi ngày, đổi giờ/số giờ, đổi lý do) và **Xóa phiếu** tăng ca / trừ bù giờ, đồng thời đảm bảo tính lại quỹ bù giờ chính xác tuyệt đối và ghi nhận lịch sử/thông báo cho HCNS.

---

## 2. Chi tiết triển khai

### Phần A — Bộ lọc Bộ phận trong popup chọn nhân sự (Frontend)
File: [client/src/features/overtime/OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx)

1. **Tạo component dùng chung `OvertimeEmployeePicker`:**
   - Hỗ trợ 2 chế độ:
     - `mode="multiple"` (khi **Tạo mới**): tick nhiều nhân sự, có nút `Chọn tất cả (N)` / `Bỏ chọn nhóm này` (cộng dồn giữa các bộ phận, không mất người đã chọn ở bộ phận khác) và nút `Xóa chọn` khi đã chọn > 0 người.
     - `mode="single"` (khi **Sửa phiếu**): chọn đúng 1 nhân sự (radio / single-select) để đổi người nhanh khi nhập nhầm nhân sự.
   - **Dropdown lọc Bộ phận:**
     - Tự gom nhóm từ `empList` theo `departmentId` / `department.code`, hiển thị kèm số lượng nhân sự: `Tất cả bộ phận (391)`, `BP.Kinh doanh (6)`, `BP.Bảo dưỡng (49)`...
     - Tự ẩn dropdown nếu tài khoản chỉ có `≤ 1` bộ phận trong danh sách (gọn giao diện cho tài khoản 1 bộ phận).
     - **Kế thừa thông minh:** Khi mở popup tạo mới, nếu ngoài trang chính đang lọc sẵn 1 bộ phận (`departmentId`), tự chọn sẵn bộ phận đó (người dùng vẫn đổi sang bộ phận khác hoặc tất cả được ngay). Khi mở popup sửa, mặc định chọn bộ phận của nhân sự hiện tại trên phiếu.
   - **Kết hợp lọc Bộ phận + Tìm kiếm tiếng Việt không dấu** (`normalizeSearchVi` trên họ tên, mã NV, `#caddie`, mã BP, chức vụ).
   - Giữ hiển thị `Quỹ: Xh` khi `showCompOffBalance={true}` ở popup Trừ bù giờ.

---

### Phần B — Cho phép mọi tài khoản Sửa đầy đủ (Ngày, Giờ, Nhân sự, Lý do) & Xóa phiếu

#### B1. Backend — [server/src/modules/overtime/overtime.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/overtime/overtime.routes.ts)
1. **Mở rộng `updateOvertimeSchema`:**
   - Thêm các trường tuỳ chọn:
     - `employeeId: z.string().uuid('Nhân sự không hợp lệ.').optional()`
     - `workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không đúng định dạng YYYY-MM-DD.').optional()`
     - Giữ `startTime`, `endTime`, `hours`, `reason`.
2. **Cập nhật `PATCH /api/v1/overtime/:id`:**
   - **Phân quyền:**
     - Bỏ điều kiện chặn `!isPrivileged && existing.status !== 'PENDING_HR'` để **mọi tài khoản** có quyền truy cập bộ phận đó (`resolveOvertimeDeptScope(req, existing.departmentId)`) đều được sửa phiếu (cả `PENDING_HR` lẫn `APPROVED`).
     - Vẫn giữ kiểm tra **khóa kỳ** (`assertOvertimePeriodUnlocked`) cho cả ngày cũ (`existing.workDate`) và ngày mới (`nextWorkDate`) để bảo vệ dữ liệu kỳ đã chốt lương/chốt công.
     - Không cho sửa phiếu đã `REJECTED` hoặc `CANCELLED` (chỉ có thể xóa).
   - **Xử lý khi đổi `employeeId` (nhầm người):**
     - Kiểm tra nhân sự mới tồn tại & đang `ACTIVE`.
     - Kiểm tra `resolveOvertimeDeptScope(req, nextEmp.departmentId)` (đảm bảo tài khoản bộ phận chỉ đổi sang nhân sự trong phạm vi bộ phận mình được phép quản lý; Admin/HCNS đổi được sang mọi bộ phận).
     - Cập nhật `employeeId = nextEmp.id` và `departmentId = nextEmp.departmentId`.
   - **Xử lý khi đổi `workDate` (sai ngày tháng năm):**
     - Parse `nextWorkDate = parseYMD(body.workDate)` và tính lại `year`, `weekNumber` qua `getWeekByDate(body.workDate, Number(body.workDate.slice(0, 4)))`.
   - **Kiểm tra an toàn dữ liệu:**
     - Với phiếu `OVERTIME`: kiểm tra trùng khung giờ (`hasOvertimeOverlap`) trên cặp `(nextEmployeeId, nextWorkDate)` mới.
     - Với phiếu `COMP_OFF_DEDUCT` đang `APPROVED`: kiểm tra quỹ bù giờ sau khi cập nhật trên `nextEmployeeId` (tính dựa trên quỹ không bao gồm phiếu hiện tại) — nếu không đủ quỹ sẽ báo lỗi rõ ràng (trừ khi Admin bật cho phép âm quỹ hoặc phiếu không làm quỹ âm thêm).
   - **Đồng bộ quỹ bù giờ & dữ liệu liên quan trong transaction:**
     - Gọi `recomputeEmployeeCompOffBalance(tx, existing.employeeId)` nếu phiếu ở trạng thái `APPROVED`.
     - Nếu `nextEmployeeId !== existing.employeeId` và phiếu `APPROVED`, gọi thêm `recomputeEmployeeCompOffBalance(tx, nextEmployeeId)` để hoàn quỹ người cũ và cộng/trừ đúng cho người mới.
   - **Ghi log & thông báo (non-blocking):**
     - Ghi `recordSystemLog` chi tiết trước/sau (`employee`, `workDate`, `startTime/endTime` hoặc `hours`, `reason`).
     - Tạo thông báo `HrNotification` loại `OVERTIME` báo rõ ai vừa chỉnh sửa phiếu để HCNS/Admin nắm được.
3. **Cập nhật `DELETE /api/v1/overtime/:id`:**
   - **Phân quyền:**
     - Bỏ điều kiện chặn `!isPrivileged && existing.status !== 'PENDING_HR'` để **mọi tài khoản** trong phạm vi bộ phận (`resolveOvertimeDeptScope(req, existing.departmentId)`) đều xóa được phiếu nhập nhầm (miễn kỳ chưa bị khóa bởi `assertOvertimePeriodUnlocked`).
   - **Đồng bộ quỹ bù giờ:**
     - Trong `prisma.$transaction`: xóa `OvertimeRecord`, sau đó nếu `existing.status === 'APPROVED'` thì gọi `recomputeEmployeeCompOffBalance(tx, existing.employeeId)` để tự động hoàn/trừ lại quỹ bù giờ chính xác.
   - **Ghi log & thông báo (non-blocking):**
     - Ghi `recordSystemLog` (ai xóa, phiếu của NV nào, ngày nào, bao nhiêu giờ, lý do).
     - Gửi `HrNotification` thông báo phiếu đã bị xóa để đảm bảo minh bạch.

#### B2. Frontend — [client/src/features/overtime/OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx)
1. **Mở khóa đầy đủ các trường trong `OvertimeFormModal` và `DeductCompOffModal` khi sửa (`editingItem`):**
   - Cho phép tải `empList` cả khi đang sửa (`enabled: open`) để dùng `OvertimeEmployeePicker` ở chế độ `mode="single"` → đổi được nhân sự ngay trong popup sửa (có sẵn bộ lọc bộ phận + tìm kiếm).
   - Bỏ `disabled={Boolean(editingItem)}` trên ô **Ngày tăng ca / Ngày trừ bù** → sửa được ngày tháng năm trực tiếp.
   - Gửi đầy đủ `employeeId`, `workDate`, `startTime`/`endTime` (hoặc `hours`), `reason` lên `PATCH /api/v1/overtime/:id`.
2. **Thêm hộp thoại xác nhận trước khi Xóa phiếu:**
   - Thay vì bấm icon thùng rác là xóa ngay lập tức (dễ bấm nhầm), mở Modal xác nhận ngắn gọn hiển thị rõ: **Loại phiếu**, **Nhân sự**, **Ngày**, **Số giờ** và cảnh báo quỹ bù giờ sẽ tự động tính lại sau khi xóa.
3. **Làm mới cache đầy đủ sau Sửa / Xóa:**
   - Gọi `invalidateAll()` (bao gồm `['overtime-records']`, `['overtime-summary']`, `['overtime-calendar']`, `['employees-for-overtime']`) để bảng chi tiết, bảng tổng hợp, lịch tăng ca và quỹ bù giờ cập nhật ngay lập tức.

---

## 3. Phạm vi file thay đổi
- **Backend:** [server/src/modules/overtime/overtime.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/overtime/overtime.routes.ts)
- **Frontend:** [client/src/features/overtime/OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx)
- **Database:** Không cần migration schema.

---

## 4. Kế hoạch kiểm thử
1. **Build & Unit tests:**
   - `npm run build` và `npm test` trong `server` (0 lỗi, toàn bộ unit tests pass).
   - `npm run build` trong `client` (0 lỗi TypeScript / Vite).
2. **Kiểm thử chức năng:**
   - **Bộ lọc Bộ phận:** Lọc theo bộ phận → `Chọn tất cả` → đổi bộ phận chọn thêm → kết hợp ô tìm kiếm.
   - **Sửa phiếu (tài khoản thường & Admin/HCNS):**
     - Đổi **ngày** phiếu tăng ca / trừ bù → cập nhật đúng ngày, đúng tuần, hiển thị đúng ô trên Lịch tăng ca & nghỉ bù.
     - Đổi **nhân sự** phiếu đã duyệt → quỹ bù giờ nhân sự cũ được hoàn lại, nhân sự mới được cộng/trừ đúng.
     - Đổi **khung giờ / số giờ** → quỹ bù giờ tính lại đúng, vẫn chặn trùng giờ.
   - **Xóa phiếu (tài khoản thường & Admin/HCNS):**
     - Bấm xóa → hiện modal xác nhận → xác nhận xóa → phiếu biến mất, quỹ bù giờ tự động hoàn lại chính xác.
     - Kiểm tra kỳ đã khóa (`isLocked = true`) vẫn chặn sửa/xóa đúng quy chế.
     - Kiểm tra tài khoản bộ phận A không thể sửa/xóa hoặc đổi nhân sự sang bộ phận B.
