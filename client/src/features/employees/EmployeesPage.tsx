import { useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Search, Trash2, UserX, ArrowUp, ArrowDown, KeyRound, X } from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { hasPermission } from '@/lib/permissions';
import { useAuth } from '@/stores/auth.context';
import type { Department, Employee, EmployeeStatus, EmploymentType, Gender } from '@/types';
import { Badge, Button, Input, Label, Modal, Select, SlideOver } from '@/components/ui/primitives';
import { DateInputDMY } from '@/components/ui/DateInputDMY';
import { InlineNoteCell } from '@/components/ui/InlineNoteCell';
import { CaddieNumberTag, EmploymentTypeBadge } from '@/components/ui/EmploymentBadges';

const STATUS_LABELS: Record<EmployeeStatus, { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }> = {
  ACTIVE: { label: 'Đang làm việc', tone: 'success' },
  MATERNITY_LEAVE: { label: 'Nghỉ thai sản', tone: 'warning' },
  INACTIVE: { label: 'Tạm nghỉ', tone: 'neutral' },
  RESIGNED: { label: 'Đã nghỉ việc', tone: 'danger' },
};

const EMPTY_FORM = {
  employeeCode: '',
  caddieNumber: '',
  fullName: '',
  departmentId: '',
  teamName: '',
  position: 'Nhân viên',
  email: '',
  phone: '',
  gender: '' as '' | Gender,
  dateOfBirth: '',
  nationalId: '',
  address: '',
  joinDate: new Date().toISOString().slice(0, 10),
  contractDate: '',
  employmentType: 'FULL_TIME' as EmploymentType,
  status: 'ACTIVE' as EmployeeStatus,
  includeInLunch: true,
  includeInDinner: true,
  compOffBalance: 0,
  annualLeaveBalance: 12,
  sortOrder: 0,
  notes: '',
  withAccount: false,
  accountEmail: '',
  accountPassword: '',
  accountRole: 'DEPARTMENT_MANAGER' as 'ADMIN' | 'DEPARTMENT_MANAGER',
};

export function EmployeesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const isAdminOrHR = hasPermission(user, 'employees.manage');
  const canDeleteEmployee = hasPermission(user, 'employees.delete');
  const canViewAllDepts = hasPermission(user, 'employees.view_all_depts') || isAdminOrHR;
  const queryClient = useQueryClient();

  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [empTypeFilter, setEmpTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [pinTarget, setPinTarget] = useState<Employee | null>(null);
  const [newPin, setNewPin] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);

  const { data: departments = [] } = useQuery<Department[]>({
    queryKey: ['departments-list'],
    queryFn: async () => {
      const res = await http.get('/departments');
      return res.data.data;
    },
  });

  const employeesQueryKey = useMemo(
    () => ['employees', deptFilter, statusFilter, empTypeFilter] as const,
    [deptFilter, statusFilter, empTypeFilter]
  );

  const { data: allEmployees = [], isLoading } = useQuery<Employee[]>({
    queryKey: employeesQueryKey,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const res = await http.get('/employees', {
        params: {
          ...(deptFilter ? { departmentId: deptFilter } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(empTypeFilter ? { employmentType: empTypeFilter } : {}),
        },
      });
      return res.data.data;
    },
  });

  const employees = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allEmployees;
    return allEmployees.filter(
      (e) =>
        e.fullName.toLowerCase().includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        (e.caddieNumber ?? '').toLowerCase().includes(q) ||
        e.position.toLowerCase().includes(q) ||
        (e.teamName ?? '').toLowerCase().includes(q) ||
        (e.phone ?? '').toLowerCase().includes(q)
    );
  }, [allEmployees, search]);

  const resetPinMutation = useMutation({
    mutationFn: async () => {
      if (!pinTarget) return;
      await http.patch(`/auth/caddie/reset-pin/${pinTarget.id}`, { pin: newPin.trim() });
    },
    onSuccess: () => {
      toast.success(`Đã đặt lại mã PIN mới cho Caddie #${pinTarget?.caddieNumber ?? ''}.`);
      setPinTarget(null);
      setNewPin('');
      queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        employeeCode: form.employeeCode,
        caddieNumber: form.caddieNumber || null,
        fullName: form.fullName,
        departmentId: form.departmentId,
        teamName: form.teamName || null,
        position: form.position,
        email: form.email || null,
        phone: form.phone || null,
        gender: form.gender || null,
        dateOfBirth: form.dateOfBirth || null,
        nationalId: form.nationalId || null,
        address: form.address || null,
        joinDate: form.joinDate || null,
        contractDate: form.contractDate || null,
        employmentType: form.employmentType,
        status: form.status,
        includeInLunch: form.includeInLunch,
        includeInDinner: form.includeInDinner,
        compOffBalance: Number(form.compOffBalance),
        annualLeaveBalance: Number(form.annualLeaveBalance),
        sortOrder: Number(form.sortOrder),
        notes: form.notes || null,
        ...(!editing && form.withAccount
          ? {
              createAccount: {
                email: form.accountEmail,
                password: form.accountPassword,
                role: form.accountRole,
              },
            }
          : {}),
      };

      if (editing) {
        await http.patch(`/employees/${editing.id}`, payload);
      } else {
        await http.post('/employees', payload);
      }
    },
    onSuccess: () => {
      toast.success(editing ? 'Đã cập nhật hồ sơ nhân sự.' : 'Đã thêm nhân sự mới.');
      setDrawerOpen(false);
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: async ({ id, hard }: { id: string; hard: boolean }) => {
      await http.delete(`/employees/${id}`, { params: hard ? { hard: 'true' } : undefined });
    },
    onSuccess: (_data, vars) => {
      toast.success(
        vars.hard ? 'Đã xóa vĩnh viễn hồ sơ nhân sự.' : 'Đã chuyển nhân sự sang trạng thái Đã nghỉ việc.'
      );
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const reorderMutation = useMutation({
    mutationFn: async (orderedEmployeeIds: string[]) => {
      await http.patch('/employees/reorder', {
        departmentId: deptFilter,
        orderedEmployeeIds,
      });
    },
    onSuccess: () => {
      toast.success('Đã cập nhật thứ tự hiển thị nhân sự.');
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const noteMutation = useMutation({
    mutationFn: async ({ id, notes }: { id: string; notes: string | null }) => {
      await http.patch(`/employees/${id}`, { notes });
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: employeesQueryKey });
      const previous = queryClient.getQueryData<Employee[]>(employeesQueryKey);
      if (previous) {
        queryClient.setQueryData<Employee[]>(
          employeesQueryKey,
          previous.map((e) => (e.id === vars.id ? { ...e, notes: vars.notes } : e))
        );
      }
      return { previous };
    },
    onSuccess: (_data, vars) => {
      toast.success(vars.notes ? 'Đã lưu ghi chú nhân sự.' : 'Đã xóa ghi chú nhân sự.');
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(employeesQueryKey, ctx.previous);
      toast.error(getApiErrorMessage(err));
    },
  });

  const canReorder = Boolean(isAdminOrHR && deptFilter && !statusFilter && !search.trim());

  const moveEmployee = (idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= employees.length) return;
    const ids = employees.map((e) => e.id);
    const [moved] = ids.splice(idx, 1);
    ids.splice(targetIdx, 0, moved);
    reorderMutation.mutate(ids);
  };

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      departmentId: departments[0]?.id ?? '',
      employeeCode: `HRL${String(employees.length + 1).padStart(3, '0')}`,
    });
    setDrawerOpen(true);
  };

  const openEdit = (emp: Employee) => {
    setEditing(emp);
    setForm({
      ...EMPTY_FORM,
      employeeCode: emp.employeeCode,
      caddieNumber: emp.caddieNumber ?? '',
      fullName: emp.fullName,
      departmentId: emp.departmentId,
      teamName: emp.teamName ?? '',
      position: emp.position,
      email: emp.email ?? '',
      phone: emp.phone ?? '',
      gender: emp.gender ?? '',
      dateOfBirth: emp.dateOfBirth ? emp.dateOfBirth.slice(0, 10) : '',
      nationalId: emp.nationalId ?? '',
      address: emp.address ?? '',
      joinDate: emp.joinDate ? emp.joinDate.slice(0, 10) : '',
      contractDate: emp.contractDate ? emp.contractDate.slice(0, 10) : '',
      employmentType: emp.employmentType,
      status: emp.status,
      includeInLunch: emp.includeInLunch,
      includeInDinner: emp.includeInDinner,
      compOffBalance: emp.compOffBalance,
      annualLeaveBalance: emp.annualLeaveBalance,
      sortOrder: emp.sortOrder,
      notes: emp.notes ?? '',
    });
    setDrawerOpen(true);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-6 py-3.5 shrink-0">
        <div>
          <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight text-zinc-950">
            <span>Hồ sơ Nhân sự</span>
            <Badge tone="neutral" className="tabular-nums">{employees.length}</Badge>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canViewAllDepts && (
            <Select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="h-8 w-44 text-xs"
            >
              <option value="">Tất cả bộ phận</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </Select>
          )}
          <Select
            value={empTypeFilter}
            onChange={(e) => setEmpTypeFilter(e.target.value)}
            className="h-8 w-36 text-xs"
          >
            <option value="">Mọi loại hình</option>
            <option value="FULL_TIME">Full-time</option>
            <option value="PART_TIME">Part-time</option>
            <option value="PROBATION">Thử việc</option>
            <option value="SEASONAL">Thời vụ</option>
          </Select>
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 w-36 text-xs"
          >
            <option value="">Mọi trạng thái</option>
            <option value="ACTIVE">Đang làm việc</option>
            <option value="MATERNITY_LEAVE">Nghỉ thai sản</option>
            <option value="INACTIVE">Tạm nghỉ</option>
            <option value="RESIGNED">Đã nghỉ việc</option>
          </Select>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Mã NV, Họ tên, SĐT..."
              className="h-8 w-48 pl-8 text-xs"
            />
          </div>
          {isAdminOrHR && (
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm nhân sự</span>
            </Button>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-auto p-3 pb-24 md:p-6 md:pb-6">
        {/* Mobile Employee Cards */}
        <div className="space-y-2.5 md:hidden">
          {isLoading ? (
            <div className="rounded-xl border border-zinc-200 bg-white py-10 text-center text-xs text-zinc-500">
              Đang tải danh sách nhân sự...
            </div>
          ) : employees.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white py-10 text-center text-xs text-zinc-500">
              Không tìm thấy nhân sự phù hợp.
            </div>
          ) : (
            employees.map((emp) => {
              const st = STATUS_LABELS[emp.status];
              return (
                <div
                  key={`memp-${emp.id}`}
                  className="space-y-2 rounded-xl border border-zinc-200 bg-white p-3.5 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-zinc-950">{emp.fullName}</span>
                        <CaddieNumberTag caddieNumber={emp.caddieNumber} compact />
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                        <span className="font-mono">#{emp.employeeCode}</span>
                        <span>·</span>
                        <span>{emp.department.code}</span>
                        <span>·</span>
                        <EmploymentTypeBadge type={emp.employmentType} compact />
                      </div>
                    </div>
                    <Badge tone={st.tone} className="shrink-0">
                      {st.label}
                    </Badge>
                  </div>
                  <div className="text-xs text-zinc-700">
                    {emp.position}
                    {emp.teamName ? ` · ${emp.teamName}` : ''}
                    {emp.phone ? ` · ${emp.phone}` : ''}
                  </div>
                  <div className="flex items-center gap-2 border-t border-zinc-100 pt-2">
                    {emp.caddieNumber && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 text-xs"
                        onClick={() => {
                          setPinTarget(emp);
                          setNewPin('');
                        }}
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        PIN
                      </Button>
                    )}
                    {isAdminOrHR && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 flex-1 text-xs"
                        onClick={() => openEdit(emp)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Sửa hồ sơ
                      </Button>
                    )}
                    {isAdminOrHR && canDeleteEmployee && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 px-3 text-rose-600"
                        onClick={() => setDeleteTarget(emp)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="hidden rounded-lg border border-zinc-200 bg-white overflow-x-auto md:block">
          <table className="w-full border-collapse text-[13px]">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-600">
              <tr>
                <th className="px-3 py-2.5">Mã NV</th>
                <th className="px-3 py-2.5">Họ và tên</th>
                <th className="px-3 py-2.5">Loại hình</th>
                <th className="px-3 py-2.5">Bộ phận</th>
                <th className="px-3 py-2.5">Chức vụ / Tổ</th>
                <th className="px-3 py-2.5">Liên hệ</th>
                <th className="px-3 py-2.5 text-center">Suất ăn</th>
                <th className="px-3 py-2.5 text-center">Trạng thái</th>
                <th className="min-w-[160px] px-3 py-2.5">Ghi chú</th>
                <th className="px-3 py-2.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {isLoading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-xs text-zinc-500">
                    Đang tải danh sách nhân sự...
                  </td>
                </tr>
              ) : employees.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-xs text-zinc-500">
                    Không tìm thấy nhân sự phù hợp.
                  </td>
                </tr>
              ) : (
                employees.map((emp, idx) => {
                  const st = STATUS_LABELS[emp.status];
                  return (
                    <tr key={emp.id} className="hover:bg-zinc-50/70">
                      <td className="px-3 py-2 font-mono text-xs text-zinc-600 tabular-nums">
                        <div>{emp.employeeCode}</div>
                        {emp.caddieNumber && (
                          <div className="mt-0.5">
                            <CaddieNumberTag caddieNumber={emp.caddieNumber} />
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 font-medium text-zinc-950 whitespace-nowrap">
                        {emp.fullName}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <EmploymentTypeBadge type={emp.employmentType} />
                      </td>
                      <td className="px-3 py-2 text-xs text-zinc-700 whitespace-nowrap">
                        {emp.department.code}
                      </td>
                      <td className="px-3 py-2 text-xs text-zinc-600">
                        <div>{emp.position}</div>
                        {emp.teamName && <div className="text-[11px] text-zinc-400">{emp.teamName}</div>}
                      </td>
                      <td className="px-3 py-2 text-xs text-zinc-600 tabular-nums">
                        <div>{emp.phone || '—'}</div>
                        {emp.email && <div className="text-[11px] text-zinc-400">{emp.email}</div>}
                        {emp.user && (
                          <div className="mt-0.5">
                            <Badge tone={emp.user.isActive ? 'info' : 'neutral'}>
                              TK: {emp.user.email}
                            </Badge>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center text-[11px]">
                        <span className={emp.includeInLunch ? 'text-emerald-700' : 'text-zinc-400'}>
                          Trưa
                        </span>
                        <span className="mx-1 text-zinc-300">·</span>
                        <span className={emp.includeInDinner ? 'text-blue-700' : 'text-zinc-400'}>
                          Tối
                        </span>
                      </td>
                      <td className="px-3 py-2 text-center">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </td>
                      <td className="px-1 py-1 align-middle">
                        <InlineNoteCell
                          value={emp.notes}
                          canEdit={isAdminOrHR}
                          placeholder="Thêm ghi chú..."
                          onSave={(next) => noteMutation.mutate({ id: emp.id, notes: next })}
                        />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          {emp.caddieNumber && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setPinTarget(emp);
                                setNewPin('');
                              }}
                              title="Cấp / Đặt lại PIN 4 số cho Caddie"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              <span>PIN</span>
                            </Button>
                          )}
                          {isAdminOrHR && (
                            <>
                              {canReorder && (
                                <>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    disabled={idx === 0 || reorderMutation.isPending}
                                    onClick={() => moveEmployee(idx, -1)}
                                    title="Đẩy lên trên"
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    disabled={idx === employees.length - 1 || reorderMutation.isPending}
                                    onClick={() => moveEmployee(idx, 1)}
                                    title="Đẩy xuống dưới"
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </Button>
                                </>
                              )}
                              <Button variant="ghost" size="sm" onClick={() => openEdit(emp)}>
                                <Pencil className="h-3.5 w-3.5" />
                                <span>Sửa</span>
                              </Button>
                              {canDeleteEmployee && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="text-zinc-500 hover:text-red-600"
                                  onClick={() => setDeleteTarget(emp)}
                                  title="Cho nghỉ việc / Xóa hồ sơ"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </>
                          )}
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

      {/* Full Employee Profile SlideOver (Admin) */}
      <SlideOver
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? `Hồ sơ nhân sự — ${editing.fullName}` : 'Thêm nhân sự mới'}
        description="Cập nhật đầy đủ thông tin cá nhân, bộ phận, chức vụ và cấu hình suất ăn mặc định."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Mã nhân viên *</Label>
              <Input
                required
                value={form.employeeCode}
                onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
              />
            </div>
            <div>
              <Label>Mã Caddie (nếu có)</Label>
              <Input
                placeholder="VD: 01, 03"
                value={form.caddieNumber}
                onChange={(e) => setForm({ ...form, caddieNumber: e.target.value })}
              />
            </div>
            <div>
              <Label>Họ và tên *</Label>
              <Input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Bộ phận *</Label>
              <Select
                required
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
            <div>
              <Label>Chức vụ *</Label>
              <Input
                required
                value={form.position}
                onChange={(e) => setForm({ ...form, position: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Tổ chuyên môn (nếu có)</Label>
              <Input
                value={form.teamName}
                onChange={(e) => setForm({ ...form, teamName: e.target.value })}
                placeholder="VD: Tổ Kỹ thuật, Tổ Lái máy"
              />
            </div>
            <div>
              <Label>Thứ tự trong bộ phận</Label>
              <Input
                type="number"
                min={0}
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Số điện thoại</Label>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div>
              <Label>Email liên hệ</Label>
              <Input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Giới tính</Label>
              <Select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value as '' | Gender })}
              >
                <option value="">--</option>
                <option value="MALE">Nam</option>
                <option value="FEMALE">Nữ</option>
                <option value="OTHER">Khác</option>
              </Select>
            </div>
            <div>
              <Label>Ngày sinh</Label>
              <DateInputDMY
                value={form.dateOfBirth}
                allowEmpty
                onChange={(val) => setForm({ ...form, dateOfBirth: val })}
                ariaLabel="Ngày sinh"
              />
            </div>
            <div>
              <Label>Số CCCD</Label>
              <Input
                value={form.nationalId}
                onChange={(e) => setForm({ ...form, nationalId: e.target.value })}
              />
            </div>
          </div>

          <div>
            <Label>Địa chỉ thường trú / liên hệ</Label>
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Ngày vào làm</Label>
              <DateInputDMY
                value={form.joinDate}
                allowEmpty
                onChange={(val) => setForm({ ...form, joinDate: val })}
                ariaLabel="Ngày vào làm"
              />
            </div>
            <div>
              <Label>Ngày ký HĐLĐ (Tính thâm niên)</Label>
              <DateInputDMY
                value={form.contractDate}
                allowEmpty
                onChange={(val) => setForm({ ...form, contractDate: val })}
                ariaLabel="Ngày ký HĐLĐ"
              />
            </div>
            <div>
              <Label>Loại hợp đồng</Label>
              <Select
                value={form.employmentType}
                onChange={(e) =>
                  setForm({ ...form, employmentType: e.target.value as EmploymentType })
                }
              >
                <option value="FULL_TIME">Chính thức</option>
                <option value="PROBATION">Thử việc</option>
                <option value="SEASONAL">Thời vụ</option>
                <option value="PART_TIME">Bán thời gian</option>
              </Select>
            </div>
            <div>
              <Label>Trạng thái</Label>
              <Select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as EmployeeStatus })}
              >
                <option value="ACTIVE">Đang làm việc</option>
                <option value="MATERNITY_LEAVE">Nghỉ thai sản</option>
                <option value="INACTIVE">Tạm nghỉ</option>
                <option value="RESIGNED">Đã nghỉ việc</option>
              </Select>
            </div>
          </div>

          <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 space-y-2">
            <div className="text-xs font-semibold text-zinc-900">Cấu hình suất ăn &amp; phép</div>
            <div className="flex items-center gap-6 text-xs">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.includeInLunch}
                  onChange={(e) => setForm({ ...form, includeInLunch: e.target.checked })}
                />
                <span>Tính suất ăn trưa theo công thức ca</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.includeInDinner}
                  onChange={(e) => setForm({ ...form, includeInDinner: e.target.checked })}
                />
                <span>Tính suất ăn tối theo công thức ca</span>
              </label>
            </div>
          </div>

          {!editing && (
            <div className="rounded-md border border-zinc-200 p-3 space-y-3">
              <label className="flex items-center gap-2 text-xs font-medium text-zinc-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.withAccount}
                  onChange={(e) => setForm({ ...form, withAccount: e.target.checked })}
                />
                <span>Cấp luôn tài khoản đăng nhập hệ thống cho nhân sự này</span>
              </label>
              {form.withAccount && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <Label>Email đăng nhập *</Label>
                    <Input
                      type="email"
                      required
                      value={form.accountEmail}
                      onChange={(e) => setForm({ ...form, accountEmail: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Mật khẩu khởi tạo *</Label>
                    <Input
                      type="password"
                      required
                      minLength={6}
                      value={form.accountPassword}
                      onChange={(e) => setForm({ ...form, accountPassword: e.target.value })}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div>
            <div className="mb-1 flex items-center justify-between">
              <Label className="mb-0">Ghi chú hồ sơ</Label>
              {form.notes.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, notes: '' })}
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  <span>Xóa ghi chú</span>
                </button>
              )}
            </div>
            <Input
              value={form.notes}
              maxLength={255}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Ghi chú nội bộ về nhân sự..."
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3">
            <Button variant="outline" onClick={() => setDrawerOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Đang lưu...' : 'Lưu hồ sơ nhân sự'}
            </Button>
          </div>
        </form>
      </SlideOver>

      {/* Reset Caddie PIN Modal */}
      <Modal
        open={Boolean(pinTarget)}
        onClose={() => setPinTarget(null)}
        title={`Đặt lại mã PIN Caddie — #${pinTarget?.caddieNumber ?? ''} (${pinTarget?.fullName ?? ''})`}
        description="Thiết lập mã PIN gồm đúng 4 chữ số để Caddie đăng nhập trên điện thoại."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            resetPinMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <Label>Mã PIN mới (4 chữ số) *</Label>
            <Input
              required
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              placeholder="VD: 1234"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setPinTarget(null)}>
              Hủy
            </Button>
            <Button type="submit" disabled={resetPinMutation.isPending || newPin.length !== 4}>
              {resetPinMutation.isPending ? 'Đang lưu...' : 'Lưu mã PIN'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Resign / Delete Employee Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Xử lý nghỉ việc / Xóa — ${deleteTarget?.fullName ?? ''}`}
        description="Khuyên dùng 'Chuyển Đã nghỉ việc' để bảo toàn dữ liệu lịch sử công & suất ăn của nhân sự này."
      >
        <div className="space-y-4 text-xs text-zinc-600">
          <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
            <div>
              <strong>Mã NV:</strong> {deleteTarget?.employeeCode} · <strong>Bộ phận:</strong>{' '}
              {deleteTarget?.department.code}
            </div>
            <div className="mt-1">
              <strong>Chức vụ:</strong> {deleteTarget?.position}
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Hủy
            </Button>
            {deleteTarget?.status !== 'RESIGNED' && (
              <Button
                variant="outline"
                disabled={deleteMutation.isPending}
                onClick={() =>
                  deleteTarget && deleteMutation.mutate({ id: deleteTarget.id, hard: false })
                }
              >
                <UserX className="h-3.5 w-3.5" />
                <span>Chuyển Đã nghỉ việc</span>
              </Button>
            )}
            {isAdmin && (
              <Button
                variant="danger"
                disabled={deleteMutation.isPending}
                onClick={() => {
                  if (
                    deleteTarget &&
                    window.confirm(
                      `Xóa VĨNH VIỄN ${deleteTarget.fullName} sẽ xóa toàn bộ lịch làm việc của nhân sự này. Tiếp tục?`
                    )
                  ) {
                    deleteMutation.mutate({ id: deleteTarget.id, hard: true });
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa vĩnh viễn</span>
              </Button>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
