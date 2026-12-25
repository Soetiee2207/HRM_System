# Kế hoạch 30: Duyệt ngay đơn nghỉ & chỉnh sửa trên bảng lịch làm việc (giữ nguyên thông báo)

## 1. Mục tiêu
- **Bỏ bước chờ Admin / Phòng HCNS duyệt** đối với các đơn nghỉ và chỉnh sửa trên bảng lịch làm việc tuần: khi người dùng có quyền thao tác (Trưởng/Phó bộ phận, HCNS, Admin) chọn mã nghỉ hoặc sửa lịch trên bảng, hệ thống **tự động duyệt (`APPROVED`) và ghi trực tiếp vào `DailySchedule` ngay lập tức**.
- **Giữ nguyên 100% hệ thống thông báo**:
  - Vẫn tạo `HrNotification` (phân tách rõ `LEAVE` / `WORK_SHIFT` / `OVERTIME`) để trang **Duyệt & Thông báo lịch làm việc** nhận đầy đủ lịch sử & badge chưa đọc.
  - Vẫn gửi **Web Push Notification** (non-blocking qua `runInBackground`) và cập nhật **Realtime** cho những tài khoản có quyền nhận thông báo.
  - Vẫn ghi `ScheduleAuditLog` và `SystemLog` để đối chiếu.
- **Giữ nguyên các luật an toàn dữ liệu**:
  - Luật khóa tuần từ **00:00 Thứ 3 tuần sau** (tuần đã khóa chỉ HCNS / Admin / người có quyền `schedules.edit_past_week` được sửa).
  - Luật phân quyền phạm vi bộ phận (`resolveScopedDepartmentId`).
  - Luật mỗi tuần tối đa 1 ngày Nghỉ tuần (`NT`).
  - Luật kiểm tra & **trừ/hoàn quỹ giờ bù (`compOffBalance`)** chính xác khi dùng hoặc hủy/đổi `NBG`.
  - Tự động hủy đơn nghỉ cũ (và hoàn giờ bù nếu là `NBG`) khi ghi đè sang ca làm việc khác hoặc mã nghỉ khác.
- **Trải nghiệm 0ms Optimistic UI**: Bấm xác nhận xong là ô lịch đổi màu & hiện tích `✓` đã duyệt ngay lập tức, không còn viền vàng chờ duyệt đối với đơn tạo mới.

---

## 2. Chi tiết các bước triển khai

### Bước 1 — Backend: Tự động duyệt ngay khi tạo đơn nghỉ (`POST /api/v1/leave-requests`)
**File:** `server/src/modules/leave-requests/leave-requests.routes.ts`

1. **Cập nhật schema `createLeaveRequestSchema`**:
   - Nới lỏng `reason`: cho phép nhập ngắn hoặc để trống (`z.string().trim().max(500).optional().default('')`), nếu trống thì fallback mặc định `"Ghi nhận trên lịch làm việc"`. (Giúp thao tác trên bảng nhanh hơn nhưng vẫn khuyến khích nhập lý do.)
2. **Chuyển luồng `POST /api/v1/leave-requests` sang Tự động duyệt (`APPROVED`) ngay trong 1 `$transaction`**:
   - Vẫn chạy song song (`Promise.all`) lấy `employee` (kèm `department.shiftRules`) và `existingSchedule`, kiểm tra quyền bộ phận, kiểm tra khóa tuần Thứ 3 tuần sau, kiểm tra mã chuẩn của bộ phận.
   - Nếu là `NBG`:
     - Bắt buộc có `compOffHours` (`0.5–12`) và `compOffSession` (`MORNING | AFTERNOON | FULL_DAY`).
     - Kiểm tra `availableHours` (tính cả trường hợp ô cũ cùng ngày đang là `NBG` sẽ được hoàn lại trước khi trừ mới, để đổi số giờ `NBG` trong cùng 1 ngày không bị báo thiếu giả).
   - Bên trong `prisma.$transaction(async (tx) => ...)`:
     1. Gọi `cancelActiveLeaveRequestsForCells(tx, [{ employeeId, workDate: workDateObj, newShiftCode: canonicalCode }], { cancelledById: req.user!.id, notePrefix: 'Thay thế bởi đơn nghỉ mới' })` để tự động hủy mọi đơn nghỉ active cũ (kể cả hoàn `compOffBalance` nếu đơn cũ là `APPROVED` `NBG`).
     2. Nếu `isNbg`: kiểm tra lại `compOffBalance >= compOffHoursVal` trên bản ghi mới nhất sau bước hoàn quỹ, rồi `tx.employee.update({ data: { compOffBalance: { decrement: compOffHoursVal } } })`.
     3. Tạo `tx.leaveRequest.create(...)` với:
        - `status: 'APPROVED'`
        - `deptReviewedById: req.user!.id`, `deptReviewedAt: now`, `deptReviewNote: 'Tự động duyệt khi ghi nhận'`
        - `hrReviewedById: req.user!.id`, `hrReviewedAt: now`, `hrReviewNote: 'Tự động duyệt & cập nhật lịch'`
     4. Đánh giá ca bằng `evaluateShift(...)` và `tx.dailySchedule.upsert(...)` ngay lập tức (kèm `cellNote` dạng `"NBG Xh (Buổi...) — lý do"` nếu là NBG hoặc lý do nghỉ).
     5. Ghi `tx.scheduleAuditLog.create(...)` với `action: 'LEAVE_APPROVED'`.
   - Sau transaction (**giữ nguyên thông báo & log non-blocking**):
     - Gọi `createHrNotification(...)`:
       - `category: 'LEAVE'`
       - `eventType: 'LEAVE_APPROVED_BY_MANAGER'`
       - `referenceType: 'LeaveRequest'`, `referenceId: created.id`
       - `title: "${dept.code}: ${actorLabel} đã ghi nhận nghỉ ${canonicalCode} cho ${employee.fullName}"`
       - `message: "Ngày ${body.workDate}${nbgSummary} · Lý do: ${finalReason}. Đã tự động duyệt & cập nhật vào lịch."`
     - Gọi `recordSystemLog(...)` với `action: 'AUTO_APPROVE_LEAVE_REQUEST'`.
   - Trả về `201` gồm `leaveRequest` đã serialize kèm `scheduleEntry` vừa upsert để client đồng bộ sạch sẽ.
3. **Tương thích ngược cho các đơn tồn cũ (`PENDING_DEPT_MANAGER` / `PENDING_HR`)**:
   - Trong `approveLeaveToOfficial` và `POST /batch-approve`: gỡ đoạn chặn bắt buộc `canHrConfirm` để bất kỳ tài khoản nào có quyền `leave_requests.approve` (đúng phạm vi bộ phận) đều có thể chốt duyệt nốt các đơn cũ còn tồn trước khi deploy.

---

### Bước 2 — Backend: Cho phép chỉnh sửa mã nghỉ trực tiếp trên bảng lịch (`PUT /cell`, `POST /batch-cells`)
**File:** `server/src/modules/schedules/schedules.routes.ts`

1. **`PUT /api/v1/schedules/cell`**:
   - Thay vì chặn toàn bộ `requiresLeaveApprovalCode(trimmedCode)`:
     - **Chỉ chặn riêng `NBG`** với thông báo rõ: *"Mã NBG cần nhập số giờ & buổi nghỉ bù để trừ quỹ giờ bù"* (client tự mở popup `LeaveReasonModal` khi chọn `NBG`).
     - Các mã nghỉ khác (`NP`, `1/2P`, `NKL`, `NL`, `NBL`, `NBT`, `NỐ`, `NCỐ`, `NBH`, `NTS`, `CĐ`, ...): cho phép ghi thẳng vào `DailySchedule` trong `$transaction`, đồng thời tạo bản ghi `LeaveRequest` với `status: 'APPROVED'` (nếu thuộc nhóm `requiresLeaveApprovalCode`) để lịch sử đơn nghỉ & trang thông báo luôn khớp 100%.
   - **Đảm bảo thông báo vẫn bắn đầy đủ**:
     - Khi `shiftCodeChanged` và là mã nghỉ (`!saved.isWorking`): gọi `createHrNotification` với `category: 'LEAVE'`, `eventType: 'SCHEDULE_LEAVE_SELECTED'` (kể cả trường hợp vừa hủy đơn nghỉ cũ để đổi sang mã nghỉ mới — đảm bảo có thông báo rõ ràng "đổi từ X sang Y").
     - Khi đổi sang ca đi làm (`HC`, `A`, `B`, ...): giữ nguyên cơ chế tự động hủy đơn nghỉ cũ (`cancelActiveLeaveRequestsForCells`) + thông báo `LEAVE_CANCELLED` / `WORK_SHIFT_CHANGED` như hiện tại.
2. **`POST /api/v1/schedules/batch-cells` (Sửa hàng loạt)**:
   - Gỡ bỏ đoạn chặn toàn bộ `requiresLeaveApprovalCode(trimmedCode)`.
   - Chỉ chặn riêng `NBG` trong batch (vì mỗi nhân sự có quỹ giờ bù & số giờ nghỉ riêng).
   - Khi batch áp dụng mã nghỉ (khác `NT`, khác `NBG`):
     - Ghi `DailySchedule` hàng loạt.
     - Tạo bản ghi `LeaveRequest` (`status: 'APPROVED'`, `reason: normalizedNote || 'Ghi nhận hàng loạt trên lịch làm việc'`) hàng loạt trong cùng transaction.
     - Vẫn gọi `createHrNotification` (`category: 'LEAVE'`, `eventType: 'SCHEDULE_LEAVE_SELECTED'`) tổng hợp 1 thông báo cho HCNS/Admin.
3. **`POST /api/v1/schedules/row-fill`**:
   - Giữ an toàn: `COPY_PREVIOUS_WEEK` vẫn bỏ qua các mã nghỉ phép bất thường (`requiresLeaveApprovalCode`) để tránh nhân bản nhầm phép năm/nghỉ ốm của tuần trước sang tuần mới; `FILL_SHIFT_PATTERN` chỉ chặn `NBG`.

---

### Bước 3 — Frontend: Popup lý do nghỉ & 0ms Optimistic Approved trên Lịch làm việc
**Files:**
- `client/src/components/schedule/LeaveReasonModal.tsx`
- `client/src/features/schedules/SchedulesPage.tsx`
- `client/src/components/schedule/ShiftCellEditor.tsx`

1. **`LeaveReasonModal.tsx`**:
   - Đổi tiêu đề:
     - Nếu `NBG`: `"Ghi nhận Nghỉ Bù Giờ (NBG)"`
     - Các mã khác: `"Ghi nhận lịch nghỉ (Duyệt ngay)"`
   - Đổi nút submit thành `"Xác nhận & Lưu lịch"` (màu xanh emerald/primary thay vì màu cảnh báo chờ duyệt).
   - **Cho phép thao tác cực nhanh**:
     - Thêm dãy chip gợi ý lý do nhanh bấm 1 phát điền luôn (VD: `"Nghỉ phép năm"`, `"Việc riêng"`, `"Nghỉ lễ"`, `"Nghỉ ốm"`, `"Nghỉ bù"`).
     - Lý do không bắt buộc dài (cho phép để trống → tự điền `"Ghi nhận trên lịch làm việc"` hoặc nhập tự do).
   - **Đổi Optimistic UI từ `onOptimisticPending` → `onOptimisticApproved`**:
     - Khi bấm xác nhận: đóng modal ngay trong **0ms**, cập nhật thẳng `days[workDate]` bằng `evaluateShiftClient(...)`, gắn `approvedLeaves[workDate]` (hiển thị tích `✓` đã duyệt & đúng màu mã nghỉ ngay lập tức), xóa `pendingLeaves[workDate]` nếu có.
     - Toast thành công: `"Đã ghi nhận & duyệt nghỉ {shiftCode} cho {employeeName}."`
     - Nếu API trả lỗi (VD: thiếu quỹ giờ bù `NBG`, tuần đã khóa): `onOptimisticRollback` khôi phục nguyên trạng ô lịch và hiện toast lỗi.
   - Sau `onSuccess`: invalidate nhẹ các badge (`leave-requests-badge`, `hr-notifications-badge`), đánh dấu `refetchType: 'inactive'` cho `leave-requests`, `hr-notifications`, `leave-ledger`, và invalidate `comp-off-balance` nếu là `NBG`.
2. **`SchedulesPage.tsx`**:
   - Nối `onOptimisticApproved` / `onOptimisticConfirm` / `onOptimisticRollback` vào `LeaveReasonModal` (lưu snapshot `previous` của `weeklyQueryKey` trước khi mutate để rollback chính xác cả `days`, `approvedLeaves`, `pendingLeaves`).
   - Trong `handleApplyBatch` (**Sửa hàng loạt**):
     - Gỡ đoạn chặn `requiresLeaveApprovalClient(code)`; chỉ chặn riêng `NBG` kèm thông báo hướng dẫn chọn trực tiếp từng ô.
     - Bổ sung một số mã nghỉ phổ biến (`NP`, `1/2P`, `NL`, `NBL`, `NKL`) vào gợi ý nhanh của thanh batch.
   - Legend cuối/đầu bảng: chỉ hiển thị mục *"Chờ duyệt (viền vàng)"* nếu tuần đang xem thực sự còn đơn `pendingLeaves` cũ, tránh gây hiểu nhầm quy trình mới.
3. **`ShiftCellEditor.tsx`**:
   - Giữ nguyên logic hiển thị `effectiveApprovedLeave` (tích `✓` khi ô là mã nghỉ đã duyệt) và vẫn giữ hiển thị `pendingLeave` (viền vàng) cho trường hợp tương thích ngược với đơn cũ chưa xử lý.

---

### Bước 4 — Frontend: Cập nhật trang Duyệt & Thông báo lịch làm việc
**File:** `client/src/features/leave-approvals/LeaveApprovalsPage.tsx`

1. Cập nhật `EVENT_LABEL_MAP`:
   - `LEAVE_APPROVED_BY_MANAGER`: `'Ghi nhận & duyệt nghỉ'`
   - `SCHEDULE_LEAVE_SELECTED`: `'Chọn nghỉ trên lịch'`
2. Tối ưu tab mặc định:
   - Nếu không có đơn `PENDING` nào tồn đọng và user có quyền xem thông báo (`canReceiveLeaveNotif`), ưu tiên hiển thị tab **Thông báo nghỉ phép (`LEAVE_NOTIFS`)** hoặc trong tab Quản lý đơn mặc định chuyển sang sub-tab **Đã duyệt (`APPROVED`)** khi `pendingCount === 0` (vẫn giữ sub-tab `Chờ duyệt` khi còn đơn tồn đọng).
3. Đảm bảo badge thông báo trên thanh điều hướng (`AppShell.tsx`) vẫn đếm chuẩn số thông báo chưa đọc (`hr-notifications-badge`) cho cả thông báo nghỉ phép lẫn thay đổi ca làm việc.

---

### Bước 5 — Kiểm thử & Xác minh (Verification)
1. **Unit tests backend**:
   - Kiểm tra `npm --workspace server run test` (hiện 77/77 pass).
   - Bổ sung test case (nếu cần) cho `cancelActiveLeaveRequestsForCells` khi thay thế mã nghỉ cũ bằng mã nghỉ mới (kể cả hoàn quỹ `NBG`).
2. **Build kiểm tra lỗi TypeScript**:
   - `npm --workspace server run build` → 0 errors.
   - `npm --workspace client run build` → 0 errors.
3. **Kịch bản test thủ công (End-to-End)**:
   - Tài khoản Trưởng bộ phận chọn `NP` trên 1 ô → popup mở → bấm xác nhận (hoặc chọn chip lý do) → ô chuyển xanh + có tích `✓` ngay 0ms, không còn viền vàng chờ duyệt.
   - Kiểm tra trang **Thông báo lịch làm việc** (và Web Push nếu đã bật) ở tài khoản HCNS/Admin → nhận được thông báo mới trong mục **Thông báo nghỉ phép**.
   - Tài khoản Trưởng bộ phận chọn `NBG` (4h buổi sáng) → quỹ bù giờ trừ ngay 4h, ô lên lịch `NBG` ngay lập tức; sau đó đổi ô đó sang `HC` → đơn `NBG` tự động hủy và hoàn lại +4h quỹ bù giờ, kèm thông báo hủy nghỉ.
   - Dùng **Sửa hàng loạt** gán `NL` (Nghỉ lễ) cho nhiều nhân sự trong phòng → áp dụng ngay, tự tạo đơn `APPROVED` và gửi 1 thông báo tổng hợp.
   - Thử sửa ô của **tuần đã khóa (từ Thứ 3 tuần sau)** bằng tài khoản Trưởng bộ phận → vẫn bị chặn đúng quy chế.
