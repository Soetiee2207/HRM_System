# Kế hoạch 21: Nâng cấp "Duyệt & Thông báo Lịch làm việc" (Tách riêng Thông báo nghỉ / Ca đi làm + Bộ lọc đầy đủ + UI/UX mượt + Realtime)

## 1. Mục tiêu & Yêu cầu nghiệp vụ
1. **Đổi tên & mở rộng module**: Chuyển mục **Duyệt lịch nghỉ** (`/leave-approvals`) thành **Duyệt & Thông báo Lịch làm việc**.
2. **Thông báo chọn lịch nghỉ (`LEAVE`)**: Khi có người chọn mã nghỉ trên Lịch chia ca tuần (`NT`, `NP`, `NKL`, `NBG`, `NỐ`, `NL`...), gửi đơn xin nghỉ, duyệt/từ chối/hủy đơn nghỉ, hoặc báo nghỉ qua Bot Zalo Caddie → phát sinh thông báo vào khu vực **Thông báo lịch nghỉ**.
3. **Thông báo chọn ca đi làm (`WORK_SHIFT`) — Tách biệt hoàn toàn**: Khi có người chọn ca đi làm (`HC`, `Ca 1`, `Ca 2`...), đổi ca, xóa ca, điền nhanh cả tuần (`row-fill`), hoặc copy/điền chuẩn cả bộ phận (`bulk-fill`) → phát sinh thông báo vào khu vực **Thông báo ca đi làm**, **tách riêng chỗ hiển thị** với Thông báo lịch nghỉ (không gộp chung gây rối).
4. **Đầy đủ bộ lọc & chức năng cơ bản**: Tìm kiếm (tên, mã NV, người thao tác, nội dung), lọc theo bộ phận, khoảng ngày làm việc (`Từ ngày` – `Đến ngày` + nút nhanh `Hôm nay` / `Tuần này`), trạng thái đọc (`Tất cả` / `Chưa đọc` / `Đã đọc`), mã ca/mã nghỉ; đánh dấu đã đọc từng mục & theo từng tab, duyệt nhanh hàng loạt đơn chờ duyệt, nhảy thẳng đến đúng tuần trên Lịch chia ca, phân trang / tải thêm.
5. **UI/UX mượt & Realtime đầy đủ**: Không subtitle rườm rà, optimistic update 0ms khi đánh dấu đã đọc/duyệt đơn, `keepPreviousData` khi lọc để không giật trang, đồng bộ realtime tức thì (0ms giữa các tab qua `BroadcastChannel`, ≤ 3.5s trên máy khác qua `/api/v1/realtime/pulse`).

---

## 2. Kiến trúc dữ liệu & Phân tách thông báo

### 2.1. Cập nhật Schema (`server/prisma/schema.prisma`)
Mở rộng bảng `HrNotification` (`hr_notifications`) với các cột mới (có default/nullable để tương thích 100% dữ liệu cũ):
- `category String @default("LEAVE") @db.VarChar(30)` — Giá trị: `'LEAVE' | 'WORK_SHIFT' | 'OVERTIME'`
- `workDate DateTime? @map("work_date") @db.Date` — Ngày làm việc / ngày nghỉ liên quan
- `shiftCode String? @map("shift_code") @db.VarChar(40)` — Mã ca / mã nghỉ mới (VD: `HC`, `Ca 1`, `NT`, `NP`, `NBG`)
- `oldShiftCode String? @map("old_shift_code") @db.VarChar(40)` — Mã ca cũ trước khi đổi (VD: `HC` → `NP` hoặc `null` → `HC`)
- Bổ sung index phục vụ lọc & đếm unread tốc độ cao:
  - `@@index([category, isRead, createdAt])`
  - `@@index([workDate])`

> **Lưu ý backfill nhẹ**: Sau khi `prisma db push`, chạy 1 câu SQL/script nhỏ cập nhật các bản ghi `hr_notifications` cũ có `reference_type = 'OvertimeRecord'` sang `category = 'OVERTIME'` (các bản ghi cũ còn lại mặc định `'LEAVE'`).

### 2.2. Chuẩn hóa helper `server/src/utils/hrNotification.util.ts`
- Mở rộng `CreateHrNotificationInput`:
  - `category?: 'LEAVE' | 'WORK_SHIFT' | 'OVERTIME'` (tự suy luận nếu không truyền: `referenceType === 'OvertimeRecord' ? 'OVERTIME' : 'LEAVE'`)
  - `eventType`: hỗ trợ đầy đủ:
    - Nhóm `LEAVE`: `'LEAVE_REQUEST_SUBMITTED' | 'LEAVE_APPROVED_BY_MANAGER' | 'LEAVE_REJECTED' | 'LEAVE_CANCELLED' | 'SCHEDULE_LEAVE_SELECTED' | 'SCHEDULE_LEAVE_CLEARED' | 'CADDIE_LEAVE_SUBMITTED' | 'CADDIE_LEAVE_CANCELLED' | 'CADDIE_LEAVE_AMENDED'`
    - Nhóm `WORK_SHIFT`: `'WORK_SHIFT_SELECTED' | 'WORK_SHIFT_CHANGED' | 'WORK_SHIFT_CLEARED' | 'WORK_SHIFT_ROW_FILLED' | 'WORK_SHIFT_BULK_FILLED'`
    - Nhóm `OVERTIME`: `'OVERTIME_APPROVED_BY_MANAGER' | 'OVERTIME_SUBMITTED'`
  - `referenceType`: `'LeaveRequest' | 'OvertimeRecord' | 'DailySchedule' | 'Department'`
  - `workDate?: Date | string | null`
  - `shiftCode?: string | null`
  - `oldShiftCode?: string | null`
- Lưu ý bảo vệ hiệu năng: `createHrNotification` vẫn bắt lỗi không làm hỏng luồng chính.

---

## 3. Các bước triển khai chi tiết (Thực hiện lần lượt)

### Bước 1: Schema DB & Helper Thông báo
- **Files**:
  - `server/prisma/schema.prisma`
  - `server/src/utils/hrNotification.util.ts`
- **Công việc**:
  1. Thêm `category`, `workDate`, `shiftCode`, `oldShiftCode` và 2 index mới vào model `HrNotification`.
  2. Chạy `npx prisma db push` và `npx prisma generate` trong `server/`.
  3. Chạy backfill 1 dòng cập nhật `category = 'OVERTIME'` cho các dòng cũ có `reference_type = 'OvertimeRecord'`.
  4. Cập nhật `createHrNotification` nhận và lưu đầy đủ 4 trường mới.

### Bước 2: Phát sinh Thông báo tự động cho cả 2 luồng (`LEAVE` & `WORK_SHIFT`)
- **Files**:
  - `server/src/modules/schedules/schedules.routes.ts`
  - `server/src/modules/leave-requests/leave-requests.routes.ts`
  - `server/src/modules/zalo-bot/zalo.processor.ts`
  - `server/src/modules/overtime/overtime.routes.ts`
- **Công việc**:
  1. **`schedules.routes.ts` — `PUT /cell`**:
     - Chỉ tạo thông báo khi **mã ca thực sự thay đổi** (bỏ qua nếu chỉ sửa ghi chú `noteOnlyChanged` hoặc lưu lại đúng mã cũ).
     - **Chọn/đổi ca đi làm** (`evaluated.isWorking === true`): tạo `HrNotification` với `category: 'WORK_SHIFT'`, `eventType: existing ? 'WORK_SHIFT_CHANGED' : 'WORK_SHIFT_SELECTED'`, `referenceType: 'DailySchedule'`, `referenceId: saved.id`, `workDate: workDateObj`, `shiftCode: saved.shiftCode`, `oldShiftCode: existing?.shiftCode ?? null`.
     - **Chọn mã nghỉ trực tiếp trên ô** (`evaluated.isWorking === false`, VD: `NT`, hoặc Admin/HCNS điền `NP`, `NBG`, `NKL`...): tạo `HrNotification` với `category: 'LEAVE'`, `eventType: 'SCHEDULE_LEAVE_SELECTED'`, `referenceType: 'DailySchedule'`, `referenceId: saved.id`, `workDate: workDateObj`, `shiftCode: saved.shiftCode`, `oldShiftCode: existing?.shiftCode ?? null`.
     - **Xóa ô** (`!trimmedCode` và có `existing`): nếu `existing.isWorking` → `category: 'WORK_SHIFT'`, `eventType: 'WORK_SHIFT_CLEARED'`; nếu `!existing.isWorking` → `category: 'LEAVE'`, `eventType: 'SCHEDULE_LEAVE_CLEARED'`, ghi `oldShiftCode: existing.shiftCode`, `shiftCode: null`.
  2. **`schedules.routes.ts` — `POST /row-fill` & `POST /bulk-fill`**:
     - Gom thành **1 thông báo tổng hợp** (`category: 'WORK_SHIFT'`) cho mỗi lần điền nhanh 1 nhân sự (`WORK_SHIFT_ROW_FILLED`) hoặc cả bộ phận (`WORK_SHIFT_BULK_FILLED`) để **không spam hàng chục thông báo lẻ**.
     - Không tạo thông báo cho `autoCopyPreviousWeekIfEmpty` (vì là tác vụ tự động khi chỉ mở xem tuần).
  3. **`leave-requests.routes.ts`**:
     - `POST /`:
       - Nếu tạo đơn chờ duyệt (`PENDING_DEPT_MANAGER`): gọi `createHrNotification` với `category: 'LEAVE'`, `eventType: 'LEAVE_REQUEST_SUBMITTED'`, `workDate: workDateObj`, `shiftCode: canonicalCode`, `oldShiftCode: existingSchedule?.shiftCode ?? null`.
       - Nếu duyệt ngay (`canImmediateApprove`): gọi `createHrNotification` với `category: 'LEAVE'`, `workDate`, `shiftCode`, `oldShiftCode` (không chỉ giới hạn `isDeptMgr` mà ghi nhận thống nhất, kèm `actorName = req.user.nickname || req.user.fullName`).
     - `PATCH /:id/approve`: bổ sung `category: 'LEAVE'`, `workDate: existing.workDate`, `shiftCode: evaluated.normalizedCode`, `oldShiftCode: prevSchedule?.shiftCode ?? null`.
     - `PATCH /:id/reject` & `PATCH /:id/cancel`: tạo thông báo `category: 'LEAVE'` (`LEAVE_REJECTED` / `LEAVE_CANCELLED`) kèm lý do để bộ phận/HCNS nắm được.
     - Thêm endpoint **`POST /api/v1/leave-requests/batch-approve`** nhận `{ ids: string[], reviewNote?: string }` để duyệt nhanh nhiều đơn nghỉ cùng lúc.
  4. **`zalo.processor.ts`**:
     - Cập nhật lệnh báo nghỉ / hủy nghỉ / đổi ngày nghỉ (dòng ~519) dùng `createHrNotification` với `category: 'LEAVE'`, `workDate`, `shiftCode` rõ ràng.
  5. **`overtime.routes.ts`**:
     - Truyền tường minh `category: 'OVERTIME'` và `workDate` tại các chỗ gọi `createHrNotification`.

### Bước 3: Nâng cấp API Thông báo (Lọc đa chiều + Phân quyền theo bộ phận + Đếm badge từng nhóm)
- **Files**:
  - `server/src/modules/leave-requests/leave-requests.routes.ts`
- **Công việc**:
  1. **Phạm vi truy cập thông báo**:
     - Tài khoản có `ADMIN`, `HR_MANAGER`, `notifications.view_hr`, `leave_requests.approve_all_depts`, hoặc `schedules.view_all_depts` → xem toàn công ty (lọc được theo `departmentId`).
     - Tài khoản quản lý bộ phận (`DEPARTMENT_MANAGER` hoặc có `leave_requests.approve` / `schedules.view` / `leave_requests.submit`) → xem & đánh dấu đã đọc các thông báo thuộc **chính bộ phận của mình** (`departmentId = req.user.departmentId`).
  2. **Nâng cấp `GET /api/v1/leave-requests/hr-notifications`**:
     - Query params mới:
       - `category`: `'LEAVE' | 'WORK_SHIFT' | 'OVERTIME' | 'ALL'` (mặc định `'ALL'`)
       - `departmentId`: UUID (tự động ép theo scope nếu không xem được toàn công ty)
       - `isRead`: `'all' | 'unread' | 'read'` (giữ tương thích `unreadOnly=true`)
       - `fromDate`, `toDate`: `YYYY-MM-DD` (lọc theo `workDate`, fallback `createdAt`)
       - `shiftCode`: lọc mã ca / mã nghỉ (case-insensitive)
       - `search`: tìm theo `employeeName`, `employeeCode`, `actorName`, `title`, `message`, `shiftCode`
       - `limit` (mặc định 50, tối đa 100), `offset` (mặc định 0)
     - Trả về đầy đủ:
       ```json
       {
         "items": [...],
         "total": 120,
         "hasMore": true,
         "unreadCount": 14,
         "counts": {
           "unreadTotal": 14,
           "unreadLeave": 5,
           "unreadWorkShift": 8,
           "unreadOvertime": 1,
           "totalLeave": 42,
           "totalWorkShift": 65,
           "totalOvertime": 13
         }
       }
       ```
  3. **Nâng cấp `PATCH /api/v1/leave-requests/hr-notifications/read-all`**:
     - Hỗ trợ body/query `{ category?: 'LEAVE' | 'WORK_SHIFT' | 'OVERTIME', departmentId?: string }` để chỉ đánh dấu đã đọc đúng nhóm tab đang xem và đúng phạm vi bộ phận của user.
  4. **Thêm `PATCH /api/v1/leave-requests/hr-notifications/:notifId/unread`** (đánh dấu chưa đọc lại nếu cần theo dõi) và kiểm tra scope phòng ban khi đánh dấu read/unread.

### Bước 4: Kích hoạt Realtime đầy đủ cho cả luồng Chọn ca & Chọn nghỉ
- **Files**:
  - `server/src/modules/realtime/realtime.middleware.ts`
  - `client/src/lib/realtime.ts`
  - `server/src/modules/realtime/realtime.service.test.ts` (nếu có test rule)
- **Công việc**:
  1. Trong `server/src/modules/realtime/realtime.middleware.ts`:
     - Thêm `'notifications'` vào `MUTATION_RULES` cho `/api/v1/schedules`:
       ```ts
       topics: ['schedules', 'leave_ledger', 'timesheets', 'leave_requests', 'notifications']
       ```
  2. Trong `client/src/lib/realtime.ts`:
     - Thêm `'notifications'` vào `URL_TOPIC_RULES` cho `/schedules`.
     - Trong `TOPIC_TO_QUERY_KEYS.notifications`, đảm bảo invalidate cả `['hr-notifications']` và `['hr-notifications-badge']`.
  3. Nhờ vậy: bất kỳ ai chọn ca đi làm hay chọn nghỉ trên `Lịch chia ca tuần`, tab khác trên cùng trình duyệt nhận cập nhật sau **0ms** (`BroadcastChannel`), máy khác nhận cập nhật + toast trong **≤ 3.5s** (`useRealtimeSync`).

### Bước 5: Cập nhật Types, Phân quyền & Điều hướng (`AppShell`)
- **Files**:
  - `client/src/types/index.ts`
  - `server/src/utils/permissions.util.ts`
  - `client/src/lib/permissions.ts`
  - `client/src/components/layout/AppShell.tsx`
- **Công việc**:
  1. Cập nhật `HrNotificationItem` và thêm `HrNotificationCategory = 'LEAVE' | 'WORK_SHIFT' | 'OVERTIME'`, `HrNotificationCounts` trong `client/src/types/index.ts`.
  2. Đổi nhãn nhóm quyền số 3: `'3. Duyệt lịch nghỉ'` → `'3. Duyệt & Thông báo lịch làm việc'`.
  3. Trong `AppShell.tsx`:
     - Đổi nhãn nav desktop: `Duyệt lịch nghỉ` → **`Duyệt & TB lịch`** (tooltip/title đầy đủ: `Duyệt & Thông báo Lịch làm việc`).
     - Đổi nhãn mobile bottom nav: `Duyệt nghỉ` → **`Duyệt & TB`**.
     - Cho phép hiển thị menu khi `canViewLeaveApprovals || canSeeNotifications` (bao gồm cả Trưởng bộ phận).
     - Query badge `['hr-notifications-badge']` dùng `GET /leave-requests/hr-notifications?limit=1` để lấy `counts` (`unreadTotal`, `unreadLeave`, `unreadWorkShift`, `unreadOvertime`).
     - Nút chuông sidebar (`Thông báo HCNS` → **`Thông báo lịch`**): hiện tổng `unreadTotal`; khi bấm vào tự mở thẳng tab có thông báo chưa đọc mới nhất (ưu tiên `LEAVE_NOTIFS` nếu có `unreadLeave > 0`, ngược lại `WORK_NOTIFS` nếu `unreadWorkShift > 0`).

### Bước 6: Thiết kế lại UI/UX trang `LeaveApprovalsPage.tsx` (Mượt, Tách bạch, Không rối)
- **Files**:
  - `client/src/features/leave-approvals/LeaveApprovalsPage.tsx`
- **Công việc**:
  1. **Header gọn sạch** (không subtitle dài dòng):
     - Tiêu đề: **`Duyệt & Thông báo Lịch làm việc`** + badge số đơn chờ duyệt & badge tổng thông báo chưa đọc.
     - Nút `Làm mới` nhanh ở góc phải.
  2. **4 Tab chính tách biệt hoàn toàn** (màu sắc & icon trực quan, hỗ trợ URL `?tab=APPROVALS | LEAVE_NOTIFS | WORK_NOTIFS | OT_NOTIFS`, giữ tương thích `?tab=NOTIFICATIONS` tự map sang `LEAVE_NOTIFS`):
     - **Tab 1 — `Duyệt đơn nghỉ`** (icon `FileCheck2`, badge đỏ `pendingTotal`):
       - Sub-pill gọn: `Chờ duyệt` | `Đã duyệt` | `Từ chối / Đã hủy`.
       - Thanh lọc: Bộ phận, Từ ngày – Đến ngày, Ô tìm kiếm (debounce 250ms), Xóa lọc.
       - Hỗ trợ **checkbox chọn nhiều + nút `Duyệt đã chọn (N)`** gọi `POST /leave-requests/batch-approve`.
       - Loading state cục bộ từng đơn (chỉ spinner trên đúng đơn đang thao tác).
     - **Tab 2 — `Thông báo lịch nghỉ`** (icon `CalendarOff`, tông màu cam/hổ phách, badge đỏ `unreadLeave`):
       - Chỉ hiển thị `category = 'LEAVE'`.
       - Thanh lọc riêng đầy đủ: Trạng thái đọc (`Tất cả` / `Chưa đọc` / `Đã đọc`), Bộ phận, Mã nghỉ (`Tất cả`, `NT`, `NP`, `NBG`, `NKL`, `NỐ`, `NL`), Khoảng ngày (`Từ ngày` – `Đến ngày` + nút nhanh `Hôm nay` / `Tuần này`), Tìm kiếm, nút `Đánh dấu đã đọc tab này`.
       - Card thông báo 2 dòng thoáng mắt:
         - Badge chuyển đổi trực quan (`HC → NP` hoặc `→ NT` màu cam/xanh lá tùy mã), ngày nghỉ nổi bật, phòng ban, thời gian tương đối (`vừa xong`, `3 phút trước`, tooltip giờ VN chính xác).
         - Nút `Đã xem` / `Chưa xem` (optimistic update tức thì) + nút `Mở lịch` (link sang `/schedules` đúng tuần/bộ phận).
     - **Tab 3 — `Thông báo ca đi làm`** (icon `CalendarCheck2`, tông màu xanh dương/ngọc, badge xanh `unreadWorkShift`):
       - **Tách riêng hoàn toàn** với thông báo lịch nghỉ! Chỉ hiển thị `category = 'WORK_SHIFT'`.
       - Thanh lọc riêng đầy đủ: Trạng thái đọc (`Tất cả` / `Chưa đọc` / `Đã đọc`), Bộ phận, Ô lọc mã ca (VD: `HC`, `Ca 1`, `Ca 2`...), Khoảng ngày (`Từ ngày` – `Đến ngày` + `Hôm nay` / `Tuần này`), Tìm kiếm, nút `Đánh dấu đã đọc tab này`.
       - Card thông báo tông xanh dịu: badge chuyển ca (`Trống → HC`, `Ca 1 → Ca 2`, hoặc badge `Điền nhanh cả tuần` / `Copy tuần trước`), ngày làm việc, người thao tác, nút `Đã xem` + `Mở lịch`.
     - **Tab 4 — `Thông báo tăng ca`** (icon `Clock`, badge tím `unreadOvertime`, chỉ hiển thị khi user có quyền xem tăng ca/HCNS hoặc `totalOvertime > 0`):
       - Tách riêng thông báo tăng ca (`category = 'OVERTIME'`) để không lẫn vào 2 tab trên, có đầy đủ bộ lọc & nút `Mở trang Tăng ca`.
  3. **Tối ưu UX mượt mà**:
     - Dùng `placeholderData: keepPreviousData` cho mọi `useQuery` để đổi filter / gõ tìm kiếm không bị chớp trắng trang.
     - Dùng **optimistic update** (`onMutate` + rollback `onError`) cho nút `Đã xem`, `Chưa xem`, `Đánh dấu tất cả đã đọc` → phản hồi tức thì 0ms.
     - Hỗ trợ nút **`Tải thêm (còn X thông báo)`** khi `hasMore === true`.
     - Bỏ `refetchInterval: 45 * 1000` thừa (đổi sang 5 phút fallback giống `AppShell` vì đã có `useRealtimeSync` 3.5s).

### Bước 7: Kiểm thử & Xác minh
- **Backend**:
  - Chạy `npm run build` và `npm test` trong `server/` → đảm bảo 0 lỗi TypeScript & 100% unit tests pass.
  - Bổ sung unit test cho `resolveRealtimeMutationRule('/api/v1/schedules')` có chứa `'notifications'` và test logic phân loại thông báo.
- **Frontend**:
  - Chạy `npm run build` (`tsc -b && vite build`) trong `client/` → đảm bảo 0 lỗi TypeScript & build bundle thành công.
- **Kịch bản test tay sau deploy**:
  1. Chọn 1 ca đi làm (`HC` / `Ca 1`) trên `Lịch chia ca tuần` → kiểm tra tab **`Thông báo ca đi làm`** hiện ngay realtime (0ms cùng trình duyệt, ≤ 3.5s tab/máy khác) và **không** xuất hiện trong `Thông báo lịch nghỉ`.
  2. Chọn `NT` hoặc gửi đơn `NP` trên `Lịch chia ca tuần` → kiểm tra tab **`Thông báo lịch nghỉ`** hiện ngay realtime và **không** lẫn sang `Thông báo ca đi làm`.
  3. Thử lọc theo Bộ phận, Khoảng ngày (`Hôm nay`), Trạng thái (`Chưa đọc`), Mã ca/Mã nghỉ, Tìm kiếm tên NV.
  4. Thử bấm `Đã xem` và `Đánh dấu đã đọc tab này` → xác nhận phản hồi mượt ngay lập tức và không ảnh hưởng số chưa đọc của tab kia.
  5. Thử đăng nhập bằng tài khoản Trưởng bộ phận → xác nhận chỉ thấy thông báo & đơn nghỉ của đúng bộ phận mình.
