# 18. Kế Hoạch Nâng Cấp: Bảng Tổng Hợp Giờ Tăng Ca, Duyệt Tăng Ca Hàng Loạt & Nghỉ Bù Giờ (NBG) Theo Quỹ Tăng Ca (Giao Cho Hydrogen)

Tài liệu này mô tả chi tiết kế hoạch và danh sách task (`Task 18.1` → `Task 18.7`) để **Hydrogen** nâng cấp liên thông giữa **Phân hệ Tăng ca (`Overtime`)** và **Lịch chia ca / Nghỉ bù giờ (`NBG`)**:

1. **Thêm Tab Bảng tổng hợp giờ tăng ca theo nhân sự** trong module Tăng ca (tổng hợp theo tháng/năm, phân tách hệ số & hình thức, xuất Excel cuối tháng).
2. **Duyệt tăng ca hàng loạt** (chọn checkbox nhiều nhân sự / nhiều phiếu chờ duyệt để HCNS/Admin duyệt hoặc từ chối 1 lần).
3. **Nâng cấp chọn `NBG` (Nghỉ bù giờ) trên Lịch chia ca tuần**: Cho chọn **số giờ nghỉ bù** + **buổi nghỉ bù** (Sáng / Chiều / Cả ngày), đồng thời hiển thị trực tiếp **số giờ nghỉ bù còn lại** tính từ dữ liệu tăng ca của nhân sự đó và tự động trừ quỹ khi HCNS duyệt.

---

## 1. Thiết Kế Dữ Liệu & Quy Tắc Nghiệp Vụ

### 1.1. Mở rộng bảng `LeaveRequest` cho Nghỉ bù giờ (`NBG`)
Trong `server/prisma/schema.prisma`, bổ sung 2 trường tùy chọn vào model `LeaveRequest`:
```prisma
  compOffHours   Decimal? @map("comp_off_hours") @db.Decimal(4, 1) // VD: 1.0, 2.0, 4.0, 8.0
  compOffSession String?  @map("comp_off_session") @db.VarChar(20) // "MORNING" | "AFTERNOON" | "FULL_DAY"
```
- Quy tắc tính quỹ giờ nghỉ bù khả dụng của 1 nhân sự (`getEmployeeCompOffSummary(employeeId)`):
  - `earnedApprovedHours`: Tổng `hours` của `OvertimeRecord` có `status = 'APPROVED'` và `compensationType = 'COMP_OFF'`.
  - `earnedPendingHours`: Tổng `hours` của `OvertimeRecord` có `status = 'PENDING_HR'` và `compensationType = 'COMP_OFF'` *(chỉ để hiển thị tham khảo, chưa cộng vào quỹ khả dụng)*.
  - `usedApprovedHours`: Tổng `compOffHours` của `LeaveRequest` có `requestedShiftCode = 'NBG'` và `status = 'APPROVED'`.
  - `usedPendingHours`: Tổng `compOffHours` của `LeaveRequest` có `requestedShiftCode = 'NBG'` và `status IN ('PENDING_DEPT_MANAGER', 'PENDING_HR')`.
  - `currentBalance`: Giá trị `Number(employee.compOffBalance)` (được cập nhật đồng bộ khi duyệt/xóa tăng ca `COMP_OFF` và khi duyệt đơn `NBG`).
  - `availableHours`: `Math.max(0, round2(currentBalance - usedPendingHours))` *(số giờ còn có thể đăng ký nghỉ bù ngay lúc này)*.
- Khi tạo đơn `NBG`:
  - Bắt buộc nhập `compOffHours` (`0.5` → `8.0` giờ) và `compOffSession` (`MORNING` = Buổi sáng, `AFTERNOON` = Buổi chiều, `FULL_DAY` = Cả ngày).
  - Kiểm tra `compOffHours <= availableHours` (nếu vượt quỹ → báo lỗi rõ ràng số giờ còn lại).
- Khi HCNS duyệt đơn `NBG` (hoặc HCNS/Admin áp dụng ngay):
  - Trong `prisma.$transaction`, trừ `compOffHours` khỏi `Employee.compOffBalance` (`decrement`).
  - Ghi rõ vào `DailySchedule.cellNote`: `NBG {hours}h ({Buổi}) — {reason}`.

### 1.2. Duyệt tăng ca hàng loạt (`Batch Approve / Batch Reject`)
- Chỉ `ADMIN` và `HR_MANAGER` (`requireAdminOrHR`) được sử dụng.
- Khi duyệt hàng loạt `N` phiếu `PENDING_HR`:
  - Thực hiện trong 1 `prisma.$transaction`: cập nhật toàn bộ phiếu hợp lệ sang `APPROVED`, đồng thời **cộng dồn giờ theo từng `employeeId`** cho các phiếu có `compensationType === 'COMP_OFF'` để cộng `Employee.compOffBalance` chính xác (không bị sót nếu 1 nhân sự có nhiều phiếu được duyệt cùng lượt).

### 1.3. Bảng tổng hợp giờ tăng ca cuối tháng theo nhân viên
- Tổng hợp theo từng nhân sự trong kỳ (`month = 1..12` hoặc `0` = cả năm) thuộc phạm vi bộ phận:
  - `approvedCount`, `pendingCount`
  - `hours15x`, `hours20x`, `hours30x` (phân loại theo `multiplier`)
  - `compOffHours` (giờ duyệt `COMP_OFF`), `paidOtHours` (giờ duyệt `PAID_OT`), `totalApprovedHours`
  - `pendingHours` (giờ chờ HCNS duyệt)
  - `usedCompOffHoursInPeriod` (giờ `NBG` đã duyệt trong kỳ)
  - `remainingCompOffBalance` (quỹ giờ nghỉ bù còn lại hiện tại trên `Employee.compOffBalance`)

---

## 2. Danh Sách Task Chi Tiết Cho Hydrogen (`Task 18.1` → `Task 18.7`)

### Task 18.1: Cập Nhật Schema Prisma & Đồng Bộ Database
- [ ] Thêm `compOffHours Decimal? @map("comp_off_hours") @db.Decimal(4, 1)` và `compOffSession String? @map("comp_off_session") @db.VarChar(20)` vào model `LeaveRequest` trong `server/prisma/schema.prisma`.
- [ ] Chạy `npm run db:push` và `npm --workspace server run prisma:generate`.

### Task 18.2: Backend — API Bảng Tổng Hợp Tăng Ca, Quỹ Nghỉ Bù & Duyệt Hàng Loạt (`server/src/modules/overtime/`)
- [ ] Tạo helper `aggregateOvertimeByEmployee` trong `server/src/modules/overtime/overtime.util.ts` (hàm pure dễ viết unit test) để gom nhóm giờ tăng ca theo nhân sự (`hours15x`, `hours20x`, `hours30x`, `compOffHours`, `paidOtHours`, `totalApprovedHours`, `pendingHours`) và gom nhóm `compOffIncrementByEmp` cho duyệt hàng loạt.
- [ ] Cập nhật `server/src/modules/overtime/overtime.routes.ts` bổ sung 4 endpoint:
  1. **`GET /api/v1/overtime/summary`**:
     - Query: `year` (default `2027`), `month` (`0..12`), `departmentId` (scoped qua `resolveScopedDepartmentId`), `onlyWithActivity` (`true|false`), `search`.
     - Trả về danh sách nhân sự nhóm theo bộ phận (`departments[]` với `employees[]` và `deptTotals`) + `companyTotals`, gồm đầy đủ: số lượt tăng ca, giờ `1.5x / 2.0x / 3.0x`, giờ `COMP_OFF`, giờ `PAID_OT`, tổng giờ đã duyệt, giờ chờ duyệt, giờ `NBG` đã dùng trong kỳ, và `remainingCompOffBalance`.
  2. **`GET /api/v1/overtime/comp-off-balance/:employeeId`**:
     - Kiểm tra quyền truy cập bộ phận qua `resolveScopedDepartmentId(req, employee.departmentId)`.
     - Trả về: `{ employeeId, employeeCode, fullName, currentBalance, earnedApprovedHours, earnedPendingHours, usedApprovedHours, usedPendingHours, availableHours }`.
  3. **`POST /api/v1/overtime/batch-approve`** (`requireAdminOrHR`):
     - Zod schema: `{ ids: z.array(z.string().uuid()).min(1).max(100), reviewNote?: string }`.
     - Chạy trong `prisma.$transaction`: cập nhật các phiếu `PENDING_HR` sang `APPROVED`, cộng `compOffBalance` gộp theo từng `employeeId` cho các phiếu `COMP_OFF`, trả về `{ approvedCount, skippedCount, totalHoursApproved }`.
  4. **`POST /api/v1/overtime/batch-reject`** (`requireAdminOrHR`):
     - Zod schema: `{ ids: z.array(z.string().uuid()).min(1).max(100), reviewNote: z.string().trim().min(3).max(255) }`.
     - Cập nhật hàng loạt các phiếu `PENDING_HR` sang `REJECTED`.
- [ ] Nâng cấp **`GET /api/v1/overtime/export`**:
  - Giữ **Sheet 1 (`Chi tiết tăng ca`)** và bổ sung **Sheet 2 (`Tổng hợp theo nhân sự`)** với đầy đủ các cột tổng hợp cuối tháng (`STT`, `Mã NV`, `Họ và tên`, `Bộ phận`, `Chức vụ`, `Số lượt`, `Giờ 1.5x`, `Giờ 2.0x`, `Giờ 3.0x`, `Quy đổi nghỉ bù`, `Tính công OT`, `Tổng giờ duyệt`, `NBG đã dùng`, `Quỹ giờ bù còn lại`) kèm dòng Cộng cuối bảng có công thức `SUM` sống.

### Task 18.3: Backend — Nâng Cấp Luồng Tạo & Duyệt Đơn `NBG` Trong `leave-requests.routes.ts`
- [ ] Cập nhật `createLeaveRequestSchema` trong `server/src/modules/leave-requests/leave-requests.routes.ts`:
  - Thêm `compOffHours: z.coerce.number().min(0.5).max(12).optional().nullable()` và `compOffSession: z.enum(['MORNING', 'AFTERNOON', 'FULL_DAY']).optional().nullable()`.
- [ ] Tại `POST /api/v1/leave-requests`:
  - Nếu `canonicalCode.toUpperCase() === 'NBG'`:
    - Bắt buộc có `compOffHours` và `compOffSession`.
    - Tính tổng `usedPendingHours` từ các đơn `NBG` đang chờ duyệt của nhân sự đó.
    - Kiểm tra `compOffHours <= Math.max(0, Number(employee.compOffBalance) - usedPendingHours)`; nếu vượt → throw `Errors.validation(...)` ghi rõ số giờ khả dụng hiện có.
    - Lưu `compOffHours` và `compOffSession` vào `LeaveRequest`.
    - Nếu `applyImmediately && isPrivileged`: trừ `compOffHours` khỏi `Employee.compOffBalance` trong cùng `prisma.$transaction`, và lưu `cellNote` kèm thông tin giờ + buổi (`NBG 4h (Buổi chiều) — ...`).
- [ ] Tại `PATCH /api/v1/leave-requests/:id/hr-approve`:
  - Nếu `existing.requestedShiftCode.toUpperCase() === 'NBG'` và `existing.compOffHours` > 0:
    - Kiểm tra đủ `employee.compOffBalance >= existing.compOffHours` (hoặc cảnh báo rõ nếu không đủ).
    - Trừ `existing.compOffHours` khỏi `Employee.compOffBalance` trong cùng `prisma.$transaction`.
    - Ghi `cellNote` và `ScheduleAuditLog.summary` có đầy đủ số giờ và buổi nghỉ bù.
- [ ] Cập nhật `serializeLeaveRequest` trả thêm `compOffHours: lr.compOffHours ? Number(lr.compOffHours) : null` và `compOffSession: lr.compOffSession ?? null`.
- [ ] Cập nhật `server/src/modules/schedules/schedules.routes.ts` (`GET /schedules/weekly`) trả thêm `compOffHours` & `compOffSession` trong `pendingLeaves` và `approvedLeaves` để tooltip trên ô lịch hiển thị đầy đủ!

### Task 18.4: Frontend — Nâng Cấp Modal `NBG` Trên Lịch Chia Ca (`LeaveReasonModal.tsx`) & Hiển Thị Duyệt Nghỉ
- [ ] Cập nhật `client/src/types/index.ts`:
  - Thêm `CompOffSession = 'MORNING' | 'AFTERNOON' | 'FULL_DAY'`, `EmployeeCompOffBalance`, `OvertimeSummaryRow`, `OvertimeSummaryResponse`.
  - Thêm `compOffHours?: number | null`, `compOffSession?: CompOffSession | null` vào `LeaveRequestItem`, `PendingLeaveCell`, `ApprovedLeaveCell`.
- [ ] Cập nhật `client/src/components/schedule/LeaveReasonModal.tsx`:
  - Phát hiện `isNbg = target?.shiftCode.toUpperCase() === 'NBG'`.
  - Khi `isNbg === true`:
    - Dùng `useQuery` gọi `GET /overtime/comp-off-balance/${target.employeeId}` để hiển thị hộp **Quỹ giờ nghỉ bù từ tăng ca**:
      - `Tích lũy từ tăng ca đã duyệt: X.Xh` *(+ chờ duyệt nếu có)*
      - `Đã dùng / Đang chờ duyệt nghỉ bù: Y.Yh`
      - **`Số giờ nghỉ bù còn lại khả dụng: Z.Zh`** (màu xanh đậm nếu đủ, màu đỏ nếu `<= 0` hoặc `< compOffHours` đang chọn).
    - Hiển thị bộ chọn **Số giờ nghỉ bù**: các nút bấm nhanh `1h`, `2h`, `3h`, `4h`, `8h` + ô nhập số tùy chỉnh (bước `0.5`).
    - Hiển thị bộ chọn **Buổi nghỉ bù**: 3 nút toggle trực quan **`Buổi sáng`**, **`Buổi chiều`**, **`Cả ngày (8h)`** (chọn `8h` tự chọn `Cả ngày`, chọn `<= 4h` tự chuyển về `Buổi sáng`/`Buổi chiều`).
    - Chặn nút Gửi khi `compOffHours > availableHours` kèm thông báo đỏ rõ ràng.
    - Gửi kèm `compOffHours` và `compOffSession` lên `POST /leave-requests`, và invalidate thêm `['overtime-summary']`, `['comp-off-balance']`, `['employees']`.
- [ ] Cập nhật `client/src/features/leave-approvals/LeaveApprovalsPage.tsx` và `client/src/components/schedule/ShiftCellEditor.tsx`:
  - Hiển thị thêm badge **`4h · Buổi chiều`** cạnh mã `NBG` trên thẻ đơn xin nghỉ và trong tooltip ô lịch tuần!

### Task 18.5: Frontend — Thêm Tab "Bảng Tổng Hợp Giờ Tăng Ca" & "Duyệt Tăng Ca Hàng Loạt" (`OvertimePage.tsx`)
- [ ] Cập nhật `client/src/features/overtime/OvertimePage.tsx`:
  - **2 Tab chính**:
    1. **`Phiếu tăng ca chi tiết`** (`DETAIL`):
       - Với `isAdminOrHR`: thêm cột checkbox đầu dòng (bật với dòng `PENDING_HR`) + checkbox chọn tất cả ở header bảng.
       - Khi có `selectedIds.length > 0`: hiển thị thanh **Hành động hàng loạt** (`Đã chọn N phiếu (X.Xh)` + nút **`Duyệt hàng loạt (N)`** + nút **`Từ chối hàng loạt (N)`** + nút **`Bỏ chọn`**).
       - Modal từ chối hỗ trợ cả từ chối 1 phiếu và từ chối hàng loạt nhiều phiếu cùng 1 lý do.
    2. **`Bảng tổng hợp giờ tăng ca`** (`SUMMARY`):
       - Gọi `GET /overtime/summary` theo đúng bộ lọc `year`, `month`, `departmentId`, `search` + checkbox `Chỉ hiện nhân sự có phát sinh tăng ca / còn quỹ bù`.
       - Hiển thị bảng nhóm theo từng bộ phận (giống phong cách `ReportsPage` / `LeaveLedgerPage`):
         - Cột: `STT`, `Mã NV`, `Họ và tên`, `Chức vụ`, `Số lượt`, `1.5x (h)`, `2.0x (h)`, `3.0x (h)`, `Quy đổi nghỉ bù (h)`, `Tính công OT (h)`, **`Tổng giờ duyệt`**, `Chờ duyệt`, `NBG đã dùng`, **`Quỹ bù còn lại`**.
       - Dòng Cộng từng bộ phận + Tổng toàn công ty ở cuối bảng.
       - Bấm vào tên nhân sự hoặc nút `Xem phiếu` để nhảy sang Tab 1 lọc sẵn theo tên nhân sự đó.
  - Nút **`Xuất Excel`** tải file 2 sheet (`Chi tiết tăng ca` + `Tổng hợp theo nhân sự`).

### Task 18.6: Tích Hợp Trường Mới Vào Backup & Restore
- [ ] Kiểm tra `server/src/modules/backup/backup.service.ts` (hiện `LeaveRequest` chưa cần restore riêng hay nếu có mở rộng sau này vẫn tương thích); đảm bảo các bảng `overtimeRecords` & `employees.compOffBalance` vẫn backup/restore đầy đủ.

### Task 18.7: Unit Test & Kiểm Thử Toàn Diện
- [ ] Bổ sung test trong `server/src/modules/overtime/overtime.util.test.ts`:
  1. Kiểm tra `aggregateOvertimeByEmployee` cộng đúng giờ theo từng hệ số `1.5x / 2.0x / 3.0x`, phân tách đúng `COMP_OFF` vs `PAID_OT`, và tách riêng `pendingHours`.
  2. Kiểm tra tính cộng dồn `compOffIncrementByEmp` khi duyệt hàng loạt nhiều phiếu của cùng 1 nhân sự (chỉ cộng `COMP_OFF`, bỏ qua `PAID_OT`).
- [ ] Chạy toàn bộ bộ lệnh kiểm tra:
  - `npm run db:push`
  - `.\node_modules\.bin\tsc.cmd --noEmit -p api/tsconfig.json`
  - `npm run build`
  - `npm test`
  Đảm bảo **0 lỗi TypeScript, build thành công, 100% test pass**.

---

## 3. Definition of Done (Tiêu Chí Nghiệm Thu)

- [ ] Module Tăng ca có 2 tab rõ ràng: **Phiếu tăng ca chi tiết** và **Bảng tổng hợp giờ tăng ca** (cuối tháng tổng hợp theo từng nhân sự, tách hệ số `1.5x/2.0x/3.0x`, `COMP_OFF`/`PAID_OT`, `NBG đã dùng`, `Quỹ giờ bù còn lại`) + xuất Excel 2 sheet.
- [ ] HCNS/Admin chọn checkbox nhiều dòng (hoặc Chọn tất cả chờ duyệt) để **Duyệt hàng loạt** hoặc **Từ chối hàng loạt**, tự động cộng đúng `compOffBalance` cho từng nhân sự.
- [ ] Khi chọn `NBG` trên **Lịch chia ca tuần**, popup hiển thị ngay **số giờ nghỉ bù còn lại** của nhân sự đó (tính từ tăng ca đã duyệt), cho chọn **số giờ nghỉ bù** và **buổi nghỉ bù** (Sáng / Chiều / Cả ngày), chặn vượt quỹ và tự trừ quỹ khi HCNS duyệt.
- [ ] `tsc`, `npm run build`, `npm test` đạt **0 lỗi, 100% pass**.
