export type Theme = 'light' | 'dark';

const THEME_KEY = 'weishoushuer-theme';

export function readTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme: Theme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#09090B' : '#FAF9F6');
  }
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* ignore */
  }
}

/** 启动时应用主题：默认浅色纸面 */
export function initTheme(): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = readTheme();
  }
}
