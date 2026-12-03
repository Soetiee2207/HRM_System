# 04. Đặc Tả REST API (Backend Express.js)

Base URL: `/api/v1`  
Định dạng: `application/json` (riêng Import/Export Excel dùng `multipart/form-data` & `.xlsx` binary stream).

---

## 1. Quy Ước Response & Bảo Mật Chung

### Response Thành Công
```json
{
  "success": true,
  "data": {},
  "meta": {}
}
```

### Response Lỗi Chuẩn
```json
{
  "success": false,
  "error": {
    "code": "WEEK_LOCKED",
    "message": "Tuần 02 (04/01/2027 - 10/01/2027) đã kết thúc. Tài khoản bộ phận không thể chỉnh sửa lịch tuần cũ."
  }
}
```

### Bảng Mã Lỗi
- `401 UNAUTHORIZED`: Chưa đăng nhập, sai email/mật khẩu, hoặc JWT hết hạn.
- `403 FORBIDDEN_ROLE`: Yêu cầu quyền `ADMIN`.
- `403 FORBIDDEN_DEPARTMENT`: Tài khoản bộ phận truy cập dữ liệu ngoài `req.user.departmentId`.
- `403 WEEK_LOCKED`: Tài khoản bộ phận sửa dữ liệu tuần có `week.endDate < today`.
- `404 NOT_FOUND`: Không tìm thấy bản ghi.
- `409 CONFLICT`: Trùng email đăng nhập, mã bộ phận hoặc mã nhân sự.
- `422 VALIDATION_ERROR`: Lỗi dữ liệu đầu vào (Zod).

---

## 2. Xác Thực Nội Bộ (`/api/v1/auth`)

> **Bắt buộc**: Không mở bất kỳ API đăng ký công khai (`/register`) nào. Chỉ các email có sẵn trong bảng `users` (seed hoặc do Admin tạo) mới đăng nhập được.

| Method | Endpoint | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/login` | Public | Đăng nhập bằng `{ email, password }`, trả về `accessToken` và thông tin `user` + `department` |
| `GET` | `/api/v1/auth/me` | Authenticated | Trả về `user`, `department`, `serverToday` (`YYYY-MM-DD` UTC+7) và `activeWeekNumber` của năm 2027 |
| `POST` | `/api/v1/auth/logout` | Authenticated | Đăng xuất |
| `PATCH` | `/api/v1/auth/change-password` | Authenticated | Đổi mật khẩu cá nhân |

---

## 3. Quản Trị Tài Khoản Đăng Nhập (`/api/v1/users` — Chỉ Admin)

| Method | Endpoint | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/users` | `ADMIN` | Danh sách toàn bộ tài khoản đăng nhập hệ thống (lọc theo bộ phận, vai trò, trạng thái) |
| `POST` | `/api/v1/users` | `ADMIN` | Admin thêm tài khoản mới (`email`, `password`, `fullName`, `role`, `departmentId`) |
| `PATCH` | `/api/v1/users/:id` | `ADMIN` | Sửa phân quyền bộ phận, khóa/mở khóa tài khoản (`isActive`) |
| `PATCH` | `/api/v1/users/:id/reset-password` | `ADMIN` | Đặt lại mật khẩu cho tài khoản bộ phận |
| `DELETE` | `/api/v1/users/:id` | `ADMIN` | Xóa tài khoản (chặn tự xóa tài khoản Admin đang đăng nhập) |

---

## 4. Quản Lý Bộ Phận & Quy Tắc Công Thức Ca (`/api/v1/departments`)

| Method | Endpoint | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/departments` | Authenticated | `ADMIN`: lấy toàn bộ 11+ bộ phận kèm quân số & cấu hình; `DEPARTMENT_MANAGER`: chỉ nhận đúng bộ phận của mình |
| `POST` | `/api/v1/departments` | `ADMIN` | Thêm bộ phận mới (`code`, `name`, `sortOrder`, `extraLunchPerDay`, `extraDinnerPerDay`) |
| `PATCH` | `/api/v1/departments/:id` | `ADMIN` | Sửa thông tin bộ phận, thứ tự hiển thị, suất ăn cộng thêm cố định/ngày |
| `DELETE` | `/api/v1/departments/:id` | `ADMIN` | Xóa bộ phận rỗng (chặn xóa nếu đang có nhân sự) |
| `GET` | `/api/v1/departments/:id/shift-rules` | Authenticated | Lấy danh sách mã ca chuẩn & quy tắc tính `ĐI LÀM / BỮA TRƯA / BỮA TỐI` của bộ phận (phục vụ gợi ý nhập nhanh và tính toán ở Frontend) |
| `PUT` | `/api/v1/departments/:id/shift-rules` | `ADMIN` | Admin cập nhật/bổ sung quy tắc mã ca cho bộ phận |

---

## 5. Quản Lý Hồ Sơ Nhân Sự (`/api/v1/employees`)

| Method | Endpoint | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/employees` | Authenticated | `ADMIN`: xem & lọc toàn công ty (`departmentId`, `teamName`, `status`, `search`); `DEPARTMENT_MANAGER`: chỉ xem nhân sự thuộc bộ phận mình |
| `GET` | `/api/v1/employees/:id` | Authenticated | Chi tiết đầy đủ hồ sơ nhân sự |
| `POST` | `/api/v1/employees` | `ADMIN` | Tạo nhân sự mới đầy đủ thông tin (Mã NV, Họ tên, Bộ phận, Tổ, Chức vụ, SĐT, Email, CCCD, Ngày sinh, Ngày vào làm, cấu hình `includeInLunch`/`includeInDinner`, số dư `NB`/`NP` + tùy chọn tạo tài khoản đăng nhập) |
| `PATCH` | `/api/v1/employees/:id` | `ADMIN` | Cập nhật hồ sơ nhân sự, đổi bộ phận, cập nhật trạng thái nghỉ thai sản/nghỉ việc, thứ tự sắp xếp |
| `DELETE` | `/api/v1/employees/:id` | `ADMIN` | Xóa mềm (`RESIGNED`) hoặc xóa cứng nếu chưa phát sinh lịch |

---

## 6. Quản Lý Bảng Lịch Làm Việc Theo Tuần (`/api/v1/schedules`)

### `GET /api/v1/schedules/weeks?year=2027`
- Trả về danh sách 53 tuần của năm 2027 (`weekNumber`, `startDate`, `endDate`, `gridStartDate`, `gridEndDate`, `isCurrent`, `isLockedForManager`).

### `GET /api/v1/schedules/weekly`
- **Query**: `?year=2027&week=2&departmentId=...&search=...`
- **Bảo mật**: Nếu `req.user.role !== 'ADMIN'`, luôn ghi đè `departmentId = req.user.departmentId`.
- **Response `200`** (Tối ưu cho `TanStack Table` render tức thì):
  ```json
  {
    "success": true,
    "data": {
      "week": {
        "year": 2027,
        "weekNumber": 2,
        "startDate": "2027-01-04",
        "endDate": "2027-01-10",
        "days": [
          { "date": "2027-01-04", "dayLabel": "THỨ 2", "shortDate": "04/01", "inYear2027": true },
          { "date": "2027-01-05", "dayLabel": "THỨ 3", "shortDate": "05/01", "inYear2027": true }
        ],
        "isPastWeek": false,
        "canEdit": true
      },
      "departments": [
        {
          "id": "uuid-hcns",
          "code": "BP.HCNS",
          "name": "Bộ phận Hành chính - Nhân sự",
          "extraLunchPerDay": 0,
          "extraDinnerPerDay": 0,
          "shiftRules": [ ... ],
          "employees": [
            {
              "id": "emp-1",
              "employeeCode": "HRL001",
              "fullName": "Nguyễn Thị Thu Huyền",
              "teamName": null,
              "position": "TBP",
              "includeInLunch": false,
              "includeInDinner": true,
              "days": {
                "2027-01-04": {
                  "shiftCode": "HC",
                  "isWorking": true,
                  "workUnits": 1.0,
                  "hasLunch": false,
                  "hasDinner": false,
                  "isManualMealOverride": false,
                  "cellNote": null
                }
              },
              "weeklyMeta": {
                "compOffText": "",
                "annualLeaveText": "",
                "note": ""
              }
            }
          ]
        }
      ]
    }
  }
  ```

### `PUT /api/v1/schedules/cell` (Inline Edit Từng Ô Mã Ca — Tối Ưu Optimistic UI)
- **Kiểm tra bắt buộc**:
  1. Nhân sự phải thuộc `req.user.departmentId` (nếu không phải `ADMIN`) → nếu sai trả `403 FORBIDDEN_DEPARTMENT`.
  2. Ngày `workDate` phải thuộc năm `2027`, và nếu không phải `ADMIN` thì tuần chứa `workDate` phải có `endDate >= today` → nếu tuần đã qua trả `403 WEEK_LOCKED`.
- **Body**:
  ```json
  {
    "employeeId": "emp-1",
    "workDate": "2027-01-04",
    "shiftCode": "HC",
    "manualMealOverride": null,
    "cellNote": null
  }
  ```
  *(Nếu `shiftCode` rỗng `""`, xóa bản ghi `DailySchedule` của ngày đó; nếu có mã ca, Backend chạy `evaluateShift()` để tính chuẩn xác `isWorking`, `workUnits`, `hasLunch`, `hasDinner` — hoặc nhận `manualMealOverride: { hasLunch, hasDinner }` nếu người dùng chủ động ghi đè suất ăn — rồi `upsert` vào DB).*

### `PUT /api/v1/schedules/weekly-meta`
- Cập nhật 3 cột cuối hàng của tuần (`compOffText` - NB, `annualLeaveText` - NP, `note` - Ghi chú), áp dụng cùng cơ chế phân quyền bộ phận và khóa tuần quá khứ như trên.

### `POST /api/v1/schedules/bulk-fill`
- Hỗ trợ điền nhanh lịch cho cả bộ phận trong tuần đang mở:
  - `COPY_PREVIOUS_WEEK`: Sao chép lịch từ tuần liền trước sang tuần hiện tại/tương lai (rất tiện cho các bộ phận ca cố định như Mua hàng, TCKT, Bảo dưỡng).
  - `FILL_DEFAULT_HC`: Điền nhanh `HC` (Thứ 2 – Thứ 7) và `NT` (Chủ Nhật) cho các dòng đang trống.
  - `CLEAR_WEEK`: Xóa trắng tuần đang chọn (chỉ áp dụng cho tuần chưa khóa hoặc Admin).

---

## 7. Excel Import / Export (`/api/v1/excel`)

### `GET /api/v1/excel/export`
- **Query**: `?year=2027&week=2&departmentId=...`
- **Mô tả**: Xuất file `.xlsx` theo đúng form chuẩn `LỊCH CHIA CA TỔNG` của Công ty CP Khu nghỉ dưỡng và Sân golf Đầm Vạc bằng `ExcelJS`, giữ nguyên 3 dòng công thức `ĐI LÀM / BỮA TRƯA / BỮA TỐI` ở đầu mỗi bộ phận và 3 dòng tổng toàn công ty ở cuối bảng (Admin xuất được toàn công ty hoặc từng bộ phận; Tài khoản bộ phận chỉ xuất được bộ phận mình).

### `POST /api/v1/excel/import`
- **Quyền**: `ADMIN`
- **Body**: `multipart/form-data` (`file`: `.xlsx`, `year`: `2027`, `weekNumber`: `1..53`, `dryRun`: `true | false`)
- **Mô tả**: Bóc tách file Excel tổng của công ty, tự động nhận diện 11+ bộ phận (`BP.*`), danh sách nhân sự, mã ca 7 ngày `D..J` và cột `NB / NP / Ghi chú`. Cho phép xem trước kết quả đối chiếu số liệu `ĐI LÀM / BỮA TRƯA / BỮA TỐI` trước khi xác nhận ghi vào CSDL.
