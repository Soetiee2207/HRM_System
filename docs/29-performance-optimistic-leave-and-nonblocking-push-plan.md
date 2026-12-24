# Kế hoạch 29: Tối ưu hiệu năng phản hồi API, Non-blocking Push/Log & Optimistic UI 0ms

> **Mục tiêu**: Loại bỏ tình trạng quay vòng vòng 3–6 giây khi gửi đơn nghỉ, duyệt nghỉ hoặc đổi ca trên lịch tuần — đưa cảm nhận thao tác trên giao diện về **0ms** và thời gian phản hồi API xuống **< 300ms**.

---

## 1. Nguyên nhân gốc gây chậm
1. **Web Push & Notification chặn response API (`await dispatchPushForNotification`)**: Mỗi lần gửi/duyệt nghỉ hay đổi ca, server chờ gửi Push sang Google/Apple (timeout tới 2.5s) rồi mới trả HTTP.
2. **DB queries nối đuôi tuần tự**: `POST /api/v1/leave-requests` chạy tuần tự 8–9 query sang Neon PostgreSQL thay vì gom `Promise.all` và bỏ qua query `weekDepartmentLock` không cần thiết cho Admin/HCNS.
3. **Thiếu Optimistic UI khi gửi đơn nghỉ & duyệt nghỉ**: `LeaveReasonModal` giữ loading chờ API xong rồi gọi `invalidateQueries` bắn 8 request (bao gồm tải lại cả tuần) — trong khi `SchedulesPage` cũng gọi lại `weekly-schedule` thêm lần nữa.
4. **Realtime Pulse quá dày (`3.5s`)**: Tranh chấp kết nối và gây refetch nền dư thừa.

## 2. Giải pháp triển khai
1. **Helper `runInBackground` ([background.util.ts](file:///D:/Projects_code/Heron_Lake/HRM_System/server/src/utils/background.util.ts))**: Chạy nền non-blocking cho Web Push, `HrNotification` (ngoài transaction) và `SystemLog`, tự động hook `waitUntil` nếu chạy trên Vercel Serverless.
2. **Song song hóa DB queries (`Promise.all`)**: Áp dụng cho `POST /leave-requests`, `PATCH /leave-requests/:id/approve`, `PUT /schedules/cell`; bỏ qua query `weekDepartmentLock` khi user có quyền vượt khóa (`ADMIN`/`HR_MANAGER`/`schedules.edit_past_week`).
3. **Optimistic UI `0ms` cho `LeaveReasonModal` & `LeaveApprovalsPage`**:
   - Bấm **Gửi đơn chờ duyệt** → đóng modal ngay, ô lịch bật viền vàng đậm `Chờ duyệt` trong `0ms`, gọi API ngầm (rollback nếu lỗi). Khi thành công chỉ vá `id` đơn mới vào cache, **không refetch cả tuần**.
   - Bấm **Xác nhận duyệt / Từ chối / Hủy** → cập nhật danh sách ngay lập tức (`0ms`), rollback nếu lỗi.
4. **Điều chỉnh `useRealtimeSync`**: Tăng `PULSE_INTERVAL_MS` từ `3.5s` → `8s` (giữ nguyên đồng bộ tức thì 0ms giữa các tab qua `BroadcastChannel`).
