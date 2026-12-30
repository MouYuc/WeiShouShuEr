import { Link, useLocation } from 'react-router-dom';
import { useState, useEffect, type ReactNode } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getSoundStatus, setSoundEnabled } from '@/utils/soundEffects';
import { useUserStore } from '@/stores/userStore';
import { isTauri } from '@/services/env';
import { applyTheme, readTheme, type Theme } from '@/utils/theme';

const navLinks = [
  { path: '/', label: '首页' },
  { path: '/about', label: '理念' },
  { path: '/courses', label: '课程' },
  { path: '/import', label: '导入项目' },
  { path: '/user-center', label: '学习中心' },
];

export function Header() {
  const location = useLocation();
  const [soundOn, setSoundOn] = useState(true);
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [isMaximized, setIsMaximized] = useState(false);
  const displayName = useUserStore((s) => s.displayName);
  const inApp = isTauri();

  useEffect(() => {
    setSoundOn(getSoundStatus().enabled);
  }, []);

  // 无边框窗口：跟踪最大化状态（浏览器 dev 环境下 API 不可用，静默忽略）
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    try {
      const win = getCurrentWindow();
      win.isMaximized().then((v) => { if (!disposed) setIsMaximized(v); }).catch(() => {});
      win.onResized(async () => {
        try { setIsMaximized(await win.isMaximized()); } catch { /* ignore */ }
      }).then((fn) => { if (disposed) fn(); else unlisten = fn; }).catch(() => {});
    } catch {
      /* browser dev */
    }
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
  };

  const toggleTheme = () => {
    const next: Theme = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    applyTheme(next);
  };

  // 课程入口默认进入 typing；coding 仍保留为后续开放的直达空状态。
  const coursesTo = '/courses?mode=typing';

  const winButton = (title: string, onClick: () => void, children: ReactNode, danger = false) => (
    <button
      onClick={onClick}
      title={title}
      className={`w-8 h-8 flex items-center justify-center rounded-[2px] transition-colors ${
        danger
          ? 'text-text-secondary hover:text-bg-app hover:bg-error-500'
          : 'text-text-secondary hover:text-text-primary hover:bg-bg-surface'
      }`}
    >
      {children}
    </button>
  );

  return (
    <header
      data-tauri-drag-region
      className="flex-shrink-0 bg-bg-app border-b border-line select-none"
    >
      <div
        data-tauri-drag-region
        className="max-w-[1240px] mx-auto h-14 px-4 sm:px-6 lg:px-12 flex items-center gap-3 md:gap-7"
      >
        <Link to="/" className="flex items-baseline gap-2 flex-shrink-0" data-tauri-drag-region>
          <span className="text-[17px] font-semibold tracking-[0.04em] text-text-primary" data-tauri-drag-region>
            唯手熟尔
          </span>
          <span className="hidden sm:inline font-mono text-[10px] tracking-[0.18em] text-text-muted" data-tauri-drag-region>
            MUSCLE MEMORY
          </span>
        </Link>

        <nav className="flex items-center gap-4 md:gap-6 h-full min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {navLinks.map((link) => {
            const to = link.path === '/courses' ? coursesTo : link.path;
            const active = location.pathname === link.path;
            return (
              <Link
                key={link.path}
                to={to}
                className={`h-full inline-flex items-center text-[13px] md:text-[13.5px] whitespace-nowrap border-b-[1.5px] -mb-px transition-colors ${
                  active
                    ? 'text-text-primary font-semibold border-text-primary'
                    : 'text-text-secondary border-transparent hover:text-text-primary hover:border-line-strong'
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-1.5 flex-shrink-0">
          {!inApp && (
            <span className="cs-tag cs-tag-dim hidden sm:inline-flex" title="浏览器演示模式">WEB DEMO</span>
          )}
          <button
            onClick={toggleSound}
            title={soundOn ? '关闭音效' : '开启音效'}
            className="cs-icon-btn"
            aria-label={soundOn ? '关闭音效' : '开启音效'}
          >
            {soundOn ? (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <path d="M15.54 8.46a5 5 0 010 7.07" />
                <path d="M19.07 4.93a10 10 0 010 14.14" />
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <path d="M23 9l-6 6" />
                <path d="M17 9l6 6" />
              </svg>
            )}
          </button>
          <button
            onClick={toggleTheme}
            title={theme === 'light' ? '切换到暗色纸面' : '切换到浅色纸面'}
            className="cs-icon-btn"
            aria-label="切换主题"
          >
            {theme === 'light' ? (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            )}
          </button>
          <Link
            to="/user-center"
            title={`${displayName} · 学习中心`}
            className="ml-1 w-7 h-7 rounded-[2px] border border-line-strong bg-bg-panel flex items-center justify-center font-mono text-[11px] font-semibold text-text-primary hover:border-text-primary transition-colors"
          >
            {(displayName || 'C').slice(0, 1).toUpperCase()}
          </Link>
          <span className="hidden lg:inline font-mono text-[10.5px] text-text-muted ml-1">v{__APP_VERSION__}</span>

          {/* 无边框窗口控制（最小化 / 最大化 / 退出；仅桌面端） */}
          {inApp && (
            <div className="flex items-center gap-0.5 ml-1 pl-2 border-l border-line">
              {winButton('最小化', () => getCurrentWindow().minimize().catch((e) => console.warn('[Window] minimize:', e)), (
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                  <path d="M5 12h14" />
                </svg>
              ))}
              {winButton(isMaximized ? '向下还原' : '最大化', () => getCurrentWindow().toggleMaximize().catch((e) => console.warn('[Window] toggleMaximize:', e)), isMaximized ? (
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                  <path d="M9 9V5h10v10h-4" />
                  <rect x="5" y="9" width="10" height="10" rx="1" />
                </svg>
              ) : (
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                  <rect x="5" y="5" width="14" height="14" rx="1" />
                </svg>
              ))}
              {winButton('退出 唯手熟尔', () => getCurrentWindow().close().catch((e) => console.warn('[Window] close:', e)), (
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              ), true)}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
