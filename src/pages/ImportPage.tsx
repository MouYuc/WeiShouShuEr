import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { isTauri } from '@/services/env';
import { playSound } from '@/utils/soundEffects';
import {
  importRepo,
  generateImportPack,
  type RepoProfile,
  type GenerateResult,
} from '@/services/importService';
import { useImportStore } from '@/stores/importStore';
import { PageShell, PageHeader, SectionHead } from '@/components/layout/PageShell';

const EXAMPLES = [
  'tiangolo/full-stack-fastapi-template',
  'fastapi/fastapi',
  'honojs/hono',
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const LANG_LABEL: Record<string, string> = {
  python: 'Python',
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  go: 'Go',
  rust: 'Rust',
  java: 'Java',
  cpp: 'C/C++',
  sql: 'SQL',
  devops: 'DevOps 配置',
};

const STEP_BADGE = 'w-6 h-6 rounded-[2px] bg-text-primary text-bg-app font-mono text-[11px] font-semibold flex items-center justify-center flex-shrink-0';

/**
 * 导入 GitHub 项目 → 仓库画像 → 选择模块与能力 → 生成「我的导入项目」跟敲学习包，
 * 同时从 Python 源码自动挖掘代码审查实战题（静态规则判定）。
 * 可选：使用用户自己填写的 API Key 调 OpenAI 兼容接口，为切片补充中文讲解。
 */
export function ImportPage() {
  const inApp = isTauri();
  const llm = useImportStore((s) => s.llm);
  const useLlm = useImportStore((s) => s.useLlm);
  const setLlm = useImportStore((s) => s.setLlm);
  const setUseLlm = useImportStore((s) => s.setUseLlm);

  const [source, setSource] = useState('');
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [profile, setProfile] = useState<RepoProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [selectedModules, setSelectedModules] = useState<Set<string>>(new Set());
  const [maxSteps, setMaxSteps] = useState(24);
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  const learnableModules = useMemo(
    () => (profile?.modules ?? []).filter((m) => m.learnable > 0),
    [profile],
  );
  const maxLangBytes = useMemo(() => {
    if (!profile || profile.languages.length === 0) return 1;
    return Math.max(...profile.languages.slice(0, 6).map((l) => l.bytes), 1);
  }, [profile]);

  const handleAnalyze = async () => {
    if (!source.trim() || loadingProfile) return;
    playSound('click');
    setLoadingProfile(true);
    setProfileError(null);
    setProfile(null);
    setResult(null);
    setGenError(null);
    try {
      const p = await importRepo(source.trim());
      setProfile(p);
      // 默认选中所有可切片模块（按可切片文件数从多到少）
      setSelectedModules(new Set(p.modules.filter((m) => m.learnable > 0).map((m) => m.path)));
    } catch (err) {
      setProfileError(String(err).replace(/^Error:\s*/, ''));
    } finally {
      setLoadingProfile(false);
    }
  };

  const toggleModule = (path: string) => {
    setSelectedModules((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleGenerate = async () => {
    if (!profile || generating) return;
    if (selectedModules.size === 0) {
      setGenError('请至少勾选一个模块（模块里要有可切片的源码文件）');
      return;
    }
    playSound('click');
    setGenerating(true);
    setGenError(null);
    setResult(null);
    try {
      const res = await generateImportPack({
        repoDir: profile.repoDir,
        repoName: profile.name,
        source: profile.source,
        modules: [...selectedModules],
        maxSteps,
        useLlm,
        llm,
      });
      setResult(res);
      playSound('success');
    } catch (err) {
      setGenError(String(err).replace(/^Error:\s*/, ''));
    } finally {
      setGenerating(false);
    }
  };

  const processSteps: { no: string; title: string; desc: string; state: 'done' | 'current' | 'pending' }[] = [
    {
      no: '01',
      title: '指向项目',
      desc: profile ? profile.name : '粘贴 GitHub 链接或本地文件夹路径',
      state: profile ? 'done' : 'current',
    },
    {
      no: '02',
      title: '仓库画像',
      desc: profile
        ? `${profile.fileCount} 个文件 · 可切片源码 ${profile.learnableFiles} 个`
        : '分析语言与可切片模块',
      state: profile ? (result ? 'done' : 'current') : 'pending',
    },
    {
      no: '03',
      title: '生成学习包',
      desc: result
        ? `已生成 ${result.courses.length} 门课 · ${result.courses.reduce((n, c) => n + c.steps, 0)} 步`
        : '切片跟敲课程并生成审查题',
      state: result ? 'done' : profile ? 'current' : 'pending',
    },
  ];

  return (
    <div className="h-full overflow-y-auto bg-bg-app animate-fade-in">
      <PageShell className="py-8 pb-14">
        <PageHeader
          kicker="IMPORT · 导入拆解"
          title="导入 GitHub 项目 · 拆解学习"
          description="粘贴 GitHub 仓库链接或本地项目路径，拆解成跟敲课程与代码审查题。"
          back={false}
          actions={
            <Link to="/courses?mode=typing" className="cs-link text-xs">
              去课程目录 →
            </Link>
          }
        />

        {!inApp && (
          <div className="cs-note !border-[rgb(var(--c-warn-bd))] !bg-[rgb(var(--c-warn-bg))] !text-warning-400 mt-5">
            项目导入与拆解仅桌面版可用（Web 演示版没有本地文件与命令执行环境）。
          </div>
        )}

        <div className="grid lg:grid-cols-[250px_1fr] gap-8 lg:gap-10 items-start pt-7">

          {/* ===== 左：流程步骤栏（粘性） ===== */}
          <aside className="lg:sticky lg:top-2 space-y-3">
            <div className="cs-card p-5">
              <div className="lbl mb-2">PROCESS · 拆解流程</div>
              <ol className="divide-y divide-line border-t border-line">
                {processSteps.map((s) => (
                  <li key={s.no} className="flex gap-3 py-3.5">
                    <span
                      className={`w-6 h-6 rounded-[2px] font-mono text-[10.5px] font-semibold flex items-center justify-center flex-shrink-0 border ${
                        s.state === 'done'
                          ? 'bg-text-primary text-bg-app border-text-primary'
                          : s.state === 'current'
                            ? 'border-text-primary text-text-primary'
                            : 'border-line text-text-muted'
                      }`}
                    >
                      {s.state === 'done' ? '✓' : s.no}
                    </span>
                    <div className="min-w-0">
                      <div className={`text-xs font-semibold ${s.state === 'pending' ? 'text-text-muted' : 'text-text-primary'}`}>
                        {s.title}
                      </div>
                      <div className="text-[11px] leading-5 text-text-muted mt-0.5 break-words">{s.desc}</div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="cs-card p-5">
              <div className="lbl mb-2.5">OUTPUT · 产出位置</div>
              <div className="flex flex-col gap-2 items-start">
                <Link to="/courses?mode=typing" className="cs-link text-xs text-text-primary">查看跟敲课程 →</Link>
                <Link to="/courses?mode=coding" className="cs-link text-xs text-text-primary">查看审查实战 →</Link>
              </div>
            </div>

            <div className="cs-card p-5">
              <div className="lbl mb-2">LOCAL FIRST</div>
              <p className="text-[11.5px] leading-5 text-text-muted">
                快照与结果仅保存在本机。
              </p>
            </div>
          </aside>

          {/* ===== 右：主操作区 ===== */}
          <div className="min-w-0 space-y-4">

            {/* 第一步：输入源 */}
            <section className="cs-card p-5">
              <div className="flex items-center gap-2.5 mb-4">
                <span className={STEP_BADGE}>1</span>
                <h2 className="text-[14px] font-semibold text-text-primary">指向一个项目</h2>
              </div>
              <div className="flex flex-col md:flex-row gap-2">
                <input
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAnalyze();
                  }}
                  placeholder="https://github.com/owner/repo 或本地文件夹路径（如 D:\projects\my-app）"
                  spellCheck={false}
                  className="cs-input flex-1 font-mono text-xs"
                />
                <button
                  onClick={handleAnalyze}
                  disabled={loadingProfile || !source.trim() || !inApp}
                  className="cs-btn h-9 px-5 text-xs flex-shrink-0"
                >
                  {loadingProfile ? '拉取与分析中…' : '拉取并分析'}
                </button>
              </div>
              <div className="mt-3 flex items-center flex-wrap gap-1.5 text-[11px] text-text-muted">
                <span className="lbl mr-1">试试</span>
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    onClick={() => setSource(ex)}
                    className="cs-tag cs-tag-dim font-mono transition-colors hover:border-text-primary hover:text-text-primary"
                  >
                    {ex}
                  </button>
                ))}
              </div>
              {profileError && (
                <div className="mt-3 rounded-[2px] border border-error-500/40 bg-error-500/5 px-3 py-2 text-xs text-error-400">
                  {profileError}
                </div>
              )}
            </section>

            {/* 第二步：仓库画像 + 选择范围 */}
            {profile && (
              <section className="cs-card p-5 space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className={STEP_BADGE}>2</span>
                  <h2 className="text-[14px] font-semibold text-text-primary">仓库画像与拆解范围</h2>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="cs-tag cs-tag-solid">{profile.name}</span>
                  <span className="cs-tag">{profile.isLocal ? '本地目录' : 'GitHub 快照'}</span>
                  <span className="cs-tag">{profile.fileCount} 个文件 · {formatBytes(profile.totalBytes)}</span>
                  <span className="cs-tag">可切片源码 {profile.learnableFiles} 个</span>
                  <span className={profile.license ? 'cs-tag' : 'cs-tag cs-tag-warn'}>
                    许可证：{profile.license ?? '未找到'}
                  </span>
                </div>

                {profile.languages.length > 0 && (
                  <div className="space-y-2">
                    <div className="lbl">语言分布 · 按可切片源码体积</div>
                    {profile.languages.slice(0, 6).map((l) => (
                      <div key={l.lang} className="flex items-center gap-3 text-[11.5px]">
                        <span className="w-24 text-text-secondary flex-shrink-0">{LANG_LABEL[l.lang] ?? l.lang}</span>
                        <div className="flex-1 cs-progress">
                          <span style={{ width: `${Math.max(4, Math.round((l.bytes / maxLangBytes) * 100))}%` }} />
                        </div>
                        <span className="w-28 text-right text-text-muted font-mono text-[10.5px] flex-shrink-0">{l.files} 个 · {formatBytes(l.bytes)}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="lbl">选择要拆解的模块（只列出含可切片源码的目录）</div>
                    <div className="flex items-center gap-3 text-[11px]">
                      <button onClick={() => setSelectedModules(new Set(learnableModules.map((m) => m.path)))} className="cs-link">全选</button>
                      <button onClick={() => setSelectedModules(new Set())} className="cs-link">清空</button>
                    </div>
                  </div>
                  {learnableModules.length === 0 ? (
                    <div className="text-xs text-text-muted">这个仓库里没有找到可切片的源码模块。</div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-64 overflow-auto pr-1">
                      {learnableModules.map((m) => {
                        const checked = selectedModules.has(m.path);
                        return (
                          <label
                            key={m.path}
                            className={`flex items-center gap-2.5 px-3 py-2 rounded-[2px] border cursor-pointer transition-colors ${
                              checked ? 'border-text-primary bg-bg-surface' : 'border-line hover:border-line-strong'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleModule(m.path)}
                              style={{ accentColor: 'rgb(var(--c-text))' }}
                            />
                            <span className="font-mono text-xs text-text-primary truncate flex-1">{m.path}</span>
                            <span className="font-mono text-[10px] text-text-muted flex-shrink-0">{m.learnable} 个可切片</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                {profile.suggestions.length > 0 && (
                  <ul className="space-y-1 text-[11px] text-text-muted list-disc pl-4">
                    {profile.suggestions.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {/* 第三步：LLM 配置 + 生成 */}
            {profile && (
              <section className="cs-card p-5 space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className={STEP_BADGE}>3</span>
                  <h2 className="text-[14px] font-semibold text-text-primary">生成学习包</h2>
                </div>

                <div className="rounded-[2px] border border-line bg-bg-surface/60 px-4 py-3.5 space-y-3">
                  <label className="flex items-center gap-2 text-xs text-text-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useLlm}
                      onChange={(e) => setUseLlm(e.target.checked)}
                      style={{ accentColor: 'rgb(var(--c-text))' }}
                    />
                    用自有大模型补充中文讲解（可选，需填 API Key）
                  </label>
                  {useLlm && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      <div>
                        <label htmlFor="llm-base" className="lbl block mb-1.5">接口地址 BASE URL（OpenAI 兼容）</label>
                        <input
                          id="llm-base"
                          value={llm.baseUrl}
                          onChange={(e) => setLlm({ baseUrl: e.target.value })}
                          placeholder="https://api.deepseek.com/v1"
                          spellCheck={false}
                          className="cs-input h-8 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label htmlFor="llm-model" className="lbl block mb-1.5">模型名 MODEL</label>
                        <input
                          id="llm-model"
                          value={llm.model}
                          onChange={(e) => setLlm({ model: e.target.value })}
                          placeholder="deepseek-chat"
                          spellCheck={false}
                          className="cs-input h-8 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label htmlFor="llm-key" className="lbl block mb-1.5">API KEY（仅保存在本机）</label>
                        <input
                          id="llm-key"
                          type="password"
                          value={llm.apiKey}
                          onChange={(e) => setLlm({ apiKey: e.target.value })}
                          placeholder="sk-..."
                          autoComplete="off"
                          spellCheck={false}
                          className="cs-input h-8 text-xs font-mono"
                        />
                      </div>
                    </div>
                  )}
                  <p className="text-[11px] text-text-muted leading-5">
                    Key 仅保存在本机，生成时直接请求你填写的接口。
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-xs text-text-secondary flex items-center gap-2">
                    切片数量上限
                    <select
                      value={maxSteps}
                      onChange={(e) => setMaxSteps(Number(e.target.value))}
                      className="h-8 rounded-[2px] border border-line-strong bg-bg-panel px-2 text-xs text-text-primary focus:outline-none focus:border-text-primary"
                    >
                      <option value={12}>12 步</option>
                      <option value={24}>24 步</option>
                      <option value={36}>36 步</option>
                    </select>
                  </label>
                  <button
                    onClick={handleGenerate}
                    disabled={generating || !inApp}
                    className="cs-btn h-9 px-5 text-xs"
                  >
                    {generating ? (useLlm && llm.apiKey.trim() ? '拆解中（含 AI 讲解，可能稍慢）…' : '拆解中…') : '生成学习包'}
                  </button>
                  {genError && <span className="text-xs text-error-400">{genError}</span>}
                </div>
              </section>
            )}

            {/* 结果 */}
            {result && (
              <section className="rounded-[2px] border border-success-500/50 bg-success-500/5 px-5 py-4 space-y-3.5">
                <div className="flex items-center gap-2.5 text-[13px] font-semibold text-success-400">
                  <span className="cs-tag cs-tag-ok">学习包已生成</span>
                  <span className="text-text-primary">
                    {result.courses.length} 门课 · {result.courses.reduce((n, c) => n + c.steps, 0)} 步
                  </span>
                  {result.llmUsed && <span className="cs-tag cs-tag-dim">含 AI 讲解</span>}
                </div>
                <div className="space-y-1.5">
                  {result.courses.map((c) => (
                    <div key={c.id} className="flex items-center gap-3 rounded-[2px] border border-line bg-bg-panel px-3.5 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium text-text-primary truncate">{c.title}</div>
                        <div className="font-mono text-[10.5px] text-text-muted mt-0.5">
                          {c.lang} · {c.mode === 'coding' ? '代码审查' : '跟敲'} · 模块 {c.module} · {c.steps} 步
                        </div>
                      </div>
                      <Link
                        to={`/learn/${c.id}?mode=${c.mode ?? 'typing'}`}
                        onClick={() => playSound('click')}
                        className="cs-btn-sm h-7 px-3 text-[11px] flex-shrink-0"
                      >
                        去学习 →
                      </Link>
                    </div>
                  ))}
                </div>
                {result.notes.length > 0 && (
                  <ul className="space-y-1 text-[11px] text-text-secondary list-disc pl-4">
                    {result.notes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                )}
                <div className="text-[11px] text-text-muted pt-1">
                  已写入课程目录分组「我的导入项目」：
                  <Link to="/courses?mode=typing" className="cs-link ml-1 text-text-primary">跟敲课程</Link>
                  {result.courses.some((c) => c.mode === 'coding') && (
                    <>
                      <span className="mx-1.5">·</span>
                      <Link to="/courses?mode=coding" className="cs-link text-text-primary">审查实战课程</Link>
                    </>
                  )}
                </div>
              </section>
            )}

            {/* 未开始时的概览提示 */}
            {!profile && (
              <div className="pt-1">
                <SectionHead
                  index=""
                  kicker="WHAT YOU GET"
                  title="拆解后会得到什么"
                />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-line border border-line">
                  {[
                    { no: '01', title: '跟敲切片', desc: '从真实源码切出 30 秒–3 分钟的短片段。' },
                    { no: '02', title: '代码审查题', desc: '从 Python 源码注入缺陷生成审查题。' },
                    { no: '03', title: '中文讲解', desc: '可选接入自有大模型生成讲解。' },
                  ].map((item) => (
                    <div key={item.no} className="bg-bg-panel p-5">
                      <div className="lbl">{item.no}</div>
                      <h3 className="mt-2.5 text-[14px] font-semibold text-text-primary">{item.title}</h3>
                      <p className="mt-1.5 text-xs leading-5 text-text-muted">{item.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </PageShell>
    </div>
  );
}
