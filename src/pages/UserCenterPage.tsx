import { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from '@/services/env';
import { buildWebLearningSummary } from '@/services/webProgress';
import type { UserLearningSummary, CourseProgressSummary } from '@/types/user';
import type { WeakTokenStat, ChallengeRunResult } from '@/types';
import { useUserStore } from '@/stores/userStore';
import { useGrowthStore } from '@/stores/growthStore';
import { challengeService } from '@/services/challengeService';
import { skillService, type SkillKindSummary } from '@/services/skillService';
import { FEATURED_TRAINING_PACKS, DEFAULT_TRAINING_PACK_IDS } from '@/data/trainingPacks';
import { DIFFICULTY_LABELS } from '@/types';
import { playSound } from '@/utils/soundEffects';
import { ToolchainPanel } from '@/components/user/ToolchainPanel';
import { PageShell, PageHeader } from '@/components/layout/PageShell';

type StatusFilter = 'all' | 'in_progress' | 'completed';

const LANGUAGES = [
  { value: 'all' as const, label: '全部' },
  { value: 'java' as const, label: 'Java' },
  { value: 'python' as const, label: 'Python' },
  { value: 'javascript' as const, label: 'JavaScript' },
  { value: 'cpp' as const, label: 'C++' },
];

const SKILL_DIMENSIONS: {
  kind: 'predict' | 'write' | 'review' | 'optimize';
  label: string;
  desc: string;
  bar: string;
  text: string;
}[] = [
  { kind: 'predict', label: '编程思维', desc: '运行前预测结果', bar: 'bg-text-primary', text: 'text-text-primary' },
  { kind: 'write', label: '从零手写', desc: '无提示写完整程序', bar: 'bg-success-400', text: 'text-success-400' },
  { kind: 'review', label: '代码审查', desc: '找缺陷并修复', bar: 'bg-text-secondary', text: 'text-text-secondary' },
  { kind: 'optimize', label: '代码调优', desc: '定位瓶颈并优化', bar: 'bg-warning-400', text: 'text-warning-400' },
];

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'in_progress', label: '进行中' },
  { value: 'completed', label: '已完成' },
];

// ==================== 辅助类型 ====================

interface PerformanceOverview {
  totalTimeMin: number;
  completedSegments: number;
  avgWpm: number;
  avgAccuracy: number;
  bestCombo: number;
  completedCourses: number;
  totalCourses: number;
  todayImproved: boolean;
}

// ==================== 迷你趋势条 ====================

function MiniTrend({ courseProgress }: { courseProgress: CourseProgressSummary[] }) {
  // 根据 lastStudiedAt 聚合最近 7 天的活动
  const dailyData = useMemo(() => {
    const days: number[] = Array(7).fill(0);
    const now = Date.now();
    for (const p of courseProgress) {
      if (!p.lastStudiedAt) continue;
      const d = new Date(p.lastStudiedAt).getTime();
      const dayIndex = Math.floor((now - d) / (1000 * 60 * 60 * 24));
      if (dayIndex >= 0 && dayIndex < 7) {
        days[6 - dayIndex] += p.completedSteps || 0;
      }
    }
    return days;
  }, [courseProgress]);

  const maxVal = Math.max(...dailyData, 1);
  const daysOfWeek = ['一', '二', '三', '四', '五', '六', '日'];

  // 调整标签以匹配今天
  const todayDow = new Date().getDay();
  const labels = Array.from({ length: 7 }, (_, i) => {
    const idx = (todayDow - 6 + i + 7) % 7;
    return daysOfWeek[idx];
  });

  return (
    <div className="flex items-end gap-2 h-14">
      {dailyData.map((val, i) => (
        <div key={i} className="flex flex-col items-center gap-1.5 flex-1 h-full justify-end">
          <div
            className="w-full max-w-[18px] rounded-[1px] transition-all duration-500"
            style={{
              height: `${Math.max((val / maxVal) * 36, val > 0 ? 4 : 1)}px`,
              backgroundColor: val > 0 ? 'rgb(var(--c-text))' : 'rgb(var(--c-border2))',
            }}
          />
          <span className="font-mono text-[10px] text-text-muted">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

// ==================== ProgressBar ====================

function ProgressBar({ percent }: { percent: number }) {
  const isComplete = percent >= 100;
  return (
    <div className="w-full">
      <div className="flex justify-between font-mono text-[10.5px] text-text-muted mb-1.5">
        <span>进度</span>
        <span className={isComplete ? 'text-success-400' : 'text-text-secondary'}>{Math.round(percent)}%</span>
      </div>
      <div className="cs-progress">
        <span
          className={isComplete ? '!bg-success-500' : percent > 0 ? '!bg-text-primary' : '!bg-transparent'}
          style={{ width: `${Math.min(percent, 100)}%` }}
        />
      </div>
    </div>
  );
}

// ==================== CourseProgressCard ====================

function CourseProgressCard({ progress }: { progress: CourseProgressSummary }) {
  const isComplete = progress.progressPercent >= 100;

  const formatLastStudied = (dateStr: string | null) => {
    if (!dateStr) return '未开始';
    const date = new Date(dateStr);
    const now = new Date();
    const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays === 0) return '今天';
    if (diffDays === 1) return '昨天';
    if (diffDays < 7) return `${diffDays} 天前`;
    if (diffDays < 30) return `${Math.floor(diffDays / 7)} 周前`;
    return date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
  };

  return (
    <Link
      to={`/learn/${progress.courseId}?mode=${progress.courseMode}`}
      onClick={() => playSound('click')}
      className="group grid grid-cols-1 md:grid-cols-[1fr_180px_auto] md:items-center gap-3 md:gap-5 px-4 py-3.5 bg-bg-panel transition-colors hover:bg-bg-surface/70"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <span className="cs-tag cs-tag-dim">{progress.language.toUpperCase()}</span>
          {isComplete && <span className="cs-tag cs-tag-ok">已完成</span>}
          <span className="font-mono text-[10px] text-text-muted">{progress.courseMode === 'coding' ? 'CODING' : 'TYPING'}</span>
        </div>
        <h3 className="text-[13.5px] font-semibold text-text-primary truncate">{progress.courseTitle}</h3>
      </div>

      <div className="min-w-0">
        <ProgressBar percent={progress.progressPercent} />
        <div className="flex items-center justify-between mt-1.5 font-mono text-[10.5px] text-text-muted">
          <span>{progress.completedSteps}/{progress.totalSteps} 步</span>
          {progress.timeSpentMinutes > 0 && <span>{progress.timeSpentMinutes} 分钟</span>}
          <span>{formatLastStudied(progress.lastStudiedAt)}</span>
        </div>
      </div>

      <span
        aria-hidden="true"
        className={`hidden md:inline-flex text-xs font-medium ${isComplete ? 'text-success-400' : 'text-text-secondary'} transition-transform group-hover:translate-x-0.5`}
      >
        →
      </span>
    </Link>
  );
}

// ==================== 语言分布环图 ====================

const LANG_DONUT_COLORS: Record<string, string> = {
  javascript: '#191817',
  typescript: '#57544E',
  python: '#96691B',
  java: '#B4532A',
  cpp: '#2F5D86',
  sql: '#15803D',
  vim: '#8A3656',
};

function LanguageDonut({ courseProgress }: { courseProgress: CourseProgressSummary[] }) {
  const data = useMemo(() => {
    const byLang: Record<string, number> = {};
    for (const p of courseProgress) {
      byLang[p.language] = (byLang[p.language] ?? 0) + Math.max(p.timeSpentMinutes, 0);
    }
    const total = Object.values(byLang).reduce((a, b) => a + b, 0);
    if (total === 0) return null;
    let acc = 0;
    const segs = Object.entries(byLang)
      .sort((a, b) => b[1] - a[1])
      .map(([lang, minutes]) => {
        const frac = minutes / total;
        const seg = { lang, frac, offset: acc, color: LANG_DONUT_COLORS[lang] ?? '#8B877F' };
        acc += frac;
        return seg;
      });
    return segs;
  }, [courseProgress]);

  if (!data) return <p className="text-xs text-text-muted">暂无训练分布，开始练习后生成</p>;
  const R = 15.9155; // 周长=100，方便按百分比绘制

  return (
    <div className="flex items-center gap-5">
      <svg viewBox="0 0 42 42" className="w-[92px] h-[92px] -rotate-90 flex-shrink-0">
        <circle cx="21" cy="21" r={R} fill="none" stroke="rgb(var(--c-surface3))" strokeWidth="5" />
        {data.map((s) => (
          <circle
            key={s.lang}
            cx="21"
            cy="21"
            r={R}
            fill="none"
            stroke={s.color}
            strokeWidth="5"
            strokeDasharray={`${s.frac * 100} ${100 - s.frac * 100}`}
            strokeDashoffset={-s.offset * 100}
          />
        ))}
      </svg>
      <div className="space-y-1.5 min-w-0 flex-1">
        {data.map((s) => (
          <div key={s.lang} className="flex items-center gap-2 font-mono text-[10.5px] text-text-secondary">
            <span className="w-2 h-2 rounded-[1px] flex-shrink-0" style={{ backgroundColor: s.color }} />
            <span className="uppercase truncate">{s.lang}</span>
            <span className="text-text-muted ml-auto tabular-nums">{Math.round(s.frac * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ==================== EmptyState ====================

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-6 text-center border border-dashed border-line-strong rounded-[2px]">
      <div className="lbl">NO RECORDS</div>
      <h3 className="mt-2 text-[17px] font-semibold text-text-primary">还没有训练记录</h3>
      <Link
        to="/courses?mode=typing"
        onClick={() => playSound('click')}
        className="cs-btn h-9 mt-5"
      >
        浏览训练 <span aria-hidden="true">→</span>
      </Link>
    </div>
  );
}

// ==================== UserCenterPage ====================

export function UserCenterPage() {
  const [summary, setSummary] = useState<UserLearningSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [weakTokenStats, setWeakTokenStats] = useState<WeakTokenStat[]>([]);
  const [recentChallenges, setRecentChallenges] = useState<ChallengeRunResult[]>([]);
  const [skillSummary, setSkillSummary] = useState<SkillKindSummary[]>([]);
  const [selectedLanguage, setSelectedLanguage] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<StatusFilter>('all');
  const displayName = useUserStore((s) => s.displayName);
  const growthSummary = useGrowthStore((s) => s.summary);
  const packGrowthMap = useGrowthStore((s) => s.packGrowth);
  const refreshSummary = useGrowthStore((s) => s.refreshSummary);

  useEffect(() => {
    loadSummary();
    refreshSummary();
    useGrowthStore.getState().refreshMultiplePackGrowth(DEFAULT_TRAINING_PACK_IDS);
    skillService.getSummary().then(setSkillSummary).catch(() => setSkillSummary([]));
  }, [refreshSummary]);

  const loadSummary = async () => {
    try {
      setLoading(true);

      // Web demo：进度来自 localStorage，弱点/挑战数据不可用
      if (!isTauri()) {
        setSummary(buildWebLearningSummary());
        setWeakTokenStats([]);
        setRecentChallenges([]);
        setLoading(false);
        return;
      }
      const data = await invoke<UserLearningSummary>('get_user_learning_summary');
      setSummary(data);
      const tokens = await invoke<WeakTokenStat[]>('get_weak_token_stats');
      setWeakTokenStats(tokens);
      const challenges = await challengeService.getRecentRuns(10);
      setRecentChallenges(challenges);
    } catch (err) {
      console.error('[UserCenter] Failed to load data:', err);
    } finally {
      setLoading(false);
    }
  };

  const courseProgress = summary?.courseProgress ?? [];

  const perf: PerformanceOverview = {
    totalTimeMin: growthSummary?.totalTimeMin ?? 0,
    completedSegments: growthSummary?.totalAttempts ?? 0,
    avgWpm: Math.round(growthSummary?.recentWpm ?? 0),
    avgAccuracy: Math.round(growthSummary?.recentAccuracy ?? 0),
    bestCombo: growthSummary?.bestCombo ?? 0,
    completedCourses: growthSummary?.completedCourses ?? 0,
    totalCourses: courseProgress.length,
    todayImproved: growthSummary?.todayImproved ?? false,
  };

  // 筛选
  const filteredProgress = courseProgress.filter((p) => {
    if (selectedLanguage !== 'all' && p.language !== selectedLanguage) return false;
    if (selectedStatus === 'in_progress') return p.progressPercent > 0 && p.progressPercent < 100;
    if (selectedStatus === 'completed') return p.progressPercent >= 100;
    return true;
  });

  // 各语言数量
  const langCounts: Record<string, number> = { all: courseProgress.length };
  for (const lang of LANGUAGES) {
    if (lang.value !== 'all') {
      langCounts[lang.value] = courseProgress.filter((p) => p.language === lang.value).length;
    }
  }

  // 推荐复刷的训练包（低熟练度）
  const suggestedPacks = useMemo(() => {
    return FEATURED_TRAINING_PACKS.filter((pack) => {
      const growth = packGrowthMap[pack.id];
      return !growth || (growth.masteryPercent ?? 0) < 50;
    }).slice(0, 2);
  }, [packGrowthMap]);

  const weakTokens = useMemo(() => {
    return weakTokenStats.slice(0, 6).map((item) => ({
      token: item.token,
      count: item.count,
    }));
  }, [weakTokenStats]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="flex flex-col items-center gap-3">
          <div className="w-6 h-6 border-2 border-line-strong border-t-text-primary rounded-full animate-spin" />
          <span className="lbl">LOADING · 加载中</span>
        </div>
      </div>
    );
  }

  const hasActivity = courseProgress.length > 0 || (growthSummary?.hasActivity ?? false);

  // 等级体系：每 20 个片段升一级
  const totalAttempts = growthSummary?.totalAttempts ?? 0;
  const level = Math.floor(totalAttempts / 20) + 1;
  const levelRemainder = totalAttempts % 20;
  const levelProgress = (levelRemainder / 20) * 100;

  // 连续训练天数（从最近学习记录推算）
  const trainedDays = new Set(
    courseProgress
      .filter((p) => p.lastStudiedAt)
      .map((p) => new Date(p.lastStudiedAt as string).toISOString().slice(0, 10)),
  );
  const streakCursor = new Date();
  if (!trainedDays.has(streakCursor.toISOString().slice(0, 10))) {
    streakCursor.setDate(streakCursor.getDate() - 1);
  }
  let streakDays = 0;
  for (;;) {
    if (trainedDays.has(streakCursor.toISOString().slice(0, 10))) {
      streakDays += 1;
      streakCursor.setDate(streakCursor.getDate() - 1);
    } else break;
  }

  const overviewStats: { label: string; value: string | number; tone?: string }[] = [
    { label: '训练分钟', value: perf.totalTimeMin },
    { label: '完成片段', value: perf.completedSegments },
    { label: '平均 WPM', value: perf.avgWpm || '--' },
    { label: '准确率', value: perf.avgAccuracy > 0 ? `${perf.avgAccuracy}%` : '--', tone: perf.avgAccuracy >= 95 ? 'text-success-400' : perf.avgAccuracy > 0 ? 'text-warning-400' : undefined },
    { label: '最佳 COMBO', value: `×${perf.bestCombo}`, tone: perf.bestCombo > 0 ? 'text-warning-400' : undefined },
    { label: '完成课程', value: `${perf.completedCourses}/${perf.totalCourses}` },
  ];

  // 侧栏目录（仅列出当前有内容的区块）
  const navItems: { id: string; label: string; en: string }[] = [];
  if (hasActivity) {
    navItems.push({ id: 'overview', label: '表现总览', en: 'OVERVIEW' });
    navItems.push({ id: 'dimensions', label: '五维能力', en: 'DIMENSIONS' });
  }
  if (hasActivity && (weakTokens.length > 0 || suggestedPacks.length > 0)) {
    navItems.push({ id: 'weak', label: '弱点与复刷', en: 'WEAK SPOTS' });
  }
  if (recentChallenges.length > 0) navItems.push({ id: 'challenges', label: '最近挑战', en: 'RECENT RUNS' });
  if (courseProgress.length > 0) navItems.push({ id: 'courses', label: '课程进度', en: 'COURSES' });
  navItems.push({ id: 'runtime', label: '运行环境', en: 'RUNTIME' });

  const jumpTo = (id: string) => {
    playSound('click');
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="h-full overflow-y-auto animate-fade-in">
      <PageShell className="py-8 pb-14">
        <PageHeader
          kicker="LEARNING CENTER · 学习档案"
          title="训练表现"
          back={false}
          actions={
            <Link to="/courses?mode=typing" onClick={() => playSound('click')} className="cs-link text-xs">
              去训练 →
            </Link>
          }
        />

        {/* 两栏：左档案栏（粘性） + 右主栏 */}
        <div className="grid lg:grid-cols-[280px_1fr] gap-8 lg:gap-10 items-start pt-8">

          {/* ===== 左：档案栏 ===== */}
          <aside className="lg:sticky lg:top-2 space-y-3">
            <div className="cs-card p-5">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-[2px] bg-text-primary text-bg-app flex items-center justify-center text-[18px] font-mono font-semibold flex-shrink-0">
                  {(displayName || 'C').slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-text-primary truncate">{displayName}</div>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="cs-tag cs-tag-solid">LV.{level}</span>
                    <span className="lbl">学习者</span>
                  </div>
                </div>
              </div>

              {hasActivity && (
                <>
                  <div className="mt-4 cs-progress">
                    <span style={{ width: `${levelProgress}%` }} />
                  </div>
                  <div className="mt-2 font-mono text-[10.5px] text-text-muted">
                    本级进度 {levelRemainder}/20 段 · 再练 {20 - levelRemainder} 段升级
                  </div>

                  <div className="mt-4 pt-4 border-t border-line grid grid-cols-2 gap-3">
                    <div>
                      <div className="font-mono text-[22px] font-semibold leading-none text-text-primary tabular-nums">
                        {streakDays}
                        <span className="ml-1 text-[11px] font-normal text-text-muted">天</span>
                      </div>
                      <div className="lbl mt-2">连续训练</div>
                    </div>
                    <div>
                      <div className="font-mono text-[22px] font-semibold leading-none text-text-primary tabular-nums">
                        {perf.completedCourses}
                        <span className="ml-1 text-[11px] font-normal text-text-muted">/ {perf.totalCourses}</span>
                      </div>
                      <div className="lbl mt-2">完成课程</div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* 目录 */}
            <nav className="cs-card px-4 py-2" aria-label="页面目录">
              {navItems.map((item, i) => (
                <button
                  key={item.id}
                  onClick={() => jumpTo(item.id)}
                  className="w-full flex items-center gap-3 py-2.5 border-b border-line last:border-b-0 text-left group"
                >
                  <span className="font-mono text-[10px] text-text-muted w-5 flex-shrink-0">{String(i + 1).padStart(2, '0')}</span>
                  <span className="text-[12.5px] text-text-secondary group-hover:text-text-primary transition-colors flex-1">{item.label}</span>
                  <span className="lbl hidden xl:inline">{item.en}</span>
                  <span aria-hidden="true" className="text-text-muted text-xs transition-transform group-hover:translate-x-0.5">→</span>
                </button>
              ))}
            </nav>
          </aside>

          {/* ===== 右：主内容 ===== */}
          <div className="min-w-0 space-y-6">

            {/* === 表现总览 === */}
            {hasActivity && (
              <section id="overview" className="cs-card overflow-hidden scroll-mt-4">
                <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-line">
                  <h2 className="lbl !text-text-primary">OVERVIEW · 表现总览</h2>
                  {perf.todayImproved && (
                    <span className="cs-tag cs-tag-ok">
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                      </svg>
                      今日有提升
                    </span>
                  )}
                </div>

                {/* 统计格 */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-px bg-line">
                  {overviewStats.map((s) => (
                    <div key={s.label} className="bg-bg-panel px-4 py-4">
                      <div className={`font-mono text-[22px] font-semibold leading-none tabular-nums tracking-[-0.01em] ${s.tone ?? 'text-text-primary'}`}>
                        {s.value}
                      </div>
                      <div className="lbl mt-2.5">{s.label}</div>
                    </div>
                  ))}
                </div>

                {/* 图表区：近 7 天趋势 + 语言分布环图 */}
                {courseProgress.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 border-t border-line md:divide-x md:divide-line">
                    <div className="p-5">
                      <div className="lbl mb-4">近 7 天活动 · LAST 7 DAYS</div>
                      <MiniTrend courseProgress={courseProgress} />
                    </div>
                    <div className="p-5 border-t md:border-t-0 border-line">
                      <div className="lbl mb-4">语言分布 · 按训练时长</div>
                      <LanguageDonut courseProgress={courseProgress} />
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* === 五维能力 === */}
            {hasActivity && (
              <section id="dimensions" className="cs-card p-5 scroll-mt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                  <h2 className="lbl !text-text-primary">FIVE DIMENSIONS · 五维能力</h2>
                </div>
                <div className="space-y-4">
                  {/* 手感：跟敲训练 */}
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-text-primary">手感</span>
                        <span className="text-[11px] text-text-muted truncate">跟敲练习 · 准确率</span>
                      </div>
                      <span className="font-mono text-[11px] text-text-secondary flex-shrink-0 tabular-nums">
                        {perf.completedSegments > 0 ? `${perf.avgAccuracy || 0}% · ${perf.completedSegments} 段` : '尚未训练'}
                      </span>
                    </div>
                    <div className="cs-progress">
                      <span style={{ width: `${Math.min(100, Math.max(0, perf.avgAccuracy || 0))}%` }} />
                    </div>
                  </div>
                  {SKILL_DIMENSIONS.map((dim) => {
                    const row = skillSummary.find((s) => s.kind === dim.kind);
                    const total = row?.total ?? 0;
                    const firstTry = row?.firstTry ?? 0;
                    const skipped = row?.skipped ?? 0;
                    const percent = total > 0 ? Math.round((firstTry / total) * 100) : 0;
                    return (
                      <div key={dim.kind}>
                        <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`font-semibold ${dim.text}`}>{dim.label}</span>
                            <span className="text-[11px] text-text-muted truncate">{dim.desc}</span>
                          </div>
                          <span className="font-mono text-[11px] text-text-secondary flex-shrink-0 tabular-nums">
                            {total > 0
                              ? `一次通过 ${firstTry}/${total}${skipped > 0 ? ` · 参考 ${skipped}` : ''}`
                              : '尚未训练'}
                          </span>
                        </div>
                        <div className="cs-progress">
                          <span className={dim.bar} style={{ width: `${percent}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
                {skillSummary.length === 0 && (
                  <p className="mt-4 text-[11px] text-text-muted">
                    完成对应步骤后累计一次通过率。
                  </p>
                )}
              </section>
            )}

            {/* === 弱点与建议 === */}
            {hasActivity && (weakTokens.length > 0 || suggestedPacks.length > 0) && (
              <div id="weak" className="grid grid-cols-1 md:grid-cols-2 gap-3 scroll-mt-4">
                {weakTokens.length > 0 && (
                  <section className="cs-card p-5">
                    <h3 className="lbl !text-warning-400 mb-3.5">WEAK SPOTS · 薄弱 TOKEN</h3>
                    <div className="grid grid-cols-2 gap-px bg-line border border-line">
                      {weakTokens.map((item) => (
                        <div key={item.token} className="flex items-center justify-between gap-2 bg-bg-panel px-3 py-2">
                          <code className="text-xs text-text-primary font-mono truncate">{item.token}</code>
                          <span className="font-mono text-[10.5px] text-warning-400 flex-shrink-0 tabular-nums">{item.count} 次</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {suggestedPacks.length > 0 && (
                  <section className="cs-card p-5">
                    <h3 className="lbl !text-text-primary mb-2">NEXT UP · 建议复刷</h3>
                    <div className="divide-y divide-line">
                      {suggestedPacks.map((pack) => (
                        <Link
                          key={pack.id}
                          to={`/learn/${pack.id}?mode=typing`}
                          onClick={() => playSound('click')}
                          className="group flex items-center justify-between gap-3 py-3"
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium text-text-primary truncate">{pack.title}</div>
                            <div className="font-mono text-[10.5px] text-text-muted mt-1">
                              {pack.patterns.length} 个模式 · {DIFFICULTY_LABELS[pack.difficulty].label}
                            </div>
                          </div>
                          <span className="text-xs font-medium text-text-primary flex-shrink-0 inline-flex items-center gap-1">
                            开始 <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
                          </span>
                        </Link>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* === 本地挑战纪录 === */}
            {recentChallenges.length > 0 && (
              <section id="challenges" className="cs-card p-5 scroll-mt-4">
                <h2 className="lbl !text-text-primary mb-2.5">RECENT RUNS · 最近挑战</h2>
                <div className="divide-y divide-line">
                  {recentChallenges.slice(0, 6).map((r) => (
                    <Link
                      key={r.id}
                      to={`/complete/${r.packId}?mode=typing&challenge=${r.challengeMode}&runId=${r.id}`}
                      onClick={() => playSound('click')}
                      className="group flex items-center justify-between gap-3 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="cs-tag cs-tag-dim flex-shrink-0">
                          {({ 'speed-30s': '30s', 'focus-3min': '3min', 'perfect-run': 'Perfect', 'combo-rush': 'Combo' } as Record<string, string>)[r.challengeMode]}
                        </span>
                        <span className="text-[13px] text-text-primary truncate">
                          {FEATURED_TRAINING_PACKS.find((p) => p.id === r.packId)?.title ?? r.packId}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 flex-shrink-0 font-mono text-[11px] tabular-nums">
                        <span className="font-semibold text-text-primary">{r.flowScore} FLOW</span>
                        <span className="text-text-muted hidden sm:inline">{r.wpm} WPM</span>
                        {r.isNewBest && <span className="cs-tag cs-tag-warn">新纪录</span>}
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* === 课程进度列表 === */}
            {courseProgress.length > 0 && (
              <section id="courses" className="scroll-mt-4">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-text-primary">
                    课程进度
                    <span className="ml-2 font-mono text-[11px] font-normal text-text-muted">{courseProgress.length} 门</span>
                  </h2>
                  <div className="inline-flex items-center border border-line-strong rounded-[2px] overflow-hidden bg-bg-panel">
                    {STATUS_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => { setSelectedStatus(opt.value); playSound('click'); }}
                        className={`px-3 py-1.5 text-[11px] leading-none transition-colors border-l border-line-strong first:border-l-0 ${
                          selectedStatus === opt.value
                            ? 'bg-text-primary text-bg-app font-medium'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 语言筛选 */}
                <div className="flex flex-wrap gap-1 mb-4">
                  {LANGUAGES.map((lang) =>
                    langCounts[lang.value] > 0 || lang.value === 'all' ? (
                      <button
                        key={lang.value}
                        onClick={() => { setSelectedLanguage(lang.value); playSound('click'); }}
                        className={`px-2 py-1 rounded-[2px] text-[11px] transition-colors ${
                          selectedLanguage === lang.value
                            ? 'bg-bg-elevated text-text-primary font-medium'
                            : 'text-text-secondary hover:bg-bg-surface hover:text-text-primary'
                        }`}
                      >
                        {lang.label}
                        {lang.value !== 'all' && <span className="ml-1 font-mono text-[10px] text-text-muted">{langCounts[lang.value] || 0}</span>}
                      </button>
                    ) : null,
                  )}
                </div>

                {filteredProgress.length === 0 ? (
                  <div className="text-center py-10 text-text-muted text-sm border border-dashed border-line rounded-[2px]">
                    该筛选条件下暂无课程
                  </div>
                ) : (
                  <div className="border border-line rounded-[2px] divide-y divide-line overflow-hidden">
                    {filteredProgress.map((progress) => (
                      <CourseProgressCard key={progress.courseId} progress={progress} />
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* 空状态 */}
            {!hasActivity && <EmptyState />}

            {/* 运行环境与编译器 */}
            <div id="runtime" className="scroll-mt-4">
              <ToolchainPanel />
            </div>

          </div>
        </div>
      </PageShell>
    </div>
  );
}
