# 12. Kế Hoạch Nâng Cấp Hệ Thống Sao Lưu & Khôi Phục Dữ Liệu (Backup & Restore — Giao Cho Hydrogen)

Tài liệu này mô tả chi tiết kế hoạch và danh sách task để **Hydrogen** nâng cấp toàn diện phân hệ **Sao lưu (Backup) & Khôi phục (Restore)** cho **HRM Work Schedule System (2027)**, đáp ứng yêu cầu vận hành thực tế cho 11 Bộ phận (~174+ nhân sự) trên hạ tầng miễn phí **Vercel + Neon PostgreSQL**.

---

## 1. Hiện Trạng & Vấn Đề Cần Giải Quyết

Qua rà soát mã nguồn hiện tại (`server/src/modules/reports/reports.routes.ts` và `client/src/features/reports/ReportsPage.tsx`), phần backup mới dừng ở mức tối thiểu:
1. **Chỉ có backup thủ công**: Admin phải bấm tay nút `Backup 2027` để tải file `.json`; chưa có lịch sao lưu tự động hằng ngày (như lúc `23:00`) và chưa có nơi lưu trữ dự phòng tự động.
2. **Thiếu 2/8 bảng của database**: Hiện mới export 6 bảng (`departments`, `shiftRules`, `employees`, `schedules`, `weeklyMetas`, `weekLocks`), chưa có `scheduleAuditLogs` và chưa có tùy chọn export `users` an toàn.
3. **Chưa có chức năng Khôi phục (Restore)**: Chưa có API/CLI/UI để kiểm tra tính toàn vẹn file và nạp ngược dữ liệu từ file backup vào PostgreSQL.
4. **Rủi ro dung lượng & timeout trên Vercel Hobby**: `vercel.json` giới hạn `maxDuration: 10` giây; việc `JSON.stringify(payload, null, 2)` không nén cho ~63.000+ bản ghi lịch cả năm có thể phình dung lượng và chạm giới hạn response/timeout.

---

## 2. Kiến Trúc Sao Lưu & Khôi Phục Mục Tiêu (2 Lớp An Toàn)

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ LỚP 1: TỰ ĐỘNG HẰNG NGÀY (23:00 VN = 16:00 UTC) — KHÔNG BỊ GIỚI HẠN 10s │
│  GitHub Actions Cron (.github/workflows/daily-backup.yml)               │
│   └─► Chạy server/src/scripts/backup-cli.ts (kết nối DIRECT_URL Neon)   │
│        ├─► Xuất file nén HRM_BACKUP_2027_YYYY-MM-DD.json.gz + SHA-256   │
│        ├─► Lưu GitHub Actions Artifact (giữ 30 ngày)                    │
│        └─► (Tùy chọn) Upload lên Google Drive Folder qua Service Account│
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│ LỚP 2: CHỦ ĐỘNG TRÊN WEB ADMIN (ReportsPage -> BackupRestoreModal)      │
│  1. GET  /api/v1/backup/export          (Tải .json.gz / .json, có hash) │
│  2. POST /api/v1/backup/restore/preview (Dry-run kiểm tra file & hash)  │
│  3. POST /api/v1/backup/restore         (Khôi phục an toàn theo batch)  │
│  4. CLI  npm run db:backup / db:restore (Dành cho IT khôi phục nhanh)   │
└─────────────────────────────────────────────────────────────────────────┘
```

### Quy chuẩn định dạng file Backup (`schemaVersion: 2`)
```json
{
  "schemaVersion": 2,
  "app": "hrm-schedule-system",
  "exportedAt": "2027-01-15T16:00:00.000Z",
  "year": 2027,
  "options": {
    "includeUsers": false,
    "includeAuditLogs": true
  },
  "counts": {
    "departments": 11,
    "shiftRules": 260,
    "employees": 175,
    "users": 0,
    "schedules": 12400,
    "weeklyMetas": 525,
    "weekLocks": 22,
    "scheduleAuditLogs": 430
  },
  "checksum": "<sha256-hex-of-canonical-data-json>",
  "data": {
    "departments": [],
    "shiftRules": [],
    "employees": [],
    "users": [],
    "schedules": [],
    "weeklyMetas": [],
    "weekLocks": [],
    "scheduleAuditLogs": []
  }
}
```
> **Lưu ý mở rộng cho Giai đoạn 2 (Bảng phép) & Giai đoạn 3 (Tăng ca)**: Khi thêm bảng mới vào `schema.prisma`, chỉ cần bổ sung key tương ứng vào `data` và `counts` trong `backup.service.ts` mà không phá vỡ khả năng đọc các file backup `schemaVersion: 2` cũ.

---

## 3. Danh Sách Task Chi Tiết Cho Hydrogen (`Task 12.1` → `Task 12.7`)

### Task 12.1: Khởi Tạo Module `backup` & Biến Môi Trường
- [ ] Tạo thư mục mới `server/src/modules/backup/` gồm:
  - `backup.types.ts`: Định nghĩa TypeScript interfaces + Zod schema validate cấu trúc file backup (`schemaVersion: 1 | 2`, `year`, `checksum`, `counts`, `data`). Hỗ trợ đọc ngược file backup cũ (`schemaVersion` chưa có — format từ `/reports/backup` hiện tại).
  - `backup.service.ts`: Chứa toàn bộ logic đóng gói, tính `SHA-256`, nén/giải nén `node:zlib` (`gzipSync` / `gunzipSync`), preview (dry-run) và restore.
  - `backup.routes.ts`: Express Router gắn `authenticate` + `requireAdmin`.
- [ ] Mount router trong `server/src/app.ts`: `app.use('/api/v1/backup', backupRouter);`
- [ ] Cập nhật `server/src/config/env.ts` và `server/.env.example` bổ sung các biến tùy chọn (không bắt buộc khi chạy dev):
  - `BACKUP_CRON_SECRET` *(tùy chọn, tối thiểu 16 ký tự nếu kích hoạt gọi qua HTTP)*
  - `GDRIVE_FOLDER_ID` *(tùy chọn, ID thư mục Google Drive lưu backup)*
  - `GDRIVE_SERVICE_ACCOUNT_JSON` *(tùy chọn, chuỗi JSON hoặc base64 của Google Service Account)*

### Task 12.2: Nâng Cấp Export Backup Đầy Đủ 8 Bảng + Nén Gzip + SHA-256
- [ ] Trong `server/src/modules/backup/backup.service.ts`, viết hàm `createBackupSnapshot(options)`:
  - Tham số: `year` (mặc định `2027`), `includeAuditLogs` (mặc định `true`), `includeUsers` (mặc định `false` để tránh lộ `passwordHash` khi tải qua trình duyệt; CLI nội bộ có thể truyền `includeUsers: true` và **chỉ lấy các trường an toàn hoặc giữ `passwordHash` khi chạy ở chế độ `full-cli`**).
  - Truy vấn song song bằng `Promise.all` các bảng:
    - `Department`, `DepartmentShiftRule`, `Employee`, `DailySchedule` (lọc `${year - 1}-12-28` → `${year + 1}-01-03`), `WeeklyEmployeeMeta` (`year`), `WeekDepartmentLock` (`year`), `ScheduleAuditLog` (`year`, nếu `includeAuditLogs = true`), `User` (nếu `includeUsers = true`).
  - Tính `checksum = crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex')`.
  - Dùng `JSON.stringify(payload)` dạng compact (không thụt dòng 2 space) để giảm ~35% kích thước thô; nếu `format === 'gzip'` (mặc định) thì nén bằng `zlib.gzipSync(buf, { level: 6 })`.
- [ ] Tạo endpoint `GET /api/v1/backup/export` (chỉ `ADMIN`):
  - Query: `?year=2027&format=gzip|json&includeAuditLogs=true`
  - Trả về header `X-Backup-Checksum`, `Content-Disposition`:
    - `HRM_BACKUP_{year}_{YYYY-MM-DD}.json.gz` (`application/gzip`) hoặc `.json` (`application/json; charset=utf-8`).
- [ ] Giữ tương thích ngược `GET /api/v1/reports/backup` trong `reports.routes.ts` (gọi lại `createBackupSnapshot` với `format: 'json'` để không gãy API cũ).

### Task 12.3: Xây Dựng API Kiểm Tra (Dry-Run) & Khôi Phục An Toàn (Safe Restore)
- [ ] Trong `server/src/modules/backup/backup.service.ts`, viết hàm `parseAndValidateBackupBuffer(buffer, filename)`:
  - Tự động phát hiện file `.gz` qua magic bytes (`0x1f 0x8b`) và giải nén bằng `zlib.gunzipSync` (giới hạn kích thước giải nén tối đa `25MB` chống zip bomb).
  - Parse JSON và validate qua Zod schema (tương thích cả file backup v1 cũ không có `schemaVersion`).
  - Nếu có `checksum`, tính lại `SHA-256` của `JSON.stringify(payload.data)` và đối chiếu; trả về cờ `checksumValid: boolean`.
- [ ] Viết endpoint `POST /api/v1/backup/restore/preview` (dùng `multer` memoryStorage, giới hạn upload `10MB`, chỉ `ADMIN`):
  - Không ghi bất cứ thứ gì vào DB.
  - Trả về: `schemaVersion`, `exportedAt`, `year`, `checksumValid`, `counts` (số bản ghi từng bảng trong file) và `currentDbCounts` (số bản ghi hiện tại trong DB cho năm đó) để Admin đối chiếu trước khi bấm khôi phục.
- [ ] Viết endpoint `POST /api/v1/backup/restore` (chỉ `ADMIN`):
  - Nhận file upload + `mode`: `'MERGE_UPSERT'` (mặc định) hoặc `'REPLACE_YEAR'` + `confirmText` (bắt buộc đúng `RESTORE-{year}` khi dùng `REPLACE_YEAR`).
  - Từ chối ngay (`400 Bad Request`) nếu file sai schema hoặc `checksumValid === false`.
  - Thực hiện khôi phục theo đúng thứ tự khóa ngoại (sử dụng `chunkArray` trong `server/src/utils/batch.util.ts` với kích thước batch `100–200` để tối ưu tốc độ trên Neon):
    1. `Department` (upsert theo `id` / `code`)
    2. `DepartmentShiftRule` (upsert theo `uq_dept_shift_code`)
    3. `Employee` (upsert theo `id` / `employeeCode`)
    4. *(Nếu `mode === 'REPLACE_YEAR'`)*: Xóa `DailySchedule` (trong khoảng ngày của `year`), `WeeklyEmployeeMeta` (`year`), `WeekDepartmentLock` (`year`) trước khi nạp lại.
    5. `DailySchedule` (upsert/createMany theo `uq_employee_work_date`, ép `updatedById = null` nếu user không tồn tại trong DB để tránh lỗi FK).
    6. `WeeklyEmployeeMeta` (upsert theo `uq_employee_year_week`).
    7. `WeekDepartmentLock` (upsert theo `uq_year_week_dept_lock`, ép `updatedById = null` nếu user không tồn tại).
    8. `ScheduleAuditLog` (tùy chọn `skipDuplicates: true`, ép `changedById = null` nếu user không tồn tại).
  - Trả về báo cáo chi tiết số bản ghi đã khôi phục từng bảng và thời gian thực thi (`durationMs`).

### Task 12.4: Xây Dựng CLI Script Backup & Restore Cho IT (`npm run db:backup` & `npm run db:restore`)
- [ ] Tạo `server/src/scripts/backup-cli.ts`:
  - Chạy qua `tsx`, dùng `DIRECT_URL` (fallback `DATABASE_URL`) để tránh timeout của Serverless/Pooler.
  - Tham số dòng lệnh: `--year=2027`, `--out=backups/`, `--include-users=true|false`, `--upload-gdrive=true|false`.
  - Xuất file `HRM_BACKUP_{year}_{YYYY-MM-DD_HHmm}.json.gz` kèm file `.sha256` cùng thư mục.
  - Nếu `--upload-gdrive=true` và có `GDRIVE_FOLDER_ID` + `GDRIVE_SERVICE_ACCOUNT_JSON`: dùng `fetch` + JWT ký bằng `node:crypto` (không cần cài thêm SDK `googleapis` nặng nề) để upload multipart thẳng lên Google Drive API v3 và tự dọn các bản backup quá `30 ngày` trong thư mục đó.
- [ ] Tạo `server/src/scripts/restore-cli.ts`:
  - Chạy qua `tsx`: `npm run db:restore -- --file=backups/HRM_BACKUP_2027_xxxx.json.gz --mode=MERGE_UPSERT [--dry-run]`.
  - Cho phép IT khôi phục dữ liệu quy mô lớn từ máy local mà không bao giờ sợ timeout 10s của Vercel.
- [ ] Cập nhật `server/package.json` và root `package.json`:
  - `"db:backup": "npm --workspace server run db:backup"`
  - `"db:restore": "npm --workspace server run db:restore"`
- [ ] Thêm `backups/` vào `.gitignore` để tuyệt đối không commit file dữ liệu nhân sự thật lên Git!

### Task 12.5: Thiết Lập Tự Động Sao Lưu Hằng Ngày Lúc 23:00 Giờ Việt Nam (GitHub Actions)
- [ ] Tạo file `.github/workflows/daily-backup.yml`:
  - Trigger:
    - `schedule`: `cron: '0 16 * * *'` (`16:00 UTC` = **`23:00` giờ Việt Nam** hằng ngày).
    - `workflow_dispatch`: Cho phép IT bấm chạy tay bất kỳ lúc nào trên GitHub.
  - Các bước trong job:
    1. Checkout repo + Setup Node 22 + `npm ci` + `npm --workspace server run prisma:generate`.
    2. Chạy `npm run db:backup -- --year=2027 --out=backups --upload-gdrive=true` (truyền `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, và tùy chọn `GDRIVE_FOLDER_ID`, `GDRIVE_SERVICE_ACCOUNT_JSON` từ GitHub Secrets).
    3. Upload thư mục `backups/` lên `actions/upload-artifact@v4` với `retention-days: 30` (luôn có 30 bản sao lưu gần nhất ngay cả khi chưa cấu hình Google Drive).
- [ ] Ghi ngắn gọn phần hướng dẫn thiết lập GitHub Secrets & Google Drive Service Account vào cuối tài liệu hoặc `docs/08-free-deployment-guide.md`.

### Task 12.6: Nâng Cấp Giao Diện Admin (`BackupRestoreModal.tsx`)
- [ ] Tạo component `client/src/components/backup/BackupRestoreModal.tsx` (chỉ hiển thị cho `ADMIN`, mở từ nút **`Sao lưu & Khôi phục`** trên `ReportsPage.tsx` thay cho nút `Backup 2027` cũ):
  - **Tab 1 — Sao lưu (Backup)**:
    - Chọn năm (`2027`), định dạng tải (`.json.gz` khuyến nghị hoặc `.json`), checkbox `Bao gồm lịch sử chỉnh sửa (Audit Log)`.
    - Nút **Tải bản sao lưu ngay** → gọi `GET /api/v1/backup/export`, hiển thị toast thành công kèm mã rút gọn `SHA-256`.
  - **Tab 2 — Khôi phục (Restore)**:
    - Ô chọn file `.json.gz` / `.json` → tự động gọi `POST /api/v1/backup/restore/preview`.
    - Hiển thị bảng đối chiếu: ngày xuất file, trạng thái checksum (`Hợp lệ` màu xanh / `Sai mã kiểm tra` màu đỏ chặn khôi phục), bảng so sánh số lượng bản ghi trong file vs DB hiện tại.
    - Chọn chế độ: **Gộp bổ sung an toàn (`MERGE_UPSERT`)** hoặc **Thay thế toàn bộ năm (`REPLACE_YEAR`)** (nếu chọn `REPLACE_YEAR` bắt buộc gõ `RESTORE-2027` mới bật nút xác nhận).
    - Sau khi khôi phục xong, invalidate toàn bộ React Query cache (`schedules`, `monthly-report`, `employees`, `departments`) và thông báo số bản ghi đã khôi phục.

### Task 12.7: Unit Test & Kiểm Thử Toàn Diện
- [ ] Tạo `server/src/modules/backup/backup.service.test.ts` (chạy bằng `tsx --test` khớp `npm test` hiện tại):
  1. Kiểm thử tính `SHA-256` & đối chiếu checksum khớp khi dữ liệu nguyên vẹn.
  2. Kiểm thử phát hiện file bị sửa/hỏng (`checksumValid === false`).
  3. Kiểm thử nén `gzip` và giải nén `gunzip` tự động nhận diện magic bytes `.gz` vs `.json` thuần.
  4. Kiểm thử tương thích ngược với file backup v1 cũ (không có `schemaVersion`, không có `checksum`).
  5. Kiểm thử chặn file sai định dạng / thiếu trường bắt buộc qua Zod.
- [ ] Chạy toàn bộ bộ lệnh kiểm tra trước khi hoàn tất:
  - `.\node_modules\.bin\tsc.cmd --noEmit -p api/tsconfig.json`
  - `npm run build`
  - `npm test`
  - Chạy thử `npm run db:backup -- --year=2027 --out=backups` và `npm run db:restore -- --file=... --dry-run` xác nhận chạy mượt.

---

## 4. Definition of Done (Tiêu Chí Nghiệm Thu)

- [ ] Backup bao phủ đủ dữ liệu cốt lõi (`departments`, `shiftRules`, `employees`, `schedules`, `weeklyMetas`, `weekLocks`, `scheduleAuditLogs` và tùy chọn `users` ở CLI).
- [ ] Hỗ trợ tải file nén `.json.gz` kèm `SHA-256` hoạt động ổn định trong giới hạn 10s của Vercel.
- [ ] Có quy trình **Preview (Dry-run) → Xác nhận → Restore** an toàn trên giao diện Admin và qua CLI (`npm run db:restore`), đảm bảo không lỗi khóa ngoại (`FK`).
- [ ] Có workflow `.github/workflows/daily-backup.yml` tự động sao lưu hằng ngày lúc `23:00` giờ VN (lưu Artifact 30 ngày + hỗ trợ đẩy Google Drive).
- [ ] Thư mục `backups/` đã được đưa vào `.gitignore`.
- [ ] `tsc`, `npm run build`, `npm test` đạt **0 lỗi, 100% pass**.
