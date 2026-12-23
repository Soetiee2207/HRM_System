import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Home, CalendarDays, PlusCircle, ClipboardList, KeyRound, LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { useAuth } from '@/stores/auth.context';
import { CaddieNumberTag, EmploymentTypeBadge } from '@/components/ui/EmploymentBadges';
import { PwaInstallBanner } from '@/components/layout/PwaInstallBanner';
import { Button, Input, Label, Modal } from '@/components/ui/primitives';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { cn } from '@/lib/utils';

export function CaddieShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  useRealtimeSync(Boolean(user && user.role === 'CADDIE'));

  const [pinOpen, setPinOpen] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const { data: overview } = useQuery<{ pendingRequestsCount: number }>({
    queryKey: ['caddie-overview', 2027],
    queryFn: async () => {
      const res = await http.get('/caddie/overview', { params: { year: 2027 } });
      return res.data.data;
    },
    enabled: Boolean(user && user.role === 'CADDIE'),
    staleTime: 30 * 1000,
  });

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (currentPin.length !== 4 || newPin.length !== 4) {
      toast.error('Mã PIN phải gồm đúng 4 chữ số.');
      return;
    }
    setSavingPin(true);
    try {
      await http.patch('/auth/caddie/change-pin', { currentPin, newPin });
      toast.success('Đã đổi mã PIN thành công.');
      setPinOpen(false);
      setCurrentPin('');
      setNewPin('');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSavingPin(false);
    }
  };

  const pendingCount = overview?.pendingRequestsCount ?? 0;

  return (
    <div className="flex min-h-screen w-full flex-col bg-zinc-50 text-zinc-950">
      {/* Top Emerald Bar */}
      <header className="sticky top-0 z-30 border-b border-emerald-900/20 bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-900 px-4 py-2.5 text-white shadow-xs">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-bold tracking-wide">ĐẦM VẠC CADDIE</span>
              <CaddieNumberTag caddieNumber={user?.employee?.caddieNumber} compact />
              <EmploymentTypeBadge type={user?.employee?.employmentType} compact />
            </div>
            <div className="truncate text-[11px] text-emerald-200">{user?.nickname || user?.fullName}</div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setPinOpen(true)}
              className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-50 hover:bg-white/20 cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Đổi PIN</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-md bg-white/10 p-1.5 text-emerald-50 hover:bg-rose-600 cursor-pointer"
              title="Đăng xuất"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <PwaInstallBanner />

      {/* Main Content */}
      <main className="mx-auto flex-1 w-full max-w-2xl px-3.5 py-4 pb-24">
        <Outlet />
      </main>

      {/* Mobile-First Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 bg-white/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(0,0,0,0.04)]">
        <div className="mx-auto flex max-w-2xl items-center justify-around px-1 py-1.5">
          {[
            { to: '/caddie', end: true, icon: Home, label: 'Trang chủ', badge: 0 },
            { to: '/caddie/schedule', end: false, icon: CalendarDays, label: 'Lịch làm', badge: 0 },
            { to: '/caddie/request', end: false, icon: PlusCircle, label: 'Xin nghỉ', badge: 0 },
            {
              to: '/caddie/requests',
              end: false,
              icon: ClipboardList,
              label: 'Đơn của tôi',
              badge: pendingCount,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  cn(
                    'relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[11px] font-medium transition-colors',
                    isActive ? 'text-emerald-700 font-semibold' : 'text-zinc-500'
                  )
                }
              >
                <Icon className="h-5 w-5" />
                <span>{tab.label}</span>
                {tab.badge > 0 && (
                  <span className="absolute top-0.5 right-4 rounded-full bg-amber-500 px-1.5 text-[9px] font-bold leading-tight text-white tabular-nums">
                    {tab.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </div>
      </nav>

      {/* Change PIN Modal */}
      <Modal
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        title="Đổi mã PIN đăng nhập (4 số)"
        description="Nhập mã PIN hiện tại và mã PIN mới gồm đúng 4 chữ số."
      >
        <form onSubmit={handleChangePin} className="space-y-3">
          <div>
            <Label>Mã PIN hiện tại *</Label>
            <Input
              type="password"
              required
              inputMode="numeric"
              maxLength={4}
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
              className="h-11 font-mono tracking-[0.3em]"
            />
          </div>
          <div>
            <Label>Mã PIN mới (4 số) *</Label>
            <Input
              type="password"
              required
              inputMode="numeric"
              maxLength={4}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
              className="h-11 font-mono tracking-[0.3em]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setPinOpen(false)}>
              Hủy
            </Button>
            <Button
              type="submit"
              disabled={savingPin || currentPin.length !== 4 || newPin.length !== 4}
            >
              {savingPin ? 'Đang lưu...' : 'Cập nhật PIN'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
