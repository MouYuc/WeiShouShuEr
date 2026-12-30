import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { isTauri } from '@/services/env';
import { useEnvStore } from '@/stores/envStore';

const LANG_LABELS: Record<string, string> = {
  python: 'Python',
  javascript: 'Node.js（JavaScript）',
  typescript: 'TypeScript',
  java: 'Java',
  cpp: 'C++',
  'c++': 'C++',
};

/**
 * 运行前环境预检条：桌面端进入代码步骤时检测对应语言工具链，缺失时给出提示与配置入口。
 * Web 演示模式不检测（没有本地执行能力）。
 */
export function EnvPreflightBanner({ language }: { language: string }) {
  const lang = language.toLowerCase();
  const inApp = isTauri();
  const env = useEnvStore((s) => s.envStatus[lang]);
  const checkEnv = useEnvStore((s) => s.checkEnv);

  useEffect(() => {
    if (!inApp) return;
    checkEnv(lang).catch(() => {});
  }, [inApp, lang, checkEnv]);

  if (!inApp || !env || env.available) return null;
  const label = LANG_LABELS[lang] ?? language;
  return (
    <div className="flex items-start justify-between gap-3 px-4 py-2.5 border-b border-[rgb(var(--c-warn-bd))] bg-[rgb(var(--c-warn-bg))] text-[11.5px] text-warning-400 flex-shrink-0">
      <div className="flex items-start gap-2 min-w-0">
        <svg className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
        </svg>
        <span className="min-w-0 leading-5">
          <span className="font-semibold">未检测到 {label} 运行环境：</span>
          <span className="opacity-80">{env.error_message ?? '请安装对应编译器/运行时，或手动指定路径。'}</span>
        </span>
      </div>
      <Link
        to="/user-center"
        className="flex-shrink-0 font-medium underline underline-offset-2 hover:opacity-80"
      >
        去配置运行环境 →
      </Link>
    </div>
  );
}
