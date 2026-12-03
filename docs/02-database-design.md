# 02. Thiết Kế Cơ Sở Dữ Liệu (PostgreSQL + Prisma)

Thiết kế CSDL được chuẩn hóa trực tiếp từ cấu trúc thực tế của file **`CA TỔNG TUẦN 49`** (11 Bộ phận, 174 nhân sự, hệ thống mã ca linh hoạt theo từng bộ phận, cùng các cột theo dõi Nghỉ bù `NB`, Nghỉ phép `NP`, Ghi chú tuần) kết hợp đầy đủ thông tin hồ sơ nhân sự cho trang Quản trị Nhân sự.

---

## 1. Sơ Đồ Thực Thể Liên Kết (ERD)

```mermaid
erDiagram
    DEPARTMENT ||--o{ EMPLOYEE : "quản lý"
    DEPARTMENT ||--o{ USER : "phân quyền tài khoản"
    DEPARTMENT ||--o{ DEPARTMENT_SHIFT_RULE : "quy định công thức ca"
    EMPLOYEE |o--o| USER : "liên kết tài khoản (tùy chọn)"
    EMPLOYEE ||--o{ DAILY_SCHEDULE : "lịch từng ngày"
    EMPLOYEE ||--o{ WEEKLY_EMPLOYEE_META : "NB / NP / Ghi chú tuần"

    DEPARTMENT {
        uuid id PK
        string code UK "VD: BP.HCNS, BP.FO, BP.NhaHang..."
        string display_code "Tên cột B trên Excel (VD: BP.HCNS, BP.Bảo trì)"
        string name "Tên đầy đủ (VD: Bộ phận Hành chính - Nhân sự)"
        int extra_lunch_per_day "Suất trưa cộng thêm cố định/ngày (mặc định 0)"
        int extra_dinner_per_day "Suất tối cộng thêm cố định/ngày (VD: BP.TCKT = 1)"
        int sort_order "Thứ tự khối bộ phận trên bảng tổng (1..11)"
        boolean is_active
    }

    DEPARTMENT_SHIFT_RULE {
        uuid id PK
        uuid department_id FK "NULL = quy tắc mặc định toàn công ty"
        string shift_code "Mã ca (VD: HC, A, B, A11, G4.5, G5, NT, NP, BL...)"
        string category "WORK | LEAVE_PAID | COMP_OFF | HOLIDAY_OFF | WEEKLY_OFF | UNPAID | SICK"
        boolean counts_as_work "Tính vào dòng ĐI LÀM"
        decimal work_days_weight "Hệ số công (1.0 hoặc 0.5 cho 1/2HC, 1/2A)"
        boolean counts_as_lunch "Tính vào dòng BỮA TRƯA"
        boolean counts_as_dinner "Tính vào dòng BỮA TỐI"
        string description "Mô tả ca (VD: Ca từ 11H00-19H30)"
    }

    USER {
        uuid id PK
        string email UK "Email đăng nhập (Admin tạo sẵn)"
        string password_hash
        string full_name
        enum role "ADMIN | DEPARTMENT_MANAGER"
        uuid department_id FK "NULL nếu ADMIN, bắt buộc nếu DEPARTMENT_MANAGER"
        uuid employee_id FK "Optional 1-1"
        boolean is_active
        timestamp last_login_at
    }

    EMPLOYEE {
        uuid id PK
        string employee_code UK "Mã NV (VD: HRL001)"
        string full_name "Họ và tên (Cột A)"
        uuid department_id FK "Bộ phận (Cột B)"
        string team_name "Tổ chuyên môn (VD: Tổ Kỹ thuật, Tổ Lái máy - nullable)"
        string position "Chức vụ (Cột C - VD: TBP, PBP, Starter, Nhân viên NH)"
        string phone
        string email
        enum gender "MALE | FEMALE | OTHER"
        date date_of_birth
        string national_id "CCCD"
        string address
        date join_date
        enum employment_type "FULL_TIME | PROBATION | SEASONAL | PART_TIME"
        enum status "ACTIVE | MATERNITY_LEAVE | INACTIVE | RESIGNED"
        boolean include_in_lunch "Mặc định tính suất trưa (VD: dòng 13 BP.HCNS = false)"
        boolean include_in_dinner "Mặc định tính suất tối"
        decimal comp_off_balance "Số dư ngày/giờ Nghỉ bù (NB)"
        decimal annual_leave_balance "Số dư ngày Nghỉ phép (NP)"
        int sort_order "Thứ tự hiển thị trong bộ phận"
    }

    DAILY_SCHEDULE {
        uuid id PK
        uuid employee_id FK
        date work_date "YYYY-MM-DD (từ 2027-01-01)"
        string shift_code "Ký hiệu ca gốc (VD: HC, A, B, A7(K7), G4.5, NT, BL...)"
        boolean is_working "Tính vào ĐI LÀM (lưu tường minh từ rule)"
        decimal work_units "1.0 | 0.5 | 0.0"
        boolean has_lunch "Tính vào BỮA TRƯA"
        boolean has_dinner "Tính vào BỮA TỐI"
        boolean is_manual_meal_override "True nếu người dùng chủ động sửa khác mặc định ca"
        string cell_note "Ghi chú riêng của ngày (nếu có)"
        uuid updated_by_id FK
    }

    WEEKLY_EMPLOYEE_META {
        uuid id PK
        uuid employee_id FK
        int year "2027"
        int week_number "1..53"
        string comp_off_text "Cột K: Tổng ngày/h NB (nếu có)"
        string annual_leave_text "Cột L: Tổng ngày NP (nếu có)"
        string note "Cột M: GHI CHÚ tuần"
    }
```

---

## 2. Prisma Schema Chuẩn (`server/prisma/schema.prisma`)

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum Role {
  ADMIN
  DEPARTMENT_MANAGER
}

enum Gender {
  MALE
  FEMALE
  OTHER
}

enum EmploymentType {
  FULL_TIME
  PROBATION
  SEASONAL
  PART_TIME
}

enum EmployeeStatus {
  ACTIVE
  MATERNITY_LEAVE
  INACTIVE
  RESIGNED
}

enum ShiftCategory {
  WORK          // Đi làm (HC, A*, B*, C, G*, AB, 1/2HC, 1/2A...)
  WEEKLY_OFF    // Nghỉ tuần (NT)
  ANNUAL_LEAVE  // Nghỉ phép năm (NP, P, 1/2P)
  COMP_OFF      // Nghỉ bù / Nghỉ bù lễ (NB, NBT, NB-*, BL, NBL)
  HOLIDAY       // Nghỉ lễ (L)
  UNPAID_LEAVE  // Nghỉ không lương (OL)
  SICK_LEAVE    // Nghỉ ốm / Bảo hiểm / Thai sản / Chế độ (NỐ, BH, TS, CĐ)
  BUSINESS_TRIP // Công tác (CT)
}

model Department {
  id                String   @id @default(uuid()) @db.Uuid
  code              String   @unique @db.VarChar(40) // VD: "BP.HCNS", "BP.TCKT", "BP.FO"
  name              String   @db.VarChar(150)        // VD: "Bộ phận Hành chính - Nhân sự"
  description       String?  @db.Text
  extraLunchPerDay  Int      @default(0) @map("extra_lunch_per_day")
  extraDinnerPerDay Int      @default(0) @map("extra_dinner_per_day") // VD: BP.TCKT = 1
  sortOrder         Int      @default(0) @map("sort_order")
  isActive          Boolean  @default(true) @map("is_active")
  createdAt         DateTime @default(now()) @map("created_at")
  updatedAt         DateTime @updatedAt @map("updated_at")

  employees  Employee[]
  managers   User[]
  shiftRules DepartmentShiftRule[]

  @@index([sortOrder])
  @@map("departments")
}

model DepartmentShiftRule {
  id             String        @id @default(uuid()) @db.Uuid
  departmentId   String?       @map("department_id") @db.Uuid // null = Quy tắc chung toàn công ty
  shiftCode      String        @map("shift_code") @db.VarChar(40)
  category       ShiftCategory @default(WORK)
  countsAsWork   Boolean       @default(true) @map("counts_as_work")
  workDaysWeight Decimal       @default(1.0) @map("work_days_weight") @db.Decimal(3, 1)
  countsAsLunch  Boolean       @default(false) @map("counts_as_lunch")
  countsAsDinner Boolean       @default(false) @map("counts_as_dinner")
  description    String?       @db.VarChar(255)
  sortOrder      Int           @default(0) @map("sort_order")
  createdAt      DateTime      @default(now()) @map("created_at")
  updatedAt      DateTime      @updatedAt @map("updated_at")

  department Department? @relation(fields: [departmentId], references: [id], onDelete: Cascade)

  @@unique([departmentId, shiftCode], name: "uq_dept_shift_code")
  @@index([departmentId])
  @@map("department_shift_rules")
}

model User {
  id           String    @id @default(uuid()) @db.Uuid
  email        String    @unique @db.VarChar(150)
  passwordHash String    @map("password_hash") @db.VarChar(255)
  fullName     String    @map("full_name") @db.VarChar(150)
  role         Role      @default(DEPARTMENT_MANAGER)
  departmentId String?   @map("department_id") @db.Uuid
  employeeId   String?   @unique @map("employee_id") @db.Uuid
  isActive     Boolean   @default(true) @map("is_active")
  lastLoginAt  DateTime? @map("last_login_at")
  createdAt    DateTime  @default(now()) @map("created_at")
  updatedAt    DateTime  @updatedAt @map("updated_at")

  department     Department?     @relation(fields: [departmentId], references: [id], onDelete: SetNull)
  employee       Employee?       @relation(fields: [employeeId], references: [id], onDelete: SetNull)
  updatedEntries DailySchedule[] @relation("ScheduleUpdatedBy")

  @@index([departmentId])
  @@map("users")
}

model Employee {
  id                 String         @id @default(uuid()) @db.Uuid
  employeeCode       String         @unique @map("employee_code") @db.VarChar(30)
  fullName           String         @map("full_name") @db.VarChar(150)
  departmentId       String         @map("department_id") @db.Uuid
  teamName           String?        @map("team_name") @db.VarChar(100) // Tổ Kỹ thuật, Tổ Lái máy...
  position           String         @default("Nhân viên") @db.VarChar(120)
  email              String?        @db.VarChar(150)
  phone              String?        @db.VarChar(30)
  gender             Gender?
  dateOfBirth        DateTime?      @map("date_of_birth") @db.Date
  nationalId         String?        @map("national_id") @db.VarChar(30)
  address            String?        @db.Text
  joinDate           DateTime       @default(now()) @map("join_date") @db.Date
  resignDate         DateTime?      @map("resign_date") @db.Date
  employmentType     EmploymentType @default(FULL_TIME) @map("employment_type")
  status             EmployeeStatus @default(ACTIVE)
  includeInLunch     Boolean        @default(true) @map("include_in_lunch")
  includeInDinner    Boolean        @default(true) @map("include_in_dinner")
  compOffBalance     Decimal        @default(0) @map("comp_off_balance") @db.Decimal(6, 1)
  annualLeaveBalance Decimal        @default(0) @map("annual_leave_balance") @db.Decimal(5, 1)
  sortOrder          Int            @default(0) @map("sort_order")
  notes              String?        @db.Text
  createdAt          DateTime       @default(now()) @map("created_at")
  updatedAt          DateTime       @updatedAt @map("updated_at")

  department  Department           @relation(fields: [departmentId], references: [id], onDelete: Restrict)
  user        User?
  schedules   DailySchedule[]
  weeklyMetas WeeklyEmployeeMeta[]

  @@index([departmentId, sortOrder])
  @@index([status])
  @@map("employees")
}

model DailySchedule {
  id                   String   @id @default(uuid()) @db.Uuid
  employeeId           String   @map("employee_id") @db.Uuid
  workDate             DateTime @map("work_date") @db.Date
  shiftCode            String   @map("shift_code") @db.VarChar(40) // VD: "HC", "A10.5", "G4.5", "NT"
  isWorking            Boolean  @default(true) @map("is_working")
  workUnits            Decimal  @default(1.0) @map("work_units") @db.Decimal(3, 1)
  hasLunch             Boolean  @default(false) @map("has_lunch")
  hasDinner            Boolean  @default(false) @map("has_dinner")
  isManualMealOverride Boolean  @default(false) @map("is_manual_meal_override")
  cellNote             String?  @map("cell_note") @db.VarChar(255)
  updatedById          String?  @map("updated_by_id") @db.Uuid
  createdAt            DateTime @default(now()) @map("created_at")
  updatedAt            DateTime @updatedAt @map("updated_at")

  employee  Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)
  updatedBy User?    @relation("ScheduleUpdatedBy", fields: [updatedById], references: [id], onDelete: SetNull)

  @@unique([employeeId, workDate], name: "uq_employee_work_date")
  @@index([workDate])
  @@index([employeeId, workDate])
  @@map("daily_schedules")
}

model WeeklyEmployeeMeta {
  id              String   @id @default(uuid()) @db.Uuid
  employeeId      String   @map("employee_id") @db.Uuid
  year            Int      @default(2027)
  weekNumber      Int      @map("week_number")
  compOffText     String?  @map("comp_off_text") @db.VarChar(50)     // Cột K: Tổng ngày/h NB
  annualLeaveText String?  @map("annual_leave_text") @db.VarChar(50) // Cột L: Tổng ngày NP
  note            String?  @db.VarChar(255)                          // Cột M: GHI CHÚ
  updatedAt       DateTime @updatedAt @map("updated_at")

  employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)

  @@unique([employeeId, year, weekNumber], name: "uq_employee_year_week")
  @@index([year, weekNumber])
  @@map("weekly_employee_metas")
}
```

---

## 3. Dữ Liệu Seed Chuẩn Từ File Excel Thực Tế (`prisma/seed.ts`)

File `seed.ts` sẽ đọc trực tiếp `docs/samples/CA_TONG_MAU_TUAN_49_2026.xlsx` (nếu có trên máy local) hoặc dùng bộ danh mục 11 bộ phận chuẩn dưới đây để khởi tạo:

### 11 Bộ Phận Chính Thức & Tài Khoản Trưởng Bộ Phận Tạo Sẵn:
| STT | Mã Bộ phận (`code`) | Tên đầy đủ (`name`) | Email Tài khoản Trưởng BP | Ghi chú đặc thù từ Excel |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `BP.HCNS` | Bộ phận Hành chính - Nhân sự | `hcns@damvacgolf.vn` | TBP dòng đầu `includeInLunch = false` |
| 2 | `BP.Mua hàng` | Bộ phận Mua hàng | `muahang@damvacgolf.vn` | Ca `HC` |
| 3 | `BP.TCKT` | Bộ phận Tài chính - Kế toán | `tckt@damvacgolf.vn` | `extraDinnerPerDay = 1` (`+1` suất tối/ngày) |
| 4 | `BP.Bảo trì` | Bộ phận Bảo trì | `baotri@damvacgolf.vn` | Gồm Tổ Kỹ thuật, Tổ Xây dựng, Tổ CK-XĐ |
| 5 | `BP.Bảo dưỡng` | Bộ phận Bảo dưỡng sân cỏ | `baoduong@damvacgolf.vn` | Gồm Tổ Phun tưới BVTV, Cảnh quan, Lái máy; chỉ `HC` ăn trưa |
| 6 | `BP.Kinh doanh` | Bộ phận Kinh doanh | `kinhdoanh@damvacgolf.vn` | Ca `HC`, `A*`, `B` |
| 7 | `BP.FO` | Bộ phận Tiền sảnh (FO) | `fo@damvacgolf.vn` | LT-BK, Thu ngân, Locker, Tạp vụ |
| 8 | `BP.Điều hành` | Bộ phận Điều hành Golf | `dieuhanh@damvacgolf.vn` | Trưởng ca, Starter, Marshall |
| 9 | `BP.Nhà hàng` | Bộ phận Nhà hàng | `nhahang@damvacgolf.vn` | Ca `A4`..`A12`, `A7(K7)`..., `B` |
| 10 | `BP.BếpNH` | Bộ phận Bếp Nhà hàng | `bepnh@damvacgolf.vn` | Bếp Trưởng, Bếp Phó, Bếp Chính, Thớt, Salad, Tạp vụ |
| 11 | `BP.Sân tập` | Bộ phận Sân tập Golf | `santap@damvacgolf.vn` | Nhân viên Sân tập, Tạp vụ |

- **Tài khoản Admin tối cao**: `admin@damvacgolf.vn` / `Admin@2027` (`role: ADMIN`, `departmentId: null`).
- **Mật khẩu mặc định cho 11 tài khoản Bộ phận**: `Dept@2027` (`role: DEPARTMENT_MANAGER`, gắn đúng `departmentId` tương ứng).
