# Kế hoạch Triển khai 19 — Tăng ca & Nghỉ bù (21→20), Lịch khóa cứng, Tinh gọn UI, Sửa cú pháp Bot Zalo, Chẩn đoán nhận nhóm & Dọn ổ C `.gemini`

> **Quy ước mới:** Toàn bộ kế hoạch triển khai từ nay được lưu trong thư mục `docs/` của dự án (`D:\Projects_code\Heron_Lake\HRM_System\docs\`), **không** lưu vào `C:\Users\HRL.IT02\.gemini\`.

---

## Phần 0 — Kế hoạch dọn sạch `.gemini` trên ổ C (Giải phóng ~1.42 GB)

### Hiện trạng đo thực tế tại `C:\Users\HRL.IT02\.gemini\antigravity-cli\`
| Thư mục | Số file | Dung lượng | Mức độ an toàn khi xóa |
|---|---:|---:|---|
| `conversations/` | 357 | **838.85 MB** | Xóa được toàn bộ phiên cũ (chỉ giữ phiên đang mở nếu cần) |
| `brain/` | 15,524 | **585.96 MB** | Xóa được toàn bộ thư mục hội thoại cũ + ảnh upload cũ (chỉ giữ phiên hiện tại) |
| `log/` | 55 | **1.96 MB** | Xóa an toàn 100% |
| `cache/`, `crashes/`, `presence/` | 276 | **0.50 MB** | Xóa an toàn 100% |
| `builtin/`, `bin/`, `daemon/`, `updater/`, `config/` | — | < 1 MB | **GIỮ NGUYÊN** (chứa CLI, skills, cấu hình đăng nhập) |

### Task 0: Dọn sạch an toàn (chạy khi user đồng ý thực hiện)
- Xóa các thư mục con trong `brain/` và file trong `conversations/` **khác** ID phiên hiện tại (`2240fb7b-3d96-42d3-9680-4b224a57b4dd`).
- Xóa toàn bộ `log/`, `cache/`, `crashes/`, `presence/`.
- Báo cáo chính xác dung lượng đã giải phóng trước & sau khi dọn.

---

## Phần 1 — Nâng cấp Tăng ca & Quỹ Nghỉ bù giờ (Kỳ 21→20, Bỏ hệ số, Trừ bù giờ, Lịch khóa cứng & Phân quyền)

### Mục tiêu nghiệp vụ
1. **Kỳ quản lý tăng ca theo chuẩn kỳ công**: từ **ngày 21 tháng trước đến ngày 20 tháng này** (VD: Tháng 01/2027 = `21/12/2026 → 20/01/2027`, Tháng 02/2027 = `21/01/2027 → 20/02/2027`), tái sử dụng `getTimesheetPeriod(year, month)` từ [timesheet.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/timesheets/timesheet.util.ts).
2. **Bỏ hệ số tăng ca**: Công ty không dùng hệ số → auto lưu `multiplier = 1.0`. Bỏ hoàn toàn dropdown "Hệ số tăng ca" trên giao diện tạo/sửa phiếu và bỏ hiển thị hệ số thừa trên bảng.
3. **Auto hình thức ghi nhận = Cộng quỹ bù giờ (`COMP_OFF`)**: Bỏ dropdown "Hình thức ghi nhận" trên modal tạo/sửa phiếu.
4. **Thêm chức năng "Tạo trừ bù giờ"**: Cho phép tạo phiếu trừ quỹ bù giờ (khi nhân viên nghỉ bù / khấu trừ giờ bù) song song với nút "Tạo phiếu tăng ca".
5. **Thêm tab mới bên cạnh `Bảng tổng hợp giờ tăng ca`: `Lịch tăng ca & nghỉ bù` (toàn công ty, khóa cứng)**:
   - Giao diện bảng ma trận theo ngày giống **Bảng chấm công** (`21 tháng trước → 20 tháng này`), hiển thị **toàn bộ nhân sự** phân nhóm theo **phòng ban**, sắp xếp đúng chức vụ (`sortEmployeesByPosition`).
   - Cuối mỗi dòng nhân sự có 3 cột tổng kết cố định: **Tổng giờ tăng ca**, **Tổng giờ bù**, **Tổng giờ còn** (`= Tổng giờ tăng ca - Tổng giờ bù`).
   - Dưới cùng **mỗi phòng ban** có 1 dòng tổng kết riêng cho cả phòng: **Tổng giờ tăng ca của cả phòng**, **Tổng giờ bù của cả phòng**, **Tổng giờ bù còn lại của cả phòng** (và dòng tổng toàn công ty cuối bảng).
   - **Khóa cứng (Read-only)**: không cho bấm sửa ô trực tiếp trên lịch; mọi số liệu phản ánh từ phiếu tăng ca / trừ bù giờ đã duyệt.
   - Kèm cơ chế **Chốt / Mở khóa kỳ Tăng ca & Nghỉ bù** (giống khóa kỳ Bảng chấm công) để chặn tạo/sửa/xóa/duyệt phiếu trong kỳ đã khóa.
6. **Phân quyền chi tiết** cho từng thao tác tăng ca, trừ bù giờ, xem lịch toàn công ty, duyệt và chốt kỳ.

### Task 1.1: Cập nhật Database Schema (`server/prisma/schema.prisma`)
**File:** [schema.prisma](file:///D:/Projects_code/Heron_Lake/HRM_System/server/prisma/schema.prisma)

1. Thêm enum `OvertimeEntryType`:
   ```prisma
   enum OvertimeEntryType {
     OVERTIME
     COMP_OFF_DEDUCT
   }
   ```
2. Cập nhật model `OvertimeRecord`:
   - Thêm cột `entryType OvertimeEntryType @default(OVERTIME) @map("entry_type")`.
   - Đổi default `multiplier` từ `1.5` sang `1.0`.
   - Cho phép `startTime` / `endTime` mặc định `'00:00'` khi là phiếu trừ bù giờ nhập trực tiếp số giờ (hoặc vẫn hỗ trợ khung giờ tùy chọn).
3. Thêm model `OvertimePeriodLock` (khóa cứng kỳ 21→20):
   ```prisma
   model OvertimePeriodLock {
     id          String   @id @default(uuid()) @db.Uuid
     year        Int
     month       Int
     isLocked    Boolean  @default(true) @map("is_locked")
     note        String?  @db.VarChar(255)
     updatedById String?  @map("updated_by_id") @db.Uuid
     updatedAt   DateTime @updatedAt @map("updated_at")

     updatedBy User? @relation("OvertimeLockUpdatedBy", fields: [updatedById], references: [id], onDelete: SetNull)

     @@unique([year, month], name: "uq_overtime_period_lock")
     @@map("overtime_period_locks")
   }
   ```
   (Thêm relation `overtimePeriodLocks OvertimePeriodLock[] @relation("OvertimeLockUpdatedBy")` vào model `User`.)
4. Chạy `npx prisma db push` & `npx prisma generate`.

### Task 1.2: Phân quyền chi tiết cho Tăng ca & Lịch nghỉ bù
**Files:**
- [permissions.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/permissions.util.ts)
- [permissions.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/lib/permissions.ts)
- [AppShell.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/components/layout/AppShell.tsx)
- [App.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/App.tsx)

Mở rộng nhóm **4. Tăng ca & Nghỉ bù** trong `PERMISSION_KEYS` & `PERMISSION_CATALOG`:
- `overtime.view`: Xem phiếu & bảng tổng hợp tăng ca (bộ phận mình) — mặc định: `ADMIN`, `HR_MANAGER`, `DEPARTMENT_MANAGER`.
- `overtime.view_calendar`: Xem Lịch tăng ca & nghỉ bù toàn công ty (khóa cứng) — mặc định: `ADMIN`, `HR_MANAGER`, `DEPARTMENT_MANAGER`.
- `overtime.submit`: Tạo phiếu tăng ca — yêu cầu `overtime.view` — mặc định: `ADMIN`, `HR_MANAGER`, `DEPARTMENT_MANAGER`.
- `overtime.deduct_comp_off`: Tạo phiếu trừ bù giờ — yêu cầu `overtime.view` — mặc định: `ADMIN`, `HR_MANAGER`, `DEPARTMENT_MANAGER`.
- `overtime.approve`: Duyệt / từ chối phiếu tăng ca & trừ bù giờ (bộ phận mình) — yêu cầu `overtime.view` — mặc định: `ADMIN`, `HR_MANAGER`.
- `overtime.approve_all_depts`: Xem & duyệt tăng ca / trừ bù giờ mọi bộ phận — yêu cầu `overtime.approve` — mặc định: `ADMIN`, `HR_MANAGER`.
- `overtime.lock`: Chốt / mở khóa kỳ Tăng ca & Nghỉ bù (21→20) — yêu cầu `overtime.view_calendar` — mặc định: `ADMIN`, `HR_MANAGER`.

Cập nhật `LEGACY_PERMISSION_EXPANSION` để mọi tài khoản cũ có `overtime.submit` / `overtime.approve` vẫn tự động được mở rộng hợp lý (không bị khóa mất trang).

### Task 1.3: Cập nhật Backend Tăng ca & Trừ bù giờ + API Lịch 21→20
**Files:**
- [overtime.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/overtime/overtime.routes.ts)
- [overtime.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/overtime/overtime.util.ts)

1. **Đổi bộ lọc tháng sang kỳ 21→20**:
   - Trong `buildOvertimeWhere`, `/summary`, `/export-excel`, `/export-summary-excel`: khi có `month`, dùng `getTimesheetPeriod(year, month)` (`startDate = 21 tháng trước`, `endDate = 20 tháng này`) thay vì `01 → cuối tháng`.
   - Lưu ý quan trọng: bỏ điều kiện `where: { year }` cứng khi lọc theo `month = 1` (vì ngày `21/12/2026 → 31/12/2026` thuộc kỳ Tháng 01/2027!), chỉ lọc theo `workDate: { gte: period.startDate, lte: period.endDate }`.
2. **Auto `multiplier = 1.0` & `compensationType = 'COMP_OFF'`**:
   - Trong `POST /` và `PATCH /:id`: luôn ép `multiplier = 1.0`, `compensationType = 'COMP_OFF'`.
3. **Hỗ trợ Tạo trừ bù giờ (`POST /deduct` hoặc `entryType: 'COMP_OFF_DEDUCT'` trên `POST /`)**:
   - Yêu cầu quyền `overtime.deduct_comp_off`.
   - Cho phép nhập `hours` trực tiếp (0.5 → 24 giờ, bước 0.5) hoặc nhập `startTime`/`endTime`.
   - Kiểm tra kỳ khóa (`assertOvertimePeriodUnlocked(workDate, req.user)`).
   - Khi duyệt (`approveImmediately` hoặc `PATCH /:id/approve` hoặc `POST /batch-approve`):
     - Nếu `entryType === 'OVERTIME'` → cộng `+hours` vào `Employee.compOffBalanceHours`.
     - Nếu `entryType === 'COMP_OFF_DEDUCT'` → trừ `-hours` vào `Employee.compOffBalanceHours` (không để âm nếu cấu hình chặt, hoặc cho phép trừ kèm cảnh báo nếu quỹ không đủ — mặc định chặn nếu vượt quá quỹ bù giờ hiện có, trừ ADMIN có cờ override).
   - Khi xóa/hủy phiếu đã duyệt → hoàn lại đúng dấu (`-hours` nếu OVERTIME, `+hours` nếu COMP_OFF_DEDUCT).
4. **API mới cho Lịch tăng ca & nghỉ bù toàn công ty (`GET /api/v1/overtime/calendar`)**:
   - Yêu cầu quyền `overtime.view_calendar`.
   - Params: `year`, `month`, `departmentId?`, `search?` (mặc định hiển thị **toàn bộ nhân sự** đang làm việc, không ẩn người có 0 giờ).
   - Dùng `getTimesheetPeriod(year, month)` trả về:
     - `period`: `{ year, month, startDate, endDate, dates: [...] }`
     - `isLocked`: trạng thái khóa kỳ từ `OvertimePeriodLock`
     - `departments`: danh sách **toàn bộ nhân sự** nhóm theo phòng ban (sắp xếp bằng `sortEmployeesByPosition`), trong đó:
       - Mỗi nhân sự có:
         - `cells`: map `YYYY-MM-DD → { overtimeHours, compOffHours, nbgFromSchedule }` (tổng hợp cả phiếu `OVERTIME`, `COMP_OFF_DEDUCT` đã duyệt và ca `NBG` từ `DailySchedule` quy đổi 8h/ngày nếu chưa có phiếu trừ bù cùng ngày)
         - `totalOvertimeHours`: tổng giờ tăng ca trong kỳ
         - `totalCompOffHours`: tổng giờ bù trong kỳ
         - `remainingHours`: **`totalOvertimeHours - totalCompOffHours`** (tổng giờ còn lại của người đó trong kỳ)
       - Mỗi phòng ban có `totals`:
         - `totalOvertimeHours`: tổng giờ tăng ca của cả phòng
         - `totalCompOffHours`: tổng giờ bù của cả phòng
         - `remainingHours`: tổng giờ bù còn lại của cả phòng (`= totalOvertimeHours - totalCompOffHours`)
     - `companyTotals`: tổng giờ tăng ca, tổng giờ bù, tổng giờ còn lại toàn công ty.
5. **API khóa / mở khóa kỳ (`PATCH /api/v1/overtime/period-lock`)**:
   - Yêu cầu quyền `overtime.lock`.
6. **API xuất Excel Lịch tăng ca & nghỉ bù (`GET /api/v1/overtime/calendar/export-excel`)** — giữ nguyên phân nhóm phòng ban, 3 cột tổng từng người và dòng tổng cộng cuối mỗi phòng ban.

### Task 1.4: Cập nhật Giao diện `OvertimePage.tsx`
**File:** [OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx)

1. **3 tab chính rõ ràng**:
   - `Phiếu tăng ca & trừ bù` (`DETAIL`)
   - `Bảng tổng hợp giờ tăng ca` (`SUMMARY`)
   - **`Lịch tăng ca & nghỉ bù`** (`CALENDAR`) — nằm ngay bên cạnh `Bảng tổng hợp giờ tăng ca`.
2. **Hiển thị rõ kỳ `21/MM → 20/MM`** trên bộ lọc tháng (VD: `Tháng 01 (21/12 – 20/01)`).
3. **Modal `Tạo Ghi nhận Tăng ca`**:
   - **Bỏ hoàn toàn** 2 trường `Hệ số tăng ca` và `Hình thức ghi nhận`.
   - Gọn sạch: Chọn nhân sự → Ngày tăng ca → Từ giờ / Đến giờ (tự tính giờ) → Lý do → Duyệt ngay (nếu có quyền).
4. **Thêm nút & Modal `Tạo trừ bù giờ`** (chỉ hiện khi có quyền `overtime.deduct_comp_off`):
   - Chọn nhân sự (hiển thị ngay quỹ bù giờ hiện có bên cạnh tên nhân sự để dễ đối chiếu).
   - Chọn ngày, nhập số giờ trừ (hoặc chọn nhanh `4h` nửa ngày / `8h` cả ngày / nhập tùy chỉnh), lý do, tùy chọn duyệt ngay.
5. **Giao diện tab `Lịch tăng ca & nghỉ bù` (Khóa cứng)**:
   - Bảng ma trận giống `TimesheetsPage`: hiển thị **toàn bộ nhân sự** phân nhóm rõ theo từng **phòng ban**, sticky cột trái (`TT`, `Họ tên`, `Mã NV`), các cột ngày `21 → 20` (tô màu cuối tuần), sticky 3 cột tổng bên phải:
     - **`Tổng giờ TC`** (`totalOvertimeHours`)
     - **`Tổng giờ bù`** (`totalCompOffHours`)
     - **`Tổng giờ còn`** (`= Tổng giờ TC - Tổng giờ bù`, tô đậm xanh nếu `> 0`, đỏ nếu `< 0`, xám nếu `0`)
   - **Dòng tổng kết ở dưới cùng mỗi phòng ban** (nền nổi bật, in đậm): hiển thị **Tổng giờ tăng ca của cả phòng**, **Tổng giờ bù của cả phòng**, và **Tổng giờ bù còn lại của cả phòng**; cuối bảng có thêm dòng tổng toàn công ty.
   - Ô có tăng ca tô xanh lá nhạt (`+2`), ô có trừ bù/NBG tô cam nhạt (`-4` hoặc `NBG`), hover hiện tooltip chi tiết.
   - **Khóa cứng hoàn toàn** (không cho click sửa ô), có badge `Chế độ chỉ xem` + nút `Chốt khóa kỳ` / `Mở khóa kỳ` cho người có quyền `overtime.lock` + nút `Xuất Excel`.

---

## Phần 2 — Tinh gọn Giao diện (Bớt subtitle dài dòng, dễ nhìn hơn)

### Task 2.1: Rà soát & rút gọn subtitle không cần thiết trên các trang chính
**Files:**
- [OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx)
- [SchedulesPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/schedules/SchedulesPage.tsx)
- [LeaveLedgerPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/leave-ledger/LeaveLedgerPage.tsx)
- [TimesheetsPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/timesheets/TimesheetsPage.tsx)
- [LeaveApprovalsPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/leave-approvals/LeaveApprovalsPage.tsx)
- [ZaloBotPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/zalo-bot/ZaloBotPage.tsx)
- [EmployeesPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/employees/EmployeesPage.tsx)
- [UsersPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/users/UsersPage.tsx)

**Nguyên tắc tinh gọn:**
- Header trang chỉ giữ **Tiêu đề chính** + **Badge trạng thái** (nếu cần) + **Thanh nút hành động**. Bỏ các dòng `<p className="text-xs text-zinc-500">...</p>` giải thích dài dòng bên dưới tiêu đề trang và tiêu đề modal.
- Bỏ các dải banner hướng dẫn thừa thãi lặp đi lặp lại (VD: mô tả quy tắc trừ phép 3 dòng trên header, chú thích dài trên modal tạo phiếu tăng ca).
- Giữ lại các chú thích ngắn thật sự hữu ích cho nghiệp vụ (VD: ký hiệu màu, cảnh báo kỳ đang khóa, cảnh báo Bot đang tắt).

---

## Phần 3 — Bot Zalo: Khắc phục lỗi chưa nhận nhóm & Cho phép Admin tự sửa cú pháp lệnh

### Chẩn đoán lỗi thực tế: "Nhắn `hd` và tag con bot nhưng chưa nhận được nhóm trên trang"

Đã kiểm tra trực tiếp dữ liệu trong Neon PostgreSQL (`zalo_bot_configs`, `zalo_groups`, `zalo_inbox_events`):
```json
{
  "code": "caddie-leave",
  "botDisplayName": "Bot quản lý lịch nghỉ",
  "mode": "WEBHOOK",
  "isActive": false,
  "autoRegisterGroups": true,
  "hasToken": true,
  "hasSecret": true
}
// GROUPS: []  |  LOGS: []
```

**3 nguyên nhân gốc rễ đã xác định:**
1. **Nguyên nhân chính (`isActive: false` trong DB)**:
   - Checkbox **"Bật hoạt động Bot Zalo Caddie"** đang tắt (`isActive: false`), nên trong [zalo-bot.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo-bot.routes.ts) mọi webhook Zalo gửi tới đều bị trả `ignored: true` ngay ở dòng 46 trước khi kịp tạo nhóm hay ghi nhật ký!
2. **Rủi ro hoa/thường `chat_type` & mention có dấu cách**:
   - Trong [zalo.processor.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.processor.ts), điều kiện `params.chatType === 'GROUP'` phân biệt chữ hoa/thường — nếu Zalo gửi `'group'` sẽ không tự tạo nhóm. Cần đổi thành `params.chatType.toUpperCase() === 'GROUP'`.
   - `botDisplayName` là `"Bot quản lý lịch nghỉ"` (nhiều từ có dấu cách): nếu người dùng gõ `hd @Bot quản lý lịch nghỉ` (tag ở cuối) hoặc có ký tự zero-width/khoảng trắng đặc biệt từ app Zalo, `stripBotMentionPrefix` hiện chỉ xóa `@...` ở đầu câu → cần hỗ trợ xóa mention Bot ở **cả đầu và cuối tin nhắn**, chuẩn hóa Unicode/zero-width characters.
3. **Thiếu log chẩn đoán webhook**:
   - Khi webhook tới mà bị chặn do `isActive: false` hoặc sai `webhookSecret`, hệ thống không lưu vết vào `ZaloInboxEvent` → Admin không biết Zalo đã gọi tới server hay chưa.

### Task 3.1: Khắc phục triệt để nhận nhóm & chẩn đoán Webhook
**Files:**
- [zalo-bot.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo-bot.routes.ts)
- [zalo.processor.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.processor.ts)
- [zalo.parser.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.parser.ts)
- [ZaloBotPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/zalo-bot/ZaloBotPage.tsx)

1. Chuẩn hóa `chatType`: dùng `String(params.chatType || '').toUpperCase() === 'GROUP'`.
2. Tự động nhận diện & lưu nhóm ngay cả khi tin nhắn trong nhóm chưa khớp cú pháp (hoặc khi nhắn `hd` kèm tag) miễn `autoRegisterGroups = true`.
3. Nâng cấp `stripBotMentionPrefix` → `stripBotMentions`:
   - Chuẩn hóa xóa ký tự zero-width (`\u200B-\u200D\uFEFF`), NBSP (`\u00A0`).
   - Xóa `@<botDisplayName>` ở **cả đầu lẫn cuối** tin nhắn (không phân biệt hoa/thường, chịu được nhiều dấu cách).
   - Nếu vẫn còn `@...` trước từ khóa lệnh hợp lệ thì tự động strip.
4. Khi bấm **"Đăng ký Webhook"** (`POST /zalo-bot/set-webhook`): tự động bật `isActive: true` (hoặc hiện cảnh báo đỏ rõ ràng + nút **"Bật Bot ngay"** trên tab `Cấu hình Bot` và `Nhóm Zalo` nếu `isActive === false`).
5. Ghi nhận log chẩn đoán khi webhook gọi vào lúc `isActive === false` (`outcome: 'IGNORED_BOT_DISABLED'`) hoặc sai secret (`outcome: 'INVALID_SECRET'`), đồng thời cho phép **Thêm nhóm thủ công bằng Chat ID** ở tab `Nhóm Zalo` để dự phòng.

### Task 3.2: Cho phép Admin tự chỉnh sửa cú pháp lệnh Bot Zalo
**Files:**
- [schema.prisma](file:///D:/Projects_code/Heron_Lake/HRM_System/server/prisma/schema.prisma) (`ZaloBotConfig.commandAliases Json? @map("command_aliases")`)
- [zalo.templates.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.templates.ts)
- [zalo.parser.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.parser.ts)
- [zalo.processor.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.processor.ts)
- [zalo-bot.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo-bot.routes.ts)
- [zalo.polling.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.polling.ts)
- [ZaloBotPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/zalo-bot/ZaloBotPage.tsx)

1. Định nghĩa `ZaloCommandKey` cho tất cả 15 nhóm lệnh có thể tùy biến từ khóa:
   - `HELP` (mặc định: `hd, intro`)
   - `NT` (mặc định: `xnt`)
   - `NP` (mặc định: `xnp`)
   - `NKL` (mặc định: `xnkl, xnol`)
   - `NBG` (mặc định: `xnb`)
   - `NL` (mặc định: `xnl`)
   - `NBL` (mặc định: `xnbl`)
   - `NBT` (mặc định: `xnbt`)
   - `NO` (mặc định: `xno`)
   - `NCO` (mặc định: `xnco`)
   - `NBH` (mặc định: `xnbh`)
   - `NTS` (mặc định: `xnts`)
   - `CANCEL` (mặc định: `huy`)
   - `AMEND` (mặc định: `dc`)
   - `LOOKUP` (mặc định: `tracuu`)
2. Validate khi lưu `commandAliases` ở `PUT /zalo-bot/config`:
   - Chuẩn hóa chữ thường, không khoảng trắng, chỉ chữ/số/gạch dưới/gạch ngang, tách nhiều alias bằng dấu phẩy `,`.
   - Kiểm tra **không trùng từ khóa** giữa các lệnh khác nhau (nếu trùng báo lỗi rõ ràng).
3. Cập nhật `parseCaddieCommandLine` & `parseCaddieMessage`:
   - Nhận thêm `commandAliases?: Partial<Record<ZaloCommandKey, string[]>>`.
   - Build lookup map động từ `mergeCommandAliases(commandAliases)` để parse đúng theo từ khóa Admin đã cấu hình.
   - Tự động sinh lại `commandGuide` và ví dụ theo từ khóa đầu tiên (primary keyword) của mỗi lệnh.
4. Trên `ZaloBotPage.tsx` (tab **`Cú pháp & Phản hồi`**):
   - Cho phép Admin **sửa trực tiếp ô từ khóa lệnh** ngay trên bảng danh sách lệnh (hỗ trợ nhiều từ khóa cách bằng dấu phẩy, VD: `xnp, phep`), tự động cập nhật ngay cột Cú pháp & Ví dụ bên cạnh.
   - Có nút **`Lưu cú pháp`** + **`Khôi phục mặc định`** và truyền `commandAliases` đang chỉnh vào Simulator để bấm **`Thử`** kiểm tra ngay trước khi lưu!

---

## Phần 4 — Unit Test & Kiểm tra Build
1. Cập nhật & bổ sung unit test:
   - `server/src/modules/overtime/overtime.util.test.ts`: test kỳ 21→20, auto `multiplier = 1.0`, `COMP_OFF_DEDUCT` trừ quỹ bù giờ.
   - `server/src/modules/zalo-bot/zalo.parser.test.ts`: test `commandAliases` tùy chỉnh, test `@Bot quản lý lịch nghỉ hd` ở đầu & cuối tin nhắn, test zero-width chars.
   - `server/src/utils/permissions.util.test.ts`: test các quyền mới của nhóm Tăng ca & Nghỉ bù và `LEGACY_PERMISSION_EXPANSION`.
2. Kiểm tra build:
   - `server`: `npm run build` (`tsc`) → 0 lỗi; `npm test` → 100% pass.
   - `client`: `npm run build` (`tsc -b && vite build`) → 0 lỗi.
