import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard,
  CalendarDays,
  CalendarHeart,
  FileCheck2,
  CalendarRange,
  ClipboardCheck,
  Clock,
  BarChart3,
  Building2,
  Users,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  KeyRound,
  Menu,
  ClipboardList,
  Bell,
  ScrollText,
  Bot,
  UserCircle2,
  ChevronRight,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/stores/auth.context';
import { http, getApiErrorMessage } from '@/api/http';
import { hasPermission } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import { Badge, Button, Input, Label, Modal } from '@/components/ui/primitives';
import { PwaInstallBanner } from '@/components/layout/PwaInstallBanner';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import type { HrNotificationsResponse } from '@/types';

export function AppShell() {
  const { user, logout, isDefaultPassword, clearDefaultPasswordNotice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [dismissedBanner, setDismissedBanner] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const isAdmin = user?.role === 'ADMIN';
  const isHR = user?.role === 'HR_MANAGER';
  const isAdminOrHR = isAdmin || isHR;

  const canViewSchedules = hasPermission(user, 'schedules.view');
  const canViewCalendar = hasPermission(user, 'calendar.view');
  const canViewReports = hasPermission(user, 'reports.view');
  const canViewTimesheets = hasPermission(user, 'timesheets.view');
  const canViewLeaveLedger = hasPermission(user, 'leave_ledger.view');
  const canViewEmployees = hasPermission(user, 'employees.view');
  const canManageDepartments = hasPermission(user, 'departments.manage');
  const canManageUsers = hasPermission(user, 'users.manage');
  const canManageZaloBot = hasPermission(user, 'zalo_bot.manage');
  const canViewSystemLogs = hasPermission(user, 'system.view_logs');
  const canApproveLeave = hasPermission(user, 'leave_requests.approve');
  const canApproveOvertime = hasPermission(user, 'overtime.approve');
  const canViewOvertime =
    hasPermission(user, 'overtime.view') ||
    hasPermission(user, 'overtime.view_calendar') ||
    hasPermission(user, 'overtime.submit') ||
    hasPermission(user, 'overtime.deduct_comp_off') ||
    canApproveOvertime;
  const canReceiveLeaveNotif =
    isAdminOrHR ||
    hasPermission(user, 'notifications.view_hr') ||
    hasPermission(user, 'notifications.receive_leave');
  const canReceiveWorkNotif =
    isAdminOrHR ||
    hasPermission(user, 'notifications.view_hr') ||
    hasPermission(user, 'notifications.receive_work_shift');
  const canReceiveOvertimeNotif =
    isAdminOrHR ||
    hasPermission(user, 'notifications.view_hr') ||
    hasPermission(user, 'notifications.receive_overtime');
  const canSeeHrNotifications =
    canReceiveLeaveNotif || canReceiveWorkNotif || canReceiveOvertimeNotif;
  const canViewLeaveApprovals =
    hasPermission(user, 'leave_requests.submit') ||
    canApproveLeave ||
    hasPermission(user, 'leave_requests.hr_confirm') ||
    canSeeHrNotifications;

  const { status: realtimeStatus, lastSyncedAt, syncNow } = useRealtimeSync(Boolean(user));

  const { data: leaveBadgeData } = useQuery<{ pendingForMeCount: number }>({
    queryKey: ['leave-requests-badge', user?.id],
    queryFn: async () => {
      const res = await http.get('/leave-requests', { params: { status: 'PENDING' } });
      return res.data.data;
    },
    enabled: Boolean(user) && canApproveLeave,
    staleTime: 30 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });

  const { data: hrNotifBadgeData } = useQuery<HrNotificationsResponse>({
    queryKey: ['hr-notifications-badge', user?.id],
    queryFn: async () => {
      const res = await http.get('/leave-requests/hr-notifications', {
        params: { limit: 1 },
      });
      return res.data.data;
    },
    enabled: Boolean(user) && canSeeHrNotifications,
    staleTime: 30 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });

  const { data: overtimeBadgeData } = useQuery<{ pendingForMeCount: number }>({
    queryKey: ['overtime-badge', user?.id],
    queryFn: async () => {
      const res = await http.get('/overtime', { params: { status: 'PENDING_HR' } });
      return res.data.data;
    },
    enabled: Boolean(user) && canApproveOvertime,
    staleTime: 30 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });

  const pendingBadgeCount = canApproveLeave ? (leaveBadgeData?.pendingForMeCount ?? 0) : 0;
  const pendingOvertimeCount = canApproveOvertime ? (overtimeBadgeData?.pendingForMeCount ?? 0) : 0;
  const notifCounts = hrNotifBadgeData?.counts;
  const allowedUnreadLeave = canReceiveLeaveNotif ? (notifCounts?.unreadLeave ?? 0) : 0;
  const allowedUnreadWork = canReceiveWorkNotif ? (notifCounts?.unreadWorkShift ?? 0) : 0;
  const allowedUnreadOt = canReceiveOvertimeNotif ? (notifCounts?.unreadOvertime ?? 0) : 0;
  const unreadHrNotifCount = canSeeHrNotifications
    ? allowedUnreadLeave + allowedUnreadWork + allowedUnreadOt
    : 0;
  const preferredNotifTab =
    allowedUnreadLeave > 0
      ? 'LEAVE_NOTIFS'
      : allowedUnreadWork > 0
        ? 'WORK_NOTIFS'
        : allowedUnreadOt > 0
          ? 'OT_NOTIFS'
          : canReceiveLeaveNotif
            ? 'LEAVE_NOTIFS'
            : canReceiveWorkNotif
              ? 'WORK_NOTIFS'
              : 'OT_NOTIFS';

  const navItems = [
    { to: '/dashboard', label: 'Tổng quan', title: 'Tổng quan', icon: LayoutDashboard, visible: true, badge: 0 },
    { to: '/calendar', label: 'Lịch sự kiện', title: 'Lịch Sự kiện & Ngày lễ', icon: CalendarHeart, visible: canViewCalendar, badge: 0 },
    { to: '/schedules', label: 'Lịch chia ca tuần', title: 'Lịch chia ca tuần', icon: CalendarDays, visible: canViewSchedules, badge: 0 },
    {
      to: '/leave-approvals',
      label: 'Duyệt & TB lịch',
      title: 'Duyệt & Thông báo Lịch làm việc',
      icon: FileCheck2,
      visible: canViewLeaveApprovals,
      badge: pendingBadgeCount + unreadHrNotifCount,
    },
    { to: '/leave-ledger', label: 'Bảng phép năm', title: 'Bảng phép năm', icon: CalendarRange, visible: canViewLeaveLedger, badge: 0 },
    {
      to: '/timesheets',
      label: 'Bảng chấm công',
      title: 'Bảng chấm công',
      icon: ClipboardCheck,
      visible: canViewTimesheets,
      badge: 0,
    },
    {
      to: '/overtime',
      label: 'Tăng ca',
      title: 'Tăng ca',
      icon: Clock,
      visible: canViewOvertime,
      badge: pendingOvertimeCount,
    },
    { to: '/reports', label: 'Báo cáo tháng', title: 'Báo cáo tháng', icon: BarChart3, visible: canViewReports, badge: 0 },
    { to: '/employees', label: 'Hồ sơ nhân sự', title: 'Hồ sơ nhân sự', icon: Users, visible: canViewEmployees, badge: 0 },
    {
      to: '/departments',
      label: 'Bộ phận & Công thức',
      title: 'Bộ phận & Công thức',
      icon: Building2,
      visible: canManageDepartments,
      badge: 0,
    },
    { to: '/users', label: 'Tài khoản hệ thống', title: 'Tài khoản hệ thống', icon: ShieldCheck, visible: canManageUsers, badge: 0 },
    { to: '/zalo-bot', label: 'Bot Zalo Caddie', title: 'Bot Zalo Caddie', icon: Bot, visible: canManageZaloBot, badge: 0 },
    { to: '/system-logs', label: 'Nhật ký hệ thống', title: 'Nhật ký hệ thống', icon: ScrollText, visible: canViewSystemLogs, badge: 0 },
  ].filter((item) => item.visible);

  const handleLogout = async () => {
    setMoreOpen(false);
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

  const roleBadge = isAdmin ? (
    <Badge tone="warning">Admin toàn hệ thống</Badge>
  ) : isHR ? (
    <Badge tone="success">Phòng HCNS</Badge>
  ) : (
    <Badge tone="info">{user?.department?.code ?? 'Bộ phận'}</Badge>
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-white text-zinc-950 print:h-auto print:w-auto print:overflow-visible">
      {/* Desktop Emerald Sidebar */}
      <aside
        className={cn(
          'app-sidebar hidden md:flex h-full flex-col border-r border-emerald-900 bg-gradient-to-b from-emerald-950 via-emerald-900 to-teal-950 text-emerald-50 transition-[width] duration-150 shrink-0 print:hidden',
          collapsed ? 'w-14' : 'w-56'
        )}
      >
        <div className="app-sidebar-divider flex h-12 items-center justify-between border-b border-emerald-800/80 px-3">
          {!collapsed && (
            <div className="min-w-0">
              <div className="app-sidebar-brand-title truncate text-xs font-bold tracking-wide text-white">ĐẦM VẠC HRM</div>
              <div className="app-sidebar-brand-sub truncate text-[11px] text-emerald-300">Ca, Phép &amp; Nhân sự</div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="app-sidebar-action rounded p-1.5 text-emerald-200 hover:bg-emerald-800/70 hover:text-white cursor-pointer"
            title={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={item.title}
                className={({ isActive }) =>
                  cn(
                    'relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors',
                    isActive
                      ? 'app-sidebar-item-active bg-emerald-500 text-white shadow-sm'
                      : 'app-sidebar-item text-emerald-100/85 hover:bg-emerald-800/60 hover:text-white',
                    collapsed && 'justify-center px-0'
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0 stroke-[1.75]" />
                {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                {item.badge > 0 && (
                  <span
                    className={cn(
                      'rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold leading-none text-zinc-950 tabular-nums',
                      collapsed && 'absolute top-1 right-1 px-1 text-[9px]'
                    )}
                  >
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="app-sidebar-divider border-t border-emerald-800/80 p-2.5">
          <button
            type="button"
            onClick={() => void syncNow()}
            title={
              lastSyncedAt
                ? `Đồng bộ trực tiếp gần nhất lúc ${lastSyncedAt.toLocaleTimeString('vi-VN')} (bấm để kiểm tra ngay)`
                : 'Đang kết nối đồng bộ trực tiếp'
            }
            className={cn(
              'mb-2 flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-[11px] transition-colors cursor-pointer hover:bg-emerald-800/50',
              collapsed ? 'justify-center px-0' : 'justify-between'
            )}
          >
            <span className="flex items-center gap-1.5 truncate text-emerald-200/85">
              <span
                className={cn(
                  'h-2 w-2 rounded-full shrink-0',
                  realtimeStatus === 'live' && 'bg-emerald-400 animate-pulse',
                  realtimeStatus === 'syncing' && 'bg-amber-400 animate-ping',
                  realtimeStatus === 'offline' && 'bg-rose-500'
                )}
              />
              {!collapsed && (
                <span className="truncate">
                  {realtimeStatus === 'live'
                    ? 'Đồng bộ trực tiếp'
                    : realtimeStatus === 'syncing'
                      ? 'Đang cập nhật...'
                      : 'Mất kết nối mạng'}
                </span>
              )}
            </span>
            {!collapsed && lastSyncedAt && realtimeStatus !== 'offline' && (
              <span className="text-[10px] text-emerald-300/65 tabular-nums">
                {lastSyncedAt.toLocaleTimeString('vi-VN', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
            )}
          </button>
          {canSeeHrNotifications && !collapsed && (
            <button
              type="button"
              onClick={() => navigate(`/leave-approvals?tab=${preferredNotifTab}`)}
              className="app-sidebar-card mb-2 flex w-full items-center justify-between rounded-md border border-emerald-700/70 bg-emerald-900/60 px-2.5 py-1.5 text-xs text-emerald-100 hover:bg-emerald-800/80 cursor-pointer transition-colors"
            >
              <span className="flex items-center gap-1.5 truncate">
                <Bell className="app-sidebar-bell h-3.5 w-3.5 text-amber-300 shrink-0" />
                <span className="truncate">Thông báo lịch</span>
              </span>
              {unreadHrNotifCount > 0 && (
                <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold leading-none text-zinc-950 tabular-nums">
                  {unreadHrNotifCount}
                </span>
              )}
            </button>
          )}
          {!collapsed && user && (
            <button
              type="button"
              onClick={() => navigate('/profile')}
              title="Xem & chỉnh sửa thông tin cá nhân, biệt danh"
              className={cn(
                'app-sidebar-card mb-2 w-full rounded-md border px-2.5 py-2 text-left transition-colors cursor-pointer',
                location.pathname === '/profile'
                  ? 'app-sidebar-card-active border-emerald-400 bg-emerald-700/80 shadow-xs'
                  : 'border-emerald-800/80 bg-emerald-900/50 hover:border-emerald-600 hover:bg-emerald-800/80'
              )}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="app-sidebar-card-title truncate text-xs font-semibold text-white">
                  {user.nickname || user.fullName}
                </div>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-emerald-300/80" />
              </div>
              {user.nickname && (
                <div className="app-sidebar-card-sub truncate text-[10px] text-emerald-200/75">{user.fullName}</div>
              )}
              <div className="app-sidebar-card-sub truncate text-[11px] text-emerald-200/80">{user.email}</div>
              <div className="mt-1.5">{roleBadge}</div>
            </button>
          )}

          <div className={cn('flex gap-1', collapsed ? 'flex-col items-center' : 'items-center')}>
            {collapsed && (
              <Button
                variant="ghost"
                size="icon"
                className={cn(
                  'app-sidebar-action text-emerald-100 hover:bg-emerald-800/70 hover:text-white',
                  location.pathname === '/profile' && 'app-sidebar-item-active bg-emerald-600 text-white'
                )}
                onClick={() => navigate('/profile')}
                title={`Thông tin cá nhân (${user?.nickname || user?.fullName || ''})`}
              >
                <UserCircle2 className="h-3.5 w-3.5" />
              </Button>
            )}
            <Button
              variant="ghost"
              size={collapsed ? 'icon' : 'sm'}
              className={cn(
                'app-sidebar-action text-emerald-100 hover:bg-emerald-800/70 hover:text-white',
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
              className="app-sidebar-action text-emerald-100 hover:bg-rose-600/80 hover:text-white"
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
        {/* Mobile Top Header */}
        <div className="app-mobile-header flex md:hidden h-12 items-center justify-between border-b border-emerald-900/20 bg-emerald-950 px-3.5 text-white shrink-0 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate text-sm font-bold tracking-wide">ĐẦM VẠC HRM</span>
            {roleBadge}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {canSeeHrNotifications && (
              <button
                type="button"
                onClick={() => navigate(`/leave-approvals?tab=${preferredNotifTab}`)}
                className="relative rounded p-1.5 text-emerald-200 hover:bg-emerald-800/70 cursor-pointer"
                title="Thông báo lịch làm việc"
              >
                <Bell className="h-4 w-4" />
                {unreadHrNotifCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 rounded-full bg-amber-400 px-1 text-[9px] font-bold leading-tight text-zinc-950 tabular-nums">
                    {unreadHrNotifCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setPwdOpen(true)}
              className="rounded p-1.5 text-emerald-200 hover:bg-emerald-800/70 cursor-pointer"
              title="Đổi mật khẩu"
            >
              <KeyRound className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded p-1.5 text-emerald-200 hover:bg-rose-600/80 cursor-pointer"
              title="Đăng xuất"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        <PwaInstallBanner />

        {isDefaultPassword && !dismissedBanner && (
          <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900 shrink-0 print:hidden">
            <span>
              Tài khoản của bạn đang dùng <strong>mật khẩu mặc định</strong>. Vui lòng đổi mật khẩu mới để đảm bảo an toàn dữ liệu nội bộ.
            </span>
            <div className="flex items-center gap-2 shrink-0">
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

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex md:hidden items-center justify-around border-t border-zinc-200 bg-white/95 px-1 py-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] backdrop-blur-sm print:hidden">
        <MobileNavTab
          to="/dashboard"
          active={location.pathname === '/dashboard' && !location.search.includes('tab=')}
          icon={LayoutDashboard}
          label="Tổng quan"
        />
        <MobileNavTab
          to="/dashboard?tab=off#today-lists"
          active={location.pathname === '/dashboard' && location.search.includes('tab=')}
          icon={ClipboardList}
          label="Hôm nay"
        />
        <MobileNavTab
          to="/leave-approvals"
          active={location.pathname === '/leave-approvals'}
          icon={FileCheck2}
          label="Duyệt & TB"
          badge={pendingBadgeCount + unreadHrNotifCount}
        />
        <MobileNavTab
          to="/schedules"
          active={location.pathname === '/schedules'}
          icon={CalendarDays}
          label="Lịch tuần"
        />
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className="flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-medium text-zinc-600 hover:text-emerald-700 cursor-pointer"
        >
          <Menu className="h-4 w-4" />
          <span>Thêm</span>
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {moreOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMoreOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-white p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl space-y-3">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  navigate('/profile');
                }}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md p-1 -m-1 text-left hover:bg-zinc-50 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-zinc-950">
                    {user?.nickname || user?.fullName}
                  </div>
                  {user?.nickname && (
                    <div className="truncate text-[11px] text-zinc-500">{user.fullName}</div>
                  )}
                  <div className="truncate text-xs text-zinc-500">{user?.email}</div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
              </button>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="rounded-full p-1.5 text-zinc-500 hover:bg-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { to: '/calendar', label: 'Lịch sự kiện', icon: CalendarHeart, show: canViewCalendar },
                { to: '/leave-ledger', label: 'Bảng phép năm', icon: CalendarRange, show: canViewLeaveLedger },
                { to: '/timesheets', label: 'Bảng chấm công', icon: ClipboardCheck, show: canViewTimesheets },
                { to: '/overtime', label: 'Tăng ca', icon: Clock, show: canViewOvertime },
                { to: '/employees', label: 'Hồ sơ nhân sự', icon: Users, show: canViewEmployees },
                { to: '/reports', label: 'Báo cáo tháng', icon: BarChart3, show: canViewReports },
                {
                  to: '/departments',
                  label: 'Bộ phận & Công thức',
                  icon: Building2,
                  show: canManageDepartments,
                },
                { to: '/users', label: 'Tài khoản hệ thống', icon: ShieldCheck, show: canManageUsers },
                { to: '/zalo-bot', label: 'Bot Zalo Caddie', icon: Bot, show: canManageZaloBot },
                { to: '/system-logs', label: 'Nhật ký hệ thống', icon: ScrollText, show: canViewSystemLogs },
              ]
                .filter((i) => i.show)
                .map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        navigate(item.to);
                      }}
                      className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-3 text-xs font-semibold text-zinc-800 hover:border-emerald-400 hover:bg-emerald-50 text-left cursor-pointer active:scale-[0.98]"
                    >
                      <Icon className="h-4 w-4 text-emerald-700 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
            </div>
            <div className="flex items-center gap-2 border-t border-zinc-100 pt-2.5">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setPwdOpen(true);
                }}
                className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-700 active:bg-zinc-50"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Đổi mật khẩu
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 active:bg-rose-100"
              >
                <LogOut className="h-3.5 w-3.5" />
                Đăng xuất
              </button>
            </div>
          </div>
        </div>
      )}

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

function MobileNavTab({
  to,
  active,
  icon: Icon,
  label,
  badge = 0,
}: {
  to: string;
  active: boolean;
  icon: typeof LayoutDashboard;
  label: string;
  badge?: number;
}) {
  return (
    <NavLink
      to={to}
      className={cn(
        'relative flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-medium transition-colors',
        active ? 'text-emerald-700 font-semibold' : 'text-zinc-600'
      )}
    >
      <Icon className="h-4 w-4" />
      <span className="truncate">{label}</span>
      {badge > 0 && (
        <span className="absolute top-0.5 right-3 rounded-full bg-red-600 px-1 text-[9px] font-bold leading-tight text-white tabular-nums">
          {badge}
        </span>
      )}
    </NavLink>
  );
}
