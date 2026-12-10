# 08. Hướng Dẫn Deploy Miễn Phí 100% (Vercel + Neon PostgreSQL)

Hướng dẫn từng bước để đưa toàn bộ hệ thống **HRM Lịch Chia Ca 2027** lên Internet **hoàn toàn miễn phí** — không cần Docker, không cần thuê VPS, không cần tách 2 server.

---

## Bước 1: Tạo Cơ Sở Dữ Liệu PostgreSQL Miễn Phí Trên Neon.tech (~2 Phút)

1. Truy cập [https://neon.tech](https://neon.tech) và đăng nhập bằng tài khoản GitHub của bạn.
2. Bấm **Create a project**:
   - **Project name**: `hrm-damvac-2027`
   - **Postgres version**: `16`
   - **Region**: Chọn **`AWS Asia Pacific (Singapore)`** (`ap-southeast-1`) để truy cập từ Việt Nam nhanh nhất.
3. Sau khi tạo xong, vào mục **Connection Details** và lấy **2 chuỗi kết nối**:
   - **Pooled connection** (chọn mục *Connection pooling = ON*, hostname có `-pooler`) → dùng làm **`DATABASE_URL`**:
     ```text
     postgresql://neondb_owner:PASSWORD@ep-xxx-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&connect_timeout=15
     ```
   - **Direct connection** (tắt *Connection pooling*, hostname KHÔNG có `-pooler`) → dùng làm **`DIRECT_URL`**:
     ```text
     postgresql://neondb_owner:PASSWORD@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&connect_timeout=15
     ```
   *(Lưu ý: Nếu chuỗi Neon copy ra chưa có `&connect_timeout=15`, nên thêm vào cuối để đảm bảo request đầu tiên đánh thức DB luôn mượt mà).*

---

## Bước 2: Tạo Bảng & Nạp Dữ Liệu Ban Đầu Từ Máy Cá Nhân (Không Cần Docker)

1. Mở file `server/.env` (hoặc copy từ `server/.env.example`) và dán 2 chuỗi `DATABASE_URL`, `DIRECT_URL` vừa lấy ở Bước 1 vào.
2. Mở terminal tại thư mục gốc `D:\Projects\Company\HRM_System` và chạy lần lượt:
   ```powershell
   # Cài đặt thư viện & sinh Prisma Client
   npm install

   # Đẩy cấu trúc bảng lên Neon PostgreSQL
   npm run db:push

   # Nạp 11 bộ phận, 12 tài khoản mặc định & toàn bộ nhân sự + lịch mẫu từ file Excel
   npm run db:seed
   ```
3. (Tùy chọn) Chạy thử ngay trên máy cá nhân với **1 lệnh duy nhất**:
   ```powershell
   npm run dev
   ```
   Mở trình duyệt tại `http://localhost:5173`.

---

## Bước 3: Đẩy Code Lên GitHub

Kiểm tra `git status` (file mẫu có thông tin nhân sự thật `docs/samples/*.xlsx` và `.env` đã được `.gitignore` tự động bỏ qua), sau đó commit và push lên repo của bạn:

```powershell
git add .
git commit -m "Complete HRM 2027 lightweight free-tier architecture"
git push -u origin main
```

---

## Bước 4: Deploy All-in-One Miễn Phí Lên Vercel (~2 Phút)

Hệ thống đã cấu hình sẵn `vercel.json` và `api/index.ts` để chạy **cả Giao diện React + Backend Express API chung một tên miền duy nhất**.

1. Truy cập [https://vercel.com](https://vercel.com) và đăng nhập bằng GitHub.
2. Bấm **Add New... → Project** → chọn repository **`HRM_System`** của bạn.
3. Trong phần cấu hình:
   - **Framework Preset**: Để mặc định hoặc chọn `Other` (Vercel tự đọc file `vercel.json` ở thư mục gốc).
   - **Root Directory**: Giữ nguyên `./` (thư mục gốc).
4. Mở mục **Environment Variables**, thêm 3 biến sau:
   - `DATABASE_URL`: *(dán chuỗi **Pooled** của Neon)*
   - `DIRECT_URL`: *(dán chuỗi **Direct** của Neon)*
   - `JWT_SECRET`: *(nhập 1 chuỗi bí mật ngẫu nhiên dài ít nhất 32 ký tự, ví dụ `damvac-golf-hrm-2027-prod-secret-key-99`)*
5. Bấm **Deploy** và đợi khoảng 1–2 phút.

Sau khi Deploy xong, bạn sẽ nhận được đường dẫn `https://hrm-system-xxx.vercel.app` để gửi cho toàn bộ 11 Bộ phận sử dụng ngay!

---

## Tài Khoản Đăng Nhập Mặc Định (Sau Khi Seed)

- **Admin toàn hệ thống**: `admin@damvacgolf.vn` / `Admin@2027` *(nên đổi mật khẩu ngay sau lần đăng nhập đầu tiên)*
- **11 Tài khoản Trưởng bộ phận** (mật khẩu mặc định `Dept@2027`):
  - `hcns@damvacgolf.vn`, `muahang@damvacgolf.vn`, `tckt@damvacgolf.vn`, `baotri@damvacgolf.vn`, `baoduong@damvacgolf.vn`, `kinhdoanh@damvacgolf.vn`, `fo@damvacgolf.vn`, `dieuhanh@damvacgolf.vn`, `nhahang@damvacgolf.vn`, `bepnh@damvacgolf.vn`, `santap@damvacgolf.vn`.

---

## Tùy Chọn Bổ Sung: Deploy Lên Render / Koyeb (1 Web Service Duy Nhất)

Nếu muốn chuyển sang **Render** hoặc **Koyeb** Free Tier (1 process Node.js phục vụ cả API lẫn file tĩnh React):
- **Build Command**: `npm install && npm run build`
- **Start Command**: `node server/dist/index.js`
- **Environment Variables**: `SERVE_STATIC=true`, `NODE_ENV=production`, `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`.
- Có thể gắn thêm [UptimeRobot](https://uptimerobot.com) miễn phí ping 5 phút/lần vào `https://<domain>/api/v1/health?db=1` để giữ server không ngủ đông.

---

## Sao Lưu Tự Động Hằng Ngày (23:00 VN — GitHub Actions)

Hệ thống đã tích hợp sẵn workflow [`.github/workflows/daily-backup.yml`](../.github/workflows/daily-backup.yml) tự động chạy lúc `23:00` giờ Việt Nam (`16:00 UTC`) hằng ngày:
1. Vào **GitHub Repository → Settings → Secrets and variables → Actions**, thêm các Repository Secrets:
   - `DATABASE_URL` *(chuỗi Pooled Neon)*
   - `DIRECT_URL` *(chuỗi Direct Neon — ưu tiên dùng cho CLI backup)*
   - *(Tùy chọn lưu thêm lên Google Drive cá nhân — OAuth2 giống Bot Bảo dưỡng)*: `GDRIVE_FOLDER_ID`, `GDRIVE_CLIENT_ID`, `GDRIVE_CLIENT_SECRET`, `GDRIVE_REFRESH_TOKEN` (lấy nhanh bằng lệnh `npm run gdrive:auth`).
   - *(Hoặc nếu dùng Google Workspace Shared Drive)*: `GDRIVE_FOLDER_ID` và `GDRIVE_SERVICE_ACCOUNT_JSON`.
2. Mỗi đêm workflow sẽ xuất file nén `.json.gz` kèm `.sha256`, lưu làm **GitHub Artifact trong 30 ngày** (và upload lên Google Drive nếu đã cấu hình).
3. Chạy thủ công trên máy IT khi cần:
   - Tạo bản sao lưu: `npm run db:backup -- --year=2027`
   - Kiểm tra trước khi khôi phục: `npm run db:restore -- --file=backups/HRM_BACKUP_2027_xxxx.json.gz --dry-run`
   - Khôi phục dữ liệu: `npm run db:restore -- --file=backups/HRM_BACKUP_2027_xxxx.json.gz --mode=MERGE_UPSERT`
