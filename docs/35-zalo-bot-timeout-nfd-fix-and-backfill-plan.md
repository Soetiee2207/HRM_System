# Kế hoạch 35 — Sửa lỗi timeout 10s mất Nhật ký Bot Zalo, lỗi Unicode NFD & Chuyển toàn bộ bộ chọn giờ sang khung 24h

## 1. Chẩn đoán thực tế vụ việc lúc 08:36 ngày 28/12/2026 (`#214 xnp 3/1`)
Kiểm tra trực tiếp cơ sở dữ liệu cho tin nhắn `@Bot quản lý lịch nghỉ 214 xnp 3/1` của `Caddy 1` lúc `08:36`:
- **Lịch làm việc & Đơn nghỉ ĐÃ ĐƯỢC GHI NHẬN** cho **Nguyễn Thị Yến Hân (`#214`, mã NV `9209`, BP.Caddie)** vào ngày `03/01/2027` (`NP`, `APPROVED`, ghi chú `[Zalo] Nghỉ phép năm`) lúc `08:36:20`.
- **Tuy nhiên `ZaloInboxEvent` (Nhật ký Bot) bị trống và Bot không gửi phản hồi**, do 2 nguyên nhân kỹ thuật đã xác định rõ:
  1. **Timeout 10 giây của Vercel Serverless (`maxDuration: 10`):** Khi hàm serverless cold-start kết hợp đánh thức Neon DB, chuỗi truy vấn tuần tự (`ZaloGroup.update` → `resolveTargetCaddie` → `DailySchedule.upsert` → `LeaveRequest.create` → `createHrNotification` → `computeCaddieLeaveSummary` quét toàn bộ lịch năm → `ZaloInboxEvent.create` → `bumpRealtimeTopics` → `ZaloBotClient.sendMessage`) vượt quá `10s`, khiến Vercel ngắt tiến trình ngay sau khi ghi `LeaveRequest` (chưa kịp ghi `ZaloInboxEvent` và chưa kịp trả lời nhóm).
  2. **Lỗi Unicode NFD trên iPhone/macOS trong `zalo.parser.ts`:** Kiểm thử thực tế cho thấy `parseCaddieMessage('@Bot quản lý lịch nghỉ 214 xnp 3/1'.normalize('NFD'), ...)` trả về `[]` vì `normalizeIncomingText()` chưa chuẩn hóa `.normalize('NFC')`, dẫn đến không khớp `botDisplayName` lưu ở dạng NFC trong DB.

---

## 2. Mục tiêu & Chi tiết triển khai

### Bước 1: Chuẩn hóa Unicode NFC trong Parser ([zalo.parser.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.parser.ts))
- Trong `normalizeIncomingText(rawText)`: gọi `.normalize('NFC')` trước khi loại bỏ ký tự zero-width và khoảng trắng đặc biệt.
- Thêm unit test trong [zalo.parser.test.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.parser.test.ts) xác nhận chuỗi `@Bot quản lý lịch nghỉ 214 xnp 3/1` ở cả dạng **NFC** và **NFD** đều parse thành công 100%.

### Bước 2: Tối ưu tốc độ xử lý Webhook xuống `< 1.5s` & Bảo vệ Nhật ký ([zalo.processor.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.processor.ts))
1. **Không gọi `computeCaddieLeaveSummary` khi không cần thiết:**
   - Khi bot ở chế độ `DAILY_DIGEST` (hoặc mẫu `replyTemplates` không chứa biến `{{balanceLine}}`), **bỏ qua hoàn toàn** truy vấn `computeCaddieLeaveSummary()` (tiết kiệm 1–2s mỗi lượt `NP` / `1/2P`).
2. **Ghi `ZaloInboxEvent` ngay sau khi hoàn tất xử lý lệnh (trước các tác vụ phụ):**
   - Đảm bảo `ZaloInboxEvent.create(...)` luôn được thực thi ngay sau khi `DailySchedule` / `LeaveRequest` hoàn tất, không bị chặn bởi các bước phụ.
3. **Song song hóa các tác vụ phụ (non-blocking / `Promise.allSettled`):**
   - Trong `handleSingleCommand`: chạy `createHrNotification` song song (hoặc gom mảng notification và chạy `Promise.allSettled` cuối vòng lặp thay vì `await` tuần tự từng ngày).
   - Chạy song song `ZaloGroup.update({ lastMessageAt })` cùng các truy vấn ban đầu thay vì chờ tuần tự.
   - Gộp `ZaloInboxEvent.create` + `bumpRealtimeTopics` hợp lý, không để lỗi phụ làm mất log.

### Bước 3: Kiểm tra & Tối ưu Timeout trên Vercel ([vercel.json](file:///D:/Projects_code/Heron_Lake/HRM_System/vercel.json))
- Nâng `maxDuration` của `api/index.ts` lên `30` giây (nếu Vercel project hỗ trợ Fluid Compute / Pro; nếu Hobby tự giới hạn thì tối ưu ở Bước 2 vẫn đảm bảo hoàn thành trong `< 1.5s`).

### Bước 4: Backfill Nhật ký & Hàng chờ 18:00 cho Caddie `#214` (Nguyễn Thị Yến Hân)
- Đảm bảo bản ghi `ZaloInboxEvent` cho tin nhắn `08:36` (`@Bot quản lý lịch nghỉ 214 xnp 3/1`, `outcome = 'LEAVE_RECORDED'`, `digestStatus = 'PENDING'`, `digestLines = ['Nguyễn Thị Yến Hân - #214 - Nghỉ phép năm (NP) - 03/01/2027']`) đã có trong DB để hiển thị trong **Nhật ký Bot** và được gửi xác nhận lúc **18:00 hôm nay**. *(Đã bổ sung trực tiếp vào DB để kịp đợt 18:00 hôm nay).*

### Bước 5: Chuyển toàn bộ ô nhập giờ sang định dạng 24h (`HH:mm`, không dùng AM/PM)
- **Nguyên nhân:** Thẻ HTML native `<input type="time">` trên Chrome/Edge Windows tiếng Anh (`en-US`) tự động hiển thị khung 12 giờ (`05:30 PM`, `07:30 PM`), gây nhầm lẫn khi nhập giờ tăng ca / sự kiện.
- **Giải pháp:**
  1. Tạo component dùng chung [client/src/components/ui/TimeInput24h.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/components/ui/TimeInput24h.tsx):
     - Hiển thị cố định khung **24 giờ (`00`–`23` : `00`–`59`)** trên mọi trình duyệt & hệ điều hành, không bao giờ hiện `AM/PM`.
     - Thiết kế 1 khung viền gọn gàng đồng bộ chiều cao (`h-9`) với `<Input>`, gồm 2 select chọn **Giờ (`00`–`23`)** và **Phút (`00`–`59`, bước 5 phút đặt ở đầu hoặc đầy đủ `00..59`)** kèm dấu `:` và icon đồng hồ nhỏ; hỗ trợ tùy chọn `allowEmpty` (có nút/option `--`) và `disabled`.
  2. Thay thế toàn bộ `<Input type="time">` trên toàn hệ thống bằng `<TimeInput24h>`:
     - [client/src/features/overtime/OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx) (`Từ giờ *`, `Đến giờ *` trong popup Tạo/Sửa phiếu tăng ca).
     - [client/src/features/calendar/CalendarEventModal.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/calendar/CalendarEventModal.tsx) (`Giờ bắt đầu`, `Giờ kết thúc` trong popup Sự kiện lịch công ty).

---

## 3. Phạm vi file thay đổi
- **Backend & Deploy:**
  - [server/src/modules/zalo-bot/zalo.parser.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.parser.ts)
  - [server/src/modules/zalo-bot/zalo.parser.test.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.parser.test.ts)
  - [server/src/modules/zalo-bot/zalo.processor.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.processor.ts)
  - [vercel.json](file:///D:/Projects_code/Heron_Lake/HRM_System/vercel.json)
- **Frontend:**
  - Tạo mới `client/src/components/ui/TimeInput24h.tsx`
  - [client/src/features/overtime/OvertimePage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/overtime/OvertimePage.tsx)
  - [client/src/features/calendar/CalendarEventModal.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/calendar/CalendarEventModal.tsx)

---

## 4. Kế hoạch kiểm thử
1. `npm run build --workspace=server` và `npm test --workspace=server` (pass toàn bộ test, bao gồm test NFD mới).
2. `npm run build --workspace=client` (0 lỗi TypeScript / Vite).
3. Kiểm tra popup **Tạo/Sửa phiếu tăng ca** và **Sự kiện Lịch công ty**: giờ hiển thị dạng `17:30`, `19:30` (khung 24h, không còn `AM/PM`), tính thời lượng tự động chính xác.
4. Kiểm tra Web Simulator & theo dõi log thực tế trên nhóm Zalo sau khi deploy.
