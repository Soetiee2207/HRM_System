import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Flag, ShieldCheck, UserPlus, LogIn } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/stores/auth.context';
import { http, getApiErrorMessage } from '@/api/http';
import { FEATURES } from '@/config/features';
import { Button, Input, Label, Select } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

type PortalTab = 'STAFF' | 'CADDIE';
type CaddieSubMode = 'LOGIN' | 'REGISTER';

export function LoginPage() {
  const { user, login, loginCaddie, registerCaddie } = useAuth();
  const navigate = useNavigate();

  const [portalTab, setPortalTab] = useState<PortalTab>('STAFF');
  const [caddieMode, setCaddieMode] = useState<CaddieSubMode>('LOGIN');

  // Staff login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Caddie login/register state
  const [caddieNumber, setCaddieNumber] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [fullName, setFullName] = useState('');
  const [employmentType, setEmploymentType] = useState<'FULL_TIME' | 'PART_TIME'>('FULL_TIME');
  const [checkInfo, setCheckInfo] = useState<{
    checkedCode: string;
    exists: boolean;
    isRegistered: boolean;
  } | null>(null);
  const [checkingCode, setCheckingCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    if (user.role === 'CADDIE' && FEATURES.ENABLE_CADDIE_PORTAL) {
      return <Navigate to="/caddie" replace />;
    }
    if (user.role !== 'CADDIE') {
      return <Navigate to="/dashboard" replace />;
    }
  }

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const loggedUser = await login(email.trim(), password);
      navigate(loggedUser.role === 'CADDIE' ? '/caddie' : '/dashboard', { replace: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Email hoặc mật khẩu không chính xác.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckCaddieCode = async () => {
    const code = caddieNumber.trim();
    if (!code) {
      toast.error('Vui lòng nhập Mã Caddie trước khi kiểm tra.');
      return;
    }
    setCheckingCode(true);
    try {
      const res = await http.post('/auth/caddie/check', { caddieNumber: code });
      const d = res.data.data;
      setCheckInfo({
        checkedCode: d.caddieNumber,
        exists: Boolean(d.exists),
        isRegistered: Boolean(d.isRegistered),
      });
      if (!d.exists) {
        toast.error(`Không tìm thấy Mã Caddie #${d.caddieNumber} trong danh sách nhân sự.`);
      } else if (d.isRegistered) {
        toast.info(`Mã Caddie #${d.caddieNumber} đã có tài khoản. Bạn có thể đăng nhập bằng mã PIN.`);
      } else {
        toast.success(`Mã Caddie #${d.caddieNumber} hợp lệ và sẵn sàng đăng ký!`);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setCheckingCode(false);
    }
  };

  const handleCaddieLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length !== 4) {
      toast.error('Mã PIN phải gồm đúng 4 chữ số.');
      return;
    }
    setSubmitting(true);
    try {
      await loginCaddie(caddieNumber.trim(), pin);
      navigate('/caddie', { replace: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Mã Caddie hoặc mã PIN chưa chính xác.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCaddieRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length !== 4) {
      toast.error('Mã PIN phải gồm đúng 4 chữ số.');
      return;
    }
    if (pin !== confirmPin) {
      toast.error('Mã PIN xác nhận không khớp.');
      return;
    }
    setSubmitting(true);
    try {
      await registerCaddie({
        caddieNumber: caddieNumber.trim(),
        fullName: fullName.trim(),
        employmentType,
        pin,
      });
      toast.success('Đăng ký tài khoản Caddie thành công!');
      navigate('/caddie', { replace: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-gradient-to-br from-emerald-50 via-teal-50 to-sky-100 p-4">
      <div className="w-full max-w-[420px] overflow-hidden rounded-2xl border border-emerald-200/80 bg-white shadow-xl shadow-emerald-900/5">
        <div className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-teal-500 to-sky-500" />
        <div className="p-5 sm:p-6">
          <div className="mb-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              Công ty CP Khu nghỉ dưỡng &amp; Sân golf Đầm Vạc
            </div>
            <h1 className="mt-1 text-lg font-bold tracking-tight text-slate-900">
              Hệ thống Quản lý Nhân sự &amp; Lịch Ca
            </h1>
          </div>

          {/* 2 Main Portal Tabs */}
          {FEATURES.ENABLE_CADDIE_PORTAL && (
            <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-100 p-1">
              <button
                type="button"
                onClick={() => setPortalTab('STAFF')}
                className={cn(
                  'flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all cursor-pointer',
                  portalTab === 'STAFF'
                    ? 'bg-white text-emerald-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                )}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Quản lý / Văn phòng</span>
              </button>
              <button
                type="button"
                onClick={() => setPortalTab('CADDIE')}
                className={cn(
                  'flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all cursor-pointer',
                  portalTab === 'CADDIE'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                )}
              >
                <Flag className="h-3.5 w-3.5" />
                <span>Dành cho Caddie</span>
              </button>
            </div>
          )}

          {!FEATURES.ENABLE_CADDIE_PORTAL || portalTab === 'STAFF' ? (
            <form onSubmit={handleStaffSubmit} className="space-y-4">
              <div>
                <Label htmlFor="login-email">Email</Label>
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="name@damvacgolf.vn"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div>
                <Label htmlFor="login-password">Mật khẩu</Label>
                <Input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>

              <Button type="submit" className="w-full h-10" disabled={submitting}>
                {submitting ? 'Đang xác thực...' : 'Đăng nhập hệ thống'}
              </Button>

              {FEATURES.ENABLE_CADDIE_PORTAL ? (
                <p className="border-t border-zinc-100 pt-3 text-center text-[11px] text-slate-400">
                  Tài khoản quản lý do Admin cấp. Caddie vui lòng chọn tab{' '}
                  <button
                    type="button"
                    onClick={() => setPortalTab('CADDIE')}
                    className="font-semibold text-emerald-700 hover:underline cursor-pointer"
                  >
                    Dành cho Caddie
                  </button>
                  .
                </p>
              ) : (
                <p className="border-t border-zinc-100 pt-3 text-center text-[11px] text-slate-400">
                  Hệ thống nội bộ — Sử dụng tài khoản do Admin / Phòng HCNS cấp.
                </p>
              )}
            </form>
          ) : (
            <div className="space-y-4">
              {/* Login vs Register Toggle */}
              <div className="flex items-center justify-center gap-2 border-b border-zinc-100 pb-3">
                <button
                  type="button"
                  onClick={() => setCaddieMode('LOGIN')}
                  className={cn(
                    'flex-1 rounded-lg border py-2 text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5',
                    caddieMode === 'LOGIN'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                      : 'border-zinc-200 bg-white text-zinc-600'
                  )}
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Đã có PIN · Đăng nhập</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCaddieMode('REGISTER')}
                  className={cn(
                    'flex-1 rounded-lg border py-2 text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5',
                    caddieMode === 'REGISTER'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                      : 'border-zinc-200 bg-white text-zinc-600'
                  )}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Chưa có TK · Đăng ký</span>
                </button>
              </div>

              {caddieMode === 'LOGIN' ? (
                <form onSubmit={handleCaddieLogin} className="space-y-3.5">
                  <div>
                    <Label htmlFor="caddie-code-login">Mã Caddie *</Label>
                    <Input
                      id="caddie-code-login"
                      required
                      inputMode="numeric"
                      placeholder="VD: 01, 03, 22..."
                      className="h-11 text-base font-semibold tracking-wide"
                      value={caddieNumber}
                      onChange={(e) => setCaddieNumber(e.target.value)}
                    />
                  </div>

                  <div>
                    <Label htmlFor="caddie-pin-login">Mã PIN (4 chữ số) *</Label>
                    <div className="relative">
                      <Input
                        id="caddie-pin-login"
                        type={showPin ? 'text' : 'password'}
                        required
                        inputMode="numeric"
                        maxLength={4}
                        pattern="\d{4}"
                        placeholder="••••"
                        className="h-11 pr-10 text-base font-mono tracking-[0.4em]"
                        value={pin}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPin((s) => !s)}
                        className="absolute right-2.5 top-3 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                        aria-label="Hiện/ẩn mã PIN"
                      >
                        {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <Button type="submit" className="w-full h-11 text-sm font-semibold" disabled={submitting}>
                    {submitting ? 'Đang đăng nhập...' : 'Đăng nhập Caddie'}
                  </Button>

                  <div className="rounded-lg border border-emerald-100 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-900 text-center">
                    Tài khoản dùng thử mẫu: Mã Caddie <strong>01</strong> · PIN <strong>1234</strong>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleCaddieRegister} className="space-y-3">
                  <div>
                    <Label htmlFor="caddie-code-reg">Mã Caddie *</Label>
                    <div className="flex gap-2">
                      <Input
                        id="caddie-code-reg"
                        required
                        inputMode="numeric"
                        placeholder="VD: 02, 03, 22..."
                        className="h-10 font-semibold"
                        value={caddieNumber}
                        onChange={(e) => {
                          setCaddieNumber(e.target.value);
                          setCheckInfo(null);
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className="h-10 shrink-0 text-xs"
                        disabled={checkingCode || !caddieNumber.trim()}
                        onClick={handleCheckCaddieCode}
                      >
                        {checkingCode ? 'Kiểm tra...' : 'Kiểm tra'}
                      </Button>
                    </div>
                    {checkInfo && (
                      <div
                        className={cn(
                          'mt-1 text-[11px]',
                          !checkInfo.exists
                            ? 'text-red-600'
                            : checkInfo.isRegistered
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        )}
                      >
                        {!checkInfo.exists
                          ? `Không tìm thấy Mã Caddie #${checkInfo.checkedCode} đang làm việc.`
                          : checkInfo.isRegistered
                            ? `Mã #${checkInfo.checkedCode} đã đăng ký rồi — hãy chuyển sang Đăng nhập.`
                            : `Mã #${checkInfo.checkedCode} hợp lệ! Vui lòng điền thông tin bên dưới để xác thực.`}
                      </div>
                    )}
                  </div>

                  <div>
                    <Label htmlFor="caddie-fullname-reg">Họ và tên đầy đủ (để xác thực) *</Label>
                    <Input
                      id="caddie-fullname-reg"
                      required
                      placeholder="VD: Trần Thị Hồng Nhung"
                      className="h-10"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>

                  <div>
                    <Label htmlFor="caddie-type-reg">Hình thức làm việc *</Label>
                    <Select
                      id="caddie-type-reg"
                      value={employmentType}
                      onChange={(e) =>
                        setEmploymentType(e.target.value as 'FULL_TIME' | 'PART_TIME')
                      }
                      className="h-10 text-xs"
                    >
                      <option value="FULL_TIME">Full-time (Chính thức)</option>
                      <option value="PART_TIME">Part-time (Bán thời gian)</option>
                    </Select>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <Label htmlFor="caddie-pin-set">Đặt mã PIN (4 số) *</Label>
                      <Input
                        id="caddie-pin-set"
                        type={showPin ? 'text' : 'password'}
                        required
                        inputMode="numeric"
                        maxLength={4}
                        pattern="\d{4}"
                        placeholder="••••"
                        className="h-10 font-mono tracking-[0.3em]"
                        value={pin}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      />
                    </div>
                    <div>
                      <Label htmlFor="caddie-pin-confirm">Nhập lại PIN *</Label>
                      <Input
                        id="caddie-pin-confirm"
                        type={showPin ? 'text' : 'password'}
                        required
                        inputMode="numeric"
                        maxLength={4}
                        pattern="\d{4}"
                        placeholder="••••"
                        className="h-10 font-mono tracking-[0.3em]"
                        value={confirmPin}
                        onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-[11px] text-zinc-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showPin}
                      onChange={(e) => setShowPin(e.target.checked)}
                    />
                    <span>Hiện mã PIN để kiểm tra</span>
                  </label>

                  <Button type="submit" className="w-full h-11 text-sm font-semibold" disabled={submitting}>
                    {submitting ? 'Đang đăng ký...' : 'Hoàn tất đăng ký & Vào hệ thống'}
                  </Button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
