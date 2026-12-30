import { useCallback, useEffect, useState } from 'react';
import { isTauri } from '@/services/env';
import { useEnvStore } from '@/stores/envStore';
import { playSound } from '@/utils/soundEffects';
import {
  TOOLCHAIN_FIELDS,
  getToolchainConfig,
  saveToolchainConfig,
  type ToolchainConfig,
} from '@/utils/toolchain';

const ENV_LANGUAGES: Array<{ key: string; label: string; hint: string }> = [
  { key: 'python', label: 'Python', hint: 'Python 3' },
  { key: 'javascript', label: 'Node.js（JavaScript）', hint: 'Node.js 18+' },
  { key: 'typescript', label: 'TypeScript', hint: 'Node.js 22.6+；类型检查需要 tsc' },
  { key: 'java', label: 'Java', hint: 'JDK 17+（需要 javac 与 java）' },
  { key: 'cpp', label: 'C++', hint: 'MinGW-w64 g++ 或 LLVM clang++' },
];

type Draft = Record<string, string>;

function toDraft(config: ToolchainConfig): Draft {
  const out: Draft = {};
  for (const field of TOOLCHAIN_FIELDS) {
    out[field.key] = (config[field.key] as string | null | undefined) ?? '';
  }
  return out;
}

/** 运行环境与编译器路径配置（桌面端） */
export function ToolchainPanel() {
  const inApp = isTauri();
  const envStatus = useEnvStore((s) => s.envStatus);
  const isChecking = useEnvStore((s) => s.isChecking);
  const checkEnv = useEnvStore((s) => s.checkEnv);

  const [draft, setDraft] = useState<Draft>({});
  const [showPaths, setShowPaths] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(inApp);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkAll = useCallback(
    (force: boolean) => {
      if (!inApp) return;
      for (const lang of ENV_LANGUAGES) {
        checkEnv(lang.key, force).catch(() => {});
      }
    },
    [inApp, checkEnv],
  );

  useEffect(() => {
    if (!inApp) return;
    let cancelled = false;
    (async () => {
      try {
        const cfg = await getToolchainConfig();
        if (cancelled) return;
        setDraft(toDraft(cfg));
        const hasAny = TOOLCHAIN_FIELDS.some((f) => Boolean((cfg[f.key] as string | null | undefined)?.trim()));
        if (hasAny) setShowPaths(true);
      } finally {
        if (!cancelled) setLoadingConfig(false);
      }
      checkAll(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [inApp, checkAll]);

  const handleRecheck = () => {
    playSound('click');
    setMessage(null);
    setError(null);
    checkAll(true);
  };

  const handleSave = async () => {
    if (saving) return;
    playSound('click');
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const saved = await saveToolchainConfig(draft as ToolchainConfig);
      setDraft(toDraft(saved));
      setMessage('已保存，正在按新路径重新检测…');
      checkAll(true);
    } catch (err) {
      setError(String(err).replace(/^Error:\s*/, ''));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="cs-card p-5">
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <h2 className="lbl !text-text-primary">RUNTIME · 运行环境与编译器</h2>
        {inApp && (
          <button
            onClick={handleRecheck}
            className="cs-tag cs-tag-dim transition-colors hover:border-text-primary hover:text-text-primary"
          >
            重新检测
          </button>
        )}
      </div>
      <p className="text-[11.5px] leading-5 text-text-muted mb-4">
        代码运行与判题会调用本机的编译器 / 运行时；找不到时按「手动配置 → 应用内置运行时 → 系统 PATH」顺序查找。
      </p>

      {!inApp ? (
        <p className="text-xs text-text-secondary">运行环境检测与编译器路径配置仅在桌面应用可用（Web 演示版不执行本地代码）。</p>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-line border border-line">
            {ENV_LANGUAGES.map((lang) => {
              const env = envStatus[lang.key];
              const checking = isChecking[lang.key];
              return (
                <div key={lang.key} className="flex items-start gap-3 bg-bg-panel px-4 py-3">
                  <span
                    className={`mt-1.5 h-1.5 w-1.5 rounded-full flex-shrink-0 ${
                      checking || !env
                        ? 'bg-line-strong animate-pulse'
                        : env.available
                          ? 'bg-success-500'
                          : 'bg-warning-400'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-text-primary">{lang.label}</span>
                      <span className="font-mono text-[10px] text-text-muted flex-shrink-0 truncate">{lang.hint}</span>
                    </div>
                    {checking ? (
                      <div className="text-[11px] text-text-muted mt-1">检测中…</div>
                    ) : env ? (
                      env.available ? (
                        <div className="text-[11px] text-text-secondary mt-1">
                          <span className="text-success-400 font-mono">{env.version || '已安装'}</span>
                          {env.runtime_path && (
                            <span className="block font-mono text-[10.5px] text-text-muted truncate mt-0.5" title={env.runtime_path}>
                              {env.runtime_path}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="text-[11px] text-warning-400 mt-1 leading-5">
                          {env.error_message || '未检测到可用环境'}
                        </div>
                      )
                    ) : (
                      <div className="text-[11px] text-text-muted mt-1">尚未检测</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 border-t border-line pt-3.5">
            <button
              onClick={() => { setShowPaths((v) => !v); playSound('click'); }}
              className="text-xs text-text-secondary hover:text-text-primary transition-colors flex items-center gap-1.5"
            >
              <span className="font-mono text-[10px]">{showPaths ? '▾' : '▸'}</span>
              手动指定工具链路径（可选）
            </button>
            {showPaths && (
              <div className="mt-3.5 space-y-3">
                {loadingConfig ? (
                  <div className="text-[11px] text-text-muted">加载配置中…</div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {TOOLCHAIN_FIELDS.map((field) => (
                        <div key={field.key}>
                          <label
                            htmlFor={`toolchain-${field.key}`}
                            className="lbl block mb-1.5"
                          >
                            {field.label}
                          </label>
                          <input
                            id={`toolchain-${field.key}`}
                            type="text"
                            value={draft[field.key] ?? ''}
                            onChange={(e) => setDraft((prev) => ({ ...prev, [field.key as string]: e.target.value }))}
                            placeholder={field.placeholder}
                            spellCheck={false}
                            className="cs-input h-8 text-[11.5px] font-mono"
                          />
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        onClick={handleSave}
                        disabled={saving}
                        className="cs-btn-sm h-8 px-3.5"
                      >
                        {saving ? '保存中…' : '保存并重新检测'}
                      </button>
                      <button
                        onClick={() => {
                          setDraft(toDraft({}));
                          setMessage('已清空输入框，点击「保存并重新检测」生效');
                          playSound('click');
                        }}
                        className="h-8 px-3 rounded-[2px] border border-line-strong text-xs leading-none text-text-secondary hover:text-text-primary hover:border-text-primary transition-colors"
                      >
                        清空
                      </button>
                      {message && <span className="text-[11px] text-success-400">{message}</span>}
                      {error && <span className="text-[11px] text-error-400">{error}</span>}
                    </div>
                    <p className="text-[11px] text-text-muted leading-5">
                      留空表示自动探测。Java 需要同时能找到 javac 与 java；TypeScript 类型检查可填
                      <code className="mx-1 px-1 py-0.5 rounded-[2px] border border-line bg-bg-surface font-mono text-[10.5px] text-text-primary">node_modules/typescript/lib/tsc.js</code>
                      或已安装的 tsc，未配置时只运行、不做类型检查。
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
