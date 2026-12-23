import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Briefcase,
  Check,
  CheckCircle2,
  KeyRound,
  Mail,
  Palette,
  Save,
  ShieldCheck,
  Trash2,
  UserCircle2,
} from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage, http } from '@/api/http';
import { getGroupedPermissionCatalog } from '@/lib/permissions';
import { applyTheme, normalizeTheme, THEME_CATALOG, type ThemeKey } from '@/lib/themes';
import { useAuth } from '@/stores/auth.context';
import type {
  EmployeeStatus,
  EmploymentType,
  Gender,
  Role,
  UserProfileResponse,
} from '@/types';
import { Badge, Button, Input, Label, Modal } from '@/components/ui/primitives';
import { WebPushSettingsCard } from '@/components/profile/WebPushSettingsCard';

const ROLE_LABELS: Record<Role, { label: string; tone: 'warning' | 'success' | 'info' | 'neutral' }> = {
  ADMIN: { label: 'Admin toàn hệ thống', tone: 'warning' },
  HR_MANAGER: { label: 'Phòng HCNS', tone: 'success' },
  DEPARTMENT_MANAGER: { label: 'Quản lý bộ phận', tone: 'info' },
  CADDIE: { label: 'Caddie', tone: 'neutral' },
};

const GENDER_LABELS: Record<Gender, string> = {
  MALE: 'Nam',
  FEMALE: 'Nữ',
  OTHER: 'Khác',
};

const EMP_TYPE_LABELS: Record<EmploymentType, string> = {
  FULL_TIME: 'Chính thức',
  PROBATION: 'Thử việc',
  SEASONAL: 'Thời vụ',
  PART_TIME: 'Bán thời gian',
};

const EMP_STATUS_LABELS: Record<EmployeeStatus, { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }> = {
  ACTIVE: { label: 'Đang làm việc', tone: 'success' },
  MATERNITY_LEAVE: { label: 'Nghỉ thai sản', tone: 'warning' },
  INACTIVE: { label: 'Tạm nghỉ', tone: 'neutral' },
  RESIGNED: { label: 'Đã nghỉ việc', tone: 'danger' },
};

function formatDateVN(value: string | null | undefined, withTime = false): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ProfilePage() {
  const { refreshMe, clearDefaultPasswordNotice } = useAuth();
  const queryClient = useQueryClient();

  const [nicknameDraft, setNicknameDraft] = useState('');
  const [pwdOpen, setPwdOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const { data: profile, isLoading, isError } = useQuery<UserProfileResponse>({
    queryKey: ['auth-profile'],
    queryFn: async () => {
      const res = await http.get('/auth/profile');
      return res.data.data;
    },
  });

  useEffect(() => {
    if (profile) {
      setNicknameDraft(profile.account.nickname ?? '');
    }
  }, [profile]);

  const nicknameMutation = useMutation({
    mutationFn: async (nextNickname: string | null) => {
      const res = await http.patch('/auth/profile', { nickname: nextNickname });
      return res.data.data as { id: string; fullName: string; nickname: string | null };
    },
    onSuccess: async (updated) => {
      setNicknameDraft(updated.nickname ?? '');
      await refreshMe();
      await queryClient.invalidateQueries({ queryKey: ['auth-profile'] });
      toast.success(
        updated.nickname
          ? `Đã cập nhật biệt danh thành "${updated.nickname}".`
          : 'Đã xóa biệt danh cá nhân.'
      );
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const themeMutation = useMutation({
    mutationFn: async (nextTheme: ThemeKey) => {
      const res = await http.patch('/auth/profile', { theme: nextTheme });
      return res.data.data as { id: string; theme: ThemeKey };
    },
    onMutate: async (nextTheme) => {
      const prevTheme = normalizeTheme(profile?.account.theme);
      applyTheme(nextTheme);
      return { prevTheme };
    },
    onSuccess: async (updated) => {
      const label = THEME_CATALOG.find((t) => t.key === updated.theme)?.label ?? updated.theme;
      await refreshMe();
      await queryClient.invalidateQueries({ queryKey: ['auth-profile'] });
      toast.success(`Đã áp dụng giao diện "${label}".`);
    },
    onError: (err, _nextTheme, ctx) => {
      if (ctx?.prevTheme) applyTheme(ctx.prevTheme);
      toast.error(getApiErrorMessage(err));
    },
  });

  const handleSaveNickname = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nicknameDraft.trim();
    nicknameMutation.mutate(cleaned.length > 0 ? cleaned : null);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPwd(true);
    try {
      await http.patch('/auth/change-password', { currentPassword, newPassword });
      toast.success('Đã đổi mật khẩu thành công.');
      clearDefaultPasswordNotice();
      setPwdOpen(false);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSavingPwd(false);
    }
  };

  const groupedGrantedPermissions = useMemo(() => {
    if (!profile) return [];
    const effective = new Set(profile.account.effectivePermissions ?? []);
    return getGroupedPermissionCatalog()
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => effective.has(item.key)),
      }))
      .filter((group) => group.items.length > 0);
  }, [profile]);

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-zinc-500">
        Đang tải thông tin cá nhân...
      </div>
    );
  }

  if (isError || !profile) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-rose-600">
        Không thể tải thông tin cá nhân. Vui lòng thử lại.
      </div>
    );
  }

  const { account, employee } = profile;
  const displayName = account.nickname || account.fullName;
  const roleInfo = ROLE_LABELS[account.role];
  const hasSavedNickname = Boolean(account.nickname && account.nickname.trim().length > 0);
  const isDirty = nicknameDraft.trim() !== (account.nickname ?? '');

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3.5 sm:px-6 shrink-0">
        <div>
          <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight text-zinc-950">
            <UserCircle2 className="h-4 w-4 text-emerald-700" />
            <span>Thông tin cá nhân</span>
          </h1>
          <p className="text-xs text-zinc-500">
            Quản lý biệt danh hiển thị, xem thông tin tài khoản, hồ sơ nhân sự liên kết và quyền hạn hiện tại.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setPwdOpen(true)}>
          <KeyRound className="h-3.5 w-3.5" />
          <span>Đổi mật khẩu</span>
        </Button>
      </header>

      <div className="flex-1 overflow-auto p-4 pb-24 sm:p-6 md:pb-8">
        <div className="mx-auto max-w-4xl space-y-5">
          {/* Block 1: Account & Nickname */}
          <section className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
            <div className="flex flex-wrap items-center gap-4 border-b border-zinc-100 bg-gradient-to-r from-emerald-50 via-teal-50/50 to-white px-5 py-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-lg font-bold text-white shadow-xs">
                {getInitials(displayName)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-lg font-bold text-zinc-950">{displayName}</h2>
                  <Badge tone={roleInfo.tone}>{roleInfo.label}</Badge>
                  <Badge tone={account.isActive ? 'success' : 'danger'}>
                    {account.isActive ? 'Đang hoạt động' : 'Đã khóa'}
                  </Badge>
                </div>
                {hasSavedNickname && (
                  <div className="mt-0.5 text-xs text-zinc-600">
                    Họ tên chính thức: <strong className="text-zinc-900">{account.fullName}</strong>
                  </div>
                )}
                <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500">
                  <Mail className="h-3.5 w-3.5" />
                  <span>{account.email}</span>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-5">
              <form
                onSubmit={handleSaveNickname}
                className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-4 space-y-3"
              >
                <div>
                  <Label htmlFor="profile-nickname" className="text-emerald-950 font-semibold">
                    Biệt danh hiển thị
                  </Label>
                  <p className="text-[11px] text-zinc-600">
                    Biệt danh sẽ hiển thị ưu tiên ở góc dưới thanh bên. Họ tên chính thức vẫn được giữ nguyên trên báo cáo và nhật ký hệ thống.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="profile-nickname"
                    value={nicknameDraft}
                    maxLength={80}
                    onChange={(e) => setNicknameDraft(e.target.value)}
                    placeholder="Nhập biệt danh hiển thị (tối đa 80 ký tự)..."
                    className="flex-1 min-w-[220px] bg-white"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={nicknameMutation.isPending || !isDirty}
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{nicknameMutation.isPending ? 'Đang lưu...' : 'Lưu biệt danh'}</span>
                  </Button>
                  {hasSavedNickname && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={nicknameMutation.isPending}
                      className="text-rose-700 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-800"
                      onClick={() => nicknameMutation.mutate(null)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Xóa biệt danh</span>
                    </Button>
                  )}
                </div>
              </form>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <InfoField label="Họ và tên chính thức" value={account.fullName} />
                <InfoField label="Email đăng nhập" value={account.email} mono />
                <InfoField label="Vai trò hệ thống" value={roleInfo.label} />
                <InfoField
                  label="Bộ phận phụ trách"
                  value={
                    account.department
                      ? `${account.department.code} — ${account.department.name}`
                      : account.role === 'ADMIN'
                        ? 'Toàn công ty'
                        : 'Chưa gán'
                  }
                />
                <InfoField label="Đăng nhập gần nhất" value={formatDateVN(account.lastLoginAt, true)} />
                <InfoField label="Ngày tạo tài khoản" value={formatDateVN(account.createdAt, true)} />
              </div>
            </div>
          </section>

          {/* Block 1.5: Personalized Theme Selector */}
          <section className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50 px-5 py-3">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-emerald-700" />
                <h3 className="text-sm font-semibold text-zinc-950">Giao diện &amp; Màu sắc hệ thống</h3>
              </div>
              <span className="text-[11px] text-zinc-500">
                Tự động lưu theo tài khoản của bạn mỗi khi đăng nhập
              </span>
            </div>
            <div className="p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {THEME_CATALOG.map((item) => {
                  const activeTheme = normalizeTheme(account.theme);
                  const isActive = activeTheme === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      disabled={themeMutation.isPending}
                      onClick={() => {
                        if (!isActive) themeMutation.mutate(item.key);
                      }}
                      className={`group rounded-lg border p-3 text-left transition-all cursor-pointer ${
                        isActive
                          ? 'border-emerald-600 ring-2 ring-emerald-500/25 bg-emerald-50/40'
                          : 'border-zinc-200 bg-white hover:border-zinc-400'
                      }`}
                    >
                      {/* Mini preview card */}
                      <div
                        className="mb-2.5 flex h-16 overflow-hidden rounded-md border"
                        style={{
                          backgroundColor: item.preview.pageBg,
                          borderColor: item.preview.cardBorder,
                        }}
                      >
                        <div
                          className="w-8 shrink-0 flex flex-col gap-1 p-1.5"
                          style={{ backgroundColor: item.preview.sidebarBg }}
                        >
                          <div
                            className="h-2 w-full rounded-xs"
                            style={{ backgroundColor: item.preview.accentBg }}
                          />
                          <div
                            className="h-1.5 w-4/5 rounded-xs opacity-60"
                            style={{ backgroundColor: item.preview.sidebarText }}
                          />
                          <div
                            className="h-1.5 w-3/4 rounded-xs opacity-40"
                            style={{ backgroundColor: item.preview.sidebarText }}
                          />
                        </div>
                        <div className="flex flex-1 flex-col gap-1.5 p-1.5">
                          <div
                            className="h-4 w-full rounded-xs"
                            style={{ backgroundColor: item.preview.bannerBg }}
                          />
                          <div className="flex flex-1 gap-1.5">
                            <div
                              className="flex-1 rounded-xs border"
                              style={{
                                backgroundColor: item.preview.cardBg,
                                borderColor: item.preview.cardBorder,
                              }}
                            />
                            <div
                              className="w-10 rounded-xs"
                              style={{ backgroundColor: item.preview.accentBg }}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-950">{item.label}</span>
                        {isActive && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-medium text-white">
                            <Check className="h-2.5 w-2.5" />
                            <span>Đang dùng</span>
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">{item.description}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Block 1.6: Web Push Notifications */}
          <WebPushSettingsCard />

          {/* Block 2: Linked Employee Record */}
          <section className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
            <div className="flex items-center gap-2 border-b border-zinc-100 bg-zinc-50 px-5 py-3">
              <Briefcase className="h-4 w-4 text-emerald-700" />
              <h3 className="text-sm font-semibold text-zinc-950">Hồ sơ nhân sự liên kết</h3>
            </div>
            <div className="p-5">
              {employee ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-zinc-700 bg-zinc-100 px-2 py-0.5 rounded">
                      {employee.employeeCode}
                    </span>
                    {employee.caddieNumber && (
                      <Badge tone="info">Caddie #{employee.caddieNumber}</Badge>
                    )}
                    <Badge tone="neutral">{EMP_TYPE_LABELS[employee.employmentType]}</Badge>
                    <Badge tone={EMP_STATUS_LABELS[employee.status].tone}>
                      {EMP_STATUS_LABELS[employee.status].label}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <InfoField
                      label="Phòng ban"
                      value={`${employee.department.code} — ${employee.department.name}`}
                    />
                    <InfoField label="Chức vụ" value={employee.position} />
                    <InfoField label="Tổ / Nhóm" value={employee.teamName || '—'} />
                    <InfoField label="Ngày vào làm" value={formatDateVN(employee.joinDate)} />
                    <InfoField label="Ngày ký HĐLĐ" value={formatDateVN(employee.contractDate)} />
                    <InfoField
                      label="Quỹ phép / Nghỉ bù"
                      value={`Phép: ${employee.annualLeaveBalance} ngày · Nghỉ bù: ${employee.compOffBalance} giờ`}
                    />
                    <InfoField label="Số điện thoại" value={employee.phone || '—'} />
                    <InfoField label="Email cá nhân" value={employee.email || '—'} />
                    <InfoField
                      label="Giới tính"
                      value={employee.gender ? GENDER_LABELS[employee.gender] : '—'}
                    />
                    <InfoField label="Ngày sinh" value={formatDateVN(employee.dateOfBirth)} />
                    <InfoField label="Số CCCD" value={employee.nationalId || '—'} mono />
                    <InfoField label="Địa chỉ" value={employee.address || '—'} />
                  </div>

                  {employee.notes && (
                    <div className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-700">
                      <span className="font-semibold text-zinc-900">Ghi chú hồ sơ: </span>
                      {employee.notes}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50/60 px-4 py-6 text-center text-xs text-zinc-600">
                  Tài khoản này chưa liên kết với hồ sơ nhân sự cụ thể. Liên hệ Admin/HCNS nếu cần gắn hồ sơ.
                </div>
              )}
            </div>
          </section>

          {/* Block 3: Effective Permissions */}
          <section className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50 px-5 py-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                <h3 className="text-sm font-semibold text-zinc-950">
                  Quyền hạn hiện tại ({account.effectivePermissions.length})
                </h3>
              </div>
              <Badge tone={account.useCustomPermissions ? 'warning' : 'success'}>
                {account.role === 'ADMIN'
                  ? 'Toàn quyền Admin'
                  : account.useCustomPermissions
                    ? 'Quyền tùy chỉnh'
                    : 'Quyền mặc định theo vai trò'}
              </Badge>
            </div>

            <div className="p-5">
              {groupedGrantedPermissions.length === 0 ? (
                <div className="text-xs text-zinc-500">Chưa được cấp quyền nghiệp vụ nào.</div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {groupedGrantedPermissions.map((group) => (
                    <div
                      key={group.groupKey}
                      className="rounded-lg border border-zinc-200 p-3.5 space-y-2"
                    >
                      <div className="text-xs font-semibold text-zinc-900">{group.groupLabel}</div>
                      <ul className="space-y-1.5">
                        {group.items.map((item) => (
                          <li key={item.key} className="flex items-start gap-2 text-xs">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            <div>
                              <div className="font-medium text-zinc-800">{item.label}</div>
                              <div className="text-[11px] text-zinc-500">{item.description}</div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      <Modal
        open={pwdOpen}
        onClose={() => setPwdOpen(false)}
        title="Đổi mật khẩu tài khoản"
        description="Cập nhật mật khẩu đăng nhập nội bộ của bạn."
      >
        <form onSubmit={handleChangePassword} className="space-y-3">
          <div>
            <Label htmlFor="profile-current-pwd">Mật khẩu hiện tại</Label>
            <Input
              id="profile-current-pwd"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="profile-new-pwd">Mật khẩu mới (tối thiểu 6 ký tự)</Label>
            <Input
              id="profile-new-pwd"
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setPwdOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={savingPwd}>
              {savingPwd ? 'Đang lưu...' : 'Cập nhật mật khẩu'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function InfoField({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="rounded-md border border-zinc-200/80 bg-zinc-50/50 px-3 py-2">
      <div className="text-[11px] text-zinc-500">{label}</div>
      <div className={`mt-0.5 text-xs font-medium text-zinc-900 break-words ${mono ? 'font-mono' : ''}`}>
        {value}
      </div>
    </div>
  );
}
