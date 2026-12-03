# 03. Quy Tắc Nghiệp Vụ, Khóa Tuần 2027 & Công Thức Theo Bộ Phận (Từ File Mẫu Thực Tế)

Tài liệu này được đúc kết trực tiếp từ việc bóc tách toàn bộ công thức của **11 Bộ phận** trong file Excel thực tế **`CA TỔNG TUẦN 49. 30.11.2026-06.12.2026.xlsx`** của **Công ty Cổ phần Khu nghỉ dưỡng và Sân golf Đầm Vạc**.

---

## 1. Bảng Chú Giải Ký Hiệu Chuẩn Của Công Ty

Hệ thống giữ nguyên bộ ký hiệu ca làm việc và nghỉ thực tế đang sử dụng (cột `O..T` trên file Excel gốc):

### 1.1. Nhóm Ký Hiệu Đi Làm (`countsAsWork = true`)
| Ký hiệu gốc | Ý nghĩa nghiệp vụ | Biến thể thực tế trong các bộ phận |
| :---: | :--- | :--- |
| `HC` | Hành chính | `HC`, `HCNH`, `HC(K3)`, `HC(K7)`, `HC(K12)`, `HC(K16)`, `1/2HC`, `HC\n1/2P` |
| `A` | Ca sáng (từ 3h00 → 5h30, mốc ca bắt đầu + 8/8.5h) | `A`, `1/2A`, `A4`, `A4.5`, `A5`, `A5.5`, `A6`, `A6.5`, `A7`, `A7.5`, `A8`, `A8.5`, `A9`, `A9.5`, `A10`, `A10.5`, `A11`, `A11.5`, `A12`, `ALT`, `ABK`, `ALTTN`, `A5.5LTTN`, `A7(K3/K7/K12/K16)`, `A6.5(K3/K7/K12/K16)`, `A9(K12/K16)`, `A10.5 LT`, `A10.5 gán key`, `A11 gán key`, `A11.5 gán key`, `A12BK` |
| `B` | Ca chiều (từ 11h00 – 19h30) | `B`, `B1`, `B10`, `B11`, `B13`, `B13.5`, `B14`, `B15`, `BLT`, `BBK`, `BBKLT`, `BBK gán key` |
| `C` | Ca đêm (Bảo trì) | `C` |
| `AB` | Ca từ 5h00 – Hết khách | `AB` |
| `G` | Ca gãy | `G`, `G1`, `G2`, `G3`, `G4`, `G4.5`, `G5`, `G6`, `G7`, `G11`, `G4-9`, `G5-9`, `G6-9.5`, `G5.11` |
| `CT` | Đi công tác | `CT` |

### 1.2. Nhóm Ký Hiệu Nghỉ (`countsAsWork = false`, không ăn trưa, không ăn tối)
| Ký hiệu | Ý nghĩa nghiệp vụ | Nhóm phân loại |
| :---: | :--- | :--- |
| `NT` | Nghỉ tuần | `WEEKLY_OFF` |
| `NP`, `P`, `1/2P` | Nghỉ phép năm (`1/2P` nếu đứng riêng là nghỉ nửa ngày; nếu `HC 1/2P` là làm nửa ngày + phép nửa ngày) | `ANNUAL_LEAVE` |
| `NB`, `NBT`, `NB-3`..`NB-8` | Nghỉ bù (và nghỉ bù theo số giờ: 3h, 4h, 5h, 6h, 8h) | `COMP_OFF` |
| `BL`, `NBL` | Nghỉ bù lễ | `COMP_OFF` |
| `L` | Nghỉ lễ | `HOLIDAY` |
| `OL` | Nghỉ không lương | `UNPAID_LEAVE` |
| `NỐ` | Nghỉ ốm | `SICK_LEAVE` |
| `BH` | Nghỉ bảo hiểm | `SICK_LEAVE` |
| `TS` | Nghỉ thai sản | `SICK_LEAVE` |
| `CĐ` | Nghỉ chế độ | `SICK_LEAVE` |

---

## 2. Chi Tiết Công Thức `ĐI LÀM` – `BỮA TRƯA` – `BỮA TỐI` Của Từng Bộ Phận

> **Đặc điểm cốt lõi từ file Excel gốc**: Mỗi bộ phận có **3 dòng tổng hợp nằm ngay phía trên danh sách nhân sự của bộ phận đó**, tính theo từng ngày từ **Thứ 2 (Cột D) đến Chủ Nhật (Cột J)**.  
> Cùng một ký hiệu ca (ví dụ `G5` hoặc `A11` hoặc `B`), **tùy đặc thù ca kíp của từng bộ phận sẽ được tính Bữa trưa / Bữa tối khác nhau!**

Bảng dưới đây đối chiếu chính xác công thức của cả **11 Bộ phận** từ file gốc và chuẩn hóa thành quy tắc cho hệ thống:

| STT | Bộ phận | Công thức `ĐI LÀM` (theo ngày) | Công thức `BỮA TRƯA` (theo ngày) | Công thức `BỮA TỐI` (theo ngày) | Quy tắc đặc thù cần lưu ý |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **`BP.HCNS`** | `HC`, `1/2HC`, `A`, `A6`, `A9`, `B`, `B14` | `HC`, `1/2HC`, `A`, `A6`, `A9` *(nhân sự có `includeInLunch = true`)* | `B`, `B14` | Nhân sự dòng đầu (TBP HCNS) có cờ `includeInLunch = false` (trong Excel gốc quét từ `D14:D23` bỏ qua `D13`). Ca `B` (Bảo vệ/Y tế) ăn tối, không ăn trưa. |
| 2 | **`BP.Mua hàng`** | `HC` (và các ca làm việc `A*`, `B*` nếu phát sinh) | `HC`, `A*` | `B*` | Chuẩn khối văn phòng. |
| 3 | **`BP.TCKT`** | `HC`, `HCNH`, `B` | `HC`, `HCNH`, `B` | `COUNT(B) + extraDinnerPerDay` (`+1`) | **Đặc thù**: Ca `B` của TCKT ăn cả trưa, và dòng `BỮA TỐI` cộng thêm `+1` suất cố định/ngày (`extraDinnerPerDay = 1`, cấu hình được trên trang Phòng ban). |
| 4 | **`BP.Bảo trì`** | `HC`, `HC 1/2P`, `A`, `A5`, `B`, `C`, `G` | `HC`, `HC 1/2P`, `A`, `A5` | `B` | Ca gãy `G` và Ca đêm `C` có tính `ĐI LÀM` nhưng **không ăn trưa, không ăn tối**. |
| 5 | **`BP.Bảo dưỡng`** | `HC`, `G`, `G1`..`G11`, `G4.5`, `G5-9`, `G4-9`, `G6-9.5`, `G5.11`, `B`, `1/2A` | **Chỉ `HC`** | `0` (hoặc `B` nếu bật) | **Đặc thù rất quan trọng**: 48 công nhân các tổ Phun tưới, Cảnh quan, Lái máy đi ca `G*`, `1/2A` tính `ĐI LÀM` nhưng **KHÔNG tính `BỮA TRƯA`**; chỉ nhân sự văn phòng đi ca `HC` mới tính `BỮA TRƯA`! |
| 6 | **`BP.Kinh doanh`** | `HC`, `A`, `A7`, `A7.5`, `A9`, `A9.5`, `A10`, `A10.5`, `B` | `HC`, `A`, `A7`, `A7.5`, `A9`, `A9.5`, `A10`, `A10.5` | `B` | Ca `A` (kể cả `A10`, `A10.5`) ăn trưa; ca `B` ăn tối. |
| 7 | **`BP.FO`** | `HC`, mọi biến thể `A*` (`A`, `ALT`, `ABK`, `ALTTN`, `A5`..`A12*`), mọi biến thể `B*` (`B`, `BLT`, `BBK*`, `B11`, `B13`..`B14`), `G5` | `HC`, `A`, `ALT`, `ABK`, `ALTTN`, `A5`, `A5.5*`, `A10*`, `A11*`, `B11`, `G5` | `B`, `BLT`, `BBK*`, `B13`, `B13.5`, `B14`, `A12`, `A12BK`, `G5` | **Đặc thù giờ vào ca FO**: `A12`/`A12BK` vào lúc 12h nên chỉ ăn **tối** (không ăn trưa); `B11` vào 11h nên ăn **trưa**; `G5` (ca gãy Locker) ăn **cả trưa lẫn tối**. Chuẩn hóa dấu chấm/dấu cách (`BBK.gán key` = `BBK gán key`). |
| 8 | **`BP.Điều hành`** | `HC`, `A`, `A7`, `A8`, `A10`, `B`, `B10`, `B11` | `HC`, `A`, `A7`, `A8` | `B`, `B10`, `B11` | `A10` ở Điều hành đi làm nhưng không tính bữa trưa (theo đúng công thức dòng 153). |
| 9 | **`BP.Nhà hàng`** | `HC*`, mọi biến thể `A*` (`A`, `A4`..`A12`, `A6.5(K*)`, `A7(K*)`, `A9(K*)`), `B`, `B1`, `B15` | `HC*`, `A`, `A4`, `A4.5`, `A5`, `A6`, `A6.5*`, `A7*`, `A8`, `A9*`, `A10`, `A10.5` | `B`, `B15`, `A11`, `A11.5`, `A12` | Ở Nhà hàng, ca từ `A11`, `A11.5`, `A12` trở đi chuyển sang ăn **Bữa tối** (không ăn trưa). |
| 10 | **`BP.BếpNH`** | `HC`, `A`, `A4.5`, `A6`, `A7`, `A8.5`, `A9`, `A10`, `A11`, `B` | `HC`, `A`, `A6`, `A7`, `A8.5`, `A9`, `A10`, `A11` | `B`, `A11` | **Đặc thù Bếp NH**: Ca `A11` ăn **cả Bữa trưa lẫn Bữa tối**; `A4.5` đi làm sớm về trưa nên không tính bữa trưa. |
| 11 | **`BP.Sân tập`** | `HC`, `A`, `A8`, `A9`, `A10`, `A11`, `A12`, `B` | `HC`, `A`, `A8`, `A9`, `A10`, `A11` | `B`, `A12` | `A12` ăn tối; `A`..`A11` và `HC` ăn trưa. |

### 2.1. Dòng Tổng Hợp Toàn Công Ty (Cuối Bảng — Dành Cho Admin)
Với mỗi ngày $d \in \{\text{Thứ 2}, \dots, \text{Chủ Nhật}\}$:
- **`TỔNG ĐI LÀM (d)`** = $\sum_{p=1}^{11} \text{ĐI\_LÀM}_p(d)$
- **`TỔNG BỮA TRƯA (d)`** = $\sum_{p=1}^{11} \text{BỮA\_TRƯA}_p(d)$
- **`TỔNG BỮA TỐI (d)`** = $\sum_{p=1}^{11} \text{BỮA\_TỐI}_p(d)$

*(Mở rộng hữu ích như dòng 168 file gốc: Hỗ trợ hiển thị nhanh tổng gộp Bữa tối khối F&B `Nhà hàng + Bếp NH` trên tooltip hoặc dòng phụ nếu cần).*

---

## 3. Thuật Toán Đánh Giá Mã Ca Thông Minh (`shiftFormula.util.ts`)

Để khắc phục triệt để lỗi "gõ biến thể mã ca mới bị `COUNTIFS` bỏ sót" nhưng vẫn bám sát 100% quy tắc từng bộ phận ở Mục 2, hàm `evaluateShift(departmentCode, rawShiftCode, employee)` hoạt động theo **3 tầng ưu tiên**:

1. **Chuẩn hóa chuỗi nhập (`normalizeShiftCode`)**:
   - Trim khoảng trắng thừa, gộp xuống dòng (`"HC\n1/2P"` → `"HC 1/2P"`), chuẩn hóa dấu chấm ngăn cách hậu tố (`"BBK.gán key"` → `"BBK gán key"`), viết hoa phần tiền tố mã ca.
   - Nếu ô rỗng `""` → `{ isWorking: false, workUnits: 0, hasLunch: false, hasDinner: false }`.

2. **Tầng 1 — Khớp chính xác bảng `DepartmentShiftRule` của Bộ phận đó**:
   - Tra cứu `(departmentId, normalizedCode)` trong cấu hình quy tắc của bộ phận (được seed đầy đủ từ bảng Mục 2 và Admin có thể chỉnh sửa trên giao diện nếu quy định công ty thay đổi).

3. **Tầng 2 — Bộ phân tích tiền tố thông minh (Fallback Parser cho mã ca phát sinh mới)**:
   - Nếu quản lý gõ một biến thể giờ mới chưa từng xuất hiện (ví dụ `A8.5(K7)` hoặc `B12.5`):
     - Nếu thuộc nhóm mã nghỉ (`NT`, `NP`, `P`, `1/2P`, `OL`, `NB*`, `BL`, `NBL`, `L`, `TS`, `BH`, `NỐ`, `CĐ`) → `isWorking = false, hasLunch = false, hasDinner = false`.
     - Nếu bắt đầu bằng `1/2` kết hợp ca làm (`1/2HC`, `1/2A`) → `isWorking = true, workUnits = 0.5` + áp dụng quy tắc ăn của ca gốc theo bộ phận.
     - Nếu thuộc `BP.Bảo dưỡng` và bắt đầu bằng `G` → `isWorking = true, hasLunch = false, hasDinner = false`.
     - Nếu bắt đầu bằng `A` + số giờ `h` (ví dụ `A12`, `A11.5`):
       - Nếu `h >= 12` (hoặc `h >= 11` tại `BP.Nhà hàng`): `isWorking = true, hasLunch = false, hasDinner = true`.
       - Ngược lại: `isWorking = true, hasLunch = true, hasDinner = false`.
     - Nếu bắt đầu bằng `B` → `isWorking = true, hasLunch = false, hasDinner = true` (riêng `B11` tại `BP.FO` thì `hasLunch = true`).
     - Nếu bắt đầu bằng `HC` → `isWorking = true, hasLunch = true, hasDinner = false`.

4. **Tầng 3 — Áp dụng cờ Nhân sự & Ghi đè thủ công (Override)**:
   - Nếu `employee.includeInLunch === false` → `hasLunch = false` (trừ khi quản lý tích `isManualMealOverride = true` cho ngày hôm đó).
   - Quản lý bộ phận hoặc Admin có thể click chuột phải / mở menu ô để bật/tắt tay `Ăn trưa` / `Ăn tối` cho trường hợp ngoại lệ đột xuất.

---

## 4. Quy Tắc Chia Tuần Năm 2027 & Khóa Tuần Quá Khứ

### 4.1. Danh Sách Tuần Năm 2027 (Bắt đầu từ `01/01/2027` đến `31/12/2027`)
- Mọi bảng tuần luôn giữ cố định **7 cột ngày từ `THỨ 2` đến `CHỦ NHẬT`** (khớp cột `D → J` của file Excel).
- Năm 2027 bắt đầu vào **Thứ Sáu `01/01/2027`** và kết thúc vào **Thứ Sáu `31/12/2027`**:
  - **Tuần 01**: Khung T2 `28/12/2026` – CN `03/01/2027` (phạm vi năm 2027: **`01/01/2027 – 03/01/2027`**; các ngày 28–31/12/2026 khóa mờ hoặc hiển thị tham chiếu cuối năm).
  - **Tuần 02**: **`04/01/2027 – 10/01/2027`** (Thứ 2 → Chủ Nhật).
  - **Tuần 03**: **`11/01/2027 – 17/01/2027`**.
  - ...
  - **Tuần 52**: **`20/12/2027 – 26/12/2027`**.
  - **Tuần 53**: Khung T2 `27/12/2027` – CN `02/01/2028` (phạm vi năm 2027: **`27/12/2027 – 31/12/2027`**).

### 4.2. Tự Động Chuyển Tuần & Khóa Tuần Đã Qua (`Week Lock`)
- Dựa trên ngày hiện tại `today` theo múi giờ **`Asia/Ho_Chi_Minh`**:
  - Khi mở hệ thống trong năm 2027, tự động hiển thị tuần chứa `today` (nếu đang ở cuối năm 2026 trước ngày `01/01/2027`, mặc định hiển thị **Tuần 01 năm 2027** để các bộ phận lên lịch trước).
  - Ngay khi hết Chủ Nhật của một tuần (`today > week.endDate`), hệ thống tự động chuyển tuần mặc định sang tuần kế tiếp.
- **Cơ chế khóa tuần cũ**:
  - **Backend**: Mọi API cập nhật lịch (`PUT /schedules/cell`, `POST /schedules/bulk`, `PUT /schedules/weekly-meta`) kiểm tra:
    - Nếu `req.user.role !== 'ADMIN'` và `week.endDate < today` → Trả về **`403 Forbidden` (`WEEK_LOCKED`)**.
    - Nếu `req.user.role === 'ADMIN'` → Cho phép chỉnh sửa toàn quyền ở mọi tuần quá khứ, hiện tại và tương lai.
  - **Frontend**: Khi `user.role !== 'ADMIN' && week.endDate < serverToday`, tự động disable toàn bộ các ô nhập liệu của tuần đó và hiển thị nhãn `Tuần đã khóa sổ (Chỉ xem)`.

---

## 5. Chuẩn Xuất & Nhập File Excel (`ExcelJS`) Giữ Nguyên Form Công Ty

### 5.1. Xuất File Excel (`Export .xlsx`)
File xuất ra có tên chuẩn: `CA TỔNG TUẦN {WW}. {dd.mm.yyyy}-{dd.mm.yyyy}.xlsx`, tái tạo chính xác bố cục chuyên nghiệp của công ty:
- **Dòng 1**: `Công ty cổ phần khu nghỉ dưỡng và sân golf Đầm Vạc`
- **Dòng 3–5 (Merge `D3:M5`)**: `LỊCH CHIA CA TỔNG - TUẦN {WW}. Từ ngày {dd/mm/yyyy}-{dd/mm/yyyy}`
- **Dòng 7–9**: Header bảng (`A`: `HỌ VÀ TÊN`, `B`: `BỘ PHẬN`, `C`: `CHỨC VỤ`, `D:J`: `LỊCH LÀM VIỆC` chia `THỨ 2`..`CHỦ NHẬT` + dòng ngày `=DATE(2027,m,d)` và `=D9+1`, `K`: `Tổng ngày/h NB (nếu có)`, `L`: `Tổng ngày NP (nếu có)`, `M`: `GHI CHÚ`) + Bảng chú giải `KÝ HIỆU` ở cột `O..T`.
- **Khối từng Bộ phận** (nếu Admin xuất toàn công ty thì gồm đủ 11 khối bộ phận; nếu Trưởng bộ phận xuất thì chỉ gồm khối bộ phận của mình):
  - **3 dòng đầu khối** (Merge `A:C` ghi `ĐI LÀM`, `BỮA TRƯA`, `BỮA TỐI`):
    - Cột `D..J` gắn công thức **`=COUNTIFS(D{start}:D{end}, "...") + ...`** tự động bao phủ **đúng từ dòng nhân viên đầu tiên `{start}` đến dòng nhân viên cuối cùng `{end}`** của bộ phận đó và tự động liệt kê đầy đủ mọi mã ca đang xuất hiện trong bộ phận có `isWorking = true` / `hasLunch = true` / `hasDinner = true` (kèm xử lý chính xác dòng nhân sự miễn ăn trưa và hệ số `+extraDinnerPerDay` của `BP.TCKT`).
  - **Các dòng nhân viên `{start}..{end}`**: Điền Họ tên, Bộ phận, Chức vụ, mã ca `D..J`, `NB`, `NP`, `Ghi chú`.
- **3 dòng cuối bảng (khi Admin xuất toàn công ty)**:
  - `ĐI LÀM`, `BỮA TRƯA`, `BỮA TỐI` toàn công ty dùng công thức cộng trực tiếp các ô tổng của 11 bộ phận (`=D10+D24+D29+...`), đảm bảo không bao giờ phát sinh `#REF!`.

### 5.2. Nhập File Excel (`Import .xlsx` — Dành Cho Admin)
- Đọc trực tiếp file định dạng `CA TỔNG TUẦN` của công ty:
  - Nhận diện các dòng nhân sự dựa vào cột `B` bắt đầu bằng `BP.` (bỏ qua các dòng tiêu đề và các dòng tổng `ĐI LÀM`, `BỮA TRƯA`, `BỮA TỐI`).
  - Tự động map/tạo Bộ phận (`BP.*`), Nhân sự (theo `Họ và tên` + `Bộ phận` + `Chức vụ`), đọc 7 ô mã ca `D..J` và 3 ô `K, L, M`, tính toán ngay `isWorking`, `hasLunch`, `hasDinner` qua `shiftFormula.util.ts` và hiển thị bản xem trước (Preview đối chiếu chênh lệch nếu có) trước khi lưu vào PostgreSQL.
