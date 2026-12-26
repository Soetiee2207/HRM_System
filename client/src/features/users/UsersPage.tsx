import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, KeyRound, Power, Trash2, Pencil, ShieldCheck, CheckSquare, RotateCcw, Search, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import {
  applyPermissionDependencies,
  getDefaultPermissionsForRole,
  getGroupedPermissionCatalog,
  PERMISSION_CATALOG,
  PERMISSION_PRESETS,
  togglePermissionWithDependencies,
  type PermissionKey,
  type PermissionLevel,
} from '@/lib/permissions';

const LEVEL_BADGE_MAP: Record<PermissionLevel, { label: string; tone: 'info' | 'success' | 'warning' | 'danger' }> = {
  view: { label: 'Xem', tone: 'info' },
  edit: { label: 'Sửa', tone: 'success' },
  approve: { label: 'Duyệt', tone: 'warning' },
  admin: { label: 'Quản trị', tone: 'danger' },
};
import type { Department, Role, SystemUser } from '@/types';
import { Badge, Button, Input, Label, Modal, Select, SlideOver } from '@/components/ui/primitives';

export function UsersPage() {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<SystemUser | null>(null);
  const [permTarget, setPermTarget] = useState<SystemUser | null>(null);
  const [resetTarget, setResetTarget] = useState<SystemUser | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [permUseCustom, setPermUseCustom] = useState(false);
  const [selectedPerms, setSelectedPerms] = useState<PermissionKey[]>([]);
  const [selectedViewableDeptIds, setSelectedViewableDeptIds] = useState<string[]>([]);
  const [permSearch, setPermSearch] = useState('');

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

  const permissionGroups = useMemo(() => getGroupedPermissionCatalog(), []);
  const filteredPermissionGroups = useMemo(() => {
    const q = permSearch.trim().toLowerCase();
    return permissionGroups
      .filter((g) => g.groupKey !== 'caddie' || permTarget?.role === 'CADDIE')
      .map((g) => ({
        ...g,
        items: q
          ? g.items.filter(
              (item) =>
                item.label.toLowerCase().includes(q) ||
                item.description.toLowerCase().includes(q) ||
                g.groupLabel.toLowerCase().includes(q) ||
                item.key.toLowerCase().includes(q)
            )
          : g.items,
      }))
      .filter((g) => g.items.length > 0);
  }, [permissionGroups, permSearch, permTarget?.role]);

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

  const updatePermissionsMutation = useMutation({
    mutationFn: async () => {
      if (!permTarget) return;
      const allowOtherDepts =
        permUseCustom && selectedPerms.includes('schedules.view_other_depts');
      await http.patch(`/users/${permTarget.id}/permissions`, {
        useCustomPermissions: permUseCustom,
        permissions: permUseCustom ? selectedPerms : [],
        viewableDepartmentIds: allowOtherDepts ? selectedViewableDeptIds : [],
      });
    },
    onSuccess: () => {
      toast.success('Đã cập nhật phân quyền chi tiết cho tài khoản.');
      setPermTarget(null);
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

  const openPermissionsDrawer = (u: SystemUser) => {
    setPermTarget(u);
    setPermSearch('');
    setPermUseCustom(Boolean(u.useCustomPermissions));
    const initial =
      u.useCustomPermissions && Array.isArray(u.permissions)
        ? applyPermissionDependencies(u.permissions as PermissionKey[])
        : getDefaultPermissionsForRole(u.role);
    setSelectedPerms(initial);
    setSelectedViewableDeptIds(
      Array.isArray(u.viewableDepartmentIds) ? u.viewableDepartmentIds : []
    );
  };

  const toggleViewableDeptId = (deptId: string) => {
    if (!permUseCustom) setPermUseCustom(true);
    setSelectedViewableDeptIds((prev) =>
      prev.includes(deptId) ? prev.filter((id) => id !== deptId) : [...prev, deptId]
    );
  };

  const togglePermKey = (key: PermissionKey) => {
    if (!permUseCustom) {
      setPermUseCustom(true);
    }
    setSelectedPerms((prev) => togglePermissionWithDependencies(prev, key));
  };

  const toggleGroupKeys = (keys: PermissionKey[]) => {
    if (!permUseCustom) {
      setPermUseCustom(true);
    }
    const allChecked = keys.every((k) => selectedPerms.includes(k));
    setSelectedPerms((prev) => {
      if (allChecked) {
        let next = [...prev];
        for (const k of keys) {
          if (next.includes(k)) next = togglePermissionWithDependencies(next, k);
        }
        return next;
      }
      return applyPermissionDependencies([...prev, ...keys]);
    });
  };

  const totalCatalogCount = PERMISSION_CATALOG.filter((p) => p.key !== 'caddie.self_service').length;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <header className="flex items-center justify-between border-b border-zinc-200 px-6 py-3.5 shrink-0">
        <div>
          <h1 className="text-base font-semibold tracking-tight text-zinc-950">
            Tài khoản &amp; Phân quyền
          </h1>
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
                <th className="px-3 py-2.5">Bộ phận phụ trách</th>
                <th className="px-3 py-2.5">Quyền hạn chi tiết</th>
                <th className="px-3 py-2.5 text-center">Trạng thái</th>
                <th className="px-3 py-2.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-zinc-500">
                    Đang tải danh sách tài khoản...
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const effectiveCount = u.effectivePermissions?.length ?? 0;
                  return (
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
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => openPermissionsDrawer(u)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800 cursor-pointer transition-colors"
                          title="Nhấn để xem hoặc tùy chỉnh quyền chi tiết"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                          {u.role === 'ADMIN' ? (
                            <span>Toàn quyền ({effectiveCount}/{totalCatalogCount})</span>
                          ) : u.useCustomPermissions ? (
                            <span className="text-amber-700 font-semibold">
                              Tùy chỉnh ({effectiveCount}/{totalCatalogCount})
                            </span>
                          ) : (
                            <span>Mặc định ({effectiveCount}/{totalCatalogCount})</span>
                          )}
                        </button>
                        {u.role !== 'ADMIN' &&
                          u.useCustomPermissions &&
                          Array.isArray(u.viewableDepartmentIds) &&
                          u.viewableDepartmentIds.length > 0 && (
                            <div className="mt-1">
                              <Badge tone="info" className="text-[10px]">
                                +{u.viewableDepartmentIds.length} BP xem lịch (chỉ đọc)
                              </Badge>
                            </div>
                          )}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <Badge tone={u.isActive ? 'success' : 'danger'}>
                          {u.isActive ? 'Hoạt động' : 'Đã khóa'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openPermissionsDrawer(u)}
                            title="Phân quyền chi tiết"
                          >
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                            <span>Phân quyền</span>
                          </Button>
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
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Permissions Matrix SlideOver */}
      <SlideOver
        open={Boolean(permTarget)}
        onClose={() => setPermTarget(null)}
        title={`Phân quyền chi tiết — ${permTarget?.fullName ?? ''}`}
        description={
          permTarget
            ? `${permTarget.email} · Vai trò: ${permTarget.role}${permTarget.department ? ` (${permTarget.department.code})` : ''}`
            : ''
        }
        width="max-w-3xl"
      >
        {permTarget && (
          <div className="space-y-4">
            {permTarget.role === 'ADMIN' ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                Tài khoản <strong>Admin toàn hệ thống</strong> luôn mặc định sở hữu toàn bộ quyền quản trị và không thể thu hẹp để tránh mất quyền điều hành hệ thống.
              </div>
            ) : (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-zinc-900">
                      Chế độ phân quyền tài khoản
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {permUseCustom
                        ? 'Đang dùng danh sách quyền tùy chỉnh (tự động bật quyền xem khi tích quyền sửa).'
                        : 'Đang kế thừa quyền mặc định theo vai trò hiện tại.'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant={permUseCustom ? 'outline' : 'primary'}
                      size="sm"
                      onClick={() => {
                        setPermUseCustom(false);
                        setSelectedPerms(getDefaultPermissionsForRole(permTarget.role));
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Mặc định vai trò</span>
                    </Button>
                    <Button
                      variant={permUseCustom ? 'primary' : 'outline'}
                      size="sm"
                      onClick={() => setPermUseCustom(true)}
                    >
                      <CheckSquare className="h-3.5 w-3.5" />
                      <span>Tùy chỉnh quyền</span>
                    </Button>
                  </div>
                </div>

                {/* Presets 1 chạm */}
                <div className="border-t border-zinc-200 pt-2.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-700">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Mẫu phân quyền nhanh (bấm 1 chạm để điền sẵn):</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PERMISSION_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.description}
                        onClick={() => {
                          setPermUseCustom(true);
                          setSelectedPerms(applyPermissionDependencies(preset.permissions));
                        }}
                        className="rounded-md border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-50 cursor-pointer transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPermUseCustom(true);
                        setSelectedPerms([]);
                      }}
                      className="rounded-md border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      Bỏ chọn hết
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-2.5">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
                    <Input
                      value={permSearch}
                      onChange={(e) => setPermSearch(e.target.value)}
                      placeholder="Tìm nhanh quyền (VD: phép, chấm công, xóa, zalo)..."
                      className="h-8 pl-8 text-xs bg-white"
                    />
                  </div>
                  <span className="text-xs text-zinc-600 whitespace-nowrap">
                    Đã bật: <strong className="text-emerald-700">{selectedPerms.length}</strong> /{' '}
                    {totalCatalogCount} quyền
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-3">
              {filteredPermissionGroups.map((group) => {
                const groupKeys = group.items.map((item) => item.key);
                const checkedCount = groupKeys.filter((k) => selectedPerms.includes(k)).length;
                const allGroupChecked = checkedCount === groupKeys.length;
                const isReadOnly = permTarget.role === 'ADMIN';

                return (
                  <div
                    key={group.groupKey}
                    className="rounded-lg border border-zinc-200 bg-white overflow-hidden"
                  >
                    <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-3.5 py-2">
                      <div className="text-xs font-semibold text-zinc-900">
                        {group.groupLabel}{' '}
                        <span className="font-normal text-zinc-500">
                          ({checkedCount}/{groupKeys.length})
                        </span>
                      </div>
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => toggleGroupKeys(groupKeys)}
                          className="text-[11px] font-medium text-emerald-700 hover:underline cursor-pointer"
                        >
                          {allGroupChecked ? 'Bỏ chọn nhóm' : 'Chọn cả nhóm'}
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-zinc-100">
                      {group.items.map((item) => {
                        const checked =
                          permTarget.role === 'ADMIN'
                            ? item.key !== 'caddie.self_service'
                            : selectedPerms.includes(item.key);
                        const levelMeta = LEVEL_BADGE_MAP[item.level];
                        const showOtherDeptPicker =
                          item.key === 'schedules.view_other_depts' &&
                          checked &&
                          !isReadOnly;
                        const otherDepartments = departments.filter(
                          (d) => d.id !== permTarget.departmentId
                        );
                        const allOtherChecked =
                          otherDepartments.length > 0 &&
                          otherDepartments.every((d) => selectedViewableDeptIds.includes(d.id));
                        return (
                          <div key={item.key}>
                            <label
                              title={`Mã quyền: ${item.key}`}
                              className={`flex items-start gap-3 px-3.5 py-2.5 text-xs ${
                                isReadOnly
                                  ? 'cursor-default opacity-80'
                                  : 'cursor-pointer hover:bg-zinc-50/70'
                              }`}
                            >
                              <input
                                type="checkbox"
                                className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500"
                                checked={checked}
                                disabled={isReadOnly}
                                onChange={() => togglePermKey(item.key)}
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-medium text-zinc-900">{item.label}</span>
                                  <Badge tone={levelMeta.tone}>{levelMeta.label}</Badge>
                                </div>
                                <p className="mt-0.5 text-[11px] text-zinc-500">{item.description}</p>
                              </div>
                            </label>
                            {showOtherDeptPicker && (
                              <div className="mx-3.5 mb-3 rounded-md border border-sky-200 bg-sky-50/60 p-3 text-xs">
                                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-sky-950">
                                      Chọn bộ phận được phép xem ({selectedViewableDeptIds.length}/{otherDepartments.length})
                                    </span>
                                    <Badge tone="warning" className="text-[10px]">
                                      Chỉ xem (Read-only)
                                    </Badge>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSelectedViewableDeptIds(
                                        allOtherChecked ? [] : otherDepartments.map((d) => d.id)
                                      )
                                    }
                                    className="text-[11px] font-medium text-sky-800 hover:underline cursor-pointer"
                                  >
                                    {allOtherChecked ? 'Bỏ chọn tất cả' : 'Chọn tất cả bộ phận'}
                                  </button>
                                </div>
                                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                  {otherDepartments.map((d) => {
                                    const deptChecked = selectedViewableDeptIds.includes(d.id);
                                    return (
                                      <label
                                        key={d.id}
                                        className={`flex items-center gap-2 rounded border px-2.5 py-1.5 text-[11px] cursor-pointer transition-colors ${
                                          deptChecked
                                            ? 'border-sky-400 bg-white text-sky-950 font-medium'
                                            : 'border-sky-100 bg-white/70 text-zinc-700 hover:bg-white'
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          className="h-3.5 w-3.5 rounded border-zinc-300 text-sky-600 focus:ring-sky-500"
                                          checked={deptChecked}
                                          onChange={() => toggleViewableDeptId(d.id)}
                                        />
                                        <span className="truncate">
                                          <strong>{d.code}</strong> — {d.name}
                                        </span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {permTarget.role !== 'ADMIN' && (
              <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-zinc-200 bg-white pt-3 pb-1">
                <Button variant="outline" onClick={() => setPermTarget(null)}>
                  Đóng
                </Button>
                <Button
                  onClick={() => updatePermissionsMutation.mutate()}
                  disabled={updatePermissionsMutation.isPending}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>
                    {updatePermissionsMutation.isPending
                      ? 'Đang lưu...'
                      : 'Lưu phân quyền chi tiết'}
                  </span>
                </Button>
              </div>
            )}
          </div>
        )}
      </SlideOver>

      {/* Create Account Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Cấp tài khoản đăng nhập mới"
        description="Sau khi tạo, bạn có thể nhấn 'Phân quyền' trên dòng tài khoản để tùy chỉnh quyền chi tiết."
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
                <option value="HR_MANAGER">Phòng HCNS (Toàn nhân sự &amp; Bảng phép)</option>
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
                <option value="HR_MANAGER">Phòng HCNS (Toàn nhân sự &amp; Bảng phép)</option>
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
