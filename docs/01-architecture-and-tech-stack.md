# 01. Kiến Trúc Hệ Thống & Công Nghệ (Architecture & Tech Stack)

## 1. Tổng Quan Dự Án Thực Tế

Dự án **HRM Work Schedule System** được xây dựng cho **Công ty Cổ phần Khu nghỉ dưỡng và Sân golf Đầm Vạc**, chuyển đổi hoàn toàn quy trình lập **`LỊCH CHIA CA TỔNG`** hàng tuần trên Excel (hiện gồm **11 Bộ phận**, **~174+ nhân sự**, hơn **50 biến thể mã ca** như `HC`, `A`, `B`, `G4.5`, `ABK`, `A7(K7)`, `NT`, `NP`, `BL`...) sang hệ thống Web Client-Server tập trung cho năm **2027**.

```mermaid
flowchart LR
    subgraph Client["Frontend (React + Vite + TS)"]
        UI["shadcn/ui Minimalist Layout"]
        Grid["TanStack Table (1 Ô Mã Ca/Ngày + Optimistic UI)"]
        CalcJS["Department Formula Engine (ĐI LÀM / BỮA TRƯA / BỮA TỐI)"]
        Query["TanStack Query v5 + Axios"]
    end

    subgraph Server["Backend (Express.js + TS)"]
        AuthMW["JWT Auth + Department RBAC"]
        LockMW["Week Lock Guard (week_end < today)"]
        Controllers["REST Controllers + Zod"]
        FormulaSvc["Shift & Meal Rule Engine (11 Bộ phận)"]
        ExcelSvc["ExcelJS (Import & Xuất đúng mẫu CA TỔNG TUẦN)"]
        Prisma["Prisma ORM + SQL Aggregations"]
    end

    subgraph DB["Database"]
        PG[("PostgreSQL 16+")]
    end

    UI --> Grid
    Grid --> CalcJS
    Grid --> Query
    Query <-->|"JSON / REST API + .xlsx Stream"| AuthMW
    AuthMW --> LockMW --> Controllers
    Controllers --> FormulaSvc
    Controllers --> ExcelSvc
    Controllers --> Prisma
    ExcelSvc --> Prisma
    Prisma <--> PG
```

---

## 2. Những Vấn Đề Thực Tế Từ File Excel Gốc Mà Hệ Thống Giải Quyết Triệt Để

Qua rà soát trực tiếp file mẫu thực tế `docs/samples/CA_TONG_MAU_TUAN_49_2026.xlsx` (`Sheet: Tuần 49.2026`), quy trình Excel cũ đang gặp 4 rủi ro lớn:
1. **Sót mã ca mới trong công thức `COUNTIFS`**: Khi bộ phận gõ biến thể mới (ví dụ `1/2HC`, `HC\n1/2P`, `BBK.gán key` dùng dấu chấm thay vì dấu cách), công thức `COUNTIFS` cứng không liệt kê chuỗi đó nên **đếm thiếu quân số đi làm và thiếu suất ăn bếp**.
2. **Sót dòng nhân sự cuối khi chèn thêm người**: Ví dụ tại `BP.Bảo dưỡng` (dòng `72..121`), công thức `COUNTIFS(D72:D119, ...)` chỉ quét tới dòng `119`, bỏ sót nhân sự ở dòng `120–121`.
3. **Lỗi `#REF!` ở dòng tổng cuối bảng**: Khi xóa/chèn dòng giữa các bộ phận, công thức tổng toàn công ty ở dòng `218` bị gãy tham chiếu (`#REF!`).
4. **Không khóa được tuần cũ và lộ lịch giữa các bộ phận**: File dùng chung dễ bị sửa nhầm dữ liệu tuần trước.

**Giải pháp kiến trúc của hệ thống Web**:
- Lưu dữ liệu gốc từng ngày theo từng nhân viên (`shift_code`, `is_working`, `has_lunch`, `has_dinner`).
- Áp dụng **Department Formula Engine** (quy tắc suy luận theo từng bộ phận khớp 100% logic của cả 11 bộ phận trong file gốc + bộ phân tích tiền tố ca thông minh để không bao giờ sót biến thể mã ca mới).
- Tự động phân quyền theo từng Bộ phận (`BP.HCNS`, `BP.FO`, `BP.Nhà hàng`...) và tự động khóa chỉnh sửa các tuần đã qua đối với tài khoản Bộ phận.
- Xuất file `.xlsx` bằng `ExcelJS` giữ nguyên 100% bố cục `LỊCH CHIA CA TỔNG` của công ty kèm công thức `COUNTIFS` / `SUM` tự động mở rộng đúng số dòng thực tế.

---

## 3. Tech Stack Chi Tiết

### 3.1. Frontend (`client/`)
Tham chiếu khung giao diện tối giản từ `satnaing/shadcn-admin`:
- **Core**: React 18/19 + Vite + TypeScript (strict mode).
- **UI & Styling**: Tailwind CSS + `shadcn/ui` + `lucide-react` (icon nét mảnh 1.5px, tối giản).
- **Typography**: Font `Inter` hoặc `Geist` + bật `tabular-nums` bắt buộc trên mọi ô số thống kê (`ĐI LÀM`, `BỮA TRƯA`, `BỮA TỐI`, `NB`, `NP`).
- **Bảng Lịch Dạng Excel**: `@tanstack/react-table` v8 — hỗ trợ nhập nhanh mã ca trên từng ô ngày (`Thứ 2` → `Chủ Nhật`), autocomplete mã ca chuẩn của bộ phận đó, điều hướng bằng phím mũi tên/`Tab`/`Enter` như Excel, và nhảy số 3 dòng tổng (`ĐI LÀM`, `BỮA TRƯA`, `BỮA TỐI`) ngay lập tức (`0ms` Optimistic UI).
- **State & Fetching**: `@tanstack/react-query` v5 + `axios`.
- **Forms & Validation**: `react-hook-form` + `zod`.
- **Date Utility**: `date-fns` (đồng bộ múi giờ `Asia/Ho_Chi_Minh`).

### 3.2. Backend (`server/`)
Tham chiếu cấu trúc từ `wiseweb-works/mern-employee-shift-manager` & `lennystepn-hue/schichtplaner`:
- **Runtime & Framework**: Node.js (v20/v22 LTS) + Express.js + TypeScript.
- **Database & ORM**: PostgreSQL 16+ + **Prisma ORM**.
- **Authentication**: JWT (`jsonwebtoken`) + `bcryptjs`. **Chặn hoàn toàn đăng ký công khai**; chỉ tài khoản có sẵn hoặc do Admin tạo mới đăng nhập được.
- **Excel Engine**: `exceljs` + `multer` — đọc trực tiếp file `CA TỔNG TUẦN` nhiều bộ phận của công ty để import nhân sự/lịch và xuất ngược ra file `.xlsx` chuẩn in ấn A4 ngang kèm công thức Excel sống.

---

## 4. Cấu Trúc Thư Mục Dự Án

```text
HRM_System/
├── README.md
├── docker-compose.yml                     # PostgreSQL 16 local cho môi trường dev
├── .gitignore
├── docs/
│   ├── samples/
│   │   └── CA_TONG_MAU_TUAN_49_2026.xlsx  # File Excel thực tế của công ty (dùng để seed & test import/export)
│   ├── 01-architecture-and-tech-stack.md
│   ├── 02-database-design.md
│   ├── 03-business-rules-and-excel-formulas.md
│   ├── 04-api-specification.md
│   ├── 05-ui-ux-design-spec.md
│   └── 06-implementation-plan-and-tasks.md
├── server/                                # Express.js Backend
│   ├── prisma/
│   │   ├── schema.prisma
│   │   ├── migrations/
│   │   └── seed.ts                        # Seed 11 Bộ phận, quy tắc ca, tài khoản Admin & 11 TBP, import mẫu
│   ├── src/
│   │   ├── config/
│   │   ├── middlewares/                   # auth, rbac, weekLock, errorHandler
│   │   ├── modules/
│   │   │   ├── auth/
│   │   │   ├── users/                     # Admin quản lý tài khoản đăng nhập
│   │   │   ├── departments/               # Quản lý 11+ bộ phận & cấu hình quy tắc ca/suất ăn
│   │   │   ├── employees/                 # Hồ sơ nhân sự đầy đủ (Bộ phận, Tổ, Chức vụ, NB/NP...)
│   │   │   ├── schedules/                 # Lịch tuần 2027, inline cell upsert, ghi chú tuần
│   │   │   └── excel/                     # Import/Export chuẩn mẫu "LỊCH CHIA CA TỔNG"
│   │   └── utils/
│   │       ├── week2027.util.ts           # Chia tuần năm 2027 (01/01/2027 -> 31/12/2027)
│   │       └── shiftFormula.util.ts       # Engine tính ĐI LÀM / BỮA TRƯA / BỮA TỐI theo bộ phận
│   └── package.json
└── client/                                # React + Vite Frontend
    ├── src/
    │   ├── api/
    │   ├── components/
    │   │   ├── ui/                        # shadcn/ui (Zinc neutral, 1px border)
    │   │   ├── layout/                    # Minimalist Sidebar & Header
    │   │   └── schedule/                  # WeeklyScheduleTable, DeptSummaryRows, ShiftCellEditor
    │   ├── features/
    │   │   ├── auth/
    │   │   ├── schedules/
    │   │   ├── departments/
    │   │   ├── employees/
    │   │   └── users/
    │   └── lib/
    │       ├── week2027.ts
    │       └── shiftFormula.ts            # Đồng bộ 100% logic tính tổng với Backend
    └── package.json
```
