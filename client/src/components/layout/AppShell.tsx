import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  BarChart3,
  Building2,
  Users,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  KeyRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/stores/auth.context';
import { http, getApiErrorMessage } from '@/api/http';
import { cn } from '@/lib/utils';
import { Badge, Button, Input, Label, Modal } from '@/components/ui/primitives';

export function AppShell() {
  const { user, logout, isDefaultPassword, clearDefaultPasswordNotice } = useAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [dismissedBanner, setDismissedBanner] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const isAdmin = user?.role === 'ADMIN';

  const navItems = [
    { to: '/schedules', label: 'Lịch chia ca tuần', icon: CalendarDays, visible: true },
    { to: '/reports', label: 'Báo cáo tháng', icon: BarChart3, visible: true },
    { to: '/departments', label: 'Bộ phận & Công thức', icon: Building2, visible: isAdmin },
    { to: '/employees', label: 'Hồ sơ nhân sự', icon: Users, visible: true },
    { to: '/users', label: 'Tài khoản hệ thống', icon: ShieldCheck, visible: isAdmin },
  ].filter((item) => item.visible);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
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

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-white text-zinc-950 print:h-auto print:w-auto print:overflow-visible">
      {/* Vibrant Emerald Resort Sidebar */}
      <aside
        className={cn(
          'flex h-full flex-col border-r border-emerald-900 bg-gradient-to-b from-emerald-950 via-emerald-900 to-teal-950 text-emerald-50 transition-[width] duration-150 shrink-0 print:hidden',
          collapsed ? 'w-14' : 'w-56'
        )}
      >
        <div className="flex h-12 items-center justify-between border-b border-emerald-800/80 px-3">
          {!collapsed && (
            <div className="min-w-0">
              <div className="truncate text-xs font-bold tracking-wide text-white">
                ĐẦM VẠC HRM
              </div>
              <div className="truncate text-[11px] text-emerald-300">Lịch chia ca 2027</div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="rounded p-1.5 text-emerald-200 hover:bg-emerald-800/70 hover:text-white cursor-pointer"
            title={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors',
                    isActive
                      ? 'bg-emerald-500 text-white shadow-sm'
                      : 'text-emerald-100/85 hover:bg-emerald-800/60 hover:text-white',
                    collapsed && 'justify-center px-0'
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0 stroke-[1.75]" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-emerald-800/80 p-2.5">
          {!collapsed && user && (
            <div className="mb-2 rounded-md border border-emerald-800/80 bg-emerald-900/50 px-2.5 py-2">
              <div className="truncate text-xs font-medium text-white">{user.fullName}</div>
              <div className="truncate text-[11px] text-emerald-200/80">{user.email}</div>
              <div className="mt-1.5">
                {isAdmin ? (
                  <Badge tone="warning">Admin toàn hệ thống</Badge>
                ) : (
                  <Badge tone="info">{user.department?.code ?? 'Bộ phận'}</Badge>
                )}
              </div>
            </div>
          )}

          <div className={cn('flex gap-1', collapsed ? 'flex-col items-center' : 'items-center')}>
            <Button
              variant="ghost"
              size={collapsed ? 'icon' : 'sm'}
              className={cn(
                'text-emerald-100 hover:bg-emerald-800/70 hover:text-white',
                !collapsed && 'flex-1 justify-start'
              )}
              onClick={() => setPwdOpen(true)}
              title="Đổi mật khẩu"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {!collapsed && <span>Mật khẩu</span>}
            </Button>
            <Button
              variant="ghost"
              size={collapsed ? 'icon' : 'sm'}
              className="text-emerald-100 hover:bg-rose-600/80 hover:text-white"
              onClick={handleLogout}
              title="Đăng xuất"
            >
              <LogOut className="h-3.5 w-3.5" />
              {!collapsed && <span>Thoát</span>}
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <main className="flex flex-1 flex-col min-w-0 overflow-hidden bg-white print:overflow-visible">
        {isDefaultPassword && !dismissedBanner && (
          <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900 shrink-0 print:hidden">
            <span>
              Tài khoản của bạn đang dùng <strong>mật khẩu mặc định</strong>. Vui lòng đổi mật khẩu mới để đảm bảo an toàn dữ liệu nội bộ.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPwdOpen(true)}
                className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
              >
                Đổi mật khẩu ngay
              </button>
              <button
                type="button"
                onClick={() => setDismissedBanner(true)}
                className="text-[11px] text-amber-700 hover:underline cursor-pointer"
              >
                Để sau
              </button>
            </div>
          </div>
        )}
        <Outlet />
      </main>

      <Modal
        open={pwdOpen}
        onClose={() => setPwdOpen(false)}
        title="Đổi mật khẩu tài khoản"
        description="Cập nhật mật khẩu đăng nhập nội bộ của bạn."
      >
        <form onSubmit={handleChangePassword} className="space-y-3">
          <div>
            <Label htmlFor="current-pwd">Mật khẩu hiện tại</Label>
            <Input
              id="current-pwd"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="new-pwd">Mật khẩu mới (tối thiểu 6 ký tự)</Label>
            <Input
              id="new-pwd"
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
