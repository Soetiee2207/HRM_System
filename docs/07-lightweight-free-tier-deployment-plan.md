# 07. Kế Hoạch Tối Ưu Nhỏ Nhẹ & Deploy Miễn Phí Không Cần Docker / VPS (Giao Cho Hydrogen)

## 1. Mục Tiêu Chuyển Đổi

Chuyển đổi toàn bộ dự án sang mô hình **Siêu Nhẹ (Zero-Docker, Zero-VPS)** chạy mượt mà 100% trên các nền tảng **Miễn Phí (Free Tier)** cho quy mô nội bộ công ty (~11 Bộ phận, ~174–250 nhân sự):

| Tầng hệ thống | Giải pháp cũ (Nặng) | Giải pháp mới (Nhỏ nhẹ · 100% Miễn phí) | Lý do chọn |
| :--- | :--- | :--- | :--- |
| **Database** | Docker PostgreSQL / VPS tự cài | **Neon.tech** (hoặc **Supabase**) Serverless PostgreSQL Free Tier (Region: `ap-southeast-1` Singapore) | Miễn phí `500 MB` (lịch cả năm 200 NV chỉ tốn `~15 MB`), không cần cài Docker trên máy dev, có sẵn Connection Pooler. |
| **Frontend + Backend** | Chạy 2 server riêng trên VPS | **Vercel Free Tier (Monorepo All-in-One)**: Frontend tĩnh trên Edge CDN + Backend Express chạy dạng Vercel Serverless Function (`/api/*`) *(Kèm tùy chọn tương thích **Render / Koyeb** 1-process)* | **Không bị ngủ đông 50 giây** như Render Free; cùng tên miền (không lo lỗi CORS/Cookie); deploy tự động mỗi khi `git push`. |
| **Local Dev** | Bắt buộc bật Docker Desktop (ngốn 2–4GB RAM) | Chỉ cần `Node.js` + chuỗi `DATABASE_URL` của Neon branch `dev` — chạy **1 lệnh duy nhất** `npm run dev` ở thư mục gốc | Nhẹ máy tuyệt đối, mở lên là code và chạy ngay. |

---

## 2. Các Điểm Nghẽn Trên Free Tier Cần Sửa Trong Code Hiện Tại

Khi đưa code hiện tại lên môi trường Serverless / Free Cloud DB (độ trễ mạng tới Singapore ~35–50ms/query và giới hạn timeout **10 giây** của Vercel Hobby Free), **Hydrogen bắt buộc phải xử lý 5 vấn đề kỹ thuật sau**:

1. **Loại bỏ Docker & Hỗ trợ Pooled Connection (`DATABASE_URL` + `DIRECT_URL`)**:
   - Xóa `docker-compose.yml`.
   - Cập nhật `server/prisma/schema.prisma` thêm `directUrl = env("DIRECT_URL")` để Prisma chạy migration qua kết nối trực tiếp và chạy query ứng dụng qua PgBouncer Pooler của Neon/Supabase (tránh lỗi tràn kết nối trên Serverless) kèm tham số `?sslmode=require&connect_timeout=15` (chờ Neon wake-up mượt ở request đầu tiên).

2. **Tối ưu truy vấn hàng loạt để KHÔNG BAO GIỜ dính Timeout 10 giây của Vercel Free**:
   - **Vấn đề hiện tại**: Trong `server/src/modules/excel/excel.service.ts` (`importWeeklyExcel`), `server/src/modules/schedules/schedules.routes.ts` (`POST /bulk-fill`) và `server/prisma/seed.ts`, code đang dùng vòng lặp `for` gọi `prisma.dailySchedule.upsert(...)` từng ô một (`174 NV × 7 ngày = 1.218 queries` → mất `~35–45 giây` qua mạng Cloud DB → **chắc chắn bị lỗi `504 FUNCTION_INVOCATION_TIMEOUT` trên Vercel Free!**).
   - **Cách sửa bắt buộc**: Gom toàn bộ dữ liệu trên RAM trước, sau đó dùng kết hợp `deleteMany` (hoặc lọc bản ghi đã có) + **`prisma.dailySchedule.createMany({ data: [...], skipDuplicates: true })`** trong 1 transaction gọn. Thời gian chạy giảm từ **45 giây xuống dưới 0.5 giây** (chỉ 2–3 câu lệnh SQL)!

3. **Biến Express Backend tương thích kép (Vercel Serverless + Single-Process Node)**:
   - Tạo `api/index.ts` và `vercel.json` để toàn bộ request `/api/v1/*` được điều hướng vào `createApp()` của Express dưới dạng Serverless Function, còn mọi route giao diện phục vụ bản build tĩnh từ `client/dist`.
   - Đồng thời, cập nhật `server/src/app.ts` hỗ trợ phục vụ luôn thư mục tĩnh `client/dist` khi biến môi trường `SERVE_STATIC=true` (phòng trường hợp người dùng muốn deploy cả FE+BE chung 1 Web Service duy nhất trên **Render** hoặc **Koyeb** mà không cần tách 2 project).
   - Giới hạn upload `multer` về `4MB` (`4 * 1024 * 1024`) để nằm gọn trong giới hạn payload `4.5MB` của Vercel Serverless (file Excel thực tế chỉ nặng `~260KB`).

4. **Chia nhỏ Bundle Frontend (`Code Splitting`) cho tải trang tức thì**:
   - Hiện tại khi build `client`, gói JS chính nặng **`515.86 kB`** (vượt ngưỡng cảnh báo 500kB của Vite).
   - Sửa `client/src/App.tsx` dùng `React.lazy()` + `Suspense` cho các trang (`SchedulesPage`, `DepartmentsPage`, `EmployeesPage`, `UsersPage`) và cấu hình `build.rollupOptions.output.manualChunks` trong `client/vite.config.ts` (tách `vendor-react`, `vendor-query`, `vendor-table`) để gói tải lần đầu chỉ còn **~150 kB**.

5. **Gộp Script Quản Lý Tập Trung Ở Thư Mục Gốc (`Root package.json`)**:
   - Tạo `package.json` ở thư mục gốc `D:\Projects\Company\HRM_System\package.json` dùng npm workspaces (`client`, `server`) giúp dev và nền tảng CI/CD chỉ cần chạy lệnh từ một nơi duy nhất (`npm install`, `npm run dev`, `npm run build`, `npm run db:push`, `npm run db:seed`).

---

## 3. Danh Sách Task Chi Tiết Giao Cho Hydrogen Thực Hiện (Phase 7)

Hydrogen thực hiện tuần tự từ **Task 7.1 đến Task 7.6** và kiểm tra kỹ tiêu chí nghiệm thu cuối bài.

### Task 7.1: Xóa Docker & Chuẩn Hóa Root Workspace Nhỏ Gọn
- [x] Xóa file `docker-compose.yml` ở thư mục gốc.
- [x] Tạo `package.json` ở thư mục gốc cấu hình `"workspaces": ["server", "client"]` với bộ scripts tiện lợi:
  - `"dev"`: Chạy song song `server` và `client` (`scripts/dev.mjs`).
  - `"build"`: Chạy `prisma generate` cho `server`, build `server` và build `client`.
  - `"db:push"`: `npm --workspace server run prisma:push` (dùng `prisma db push` cực nhanh cho Neon/Supabase Free).
  - `"db:migrate:deploy"`: `npm --workspace server run prisma:migrate:deploy`.
  - `"db:seed"`: `npm --workspace server run prisma:seed`.
- [x] Cập nhật `.gitignore` bỏ qua thư mục `.vercel/`.

### Task 7.2: Cấu Hình Prisma Cho Serverless Cloud PostgreSQL (Neon / Supabase)
- [x] Trong `server/prisma/schema.prisma`, cập nhật khối `datasource db`:
  ```prisma
  datasource db {
    provider  = "postgresql"
    url       = env("DATABASE_URL")
    directUrl = env("DIRECT_URL")
  }
  ```
- [x] Cập nhật `server/src/config/env.ts` và `server/.env.example`:
  - Làm cho `CLIENT_ORIGIN` linh hoạt (hỗ trợ danh sách nhiều origin cách nhau dấu phẩy hoặc tự động cho phép cùng domain trên Vercel khi `VERCEL_URL` tồn tại).
  - Thêm mẫu cấu hình rõ ràng cho **Neon.tech** và **Supabase** (cả Pooled `DATABASE_URL` và Direct `DIRECT_URL` có `?sslmode=require&connect_timeout=15`) vào `server/.env.example`.
- [x] Bổ sung script `"prisma:push": "prisma db push"` và `"prisma:migrate:deploy": "prisma migrate deploy"` vào `server/package.json` (và đảm bảo `"postinstall": "prisma generate"` để Vercel tự sinh Prisma Client khi deploy).

### Task 7.3: Tối Ưu Hóa Batch SQL (`createMany`) Chống Timeout 10s Trên Free Tier
- [x] **Sửa `server/prisma/seed.ts`**:
  - Thay thế vòng lặp hàng nghìn lệnh `dailySchedule.upsert` tuần tự bằng việc gom mảng dữ liệu rồi dùng `prisma.employee.createMany` / map ID và `prisma.dailySchedule.createMany({ data: scheduleRows, skipDuplicates: true })` theo lô (`chunkSize = 500`).
- [x] **Sửa `server/src/modules/schedules/schedules.routes.ts` (`POST /api/v1/schedules/bulk-fill`)**:
  - Không push hàng trăm lệnh `prisma.dailySchedule.upsert(...)` vào mảng `$transaction(ops)`.
  - Thay bằng: nếu `overwriteExisting === true` thì `deleteMany` các ô trong phạm vi cần ghi đè trước, sau đó gọi `createMany({ data: chunk, skipDuplicates: true })` trong `$transaction`.
- [x] **Sửa `server/src/modules/excel/excel.service.ts` (`importWeeklyExcel`)**:
  - Tiền xử lý bộ phận & nhân sự theo batch (chỉ tạo những nhân sự chưa có), sau đó xóa lịch cũ của các nhân sự được import trong tuần đích bằng 1 lệnh `dailySchedule.deleteMany` và chèn toàn bộ lịch mới bằng `dailySchedule.createMany` (tương tự cho `weeklyEmployeeMeta`).
- [x] Giảm giới hạn file của `multer` trong `excel.routes.ts` từ `10MB` xuống `4MB` để an toàn tuyệt đối với giới hạn request body của Vercel Serverless.

### Task 7.4: Cấu Hình Deploy Miễn Phí All-in-One Trên Vercel (+ Hỗ Trợ Render/Koyeb)
- [x] Tạo thư mục `api/` ở gốc dự án với file `api/index.ts` xuất Express handler chuẩn cho Vercel Serverless Function (import `createApp` từ `../server/src/app`).
- [x] Tạo file `vercel.json` ở thư mục gốc.
- [x] Cập nhật `client/src/api/http.ts` và `client/.env.example` mặc định `VITE_API_URL=/api/v1`.
- [x] Trong `server/src/app.ts`: Thêm tùy chọn `SERVE_STATIC=true` phục vụ static files từ `client/dist` và fallback SPA `index.html`.
- [x] Cập nhật endpoint `GET /api/v1/health` kiểm tra kết nối DB nhanh `SELECT 1` khi truyền `?db=1`.

### Task 7.5: Tối Ưu Dung Lượng Frontend (`Code Splitting` < 200KB)
- [x] Cập nhật `client/src/App.tsx`: Chuyển `SchedulesPage`, `DepartmentsPage`, `EmployeesPage`, `UsersPage` sang `React.lazy(...)` bọc trong `<Suspense>`.
- [x] Cập nhật `client/vite.config.ts`: Cấu hình `build.rollupOptions.output.manualChunks`.
- [x] Kiểm tra lại lệnh build trong `client/` đảm bảo không còn cảnh báo chunk > 500 kB.

### Task 7.6: Viết Hướng Dẫn Deploy Miễn Phí Từng Bước Cho Người Dùng (`docs/08-free-deployment-guide.md`)
- [x] Viết hướng dẫn chi tiết tại `docs/08-free-deployment-guide.md` và cập nhật `README.md`.

---

## 4. Definition of Done (Tiêu Chí Nghiệm Thu Cho Hydrogen)

1. Không còn file `docker-compose.yml`; dự án không phụ thuộc Docker ở bất kỳ bước nào.
2. `npm run build` ở thư mục gốc chạy thành công cả `server` và `client` với **0 lỗi TypeScript** và **0 cảnh báo Vite chunk size > 500kB**.
3. Toàn bộ unit tests (`npm --workspace server test`) pass 100%.
4. Các luồng `seed.ts`, `bulk-fill` và `importWeeklyExcel` đều đã dùng `createMany` thay cho vòng lặp `upsert` tuần tự.
5. Có đầy đủ `vercel.json` + `api/index.ts` sẵn sàng push lên GitHub và deploy 1-click lên Vercel + Neon Free Tier.
