import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from '@/stores/auth.context';
import { hasPermission, type PermissionKey } from '@/lib/permissions';
import { AppShell } from '@/components/layout/AppShell';
import { LoginPage } from '@/features/auth/LoginPage';
import { FEATURES } from '@/config/features';

const DashboardPage = lazy(() =>
  import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const SchedulesPage = lazy(() =>
  import('@/features/schedules/SchedulesPage').then((m) => ({ default: m.SchedulesPage }))
);
const LeaveApprovalsPage = lazy(() =>
  import('@/features/leave-approvals/LeaveApprovalsPage').then((m) => ({
    default: m.LeaveApprovalsPage,
  }))
);
const LeaveLedgerPage = lazy(() =>
  import('@/features/leave-ledger/LeaveLedgerPage').then((m) => ({ default: m.LeaveLedgerPage }))
);
const TimesheetsPage = lazy(() =>
  import('@/features/timesheets/TimesheetsPage').then((m) => ({ default: m.TimesheetsPage }))
);
const OvertimePage = lazy(() =>
  import('@/features/overtime/OvertimePage').then((m) => ({ default: m.OvertimePage }))
);
const ReportsPage = lazy(() =>
  import('@/features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const DepartmentsPage = lazy(() =>
  import('@/features/departments/DepartmentsPage').then((m) => ({ default: m.DepartmentsPage }))
);
const EmployeesPage = lazy(() =>
  import('@/features/employees/EmployeesPage').then((m) => ({ default: m.EmployeesPage }))
);
const UsersPage = lazy(() =>
  import('@/features/users/UsersPage').then((m) => ({ default: m.UsersPage }))
);
const SystemLogsPage = lazy(() =>
  import('@/features/system-logs/SystemLogsPage').then((m) => ({ default: m.SystemLogsPage }))
);
const ProfilePage = lazy(() =>
  import('@/features/profile/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const CompanyCalendarPage = lazy(() =>
  import('@/features/calendar/CompanyCalendarPage').then((m) => ({
    default: m.CompanyCalendarPage,
  }))
);
const ZaloBotPage = lazy(() =>
  import('@/features/zalo-bot/ZaloBotPage').then((m) => ({ default: m.ZaloBotPage }))
);
const CaddieShell = lazy(() =>
  import('@/features/caddie/CaddieShell').then((m) => ({ default: m.CaddieShell }))
);
const CaddieHomePage = lazy(() =>
  import('@/features/caddie/CaddieHomePage').then((m) => ({ default: m.CaddieHomePage }))
);
const CaddieSchedulePage = lazy(() =>
  import('@/features/caddie/CaddieSchedulePage').then((m) => ({ default: m.CaddieSchedulePage }))
);
const CaddieLeaveRequestPage = lazy(() =>
  import('@/features/caddie/CaddieLeaveRequestPage').then((m) => ({
    default: m.CaddieLeaveRequestPage,
  }))
);
const CaddieRequestsPage = lazy(() =>
  import('@/features/caddie/CaddieRequestsPage').then((m) => ({ default: m.CaddieRequestsPage }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 60 * 1000,
      gcTime: 10 * 60 * 1000,
    },
  },
});

function PageLoader() {
  return (
    <div className="flex h-full min-h-[240px] items-center justify-center text-xs text-zinc-500">
      Đang tải giao diện...
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center text-xs text-zinc-500">
        Đang kiểm tra phiên đăng nhập...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function NonCaddieRoute({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user?.role === 'CADDIE') {
    return <Navigate to={FEATURES.ENABLE_CADDIE_PORTAL ? '/caddie' : '/login'} replace />;
  }
  return <>{children}</>;
}

function CaddieOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (!FEATURES.ENABLE_CADDIE_PORTAL) {
    return <Navigate to={user?.role && user.role !== 'CADDIE' ? '/dashboard' : '/login'} replace />;
  }
  if (user?.role !== 'CADDIE') {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

function PermissionRoute({
  permission,
  children,
}: {
  permission: PermissionKey;
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  if (!hasPermission(user, permission)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                path="/caddie"
                element={
                  <ProtectedRoute>
                    <CaddieOnlyRoute>
                      <CaddieShell />
                    </CaddieOnlyRoute>
                  </ProtectedRoute>
                }
              >
                <Route index element={<CaddieHomePage />} />
                <Route path="schedule" element={<CaddieSchedulePage />} />
                <Route path="request" element={<CaddieLeaveRequestPage />} />
                <Route path="requests" element={<CaddieRequestsPage />} />
              </Route>
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <NonCaddieRoute>
                      <AppShell />
                    </NonCaddieRoute>
                  </ProtectedRoute>
                }
              >
                <Route index element={<Navigate to="/dashboard" replace />} />
                <Route path="dashboard" element={<DashboardPage />} />
                <Route
                  path="calendar"
                  element={
                    <PermissionRoute permission="calendar.view">
                      <CompanyCalendarPage />
                    </PermissionRoute>
                  }
                />
                <Route path="schedules" element={<PermissionRoute permission="schedules.view"><SchedulesPage /></PermissionRoute>} />
                <Route path="leave-approvals" element={<LeaveApprovalsPage />} />
                <Route path="leave-ledger" element={<PermissionRoute permission="leave_ledger.view"><LeaveLedgerPage /></PermissionRoute>} />
                <Route
                  path="timesheets"
                  element={
                    <PermissionRoute permission="timesheets.view">
                      <TimesheetsPage />
                    </PermissionRoute>
                  }
                />
                <Route path="overtime" element={<OvertimePage />} />
                <Route
                  path="reports"
                  element={
                    <PermissionRoute permission="reports.view">
                      <ReportsPage />
                    </PermissionRoute>
                  }
                />
                <Route path="employees" element={<PermissionRoute permission="employees.view"><EmployeesPage /></PermissionRoute>} />
                <Route
                  path="departments"
                  element={
                    <PermissionRoute permission="departments.manage">
                      <DepartmentsPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="users"
                  element={
                    <PermissionRoute permission="users.manage">
                      <UsersPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="zalo-bot"
                  element={
                    <PermissionRoute permission="zalo_bot.manage">
                      <ZaloBotPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="system-logs"
                  element={
                    <PermissionRoute permission="system.view_logs">
                      <SystemLogsPage />
                    </PermissionRoute>
                  }
                />
                <Route path="profile" element={<ProfilePage />} />
              </Route>
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
        <Toaster position="bottom-right" richColors={false} closeButton />
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
