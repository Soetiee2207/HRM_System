import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/stores/auth.context';
import { getApiErrorMessage } from '@/api/http';
import { Button, Input, Label } from '@/components/ui/primitives';

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to="/schedules" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate('/schedules', { replace: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Email hoặc mật khẩu không chính xác.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-zinc-50 p-4">
      <div className="w-full max-w-[380px] rounded-lg border border-zinc-200 bg-white p-6">
        <div className="mb-6">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Công ty CP Khu nghỉ dưỡng &amp; Sân golf Đầm Vạc
          </div>
          <h1 className="mt-1 text-lg font-semibold tracking-tight text-zinc-950">
            Hệ thống Lịch làm việc 2027
          </h1>
          <p className="mt-1 text-xs text-zinc-500">
            Đăng nhập bằng tài khoản nội bộ được cấp theo bộ phận.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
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

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? 'Đang xác thực...' : 'Đăng nhập'}
          </Button>
        </form>

        <div className="mt-5 border-t border-zinc-100 pt-4 text-[11px] leading-relaxed text-zinc-500">
          Hệ thống nội bộ không hỗ trợ tự đăng ký tài khoản. Vui lòng liên hệ Quản trị viên HCNS nếu cần cấp tài khoản mới.
        </div>
      </div>
    </div>
  );
}
