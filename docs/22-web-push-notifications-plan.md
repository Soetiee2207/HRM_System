# Kế hoạch 22: Thông báo đẩy Web Push (VAPID + PWA Service Worker) cho Đầm Vạc HRM

## 1. Mục tiêu & Phạm vi
Cho phép người dùng bật **Thông báo đẩy (Web Push Notifications)** giống YouTube / Facebook / Instagram trực tiếp từ trình duyệt máy tính (Chrome, Edge, Firefox), điện thoại Android, và iPhone/iPad (qua PWA "Thêm vào Màn hình chính", iOS 16.4+):
1. **Miễn phí 100%, không bên thứ 3**: Dùng chuẩn **Web Push API + VAPID** với gói `web-push` trên Express backend.
2. **Nhận thông báo ngay cả khi đóng tab / tắt màn hình**:
   - Thông báo chọn lịch nghỉ / xin nghỉ / duyệt nghỉ / Zalo Bot báo nghỉ (`LEAVE`).
   - Thông báo chọn ca đi làm / đổi ca / điền nhanh tuần (`WORK_SHIFT`).
   - Thông báo tăng ca / trừ bù giờ (`OVERTIME`).
   - **Không gửi ngược lại cho chính người vừa thao tác** (`excludeActorId`), chỉ đẩy tới những tài khoản khác có quyền xem phạm vi bộ phận đó.
3. **Bấm vào thông báo mở đúng trang đích**:
   - Nhấn popup → focus tab đang mở hoặc mở cửa sổ mới nhảy thẳng tới `/leave-approvals?tab=LEAVE_NOTIFS` (hoặc `WORK_NOTIFS`, `OT_NOTIFS`).
4. **Người dùng tự chủ bật/tắt chi tiết**:
   - Bật/tắt thông báo đẩy ngay trong **Hồ sơ cá nhân (`/profile`)** và nút bật nhanh trên **Trang Duyệt & Thông báo lịch (`/leave-approvals`)**.
   - Tùy chọn nhận từng loại thông báo: `Đơn nghỉ & Lịch nghỉ`, `Chọn ca đi làm`, `Tăng ca & Nghỉ bù`.
   - Có nút **"Gửi thử thông báo"** để người dùng tự kiểm tra máy mình đã nhận popup chuẩn chưa.
   - Hiển thị hướng dẫn ngắn cho người dùng iPhone/iPad nếu đang mở trên Safari thường (chưa cài PWA).

---

## 2. Kiến trúc kỹ thuật & An toàn Serverless (Vercel)

### 2.1. Biến môi trường VAPID (`server/src/config/env.ts` & Vercel)
Thêm 3 biến môi trường tùy chọn (nếu chưa cấu hình, hệ thống vẫn chạy bình thường và báo trạng thái `configured: false` ở UI):
- `VAPID_PUBLIC_KEY`: khóa công khai chuẩn URL-safe Base64.
- `VAPID_PRIVATE_KEY`: khóa bí mật (chỉ lưu trên server/.env/Vercel, tuyệt đối không lộ ra client).
- `VAPID_SUBJECT`: `mailto:admin@damvacgolf.vn` (hoặc domain `https://...`).

> Cách sinh khóa 1 lần duy nhất: `npx web-push generate-vapid-keys`

### 2.2. Database Schema (`server/prisma/schema.prisma`)
Thêm model `PushSubscription` (`push_subscriptions`) gắn với `User`:
```prisma
model PushSubscription {
  id              String    @id @default(uuid()) @db.Uuid
  userId          String    @map("user_id") @db.Uuid
  endpoint        String    @unique @db.Text
  p256dh          String    @db.VarChar(255)
  auth            String    @db.VarChar(255)
  userAgent       String?   @map("user_agent") @db.VarChar(255)
  deviceLabel     String?   @map("device_label") @db.VarChar(120)
  notifyLeave     Boolean   @default(true) @map("notify_leave")
  notifyWorkShift Boolean   @default(true) @map("notify_work_shift")
  notifyOvertime  Boolean   @default(true) @map("notify_overtime")
  isActive        Boolean   @default(true) @map("is_active")
  lastUsedAt      DateTime? @map("last_used_at")
  createdAt       DateTime  @default(now()) @map("created_at")
  updatedAt       DateTime  @updatedAt @map("updated_at")

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, isActive])
  @@map("push_subscriptions")
}
```
Và thêm quan hệ `pushSubscriptions PushSubscription[]` vào model `User`.

### 2.3. Tối ưu tốc độ & giới hạn Vercel Serverless (`maxDuration: 10s`)
- Gửi push bằng `Promise.allSettled` với timeout cứng **2500ms** (`webpush.sendNotification(..., { TTL: 3600, timeout: 2500 })`) để không bao giờ làm chậm hay treo request API chính.
- Tự động dọn thiết bị hỏng/đã gỡ quyền: nếu Push Service trả HTTP `404` hoặc `410 Gone` → tự động xóa (hoặc set `isActive: false`) bản ghi `PushSubscription` tương ứng.
- Chỉ truy vấn các thiết bị của user thỏa điều kiện:
  1. `user.isActive === true` và `user.id !== actorId` (không tự gửi cho mình).
  2. Quyền xem bộ phận:
     - Hoặc user là `ADMIN` / `HR_MANAGER` / có quyền toàn công ty (`notifications.view_hr`, `leave_requests.approve_all_depts`, `schedules.view_all_depts`).
     - Hoặc `user.departmentId === notification.departmentId` (Trưởng bộ phận chỉ nhận thông báo của bộ phận mình).
  3. Khớp tùy chọn bật loại thông báo (`notifyLeave` / `notifyWorkShift` / `notifyOvertime`).

---

## 3. Các bước triển khai chi tiết (Thực hiện lần lượt)

### Bước 1: Cài đặt `web-push`, cập nhật `env.ts` & Schema DB
- **Files**:
  - `server/package.json` (`npm install web-push` + `npm install -D @types/web-push`)
  - `server/src/config/env.ts`
  - `server/prisma/schema.prisma`
- **Công việc**:
  1. Cài `web-push` và `@types/web-push` trong `server/`.
  2. Thêm `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (optional) vào `envSchema` trong `server/src/config/env.ts`.
  3. Thêm model `PushSubscription` vào `server/prisma/schema.prisma`, chạy `npx prisma db push` và `npx prisma generate`.

### Bước 2: Xây dựng Push Service & Push Routes (Backend)
- **Files**:
  - `server/src/modules/push/push.service.ts` (mới)
  - `server/src/modules/push/push.routes.ts` (mới)
  - `server/src/app.ts` (gắn `/api/v1/push`)
- **Công việc**:
  1. **`push.service.ts`**:
     - `isWebPushConfigured()`: kiểm tra đủ 3 biến VAPID.
     - `dispatchPushForNotification(params)`: tìm danh sách `PushSubscription` hợp lệ theo quyền bộ phận + loại thông báo + loại trừ `actorId`, gửi song song `Promise.allSettled` với payload JSON gọn:
       ```json
       {
         "title": "...",
         "body": "...",
         "tag": "hrm-leave-<id>",
         "url": "/leave-approvals?tab=LEAVE_NOTIFS",
         "category": "LEAVE",
         "icon": "/icons/icon-192.png",
         "badge": "/icons/icon-192.png"
       }
       ```
     - Tự động xóa subscription bị `404` / `410 Gone`.
     - Hàm `sendTestPushToUser(userId)`: gửi 1 thông báo thử tới tất cả thiết bị đang đăng ký của user hiện tại.
  2. **`push.routes.ts`** (yêu cầu `authenticate`):
     - `GET /api/v1/push/config`: trả về `{ configured: boolean, publicKey: string | null }`.
     - `GET /api/v1/push/subscriptions`: trả về danh sách thiết bị đã đăng ký của user hiện tại + trạng thái tùy chọn (`notifyLeave`, `notifyWorkShift`, `notifyOvertime`).
     - `POST /api/v1/push/subscribe`: upsert theo `endpoint` (cập nhật `userId`, `p256dh`, `auth`, `userAgent`, `deviceLabel`, `isActive: true`, `notify*`).
     - `PATCH /api/v1/push/preferences`: cập nhật `notifyLeave`, `notifyWorkShift`, `notifyOvertime` (theo `endpoint` hoặc tất cả thiết bị của user).
     - `POST /api/v1/push/unsubscribe`: xóa theo `endpoint` (khi người dùng tắt thông báo hoặc đăng xuất trên thiết bị).
     - `POST /api/v1/push/test`: gửi 1 thông báo đẩy thử nghiệm ngay lập tức để user kiểm tra.

### Bước 3: Tích hợp Push tự động vào `createHrNotification`
- **Files**:
  - `server/src/utils/hrNotification.util.ts`
  - `server/src/modules/schedules/schedules.routes.ts`
  - `server/src/modules/leave-requests/leave-requests.routes.ts`
  - `server/src/modules/overtime/overtime.routes.ts`
  - `server/src/modules/zalo-bot/zalo.processor.ts`
- **Công việc**:
  1. Thêm trường optional `actorId?: string | null` vào `CreateHrNotificationInput` (truyền `req.user!.id` ở các routes, `null` ở Zalo Bot).
  2. Trong `createHrNotification`: sau khi lưu bản ghi `HrNotification` vào DB thành công, gọi `dispatchPushForNotification(...)` (bắt lỗi an toàn, không làm fail luồng chính).
     - Lưu ý: nếu `createHrNotification` chạy bên trong `prisma.$transaction(tx)`, không chờ web-push trong transaction để giữ transaction DB cực nhanh — hoặc chỉ gửi push sau khi DB write xong (dùng `prisma` ngoài `tx`, hoặc helper tách bước).

### Bước 4: Nâng cấp PWA Service Worker sang `injectManifest` (Frontend)
- **Files**:
  - `client/vite.config.ts`
  - `client/src/sw.ts` (mới)
  - `client/tsconfig.json` (nếu cần thêm `"webworker"` lib hoặc type `ServiceWorkerGlobalScope` an toàn)
- **Công việc**:
  1. Đổi `VitePWA` trong `client/vite.config.ts` sang:
     - `strategies: 'injectManifest'`
     - `srcDir: 'src'`
     - `filename: 'sw.ts'`
     - Giữ nguyên `manifest`, `registerType: 'autoUpdate'`, `injectManifest: { globPatterns: [...] }`.
  2. Tạo `client/src/sw.ts`:
     - Giữ nguyên Workbox precache (`precacheAndRoute(self.__WB_MANIFEST)`, `cleanupOutdatedCaches`, `NavigationRoute` trừ `/api/`).
     - Lắng nghe `self.addEventListener('push', ...)`: parse payload JSON và gọi `self.registration.showNotification(title, { body, icon, badge, tag, data: { url } })`.
     - Lắng nghe `self.addEventListener('notificationclick', ...)`: đóng popup, tìm cửa sổ/tab cùng origin đang mở → `client.focus()` + `client.navigate(url)`, hoặc `self.clients.openWindow(url)` nếu đã đóng hết tab.

### Bước 5: Client Helper & UI Bật/Tắt Thông báo đẩy
- **Files**:
  - `client/src/lib/webPush.ts` (mới)
  - `client/src/features/profile/ProfilePage.tsx`
  - `client/src/features/leave-approvals/LeaveApprovalsPage.tsx`
- **Công việc**:
  1. **`client/src/lib/webPush.ts`**:
     - Kiểm tra hỗ trợ trình duyệt (`'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window`).
     - Nhận diện thiết bị iOS Safari chưa cài PWA (`isIosStandaloneRequired()`).
     - Hàm `urlBase64ToUint8Array(publicKey)`.
     - Hàm `subscribeWebPush()` (xin quyền → `reg.pushManager.subscribe` → `POST /api/v1/push/subscribe`).
     - Hàm `unsubscribeWebPush()` (`sub.unsubscribe()` → `POST /api/v1/push/unsubscribe`).
     - Hàm `getCurrentPushState()` (`unsupported` | `ios-pwa-required` | `denied` | `subscribed` | `prompt`).
  2. **`ProfilePage.tsx`**:
     - Thêm thẻ **"Thông báo đẩy (Web Push)"** ngay dưới phần Cài đặt giao diện:
       - Nút bật/tắt thông báo đẩy trên thiết bị hiện tại + trạng thái trực quan (`Đang bật` / `Chưa bật` / `Đã bị trình duyệt chặn`).
       - 3 checkbox tùy chọn loại thông báo muốn nhận:
         - `Đơn nghỉ & Chọn lịch nghỉ` (`notifyLeave`)
         - `Chọn ca đi làm` (`notifyWorkShift`)
         - `Tăng ca & Nghỉ bù giờ` (`notifyOvertime`)
       - Nút **"Gửi thử thông báo"** để test ngay trên máy.
       - Danh sách các thiết bị đã đăng ký của tài khoản (kèm nút gỡ).
       - Hộp hướng dẫn nhỏ nếu đang mở bằng Safari trên iPhone/iPad chưa "Thêm vào Màn hình chính".
  3. **`LeaveApprovalsPage.tsx`**:
     - Thêm 1 nút nhỏ gọn trên góc phải header (cạnh nút `Làm mới`): icon `BellRing` **"Bật thông báo đẩy"** (chỉ hiện khi trình duyệt hỗ trợ và chưa bật; khi đã bật hiện trạng thái xanh nhỏ `Đã bật đẩy`).

### Bước 6: Kiểm thử, Build & Hướng dẫn cấu hình Vercel
- **Unit tests** (`server/src/modules/push/push.service.test.ts`):
  - Test lọc đối tượng nhận push (đúng bộ phận, loại trừ chính người thao tác, tôn trọng `notifyLeave` / `notifyWorkShift` / `notifyOvertime`).
  - Test map `category` → `url` đúng tab đích (`/leave-approvals?tab=...`).
- **Build verification**:
  - `server`: `npm run build` & `npm test` → 0 lỗi.
  - `client`: `npm run build` → kiểm tra `dist/sw.js` được build thành công với `injectManifest` + precache manifest.
- **Hướng dẫn cấu hình production (Vercel)**:
  - Chạy `npx web-push generate-vapid-keys`, dán 3 biến `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` vào Vercel Project Settings → Environment Variables → Redeploy.
