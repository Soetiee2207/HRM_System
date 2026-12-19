import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Trash2, SlidersHorizontal, X } from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { useAuth } from '@/stores/auth.context';
import type { Department, ShiftCategory, ShiftRule } from '@/types';
import { Badge, Button, Input, Label, Modal, Select, SlideOver } from '@/components/ui/primitives';

export function DepartmentsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Department | null>(null);
  const [form, setForm] = useState({
    code: '',
    name: '',
    description: '',
    extraLunchPerDay: 0,
    extraDinnerPerDay: 0,
    sortOrder: 0,
  });

  const [rulesDept, setRulesDept] = useState<Department | null>(null);
  const [rulesDraft, setRulesDraft] = useState<ShiftRule[]>([]);
  const [loadingRules, setLoadingRules] = useState(false);

  const { data: departments = [], isLoading } = useQuery<Department[]>({
    queryKey: ['departments-admin'],
    queryFn: async () => {
      const res = await http.get('/departments', { params: { includeInactive: 'true' } });
      return res.data.data;
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        ...form,
        description: form.description.trim() || null,
      };
      if (editing) {
        await http.patch(`/departments/${editing.id}`, payload);
      } else {
        await http.post('/departments', payload);
      }
    },
    onSuccess: () => {
      toast.success(editing ? 'Đã cập nhật bộ phận.' : 'Đã thêm bộ phận mới.');
      setModalOpen(false);
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ['departments-admin'] });
      queryClient.invalidateQueries({ queryKey: ['departments-list'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await http.delete(`/departments/${id}`);
    },
    onSuccess: () => {
      toast.success('Đã xóa bộ phận.');
      queryClient.invalidateQueries({ queryKey: ['departments-admin'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const saveRulesMutation = useMutation({
    mutationFn: async () => {
      if (!rulesDept) return;
      await http.put(`/departments/${rulesDept.id}/shift-rules`, { rules: rulesDraft });
    },
    onSuccess: () => {
      toast.success('Đã lưu quy tắc tính công & suất ăn của bộ phận.');
      setRulesDept(null);
      queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const openCreate = () => {
    setEditing(null);
    setForm({
      code: 'BP.',
      name: '',
      description: '',
      extraLunchPerDay: 0,
      extraDinnerPerDay: 0,
      sortOrder: departments.length + 1,
    });
    setModalOpen(true);
  };

  const openEdit = (d: Department) => {
    setEditing(d);
    setForm({
      code: d.code,
      name: d.name,
      description: d.description ?? '',
      extraLunchPerDay: d.extraLunchPerDay,
      extraDinnerPerDay: d.extraDinnerPerDay,
      sortOrder: d.sortOrder,
    });
    setModalOpen(true);
  };

  const openRules = async (d: Department) => {
    setRulesDept(d);
    setLoadingRules(true);
    try {
      const res = await http.get(`/departments/${d.id}/shift-rules`);
      setRulesDraft(res.data.data);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoadingRules(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <header className="flex items-center justify-between border-b border-zinc-200 px-6 py-3.5 shrink-0">
        <div>
          <h1 className="text-base font-semibold tracking-tight text-zinc-950">
            Quản lý Bộ phận &amp; Quy tắc Công thức Ca
          </h1>
          <p className="text-xs text-zinc-500">
            Quản lý danh mục bộ phận theo đúng thứ tự bảng tổng và cấu hình công thức tính Đi làm, Bữa trưa, Bữa tối.
          </p>
        </div>
        {isAdmin && (
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm bộ phận</span>
          </Button>
        )}
      </header>

      <div className="flex-1 overflow-auto p-6">
        <div className="rounded-lg border border-zinc-200 bg-white overflow-hidden">
          <table className="w-full border-collapse text-[13px]">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-600">
              <tr>
                <th className="w-14 px-3 py-2.5 text-center">STT</th>
                <th className="px-3 py-2.5">Mã bộ phận</th>
                <th className="px-3 py-2.5">Tên bộ phận</th>
                <th className="px-3 py-2.5 text-center">Quân số</th>
                <th className="px-3 py-2.5 text-center">Cộng suất trưa/tối</th>
                <th className="px-3 py-2.5">Tài khoản quản lý</th>
                <th className="px-3 py-2.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-zinc-500">
                    Đang tải danh sách bộ phận...
                  </td>
                </tr>
              ) : (
                departments.map((d) => (
                  <tr key={d.id} className="hover:bg-zinc-50/70">
                    <td className="px-3 py-2.5 text-center text-xs text-zinc-500 tabular-nums">
                      {d.sortOrder}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs font-semibold text-zinc-950">
                      {d.code}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-zinc-900">{d.name}</div>
                      {d.description && <div className="text-xs text-zinc-500">{d.description}</div>}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums">
                      <Badge tone="neutral">{d._count?.employees ?? 0} NV</Badge>
                    </td>
                    <td className="px-3 py-2.5 text-center text-xs tabular-nums text-zinc-600">
                      +{d.extraLunchPerDay} / +{d.extraDinnerPerDay}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-zinc-600">
                      {(d.managers ?? []).length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {d.managers!.map((m) => (
                            <Badge key={m.id} tone="info">
                              {m.email}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-zinc-400">Chưa gán</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button variant="outline" size="sm" onClick={() => openRules(d)}>
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          <span>Công thức ca</span>
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => openEdit(d)} title="Sửa">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {isAdmin && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-zinc-500 hover:text-red-600"
                            onClick={() => {
                              if (window.confirm(`Xác nhận xóa bộ phận ${d.code}?`)) {
                                deleteMutation.mutate(d.id);
                              }
                            }}
                            title="Xóa"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create/Edit Department Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Chỉnh sửa ${editing.code}` : 'Thêm bộ phận mới'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Mã bộ phận (giống cột B Excel)</Label>
              <Input
                required
                disabled={Boolean(editing && !isAdmin)}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="BP.HCNS"
              />
            </div>
            <div>
              <Label>Thứ tự hiển thị</Label>
              <Input
                type="number"
                min={0}
                disabled={Boolean(editing && !isAdmin)}
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })}
              />
            </div>
          </div>
          <div>
            <Label>Tên bộ phận</Label>
            <Input
              required
              disabled={Boolean(editing && !isAdmin)}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Bộ phận Hành chính - Nhân sự"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Cộng suất ăn trưa cố định/ngày</Label>
              <Input
                type="number"
                min={0}
                value={form.extraLunchPerDay}
                onChange={(e) => setForm({ ...form, extraLunchPerDay: Number(e.target.value) })}
              />
            </div>
            <div>
              <Label>Cộng suất ăn tối cố định/ngày</Label>
              <Input
                type="number"
                min={0}
                value={form.extraDinnerPerDay}
                onChange={(e) => setForm({ ...form, extraDinnerPerDay: Number(e.target.value) })}
              />
            </div>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <Label className="mb-0">Mô tả / Ghi chú</Label>
              {form.description.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, description: '' })}
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  <span>Xóa ghi chú</span>
                </button>
              )}
            </div>
            <Input
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Mô tả hoặc ghi chú bộ phận..."
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Đang lưu...' : 'Lưu bộ phận'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Shift Rules SlideOver */}
      <SlideOver
        open={Boolean(rulesDept)}
        onClose={() => setRulesDept(null)}
        title={`Quy tắc mã ca — ${rulesDept?.code ?? ''}`}
        description="Cấu hình mã ca nào được cộng vào dòng ĐI LÀM, BỮA TRƯA, BỮA TỐI của bộ phận này."
        width="max-w-2xl"
      >
        {loadingRules ? (
          <div className="py-12 text-center text-xs text-zinc-500">Đang tải quy tắc...</div>
        ) : (
          <div className="space-y-3">
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setRulesDraft((prev) => [
                    {
                      shiftCode: '',
                      category: 'WORK',
                      countsAsWork: true,
                      workDaysWeight: 1,
                      countsAsLunch: true,
                      countsAsDinner: false,
                      description: '',
                    },
                    ...prev,
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Thêm mã ca</span>
              </Button>
            </div>

            <div className="rounded-md border border-zinc-200 overflow-hidden">
              <table className="w-full border-collapse text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold text-zinc-600">
                  <tr>
                    <th className="px-2 py-2 text-left">Mã ca</th>
                    <th className="px-2 py-2 text-left">Nhóm</th>
                    <th className="px-2 py-2 text-center">Đi làm</th>
                    <th className="px-2 py-2 text-center">Công</th>
                    <th className="px-2 py-2 text-center">Trưa</th>
                    <th className="px-2 py-2 text-center">Tối</th>
                    <th className="w-10 px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {rulesDraft.map((r, idx) => (
                    <tr key={idx}>
                      <td className="px-2 py-1.5">
                        <Input
                          value={r.shiftCode}
                          onChange={(e) => {
                            const next = [...rulesDraft];
                            next[idx] = { ...r, shiftCode: e.target.value };
                            setRulesDraft(next);
                          }}
                          className="h-7 text-xs font-mono"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <Select
                          value={r.category}
                          onChange={(e) => {
                            const next = [...rulesDraft];
                            next[idx] = { ...r, category: e.target.value as ShiftCategory };
                            setRulesDraft(next);
                          }}
                          className="h-7 text-xs"
                        >
                          <option value="WORK">Đi làm</option>
                          <option value="WEEKLY_OFF">Nghỉ tuần</option>
                          <option value="ANNUAL_LEAVE">Nghỉ phép</option>
                          <option value="COMP_OFF">Nghỉ bù</option>
                          <option value="HOLIDAY">Nghỉ lễ</option>
                          <option value="UNPAID_LEAVE">Không lương</option>
                          <option value="SICK_LEAVE">Ốm / Chế độ</option>
                          <option value="BUSINESS_TRIP">Công tác</option>
                        </Select>
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={r.countsAsWork}
                          onChange={(e) => {
                            const next = [...rulesDraft];
                            next[idx] = { ...r, countsAsWork: e.target.checked };
                            setRulesDraft(next);
                          }}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          type="number"
                          step="0.5"
                          min={0}
                          max={2}
                          value={r.workDaysWeight}
                          onChange={(e) => {
                            const next = [...rulesDraft];
                            next[idx] = { ...r, workDaysWeight: Number(e.target.value) };
                            setRulesDraft(next);
                          }}
                          className="h-7 w-14 text-center text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={r.countsAsLunch}
                          onChange={(e) => {
                            const next = [...rulesDraft];
                            next[idx] = { ...r, countsAsLunch: e.target.checked };
                            setRulesDraft(next);
                          }}
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={r.countsAsDinner}
                          onChange={(e) => {
                            const next = [...rulesDraft];
                            next[idx] = { ...r, countsAsDinner: e.target.checked };
                            setRulesDraft(next);
                          }}
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => setRulesDraft((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-zinc-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2 pt-3">
              <Button variant="outline" onClick={() => setRulesDept(null)}>
                Hủy
              </Button>
              <Button
                disabled={saveRulesMutation.isPending}
                onClick={() => saveRulesMutation.mutate()}
              >
                {saveRulesMutation.isPending ? 'Đang lưu...' : 'Lưu quy tắc bộ phận'}
              </Button>
            </div>
          </div>
        )}
      </SlideOver>
    </div>
  );
}
