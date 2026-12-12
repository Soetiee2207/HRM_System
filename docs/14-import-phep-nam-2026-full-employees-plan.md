# Kế hoạch Import Nhân sự, Mã NV & Ngày ký HĐLĐ từ `PHÉP NĂM 2026.xlsx` (Sheet `FULL`)

> **Tài liệu số:** `14`  
> **Đối tượng thực hiện:** Hydrogen (Dev/AI Agent)  
> **File nguồn:** `C:\Users\HRL.IT02\Downloads\PHÉP NĂM 2026.xlsx` — Sheet **`FULL`**  
> **Mục tiêu:** Đồng bộ lại **Mã nhân viên thật (`3001`, `9001`...)** thay cho mã tạm `HRL001..HRL176`, nạp đầy đủ **Ngày ký HĐLĐ (`contractDate`)** để hệ thống tự động tính **Phép thâm niên (cứ đủ 5 năm +1 ngày)**, đồng bộ quỹ **Phép năm & Phép tồn (tối đa 2 ngày)**, và **riêng `BP.Caddie` chỉ import đúng 2 nhân sự quản lý (Tổ trưởng/TBP & Tổ phó/PBP)**, bỏ qua các caddie còn lại.

---

## 1. Kết quả khảo sát thực tế file Excel & Database hiện tại

| Hạng mục | Dữ liệu thực tế trong `PHÉP NĂM 2026.xlsx` (Sheet `FULL`) | Dữ liệu hiện có trong PostgreSQL |
| :--- | :--- | :--- |
| **Tổng số dòng** | `242` dòng trên `12` bộ phận (`BP.HCNS`..`BP.BếpNH` + `BP.Caddie`) | `176` nhân sự trên `12` bộ phận (đã có `BP.Caddie` gồm 2 người) |
| **Bộ phận `BP.Caddie`** | `69` dòng: dòng `179` (`Trịnh Xuân Hưng` - `9001` - `TBP`), dòng `180` (`Nguyễn Thị Thu Hằng` - `9002` - `PBP`), và `67` caddie mang số hiệu (`01`, `02`, `05`...) | Đang có sẵn 2 người: `HRL175` (`Trịnh Xuân Hưng`) và `HRL176` (`Nguyễn Thị Thu Hằng`) |
| **Số dòng mục tiêu sau lọc** | **`175` nhân sự** (`242 - 67` caddie thường bị bỏ qua) | `176` nhân sự (mã đang là mã tạm `HRL001`..`HRL176`, `contractDate = null`) |
| **Sai khác cần lưu ý** | • Tên bộ phận `BP. Mua hàng` có khoảng trắng sau dấu chấm<br/>• `1` dòng thiếu Mã NV, `13` dòng thiếu Ngày ký HĐLĐ<br/>• **Trùng tên khác bộ phận:** `Nguyễn Thị Thu Hằng` xuất hiện ở cả `BP. Mua hàng` (`7002`) và `BP.Caddie` (`9002`) | • Tên bộ phận trong DB là `BP.Mua hàng` (không có khoảng trắng)<br/>• Nhân sự đang gắn với lịch tuần `DailySchedule` qua khóa ngoại `Employee.id` (UUID) |

---

## 2. Quy tắc ánh xạ dữ liệu & Xử lý an toàn (Bắt buộc)

### 2.1. Ánh xạ cột Excel (Sheet `FULL`, bắt đầu từ dòng `6`) → Database

| Cột Excel | Tiêu đề Excel | Trường đích trong DB | Quy tắc chuyển đổi |
| :---: | :--- | :--- | :--- |
| `C` | `HỌ VÀ TÊN` | `Employee.fullName` | `trim()` + chuẩn hóa khoảng trắng đơn |
| `D` | `MÃ NV` | `Employee.employeeCode` | `trim().toUpperCase()` (VD: `3001`, `9001`, `11002`). **Giữ nguyên `Employee.id` (UUID)** để bảo toàn 100% lịch chia ca, audit log, đơn nghỉ và tài khoản đã gán |
| `E` | `CHỨC DANH CÔNG VIỆC` | `Employee.position` | Cập nhật khi tạo mới; với NV đã có trong DB chỉ cập nhật nếu DB đang để mặc định `"Nhân viên"` hoặc trống (tránh ghi đè chức vụ/tổ chi tiết đã có) |
| `F` | `BỘ PHẬN` | `Employee.departmentId` | Chuẩn hóa `code.replace(/^BP\.\s*/i, 'BP.').trim()` (VD: `BP. Mua hàng` → `BP.Mua hàng`) rồi map sang `Department.id` |
| `G, H, I` hoặc `J` | `N / T / N` hoặc `NGÀY KÝ HĐLĐ` | `Employee.contractDate` | Ưu tiên đọc `G/H/I` (ngày/tháng/năm) → `YYYY-MM-DD`, fallback đọc giá trị `Date`/formula result ở cột `J`. Dùng làm gốc tính **Phép thâm niên = `Math.floor(số_năm / 5)`** |
| `L` | `PHÉP NĂM` | `EmployeeAnnualLeaveConfig.annualEntitlement` | Mặc định `12` (hoặc số hợp lệ từ cột `L` trong `[0..30]`) |
| `N` | `PHÉP TỒN` | `EmployeeAnnualLeaveConfig.carryOverDays` | Đọc giá trị số (kể cả kết quả công thức `VLOOKUP`), kẹp cứng vào `[0, 2.0]`; hạn dùng mặc định `YYYY-03-31` |

### 2.2. Quy tắc lọc riêng cho `BP.Caddie`
- Với mọi dòng thuộc bộ phận `BP.Caddie`:
  - **CHỈ IMPORT** các dòng có chức danh thuộc nhóm quản lý tổ/bộ phận: `TBP`, `PBP`, `Tổ trưởng`, `Tổ phó`, `Trưởng bộ phận`, `Phó bộ phận` (khớp chính xác 2 người: **`Trịnh Xuân Hưng` (`9001`)** và **`Nguyễn Thị Thu Hằng` (`9002`)**).
  - **BỎ QUA TOÀN BỘ** các dòng caddie còn lại (chức danh là số hiệu `01`, `02`, `05`... hoặc `Caddie`) và ghi nhận số lượng bỏ qua (`skippedCaddiesCount`) trong báo cáo import.

### 2.3. Quy tắc khớp nhân sự & Chống lỗi dữ liệu
1. **Khớp nhân sự theo khóa kép `(normalizedDepartmentCode + normalizedFullName)` trước**, sau đó mới fallback theo `employeeCode`:
   - *Bắt buộc* để không bị gộp nhầm `Nguyễn Thị Thu Hằng` (`BP.Mua hàng` - `7002`) với `Nguyễn Thị Thu Hằng` (`BP.Caddie` - `9002`).
2. **Đổi mã `employeeCode` an toàn không đụng Unique Constraint:**
   - Kiểm tra trùng mã NV ngay trong tập dữ liệu Excel trước khi chạy transaction.
   - Nếu mã mới đã tồn tại ở một bản ghi khác (hiếm), tạm đổi sang mã tạm hoặc báo lỗi rõ ràng ở bước dry-run.
   - Với `1` dòng thiếu Mã NV trong Excel: nếu khớp được nhân sự cũ trong DB thì giữ nguyên mã cũ và in cảnh báo; nếu là nhân sự mới chưa có mã thì bỏ qua + in cảnh báo để HCNS bổ sung.
3. **Với `13` dòng thiếu Ngày ký HĐLĐ:**
   - Không làm dừng quá trình import; giữ nguyên `contractDate` hiện có (hoặc `null`) và in danh sách cụ thể (Dòng, Mã NV, Họ tên, Bộ phận) để HCNS kiểm tra bổ sung sau.
4. **Không tự động xóa nhân sự đang có trong DB:**
   - Nhân sự có trong DB nhưng không có trong sheet `FULL` (VD: nhân sự mới vào thử việc hoặc vừa thêm tay) được giữ nguyên `ACTIVE` và liệt kê ở mục `dbOnlyEmployees` để HCNS đối chiếu.
   - Nhân sự có trong sheet `FULL` (sau khi đã lọc Caddie) nhưng chưa có trong DB → tạo mới `Employee` (`status: 'ACTIVE'`, `employmentType: 'FULL_TIME'`, `joinDate = contractDate ?? today`) kèm `EmployeeAnnualLeaveConfig`.

---

## 3. Các Task chi tiết giao cho Hydrogen thực hiện

### Task 1: Viết script Import CLI có Dry-Run & Apply (`server/src/scripts/import-phep-nam-2026.ts`)
- Thêm npm script trong `server/package.json` và root `package.json`:
  - `"db:import-phep-2026": "tsx server/src/scripts/import-phep-nam-2026.ts"`
- Tham số hỗ trợ:
  - `--file="C:\Users\HRL.IT02\Downloads\PHÉP NĂM 2026.xlsx"` (mặc định đường dẫn này nếu không truyền)
  - `--year=2026` (và tùy chọn `--sync-years=2026,2027` để đồng bộ cấu hình phép năm cho cả 2026 & 2027, trong đó `carryOverDays` chỉ nạp cho năm gốc `2026`, không tự nhân bản phép tồn sang 2027)
  - `--dry-run` (mặc định): chỉ đọc Excel, đối chiếu DB, in báo cáo chi tiết:
    - Tổng dòng đọc / số Caddie bị bỏ qua (`67`)
    - Số NV khớp để cập nhật Mã NV + `contractDate`
    - Số NV tạo mới
    - Danh sách dòng thiếu Mã NV / thiếu Ngày ký HĐLĐ
    - Danh sách NV có trong DB nhưng không có trong Excel
    - Bảng kiểm chứng mẫu 5 nhân sự (tên, mã cũ → mã mới, ngày HĐLĐ, số năm làm việc, phép thâm niên `INT(năm/5)`).
  - `--apply`: chạy thật trong `prisma.$transaction`, cập nhật DB và in kết quả cuối cùng.

### Task 2: Nâng cấp API `POST /api/v1/leave-ledger/import-excel` (`server/src/modules/leave-ledger/leave-ledger.routes.ts`)
- Tách logic đọc sheet `FULL` & chuẩn hóa thành helper dùng chung `server/src/utils/phepNamImport.util.ts` để cả **Script CLI** và **nút Import Excel trên Web (`/leave-ledger`)** dùng chung 1 bộ quy tắc:
  - Chuẩn hóa mã bộ phận (`BP. Mua hàng` → `BP.Mua hàng`).
  - Lọc riêng `BP.Caddie` chỉ lấy 2 quản lý (`TBP`/`PBP`/`Tổ trưởng`/`Tổ phó`).
  - Khớp theo `(departmentCode + fullName)` trước, cập nhật lại `employeeCode` & `contractDate` mà giữ nguyên UUID.
  - Hỗ trợ tùy chọn `createMissing=true` trên Web (mặc định `true` cho sheet `FULL`) và hiển thị rõ ở bảng Preview Dry-Run trên [LeaveLedgerPage.tsx](file:///D:/Projects/Heron_Lake/HRM_System/client/src/features/leave-ledger/LeaveLedgerPage.tsx): cột `Mã cũ → Mã mới`, `Ngày HĐLĐ`, `Thâm niên (ngày)`, `Bỏ qua Caddie`.

### Task 3: Chạy Dry-Run, Apply lên DB thực tế & Kiểm chứng
1. Chạy `--dry-run` trước, kiểm tra không có trùng mã NV, kiểm tra `Nguyễn Thị Thu Hằng` ở `BP.Mua hàng` (`7002`) và `BP.Caddie` (`9002`) khớp đúng người.
2. Chạy `--apply` để import vào Neon PostgreSQL.
3. Truy vấn kiểm chứng lại trên DB:
   - `BP.Caddie` vẫn chỉ có đúng **2 nhân sự** (`9001` Trịnh Xuân Hưng — HĐLĐ `2008-06-01`, `9002` Nguyễn Thị Thu Hằng — HĐLĐ `2008-03-01`).
   - `BP.HCNS` có mã thật `3001`, `3002`, `3003`, `3004`, `11002`... kèm `contractDate` đầy đủ.
   - Kiểm tra công thức thâm niên trên `leaveBalance.util.ts` khớp 100% quy tắc `cứ 5 năm +1 ngày` (VD: `2007-01-01` → 19 năm → `+3` ngày; `2016-02-01` → 10 năm → `+2` ngày; `2023-06-01` → 3 năm → `0` ngày).
4. Viết thêm unit test trong `server/src/utils/phepNamImport.util.test.ts` (test chuẩn hóa `BP. Mua hàng`, test lọc `BP.Caddie` chỉ giữ 2 quản lý, test trùng tên khác bộ phận).
5. Chạy `npm test` và `npm run build` đảm bảo xanh toàn bộ.
