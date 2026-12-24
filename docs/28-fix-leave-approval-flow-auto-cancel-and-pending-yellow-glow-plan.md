# Kế hoạch 28: Sửa lỗi Quy trình Duyệt nghỉ bắt buộc, Tự động Hủy nghỉ khi đổi sang ca đi làm & Viền vàng đậm phát sáng cho ô Chờ duyệt

> **Mục tiêu**: Khắc phục triệt để 3 lỗi nghiệp vụ & hiển thị nghiêm trọng trên Lịch chia ca tuần và Duyệt đơn nghỉ mà người dùng vừa phát hiện.

---

## 1. Tóm tắt nguyên nhân gốc (Root Causes)

1. **Tài khoản HCNS / Admin chọn lịch nghỉ đang bị tự động duyệt ngay (tích `✓` luôn)**:
   - Ở [LeaveReasonModal.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/components/schedule/LeaveReasonModal.tsx#L49), `applyImmediately` mặc định bật `true` khi `isPrivileged` (`HR_MANAGER` / `ADMIN`).
   - Ở [leave-requests.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/leave-requests/leave-requests.routes.ts#L679), `POST /api/v1/leave-requests` cho phép tạo thẳng `status = 'APPROVED'` và ghi ngay vào `DailySchedule` mà không qua bước bấm duyệt.
2. **Đổi ô đã duyệt nghỉ sang ca đi làm (`HC`, `A`, `B`...) nhưng đơn nghỉ không bị hủy → ô vẫn xanh và có tích `✓` (như ảnh chụp `Nguyễn Nhật Minh` ngày `02/01`)**:
   - Ở [schedules.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/schedules/schedules.routes.ts#L830), khi `PUT /schedules/cell` (hoặc `row-fill`, `bulk-fill`, `batch-cells`) ghi đè `HC` hoặc xóa ô, Backend **không hủy** bản ghi `LeaveRequest` (`APPROVED` / `PENDING_*`) tương ứng trong DB và **không hoàn lại `compOffBalance`** nếu đơn bị hủy là `NBG`.
   - `GET /schedules/weekly` vẫn trả về `approvedLeaves[date]` bất kể `DailySchedule` đã đổi sang `HC`.
   - Ở [SchedulesPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/schedules/SchedulesPage.tsx#L215), optimistic update (`onMutate`) không xóa `approvedLeaves[workDate]` / `pendingLeaves[workDate]`.
   - Ở [ShiftCellEditor.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/components/schedule/ShiftCellEditor.tsx#L285), điều kiện tô màu `approvedLeave` không kiểm tra `!entry.isWorking`, nên ô `HC` vẫn bị phủ nền xanh + dấu `✓`.
3. **Ô chờ duyệt hiện đang tô nền đỏ (`bg-red-600`) thay vì sáng viền vàng đậm**:
   - Ở [ShiftCellEditor.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/components/schedule/ShiftCellEditor.tsx#L284) và thanh chú thích của [SchedulesPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/schedules/SchedulesPage.tsx#L737).

---

## 2. Kế hoạch sửa chi tiết từng bước cho Helium

### Bước 1: Bắt buộc mọi đơn nghỉ (trừ `NT`) đều phải qua bước Duyệt của HCNS / Admin (kể cả khi chính HCNS / Admin tạo)
1. **Backend — [server/src/modules/leave-requests/leave-requests.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/leave-requests/leave-requests.routes.ts)**:
   - Tại `POST /api/v1/leave-requests`: **loại bỏ nhánh tự động duyệt ngay (`canImmediateApprove`)**. Mọi đơn nghỉ (kể cả do `ADMIN` hay `HR_MANAGER` tạo) đều bắt buộc tạo ở trạng thái **`PENDING_HR`** (*Chờ HCNS/Admin duyệt*), chưa ghi đè lên `DailySchedule` và chưa tích `✓`.
   - Chỉ khi tài khoản có quyền `leave_requests.hr_confirm` (`HR_MANAGER` / `ADMIN`) bấm **"Xác nhận duyệt"** tại `PATCH /leave-requests/:id/approve` hoặc `POST /leave-requests/batch-approve` thì đơn mới chuyển thành **`APPROVED`**, ghi chính thức lên `DailySchedule`, trừ quỹ bù giờ (nếu `NBG`), và hiển thị dấu tích `✓`.
   - Sửa câu thông báo khóa tuần cũ ở dòng ~608 từ *"sau Chủ Nhật"* → *"từ Thứ 3 tuần sau"*.
2. **Backend — [server/src/modules/schedules/schedules.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/schedules/schedules.routes.ts)**:
   - Tại `PUT /cell`, `POST /batch-cells`, `POST /row-fill`, `POST /bulk-fill`: chặn ghi thẳng mọi mã nghỉ cần duyệt (khác `NT`) đối với **tất cả các vai trò** (kể cả `HR_MANAGER` / `ADMIN`) — chỉ cho phép cập nhật ghi chú ô (`isNoteOnlySameShift`) trên ô nghỉ đã tồn tại. Mọi thay đổi mã nghỉ đều phải đi qua `POST /leave-requests` → duyệt tại trang Duyệt.
3. **Frontend — [client/src/components/schedule/LeaveReasonModal.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/components/schedule/LeaveReasonModal.tsx)**:
   - Gỡ bỏ checkbox *"Duyệt & ghi nhận chính thức ngay lập tức"* và luôn gửi `applyImmediately: false`.
   - Cập nhật thông báo rõ ràng trong modal: *"Mọi lịch nghỉ (trừ NT) đều sẽ vào danh sách **Chờ HCNS/Admin duyệt**. Sau khi được duyệt mới ghi nhận chính thức và hiển thị dấu tích ✓."*
   - Nút submit luôn là **"Gửi đơn chờ duyệt"**.

---

### Bước 2: Tự động Hủy đơn nghỉ (và hoàn quỹ NBG nếu có) khi đổi ô sang ca đi làm hoặc xóa ô
1. **Backend — Tạo helper dùng chung [server/src/utils/leaveCancel.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/leaveCancel.util.ts)**:
   - Hàm `cancelActiveLeaveRequestsForCells(tx, cells, params)`:
     - Tìm tất cả `LeaveRequest` có `(employeeId, workDate)` nằm trong danh sách và `status ∈ ['PENDING_DEPT_MANAGER', 'PENDING_HR', 'APPROVED']`.
     - Chuyển tất cả sang `status = 'CANCELLED'`, ghi chú lý do: `"Tự động hủy do đổi lịch sang <newShiftCode / Trống>"`.
     - Với những đơn có `status === 'APPROVED'` và `requestedShiftCode === 'NBG'` và `compOffHours > 0`: **tự động cộng hoàn lại `compOffHours`** vào `Employee.compOffBalance` trong cùng transaction!
     - Trả về danh sách các đơn đã hủy để caller ghi `HrNotification` (`LEAVE_CANCELLED`) & `SystemLog`.
2. **Backend — Tích hợp vào [server/src/modules/schedules/schedules.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/schedules/schedules.routes.ts)**:
   - `PUT /cell`:
     - Khi **xóa ô** (`shiftCode === ''`) hoặc **đổi sang ca đi làm / `NT`** (bất kỳ mã nào khác với mã nghỉ hiện có, trừ trường hợp chỉ sửa ghi chú `isNoteOnlySameShift`): chạy `cancelActiveLeaveRequestsForCells` bên trong `prisma.$transaction`, đồng thời ghi thông báo hủy lịch nghỉ nếu có đơn bị hủy.
     - Trả về thêm `cancelledLeaveCount` trong response JSON để Frontend báo toast rõ ràng (VD: *"Đã đổi sang HC và tự động hủy đơn nghỉ đã duyệt trước đó."*).
   - `POST /batch-cells`, `POST /row-fill` (`CLEAR_ROW` / `FILL_SHIFT_PATTERN` / `COPY_PREVIOUS_WEEK`), `POST /bulk-fill` (`CLEAR_WEEK` / `overwriteExisting`): cũng gọi `cancelActiveLeaveRequestsForCells` cho các ô bị ghi đè/xóa.
   - `GET /weekly`: thêm lớp phòng vệ khi gắn `approvedByEmpDate` vào response — **chỉ gắn `approvedLeave` khi ô `DailySchedule` ngày đó đang tồn tại, là mã nghỉ (`!entry.isWorking`) và khớp `requestedShiftCode`** (đảm bảo dữ liệu cũ còn sót trong DB cũng KHÔNG BAO GIỜ hiển thị tích `✓` trên ô `HC`!).
3. **Frontend — [client/src/features/schedules/SchedulesPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/schedules/SchedulesPage.tsx)**:
   - Trong `cellMutation.onMutate` và `rowFillMutation.onMutate`: khi đổi sang ca đi làm / `NT` / xóa ô, lập tức xóa `emp.approvedLeaves[workDate]` và `emp.pendingLeaves[workDate]` để ô mất màu xanh & dấu `✓` trong `0ms`.
   - Trong `cellMutation.onSuccess`: nếu `res.cancelledLeaveCount > 0`, hiển thị toast thông báo đã tự động hủy đơn nghỉ cũ; đồng thời invalidate `['leave-requests']`, `['leave-requests-badge']`, `['leave-ledger']`, `['comp-off-balance']`, `['hr-notifications']`.
4. **Frontend — [client/src/components/schedule/ShiftCellEditor.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/components/schedule/ShiftCellEditor.tsx)**:
   - Phòng vệ hiển thị: `const effectiveApprovedLeave = approvedLeave && entry && !entry.isWorking ? approvedLeave : undefined;` → tuyệt đối không bao giờ tô màu xanh / hiện `✓` trên ô đi làm (`HC`, `A`, `B`, `C`...).

---

### Bước 3: Làm nổi bật ô Chờ duyệt bằng viền vàng đậm phát sáng
1. **CSS — [client/src/index.css](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/index.css)**:
   - Thêm utility class `.pending-leave-glow` với viền vàng đậm sắc nét + hiệu ứng phát sáng dịu (`border-color: #d97706`, `box-shadow: inset 0 0 0 2px #d97706, 0 0 10px rgba(245, 158, 11, 0.72)` kèm `@keyframes` pulse nhẹ quanh viền vàng đậm để nổi bật ngay khi nhìn vào bảng).
2. **Component — [client/src/components/schedule/ShiftCellEditor.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/components/schedule/ShiftCellEditor.tsx)**:
   - Đổi style ô `pendingLeave` từ nền đỏ (`bg-red-600`) sang:
     - Nền vàng kem sáng (`bg-amber-50 text-amber-950 font-bold hover:bg-amber-100`) kết hợp `.pending-leave-glow` (viền vàng đậm `#d97706` phát sáng xung quanh ô, `z-[2]` để viền sáng không bị che bởi ô kề cạnh).
     - Nhãn góc trên trái đổi sang nền vàng đậm (`bg-amber-600 text-white`): **`Chờ duyệt`**.
3. **Legend — [client/src/features/schedules/SchedulesPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/schedules/SchedulesPage.tsx)**:
   - Đổi biểu tượng chú thích *"Chờ duyệt nghỉ"* trên thanh trạng thái sang ô vuông viền vàng đậm phát sáng (`border-2 border-amber-500 bg-amber-100 shadow-[0_0_6px_rgba(245,158,11,0.75)]`) cho đồng bộ 100%.

---

### Bước 4: Kiểm thử & Xác minh
1. Bổ sung unit test cho `cancelActiveLeaveRequestsForCells` (hủy đơn `PENDING` & `APPROVED`, hoàn `compOffBalance` khi hủy `APPROVED NBG`, không hoàn khi hủy `PENDING NBG`).
2. Chạy đầy đủ:
   - `npm --workspace server run build` → 0 lỗi
   - `npm --workspace server run test` → 100% pass
   - `npm --workspace client run build` → 0 lỗi
3. Checklist kiểm thử tay sau khi triển khai:
   - [ ] Dùng tài khoản **Admin** hoặc **HCNS** chọn `NP` / `NL` trên lịch tuần → ô hiện **viền vàng đậm phát sáng** + nhãn `Chờ duyệt`, chưa tích `✓`.
   - [ ] Sang trang **Duyệt & TB lịch** bấm **Xác nhận duyệt (HCNS)** → ô trên lịch tuần chuyển sang **đã duyệt có tích `✓`**.
   - [ ] Bấm lại ô vừa được duyệt nghỉ và đổi sang **`HC`** (hoặc xóa ô) → đơn nghỉ tự động chuyển thành **`CANCELLED`**, ô chuyển ngay sang nền trắng `HC`, **mất hoàn toàn nền xanh & dấu tích `✓`**, quỹ giờ bù (nếu là `NBG`) được hoàn lại đầy đủ.
