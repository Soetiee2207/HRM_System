import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, KeyRound, Power, Trash2, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import type { Department, Role, SystemUser } from '@/types';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/ui/primitives';

export function UsersPage() {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<SystemUser | null>(null);
  const [resetTarget, setResetTarget] = useState<SystemUser | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [form, setForm] = useState({
    email: '',
    password: '',
    fullName: '',
    role: 'DEPARTMENT_MANAGER' as Role,
    departmentId: '',
  });

  const [editForm, setEditForm] = useState({
    fullName: '',
    role: 'DEPARTMENT_MANAGER' as Role,
    departmentId: '',
    isActive: true,
  });

  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => {
      const res = await http.get('/departments');
      return res.data.data;
    },
  });

  const { data: users = [], isLoading } = useQuery<SystemUser[]>({
    queryKey: ['system-users'],
    queryFn: async () => {
      const res = await http.get('/users');
      return res.data.data;
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      await http.post('/users', {
        ...form,
        departmentId: form.role === 'ADMIN' ? null : form.departmentId || null,
      });
    },
    onSuccess: () => {
      toast.success('Đã tạo tài khoản đăng nhập mới.');
      setCreateOpen(false);
      setForm({ email: '', password: '', fullName: '', role: 'DEPARTMENT_MANAGER', departmentId: '' });
      queryClient.invalidateQueries({ queryKey: ['system-users'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!editTarget) return;
      await http.patch(`/users/${editTarget.id}`, {
        fullName: editForm.fullName,
        role: editForm.role,
        departmentId: editForm.role === 'ADMIN' ? null : editForm.departmentId || null,
        isActive: editForm.isActive,
      });
    },
    onSuccess: () => {
      toast.success('Đã cập nhật thông tin tài khoản.');
      setEditTarget(null);
      queryClient.invalidateQueries({ queryKey: ['system-users'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async (u: SystemUser) => {
      await http.patch(`/users/${u.id}`, { isActive: !u.isActive });
    },
    onSuccess: () => {
      toast.success('Đã cập nhật trạng thái tài khoản.');
      queryClient.invalidateQueries({ queryKey: ['system-users'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const resetPwdMutation = useMutation({
    mutationFn: async () => {
      if (!resetTarget) return;
      await http.patch(`/users/${resetTarget.id}/reset-password`, { newPassword });
    },
    onSuccess: () => {
      toast.success('Đã đặt lại mật khẩu thành công.');
      setResetTarget(null);
      setNewPassword('');
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await http.delete(`/users/${id}`);
    },
    onSuccess: () => {
      toast.success('Đã xóa tài khoản.');
      queryClient.invalidateQueries({ queryKey: ['system-users'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <header className="flex items-center justify-between border-b border-zinc-200 px-6 py-3.5 shrink-0">
        <div>
          <h1 className="text-base font-semibold tracking-tight text-zinc-950">
            Quản lý Tài khoản Đăng nhập Hệ thống
          </h1>
          <p className="text-xs text-zinc-500">
            Hệ thống chặn đăng ký công khai. Chỉ các email được Admin cấp tại đây mới có quyền truy cập.
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-3.5 w-3.5" />
          <span>Cấp tài khoản mới</span>
        </Button>
      </header>

      <div className="flex-1 overflow-auto p-6">
        <div className="rounded-lg border border-zinc-200 bg-white overflow-hidden">
          <table className="w-full border-collapse text-[13px]">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-600">
              <tr>
                <th className="px-3 py-2.5">Email đăng nhập</th>
                <th className="px-3 py-2.5">Tên hiển thị</th>
                <th className="px-3 py-2.5">Vai trò</th>
                <th className="px-3 py-2.5">Bộ phận được phân quyền</th>
                <th className="px-3 py-2.5 text-center">Trạng thái</th>
                <th className="px-3 py-2.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-zinc-500">
                    Đang tải danh sách tài khoản...
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-zinc-50/70">
                    <td className="px-3 py-2.5 font-mono text-xs text-zinc-900">{u.email}</td>
                    <td className="px-3 py-2.5 font-medium text-zinc-950">{u.fullName}</td>
                    <td className="px-3 py-2.5">
                      {u.role === 'ADMIN' ? (
                        <Badge tone="dark">Admin</Badge>
                      ) : u.role === 'HR_MANAGER' ? (
                        <Badge tone="info">Phòng HCNS</Badge>
                      ) : u.role === 'CADDIE' ? (
                        <Badge tone="success">Caddie</Badge>
                      ) : (
                        <Badge tone="neutral">Quản lý bộ phận</Badge>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-zinc-600">
                      {u.role === 'ADMIN'
                        ? 'Toàn công ty (Admin)'
                        : u.role === 'HR_MANAGER'
                          ? `Toàn công ty (${u.department?.code ?? 'HCNS'})`
                          : u.department
                            ? `${u.department.code} — ${u.department.name}`
                            : 'Chưa gán'}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <Badge tone={u.isActive ? 'success' : 'danger'}>
                        {u.isActive ? 'Hoạt động' : 'Đã khóa'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            setEditTarget(u);
                            setEditForm({
                              fullName: u.fullName,
                              role: u.role,
                              departmentId: u.departmentId ?? '',
                              isActive: u.isActive,
                            });
                          }}
                          title="Sửa tài khoản"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setResetTarget(u);
                            setNewPassword('');
                          }}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>Đặt lại MK</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => toggleActiveMutation.mutate(u)}
                          title={u.isActive ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
                        >
                          <Power className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-zinc-500 hover:text-red-600"
                          onClick={() => {
                            if (window.confirm(`Xóa vĩnh viễn tài khoản ${u.email}?`)) {
                              deleteMutation.mutate(u.id);
                            }
                          }}
                          title="Xóa tài khoản"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Account Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Cấp tài khoản đăng nhập mới"
        description="Tài khoản Bộ phận chỉ có thể xem và chỉnh sửa lịch của đúng bộ phận được gán."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <Label>Họ và tên hiển thị *</Label>
            <Input
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              placeholder="Trưởng bộ phận FO"
            />
          </div>
          <div>
            <Label>Email đăng nhập *</Label>
            <Input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="fo@damvacgolf.vn"
            />
          </div>
          <div>
            <Label>Mật khẩu khởi tạo *</Label>
            <Input
              type="password"
              required
              minLength={6}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Vai trò</Label>
              <Select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
              >
                <option value="DEPARTMENT_MANAGER">Quản lý Bộ phận</option>
                <option value="HR_MANAGER">Phòng HCNS (Toàn nhân sự &amp; Duyệt cuối)</option>
                <option value="ADMIN">Admin toàn hệ thống</option>
              </Select>
            </div>
            {form.role !== 'ADMIN' && (
              <div>
                <Label>Bộ phận phụ trách {form.role === 'DEPARTMENT_MANAGER' ? '*' : '(Tùy chọn)'}</Label>
                <Select
                  required={form.role === 'DEPARTMENT_MANAGER'}
                  value={form.departmentId}
                  onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                >
                  <option value="">-- Chọn bộ phận --</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Đang tạo...' : 'Tạo tài khoản'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Account Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Sửa tài khoản — ${editTarget?.email ?? ''}`}
        description="Cập nhật tên hiển thị, vai trò hoặc chuyển bộ phận phụ trách."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <Label>Họ và tên hiển thị *</Label>
            <Input
              required
              value={editForm.fullName}
              onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Vai trò</Label>
              <Select
                value={editForm.role}
                onChange={(e) => setEditForm({ ...editForm, role: e.target.value as Role })}
              >
                <option value="DEPARTMENT_MANAGER">Quản lý Bộ phận</option>
                <option value="HR_MANAGER">Phòng HCNS (Toàn nhân sự &amp; Duyệt cuối)</option>
                <option value="ADMIN">Admin toàn hệ thống</option>
              </Select>
            </div>
            {editForm.role !== 'ADMIN' && (
              <div>
                <Label>Bộ phận phụ trách {editForm.role === 'DEPARTMENT_MANAGER' ? '*' : '(Tùy chọn)'}</Label>
                <Select
                  required={editForm.role === 'DEPARTMENT_MANAGER'}
                  value={editForm.departmentId}
                  onChange={(e) => setEditForm({ ...editForm, departmentId: e.target.value })}
                >
                  <option value="">-- Chọn bộ phận --</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
          <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={editForm.isActive}
              onChange={(e) => setEditForm({ ...editForm, isActive: e.target.checked })}
            />
            <span>Cho phép tài khoản đăng nhập (Đang hoạt động)</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEditTarget(null)}>
              Hủy
            </Button>
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Đang lưu...' : 'Lưu thay đổi'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Đặt lại mật khẩu — ${resetTarget?.email ?? ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            resetPwdMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <Label>Mật khẩu mới (tối thiểu 6 ký tự)</Label>
            <Input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setResetTarget(null)}>
              Hủy
            </Button>
            <Button type="submit" disabled={resetPwdMutation.isPending}>
              {resetPwdMutation.isPending ? 'Đang cập nhật...' : 'Đặt lại mật khẩu'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
