import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { playSound } from '@/utils/soundEffects';
import { FEATURED_TRAINING_PACKS } from '@/data/trainingPacks';
import { DIFFICULTY_LABELS } from '@/types';
import { useGrowthStore } from '@/stores/growthStore';
import { useCourseSessionStore } from '@/stores/courseSessionStore';
import { useDbCourseProgress } from '@/hooks/useDbCourseProgress';
import { growthService } from '@/services/growthService';
import { computeSyntax } from '@/utils/codeHighlight';
import { PageShell, SectionHead } from '@/components/layout/PageShell';

const DIFFICULTY_TAG: Record<string, string> = {
  beginner: 'cs-tag cs-tag-ok',
  basic: 'cs-tag',
  intermediate: 'cs-tag',
  advanced: 'cs-tag cs-tag-warn',
  hell: 'cs-tag cs-tag-err',
};

/* 首页右侧纸面代码卡：一段正在跟敲的 Python 片段（前 92 个字符已敲，其余待敲） */
const PREVIEW_CODE = [
  'def two_sum(nums, target):',
  '    seen = {}',
  '    for i, n in enumerate(nums):',
  '        if target - n in seen:',
  '            return [seen[target - n], i]',
  '        seen[n] = i',
].join('\n');

const PREVIEW_TYPED_CHARS = 92;

const TRENDING = [
  { id: 'react-hooks', title: 'React Hooks 30s', desc: 'useState / useEffect / JSX', lang: 'REACT' },
  { id: 'sql-join-speed', title: 'SQL Join 30s', desc: 'SELECT / JOIN / GROUP BY', lang: 'SQL' },
  { id: 'vim-motion-core', title: 'Vim Motion', desc: 'hjkl / ciw / f / t', lang: 'VIM' },
];

const LANGUAGES = ['PYTHON', 'JAVASCRIPT', 'TYPESCRIPT', 'JAVA', 'C++', 'SQL', 'VIM'];

function PreviewCode() {
  const syntax = computeSyntax(PREVIEW_CODE, 'python');
  const lines: { start: number; text: string }[] = [];
  let start = 0;
  for (let i = 0; i < PREVIEW_CODE.length; i += 1) {
    if (PREVIEW_CODE[i] === '\n') {
      lines.push({ start, text: PREVIEW_CODE.slice(start, i) });
      start = i + 1;
    }
  }
  lines.push({ start, text: PREVIEW_CODE.slice(start) });

  return (
    <div className="font-mono text-[12.5px] md:text-[13px] leading-[1.85]" aria-hidden="true">
      {lines.map((line, row) => (
        <div key={row} className="flex">
          <span className="w-8 flex-shrink-0 pr-3 text-right text-[10.5px] leading-[1.85] select-none text-text-disabled">
            {String(row + 1).padStart(2, '0')}
          </span>
          <span className="whitespace-pre-wrap break-all flex-1 min-w-0">
            {line.text.split('').map((char, offset) => {
              const idx = line.start + offset;
              const syn = syntax[idx] || '';
              const typed = idx < PREVIEW_TYPED_CHARS;
              return (
                <span key={offset} className={`${syn} ${typed ? 'ch-ok' : 'ch-pending'}`}>
                  {!typed && idx === PREVIEW_TYPED_CHARS ? <span className="cs-caret" /> : null}
                  {char}
                </span>
              );
            })}
          </span>
        </div>
      ))}
    </div>
  );
}

function RailCard({ label, children, action }: { label: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="cs-card p-5">
      <div className="flex items-center justify-between gap-2 mb-3.5">
        <span className="lbl">{label}</span>
        {action}
      </div>
      {children}
    </div>
  );
}

export function WelcomePage() {
  const growthSummary = useGrowthStore((s) => s.summary);
  const refreshSummary = useGrowthStore((s) => s.refreshSummary);
  const getCourseProgress = useCourseSessionStore((s) => s.getCourseProgress);
  const dbProgress = useDbCourseProgress();

  useEffect(() => {
    const migrated = localStorage.getItem('weishoushuer-growth-migrated');
    if (!migrated) {
      growthService.importLegacyGrowthData().then(() => {
        localStorage.setItem('weishoushuer-growth-migrated', '1');
        refreshSummary();
      });
    } else {
      refreshSummary();
    }
  }, [refreshSummary]);

  const hasActivity = growthSummary?.hasActivity ?? false;
  const lastWpm = Math.round(growthSummary?.recentWpm ?? 0);
  const lastAccuracy = Math.round(growthSummary?.recentAccuracy ?? 0);
  const bestCombo = growthSummary?.bestCombo ?? 0;
  const todayDelta = growthSummary?.todayDelta ?? 0;
  const totalTimeMin = growthSummary?.totalTimeMin ?? 0;
  const completedCourses = growthSummary?.completedCourses ?? 0;

  const recentStats: { value: string; label: string; tone?: string }[] = [
    { value: lastWpm ? String(lastWpm) : '--', label: '平均 WPM' },
    { value: lastAccuracy ? `${lastAccuracy}%` : '--', label: '准确率', tone: lastAccuracy >= 95 ? 'text-success-400' : 'text-warning-400' },
    { value: `×${bestCombo}`, label: '最佳 COMBO' },
    { value: String(totalTimeMin), label: '训练分钟' },
    { value: String(completedCourses), label: '完成课程' },
  ];
  if (todayDelta > 0) recentStats.push({ value: `+${todayDelta}%`, label: '今日提升', tone: 'text-success-400' });

  return (
    <div className="h-full overflow-y-auto">
      <PageShell className="pb-14">

        {/* === 报头 === */}
        <div className="flex items-center justify-between gap-4 py-3 border-b border-line font-mono text-[10px] tracking-[0.14em] text-text-muted">
          <span className="flex items-center gap-2 min-w-0 truncate">
            <span className="w-1.5 h-1.5 rounded-full bg-success-500 flex-shrink-0" />
            唯手熟尔 — CODE MUSCLE MEMORY TRAINER
          </span>
        </div>

        {/* === 主视觉：左文右码 === */}
        <section className="grid lg:grid-cols-12 gap-10 xl:gap-14 items-center pt-10 lg:pt-14 pb-12">
          <div className="lg:col-span-7 animate-fade-in">
            <h1 className="text-[34px] md:text-[48px] xl:text-[54px] font-semibold leading-[1.12] tracking-[-0.03em] text-text-primary">
              把高频代码，
              <br />
              练成手指本能。
            </h1>
            <p className="mt-5 max-w-[46ch] text-[14px] leading-7 text-text-secondary">
              把真实开发里的高频代码片段，拆成 30 秒到 3 分钟的逐字跟敲训练。
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                to="/courses?mode=typing"
                onClick={() => playSound('click')}
                className="cs-btn h-10 px-5"
              >
                {hasActivity ? '继续练习' : '开始练习'}
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                to="/courses?mode=typing"
                onClick={() => playSound('click')}
                className="cs-btn-outline h-10 px-5"
              >
                浏览课程
              </Link>
            </div>

            <Link
              to="/diagnostic"
              onClick={() => playSound('click')}
              className="cs-link mt-5 inline-flex items-center gap-1 text-[12.5px]"
            >
              不知道从哪开始？先做入学诊断（20 题 · 约 3 分钟）
              <span aria-hidden="true" className="whitespace-nowrap">→</span>
            </Link>
          </div>

          {/* 右：纸面代码预览卡 */}
          <div className="lg:col-span-5 animate-fade-in min-w-0">
            <div className="cs-card overflow-hidden">
              <div className="flex items-center justify-between h-10 px-4 border-b border-line bg-bg-surface/60">
                <div className="flex items-center gap-2 font-mono text-[11px] text-text-secondary">
                  <span className="w-1.5 h-1.5 rounded-full bg-success-500" />
                  python · two_sum.py
                </div>
                <span className="lbl">FRAGMENT 01 / 06</span>
              </div>
              <div className="px-4 md:px-5 py-4 overflow-hidden">
                <PreviewCode />
              </div>
              <div className="grid grid-cols-3 border-t border-line bg-bg-panel">
                {[
                  ['WPM', '62'],
                  ['ACC', '98%'],
                  ['COMBO', '×24'],
                ].map(([label, value], i) => (
                  <div key={label} className={`px-4 py-3 ${i > 0 ? 'border-l border-line' : ''}`}>
                    <div className="font-mono text-[18px] font-semibold leading-none text-text-primary tabular-nums">{value}</div>
                    <div className="lbl mt-2">{label}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* === 最近学习进展（通栏细线数据条） === */}
        <section className="border-y border-line py-7">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div className="lbl">RECENT · 最近学习进展</div>
            {hasActivity && (
              <Link to="/courses?mode=typing" onClick={() => playSound('click')} className="cs-link text-xs flex-shrink-0">
                继续学习 →
              </Link>
            )}
          </div>
          {hasActivity ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-line border border-line">
              {recentStats.map((stat) => (
                <div key={stat.label} className="bg-bg-panel px-4 py-3.5">
                  <div className={`font-mono text-[24px] font-semibold leading-none tracking-[-0.01em] tabular-nums ${stat.tone ?? 'text-text-primary'}`}>
                    {stat.value}
                  </div>
                  <div className="lbl mt-2.5">{stat.label}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-[13px] text-text-secondary">
                完成第一段跟敲后，这里显示你的训练数据。
              </p>
              <Link to="/courses?mode=typing" onClick={() => playSound('click')} className="cs-btn-outline h-9 flex-shrink-0 self-start sm:self-auto">
                从第一节开始 →
              </Link>
            </div>
          )}
        </section>

        {/* === 主体：8 列主栏 + 4 列粘性侧栏 === */}
        <div className="grid lg:grid-cols-12 gap-10 xl:gap-14 pt-10">

          {/* 主栏 */}
          <div className="lg:col-span-8 min-w-0 space-y-12">

            {/* 01 今日推荐训练 */}
            <section>
              <SectionHead
                index="01"
                kicker="TODAY"
                title="今日推荐训练"
                action={
                  <Link to="/courses?mode=typing" className="cs-link text-xs flex-shrink-0">
                    查看全部 →
                  </Link>
                }
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {FEATURED_TRAINING_PACKS.slice(0, 4).map((pack, i) => {
                  const sessionDone = getCourseProgress(pack.id)?.completedSteps?.length || 0;
                  const dbDone = dbProgress[pack.id]?.completedSteps ?? 0;
                  const completedCount = Math.max(sessionDone, dbDone);
                  return (
                    <Link
                      key={pack.id}
                      to={`/learn/${pack.id}?mode=typing`}
                      onClick={() => playSound('click')}
                      className="group flex flex-col cs-card p-5 transition-colors hover:border-text-primary"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="lbl">{String(i + 1).padStart(2, '0')} · {pack.language}</span>
                        <span className={DIFFICULTY_TAG[pack.difficulty] ?? 'cs-tag'}>
                          {DIFFICULTY_LABELS[pack.difficulty]?.label}
                        </span>
                      </div>
                      <h3 className="mt-3.5 text-[15.5px] font-semibold tracking-[-0.01em] text-text-primary truncate">
                        {pack.title}
                      </h3>
                      <p className="mt-1.5 text-xs leading-5 text-text-secondary line-clamp-2 flex-1">
                        {pack.patterns.map((p) => p.label).join(' · ')}
                      </p>
                      <div className="mt-4 pt-3 border-t border-line flex items-center justify-between gap-2">
                        <span className="font-mono text-[10.5px] text-text-muted">
                          {pack.durationModes[0]} · {completedCount > 0 ? `已练 ${completedCount} 段` : '未开始'}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-text-primary">
                          {completedCount > 0 ? '继续' : '开始'}
                          <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>

            {/* 02 本月爆点内容 */}
            <section>
              <SectionHead index="02" kicker="TRENDING" title="本月爆点内容" />
              <div className="border-t border-line">
                {TRENDING.map((item, i) => (
                  <Link
                    key={item.id}
                    to={`/learn/${item.id}?mode=typing&challenge=speed-30s`}
                    onClick={() => playSound('click')}
                    className="group grid grid-cols-[32px_1fr_auto] sm:grid-cols-[44px_1fr_auto] items-center gap-3 sm:gap-5 py-4 border-b border-line px-2 -mx-2 transition-colors hover:bg-bg-surface/70"
                  >
                    <span className="font-mono text-[11px] text-text-muted">{String(i + 1).padStart(2, '0')}</span>
                    <div className="min-w-0">
                      <h3 className="text-[14.5px] font-semibold text-text-primary truncate">{item.title}</h3>
                      <p className="text-xs text-text-muted truncate mt-0.5">{item.desc}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="cs-tag cs-tag-warn hidden sm:inline-flex">30s 挑战</span>
                      <span className="lbl hidden md:inline">{item.lang}</span>
                      <span aria-hidden="true" className="text-text-muted transition-transform group-hover:translate-x-0.5">→</span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          </div>

          {/* 粘性侧栏 */}
          <aside className="lg:col-span-4 min-w-0">
            <div className="lg:sticky lg:top-2 space-y-3">

              {/* 起点诊断 */}
              <RailCard label="START HERE · 起点诊断">
                <h3 className="text-[17px] font-semibold tracking-[-0.01em] leading-snug text-text-primary">
                  不知道从哪门课开始？
                </h3>
                <p className="mt-2 text-xs leading-6 text-text-secondary">
                  20 题入学诊断 · 约 3 分钟
                </p>
                <Link
                  to="/diagnostic"
                  onClick={() => playSound('click')}
                  className="cs-btn mt-4 h-9 w-full text-xs"
                >
                  开始诊断 <span aria-hidden="true">→</span>
                </Link>
              </RailCard>

              {/* 支持语言 */}
              <RailCard label="LANGUAGES · 支持语言">
                <div className="flex flex-wrap gap-1.5">
                  {LANGUAGES.map((lang) => (
                    <span key={lang} className="cs-tag cs-tag-dim">{lang}</span>
                  ))}
                </div>
              </RailCard>
            </div>
          </aside>
        </div>

        {/* === 页脚 === */}
        <div className="mt-14 pt-5 border-t border-line flex items-center justify-end font-mono text-[10.5px] tracking-[0.08em] text-text-muted">
          <span>唯手熟尔 v{__APP_VERSION__}</span>
        </div>

      </PageShell>
    </div>
  );
}
