import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { http } from '@/api/http';
import { applyTheme } from '@/lib/themes';
import type { AuthUser } from '@/types';

interface AuthContextValue {
  user: AuthUser | null;
  serverToday: string | null;
  activeWeekNumber: number;
  isDefaultPassword: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  loginCaddie: (caddieNumber: string, pin: string) => Promise<AuthUser>;
  registerCaddie: (payload: {
    caddieNumber: string;
    fullName: string;
    employmentType: 'FULL_TIME' | 'PART_TIME';
    pin: string;
  }) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  clearDefaultPasswordNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [serverToday, setServerToday] = useState<string | null>(null);
  const [activeWeekNumber, setActiveWeekNumber] = useState<number>(1);
  const [isDefaultPassword, setIsDefaultPassword] = useState<boolean>(
    () => sessionStorage.getItem('hrm_default_pwd_warn') === '1'
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const refreshMe = useCallback(async () => {
    const token = localStorage.getItem('hrm_access_token');
    if (!token) {
      setUser(null);
      setIsLoading(false);
      return;
    }
    try {
      const res = await http.get('/auth/me');
      const d = res.data.data;
      setUser(d.user);
      applyTheme(d.user?.theme);
      setServerToday(d.serverToday);
      setActiveWeekNumber(d.activeWeekNumber ?? 1);
    } catch {
      localStorage.removeItem('hrm_access_token');
      sessionStorage.removeItem('hrm_default_pwd_warn');
      applyTheme('emerald');
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const applyAuthSession = (d: {
    accessToken: string;
    isDefaultPassword?: boolean;
    user: AuthUser;
    serverToday: string;
    activeWeekNumber?: number;
  }) => {
    localStorage.setItem('hrm_access_token', d.accessToken);
    const defaultPwd = Boolean(d.isDefaultPassword);
    setIsDefaultPassword(defaultPwd);
    if (defaultPwd) {
      sessionStorage.setItem('hrm_default_pwd_warn', '1');
    } else {
      sessionStorage.removeItem('hrm_default_pwd_warn');
    }
    setUser(d.user);
    applyTheme(d.user?.theme);
    setServerToday(d.serverToday);
    setActiveWeekNumber(d.activeWeekNumber ?? 1);
    return d.user;
  };

  const login = async (email: string, password: string) => {
    const res = await http.post('/auth/login', { email, password });
    return applyAuthSession(res.data.data);
  };

  const loginCaddie = async (caddieNumber: string, pin: string) => {
    const res = await http.post('/auth/caddie/login', { caddieNumber, pin });
    return applyAuthSession(res.data.data);
  };

  const registerCaddie = async (payload: {
    caddieNumber: string;
    fullName: string;
    employmentType: 'FULL_TIME' | 'PART_TIME';
    pin: string;
  }) => {
    const res = await http.post('/auth/caddie/register', payload);
    return applyAuthSession(res.data.data);
  };

  const logout = async () => {
    try {
      await http.post('/auth/logout');
    } catch {
      // ignore network error on logout
    } finally {
      localStorage.removeItem('hrm_access_token');
      sessionStorage.removeItem('hrm_default_pwd_warn');
      setIsDefaultPassword(false);
      applyTheme('emerald');
      setUser(null);
    }
  };

  const clearDefaultPasswordNotice = () => {
    sessionStorage.removeItem('hrm_default_pwd_warn');
    setIsDefaultPassword(false);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        serverToday,
        activeWeekNumber,
        isDefaultPassword,
        isLoading,
        login,
        loginCaddie,
        registerCaddie,
        logout,
        refreshMe,
        clearDefaultPasswordNotice,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
