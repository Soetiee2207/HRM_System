# 11. Kế Hoạch Nâng Cấp Giao Diện Màu Sắc Rực Rỡ (Đầm Vạc Golf & Resort Theme)

## 1. Mục Tiêu
Nâng cấp bảng màu giao diện từ tông đơn sắc trung tính (`Zinc`) sang **bảng màu tươi sáng, rực rỡ hơn** theo gu khách hàng, lấy cảm hứng từ **Xanh ngọc sân golf (`Emerald / Teal`)** kết hợp **Xanh dương (`Sky`)**, **Tím (`Violet`)**, **Cam san hô (`Orange`)** và giữ nguyên **Vàng nổi bật (`Yellow`)** độc quyền cho **Ca đêm `C`**, đồng thời vẫn đảm bảo:
- Đọc số liệu nhanh, rõ ràng (`tabular-nums`), không rối mắt khi nhập liệu liên tục.
- Viền bảng `1px` sắc nét như Excel, thao tác mượt mà.

## 2. Danh Mục Thay Đổi
1. **Hệ thống UI gốc (`primitives.tsx`, `index.css`)**:
   - Đổi màu nhấn chính (`Button primary`, focus ring, badge) từ đen `zinc-950` sang **Xanh ngọc (`emerald-600`)**.
   - Thanh cuộn & viền nhấn đồng bộ tông `slate/emerald` sạch sẽ.
2. **Khung ứng dụng & Đăng nhập (`AppShell.tsx`, `LoginPage.tsx`)**:
   - `AppShell`: Sidebar tông **Xanh rừng sâu (`from-emerald-950 via-emerald-900 to-teal-950`)**, mục đang chọn phát sáng `bg-emerald-500 text-white`.
   - `LoginPage`: Nền chuyển sắc tươi nhẹ (`from-emerald-50 via-teal-50 to-sky-100`), thanh nhấn thương hiệu 3 màu phía trên card đăng nhập.
3. **Bảng Lịch Tuần & Màu Mã Ca (`shiftFormula.ts`, `SchedulesPage.tsx`)**:
   - Header bảng lịch tông xanh ngọc/lam dịu, riêng cột **Chủ Nhật** nhấn màu `rose-50/80`.
   - Dải tiêu đề Bộ phận có vạch nhấn trái `emerald-500` và nền chuyển nhẹ.
   - Các nhóm ca làm việc & nghỉ tăng độ tươi rõ rệt:
     - **`C` (Ca đêm)**: Vàng rực nổi bật (`bg-yellow-300 text-yellow-950 font-bold`).
     - **`A*` (Ca sáng)**: Xanh ngọc tươi (`bg-emerald-100/90 text-emerald-900`).
     - **`B*` (Ca chiều)**: Xanh dương tươi (`bg-sky-100/90 text-sky-900`).
     - **`G*` (Ca gãy)**: Tím oải hương (`bg-violet-100/85 text-violet-900`).
     - **`CT` (Công tác)**: Xanh lơ (`bg-cyan-100/85 text-cyan-900`).
     - **`NP, NBT, NBG, NL, NBL`**: Cam san hô tươi (`bg-orange-100/90 text-orange-900`).
     - **`NỐ, NCỐ, NKL, NBH, NTS`**: Hồng đỏ tươi (`bg-rose-100/90 text-rose-800`).
     - **`NT`**: Xám xanh nhẹ (`bg-slate-200/75 text-slate-700`).
4. **Báo cáo tháng & Báo bếp (`ReportsPage.tsx`, `KitchenSummaryView.tsx`)**:
   - Thẻ KPI nhiều màu phân biệt rõ từng nhóm chỉ số (Nhân sự, Công, Nghỉ, Phép, Trưa, Tối).
