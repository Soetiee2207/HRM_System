# Kế hoạch 34 — Sửa lỗi nhận diện tin nhắn Bot Zalo, bỏ hẳn `dk` & Gom xác nhận 1 tin duy nhất lúc 18:00 hằng ngày

## 1. Chẩn đoán nguyên nhân hiện tại (từ DB Production)
Kiểm tra trực tiếp database ngày `28/12/2026`:
- Nhóm `Nhóm Zalo 8627c9` (`isActive = true`) ghi nhận `lastMessageAt = 28/12/2026 08:36` (giờ VN) — chứng tỏ **Webhook đã nhận được tin nhắn từ Zalo**.
- Tuy nhiên bảng `ZaloInboxEvent` **không có bất kỳ dòng log nào ngày 28/12** và bot không trả lời nhóm.
- **Nguyên nhân gốc trong code ([zalo.processor.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.processor.ts) & [zalo.parser.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.parser.ts)):**
  1. Khi `parseCaddieMessage(rawText)` không khớp đúng chặt chẽ cú pháp (ví dụ: người dùng gõ `03 np 28/12` thay vì `03 xnp 28/12`, dùng dấu chấm ngày `28.12`, thêm chữ `ngày` / `caddie` / dấu `-` `:` sau số caddie, hoặc tag `@Bot` ở dòng riêng trên tin nhắn nhiều dòng), parser trả về `NOT_A_COMMAND` (`[]`).
  2. Khi `commands.length === 0`, `processZaloIncomingMessage` lập tức trả về `IGNORED` — **không lưu vào `ZaloInboxEvent` và không trả lời báo lỗi** cho người nhắn biết.
  3. Ngoài ra, phản hồi tức thì cho từng tin nhắn làm nhóm bị trôi tin và mất thời gian chờ xác nhận từng lượt.

---

## 2. Mục tiêu thiết kế
1. **Không dùng cú pháp `dk`:** Gỡ bỏ hoàn toàn các nhắc nhở/ràng buộc còn sót liên quan đến `dk`.
2. **Nhận diện linh hoạt hơn + Báo lỗi ngay lập tức khi sai/không hiểu:**
   - Hiểu thêm các cách viết tự nhiên hay gặp trên nhóm quản lý.
   - Bất kỳ tin nhắn nào **có tag `@Bot`** hoặc có dấu hiệu báo nghỉ (nhưng sai cú pháp / không nhận diện được / sai mã caddie / lỗi nghiệp vụ) đều được **ghi log đầy đủ** và **bot trả lời ngay lúc đó** để người nhắn sửa kịp thời.
3. **Gom xác nhận thành 1 tin nhắn duy nhất lúc 18:00 hằng ngày (giờ VN):**
   - Tin nhắn báo nghỉ / hủy / đổi ngày **hợp lệ** vẫn được **cập nhật ngay lên lịch làm việc HRM** (realtime trên web), nhưng **không spam xác nhận ngay lên nhóm**.
   - Đúng **18:00 hằng ngày** (giờ VN), hệ thống tự động gửi **đúng 1 tin nhắn tổng hợp xác nhận** cho từng nhóm có phát sinh trong ngày (không phát sinh thì không gửi).
   - Riêng lệnh tra cứu tức thì (`hd`, `tracuu`) và mọi thông báo **lỗi cú pháp / không nhận diện được** vẫn được **trả lời ngay lập tức**.

---

## 3. Chi tiết triển khai

### Bước 1: Cập nhật Database Schema ([schema.prisma](file:///D:/Projects_code/Heron_Lake/HRM_System/server/prisma/schema.prisma))
1. Thêm vào model `ZaloBotConfig`:
   - `replyMode String @default("DAILY_DIGEST") @map("reply_mode") @db.VarChar(30)` (`'DAILY_DIGEST'` | `'IMMEDIATE'`)
   - `digestHour Int @default(18) @map("digest_hour")` (giờ gửi theo múi giờ VN `0..23`, mặc định `18`)
   - `lastDigestSentAt DateTime? @map("last_digest_sent_at")`
2. Thêm vào model `ZaloInboxEvent`:
   - `digestLines Json? @map("digest_lines")` (danh sách các dòng xác nhận thành công chờ gom lúc 18h)
   - `digestStatus String? @map("digest_status") @db.VarChar(20)` (`null` | `'PENDING'` | `'SENT'`)
   - `digestSentAt DateTime? @map("digest_sent_at")`
   - Index `@@index([botId, digestStatus])` để truy vấn hàng chờ 18h nhanh.
3. Chạy `npx prisma db push` lên Neon PostgreSQL và cập nhật cấu hình bot hiện tại sang `replyMode = 'DAILY_DIGEST'`, `digestHour = 18`.

---

### Bước 2: Nâng cấp Parser & Loại bỏ hoàn toàn `dk` ([zalo.parser.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.parser.ts), [zalo.commands.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.commands.ts))
1. **Loại bỏ hoàn toàn `dk`:**
   - Gỡ nhánh xử lý đặc biệt `dk` và text hướng dẫn nhắc `dk` trong `zalo.parser.ts`, `zalo.commands.ts`, `zalo.templates.ts`, `ZaloBotPage.tsx`.
2. **Xử lý tag `@Bot` thông minh cho tin nhắn nhiều dòng:**
   - Tách riêng việc nhận diện `hasBotMention` trước khi cắt dòng.
   - Nếu dòng 1 chỉ chứa `@Bot quản lý lịch nghỉ` (không có nội dung phía sau), tự bỏ qua dòng tag đó và parse các dòng tiếp theo bình thường.
   - Hỗ trợ xóa cả mention có tên hiển thị dài (nhiều từ) hoặc `@Bot` ở đầu/cuối dòng.
3. **Mở rộng cú pháp tự nhiên hay gặp trên nhóm:**
   - Hỗ trợ tiền tố tùy chọn trước mã caddie: `caddie 03 ...`, `cd 03 ...`, `số 03 ...`, `#03 ...`.
   - Hỗ trợ dấu ngăn cách sau mã caddie: `03 - xnp 28/12`, `03: xnp 28/12`, `03. xnp 28/12`.
   - Hỗ trợ **mã nghỉ ngắn** khi đi sau mã caddie: `03 np 28/12`, `03 nt 28/12`, `03 nkl 28/12`, `03 nbg 28/12`, `03 nl 28/12`, `03 nbl 28/12`, `03 nbt 28/12`, `03 no 28/12`, `03 nco 28/12`, `03 nbh 28/12`, `03 nts 28/12` (song song với `xnp`, `xnt`, ...).
   - Hỗ trợ dấu chấm `.` trong ngày: `28.12`, `28.12.2026`, `28.12-30.12`.
   - Bỏ qua từ đệm `ngày` / `ngay` đứng trước ngày: `03 xnp ngày 28/12`.
4. **Phát hiện tin nhắn không nhận diện được (`UNRECOGNIZED`):**
   - Thêm helper `looksLikeBotAttempt(rawText, botNames)`: trả về `true` nếu:
     - Tin nhắn có tag `@Bot` (mention bot), **HOẶC**
     - Dòng bắt đầu bằng số caddie (`03 ...`, `#03 ...`, `caddie 03 ...`) kèm ngày hoặc từ khóa liên quan nghỉ (`nghỉ`, `nghi`, `phép`, `phep`, `xnp`, `xnt`, `np`, `nt`, `hủy`, `huy`, `đổi`, `doi`...).
   - Khi `commands.length === 0` nhưng `looksLikeBotAttempt === true`:
     - Trả về kết quả `outcome = 'UNRECOGNIZED'`, **lưu vào `ZaloInboxEvent`** (để Admin thấy chính xác nội dung người dùng đã nhắn) và **gửi phản hồi NGAY LẬP TỨC** lên nhóm:
       > `⚠ BP.HCNS chưa nhận diện được tin nhắn báo nghỉ của bạn.`
       > `Vui lòng nhắn theo cú pháp: <Số caddie> <Loại nghỉ> <Ngày>`
       > `VD: 03 xnp 28/12 hoặc 03 xnt 28/12 (nhắn "hd" để xem hướng dẫn).`
   - Tin nhắn trò chuyện thông thường trong nhóm (không tag bot và không có dấu hiệu báo nghỉ) vẫn được bỏ qua im lặng như bình thường.

---

### Bước 3: Tách luồng Phản hồi Ngay (Lỗi / Tra cứu) vs Gom Xác Nhận 18:00 ([zalo.processor.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.processor.ts))
Trong `processZaloIncomingMessage`:
- Mỗi lệnh trong tin nhắn (hỗ trợ cả tin nhắn nhiều dòng) được phân loại thành 2 nhóm output:
  1. **`immediateReplies`** (gửi ngay lên nhóm):
     - Mọi lỗi cú pháp (`INVALID_SYNTAX`), không nhận diện (`UNRECOGNIZED`), sai mã caddie / không phải caddie / trùng lịch / vượt quá 1 buổi NT tuần (`ERROR`, `REJECTED_NON_CADDIE`).
     - Các lệnh tra cứu tức thì (`HELP`, `LOOKUP`).
     - Toàn bộ xác nhận thành công **nếu** bot đang cấu hình `replyMode === 'IMMEDIATE'`.
  2. **`digestLines`** (đưa vào hàng chờ 18:00 nếu `replyMode === 'DAILY_DIGEST'`):
     - Các lượt `LEAVE_RECORDED`, `LEAVE_CANCELLED`, `LEAVE_AMENDED` đã ghi nhận thành công vào hệ thống HRM.
     - Mỗi dòng format ngắn gọn thống nhất:
       - Báo nghỉ: `Nguyễn Văn A - #03 - Nghỉ phép năm (NP) - 28/12/2026`
       - Hủy nghỉ: `Nguyễn Văn A - #03 - Hủy Nghỉ phép năm - 28/12/2026`
       - Đổi ngày: `Nguyễn Văn A - #03 - Đổi Nghỉ phép năm: 28/12/2026 → 30/12/2026`
- **Trường hợp tin nhắn nhiều dòng có cả dòng đúng & dòng sai:**
  - Các dòng đúng vẫn được ghi nhận vào HRM và lưu `digestStatus = 'PENDING'` (chờ gửi lúc 18h).
  - Chỉ các dòng bị lỗi được đưa vào `immediateReplies` để bot báo lỗi ngay lập tức cho người nhắn sửa đúng dòng bị sai.

---

### Bước 4: Dịch vụ Tổng hợp & Gửi 1 tin nhắn lúc 18:00 hằng ngày (`zalo.digest.ts` + Vercel Cron)
1. **Tạo [server/src/modules/zalo-bot/zalo.digest.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.digest.ts):**
   - Hàm `getPendingDigestSummary(botId)`: gom tất cả `ZaloInboxEvent` có `digestStatus = 'PENDING'` theo từng `chatId` (kèm tên nhóm từ `ZaloGroup`), trả về danh sách preview.
   - Hàm `sendDailyZaloDigest(opts?: { botId?: string; chatId?: string; force?: boolean })`:
     - Lấy cấu hình bot đang `isActive = true` có `botTokenEnc`.
     - Lấy toàn bộ `ZaloInboxEvent` có `digestStatus = 'PENDING'` thuộc các nhóm đang `isActive = true`.
     - Nếu một nhóm không có mục chờ nào → bỏ qua (không gửi tin nhắn trống).
     - Với mỗi nhóm có ≥ 1 mục chờ: ghép thành **đúng 1 tin nhắn tổng hợp**:
       ```text
       📋 BP.HCNS XÁC NHẬN LỊCH NGHỈ — 28/12/2026 (18:00)
       ────────────────────────
       1. Nguyễn Văn A - #03 - Nghỉ phép năm (NP) - 29/12/2026
       2. Trần Thị B - #15 - Nghỉ tuần (NT) - 30/12/2026
       ────────────────────────
       Tổng: 2 lượt đã cập nhật lên hệ thống HRM.
       ```
     - Gửi qua `ZaloBotClient.sendMessage` (tự chia chunk nếu > 2000 ký tự).
     - Sau khi gửi thành công → cập nhật `digestStatus = 'SENT'`, `digestSentAt = now`, `replySent = true` cho tất cả `ZaloInboxEvent` thuộc đợt đó và cập nhật `ZaloBotConfig.lastDigestSentAt = now`.
2. **Endpoint Cron & Cấu hình [vercel.json](file:///D:/Projects_code/Heron_Lake/HRM_System/vercel.json):**
   - Thêm route `GET /api/v1/zalo-bot/cron/daily-digest` (và `POST`) trong `zalo-bot.routes.ts`:
     - Xác thực `Authorization: Bearer ${process.env.CRON_SECRET}` (nếu `CRON_SECRET` được cấu hình trên Vercel).
     - Gọi `sendDailyZaloDigest()` và trả về JSON thống kê số nhóm / số lượt đã gửi.
   - Thêm cấu hình `crons` vào [vercel.json](file:///D:/Projects_code/Heron_Lake/HRM_System/vercel.json):
     ```json
     "crons": [
       {
         "path": "/api/v1/zalo-bot/cron/daily-digest",
         "schedule": "0 11 * * *"
       }
     ]
     ```
     *(Lưu ý: `11:00 UTC` = `18:00 GMT+7` giờ Việt Nam; hoạt động ổn định trên Vercel serverless).*
   - Thêm 2 endpoint quản trị (yêu cầu quyền `zalo_bot.manage`):
     - `GET /api/v1/zalo-bot/digest-queue`: xem hàng chờ xác nhận 18h hiện tại.
     - `POST /api/v1/zalo-bot/send-digest`: Admin bấm gửi tổng hợp thủ công ngay lập tức nếu cần.

---

### Bước 5: Cập nhật Giao diện Quản trị Bot ([ZaloBotPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/zalo-bot/ZaloBotPage.tsx))
- Thêm tùy chọn **Chế độ xác nhận trên nhóm**:
  - `Gom 1 tin nhắn lúc 18:00 hằng ngày (lỗi cú pháp báo ngay)` *(Mặc định)*
  - `Trả lời xác nhận ngay từng tin nhắn`
- Hiển thị khung **Hàng chờ xác nhận 18:00** (số lượng lượt đang chờ theo từng nhóm, xem trước nội dung) + nút **Gửi tổng hợp ngay**.
- Trong bảng **Lịch sử tin nhắn Bot**, hiển thị rõ badge: `Chờ gửi 18h`, `Đã gửi 18h`, `Không nhận diện`, `Lỗi cú pháp`.
- Cập nhật mô phỏng (Simulator) hiển thị rõ tin nhắn sẽ **Trả lời ngay** hay **Đưa vào hàng chờ 18:00**.

---

## 4. Phạm vi file thay đổi
- **Database:** [server/prisma/schema.prisma](file:///D:/Projects_code/Heron_Lake/HRM_System/server/prisma/schema.prisma)
- **Backend:**
  - [server/src/modules/zalo-bot/zalo.parser.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.parser.ts) & [zalo.parser.test.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.parser.test.ts)
  - [server/src/modules/zalo-bot/zalo.commands.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.commands.ts)
  - [server/src/modules/zalo-bot/zalo.templates.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.templates.ts) & [zalo.templates.test.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.templates.test.ts)
  - [server/src/modules/zalo-bot/zalo.processor.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo.processor.ts)
  - Tạo mới `server/src/modules/zalo-bot/zalo.digest.ts`
  - [server/src/modules/zalo-bot/zalo-bot.routes.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/modules/zalo-bot/zalo-bot.routes.ts)
- **Deploy / Cron:** [vercel.json](file:///D:/Projects_code/Heron_Lake/HRM_System/vercel.json)
- **Frontend:** [client/src/features/zalo-bot/ZaloBotPage.tsx](file:///D:/Projects_code/Heron_Lake/HRM_System/client/src/features/zalo-bot/ZaloBotPage.tsx)

---

## 5. Kế hoạch kiểm thử
1. Unit test (`npm test` trong `server`):
   - Test các biến thể cú pháp mới (`03 np 28/12`, `03 - xnp 28.12`, `caddie 03 xnp ngày 28/12`, `@Bot` ở dòng riêng nhiều dòng).
   - Test phát hiện `UNRECOGNIZED` khi có `@Bot` hoặc dấu hiệu báo nghỉ sai cú pháp (và không bắt nhầm tin nhắn tán gẫu bình thường).
   - Test gom tin nhắn tổng hợp 18h (format gọn, idempotent không gửi trùng 2 lần).
2. Build `server` & `client` đạt 0 lỗi.
3. Kiểm tra bằng Web Simulator & gửi thử nút **Gửi tổng hợp ngay** trên giao diện Cấu hình Bot.
4. *(Lưu ý khi deploy Vercel)*: Thêm biến môi trường `CRON_SECRET` trên Vercel Dashboard để bảo vệ endpoint `/api/v1/zalo-bot/cron/daily-digest`.
