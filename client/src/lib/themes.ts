export const THEME_KEYS = ['emerald', 'rose', 'blue', 'red', 'light', 'dark'] as const;

export type ThemeKey = (typeof THEME_KEYS)[number];

export interface ThemeDefinition {
  key: ThemeKey;
  label: string;
  description: string;
  preview: {
    sidebarBg: string;
    sidebarText: string;
    bannerBg: string;
    accentBg: string;
    pageBg: string;
    cardBg: string;
    cardBorder: string;
    textColor: string;
  };
}

export const THEME_CATALOG: ThemeDefinition[] = [
  {
    key: 'emerald',
    label: 'Xanh lá cây',
    description: 'Tone xanh ngọc Đầm Vạc mặc định, dễ nhìn.',
    preview: {
      sidebarBg: '#064e3b',
      sidebarText: '#ecfdf5',
      bannerBg: '#065f46',
      accentBg: '#10b981',
      pageBg: '#f4f4f5',
      cardBg: '#ffffff',
      cardBorder: '#e4e4e7',
      textColor: '#09090b',
    },
  },
  {
    key: 'rose',
    label: 'Hồng',
    description: 'Tone hồng Rose dịu mắt, hiện đại.',
    preview: {
      sidebarBg: '#881337',
      sidebarText: '#fff1f2',
      bannerBg: '#9f1239',
      accentBg: '#f43f5e',
      pageBg: '#fff1f2',
      cardBg: '#ffffff',
      cardBorder: '#fecdd3',
      textColor: '#4c0519',
    },
  },
  {
    key: 'blue',
    label: 'Xanh dương',
    description: 'Tone xanh dương Ocean chuyên nghiệp.',
    preview: {
      sidebarBg: '#1e3a8a',
      sidebarText: '#eff6ff',
      bannerBg: '#1d4ed8',
      accentBg: '#3b82f6',
      pageBg: '#eff6ff',
      cardBg: '#ffffff',
      cardBorder: '#bfdbfe',
      textColor: '#172554',
    },
  },
  {
    key: 'red',
    label: 'Đỏ',
    description: 'Tone đỏ đô Crimson sang trọng, nổi bật.',
    preview: {
      sidebarBg: '#7f1d1d',
      sidebarText: '#fef2f2',
      bannerBg: '#991b1b',
      accentBg: '#ef4444',
      pageBg: '#fef2f2',
      cardBg: '#ffffff',
      cardBorder: '#fecaca',
      textColor: '#450a0a',
    },
  },
  {
    key: 'light',
    label: 'Sáng',
    description: 'Tone sáng tối giản, chữ sắc nét, thoáng mắt.',
    preview: {
      sidebarBg: '#f8fafc',
      sidebarText: '#0f172a',
      bannerBg: '#e0f2fe',
      accentBg: '#0284c7',
      pageBg: '#ffffff',
      cardBg: '#ffffff',
      cardBorder: '#cbd5e1',
      textColor: '#0f172a',
    },
  },
  {
    key: 'dark',
    label: 'Tối',
    description: 'Dark Mode chống chói, tương phản cao.',
    preview: {
      sidebarBg: '#09090b',
      sidebarText: '#f4f4f5',
      bannerBg: '#18181b',
      accentBg: '#10b981',
      pageBg: '#09090b',
      cardBg: '#18181b',
      cardBorder: '#3f3f46',
      textColor: '#f4f4f5',
    },
  },
];

export const THEME_STORAGE_KEY = 'hrm_user_theme';

export function isValidThemeKey(value: unknown): value is ThemeKey {
  return typeof value === 'string' && (THEME_KEYS as readonly string[]).includes(value);
}

export function normalizeTheme(value?: string | null): ThemeKey {
  return isValidThemeKey(value) ? value : 'emerald';
}

export function applyTheme(theme?: string | null): ThemeKey {
  const valid = normalizeTheme(theme);
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', valid);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, valid);
    }
  } catch {
    // ignore storage errors
  }
  return valid;
}

export function initStoredTheme(): ThemeKey {
  let stored: string | null = null;
  try {
    if (typeof localStorage !== 'undefined') {
      stored = localStorage.getItem(THEME_STORAGE_KEY);
    }
  } catch {
    stored = null;
  }
  const valid = normalizeTheme(stored);
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', valid);
  }
  return valid;
}
