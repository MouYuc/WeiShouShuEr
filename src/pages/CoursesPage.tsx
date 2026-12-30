import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useCourseCatalogStore } from '@/stores/courseCatalogStore';
import { useCourseSessionStore } from '@/stores/courseSessionStore';
import { FEATURED_TRAINING_PACKS, DEFAULT_TRAINING_PACK_IDS } from '@/data/trainingPacks';
import { LanguageTile } from '@/components/LanguageIcon';
import { normalizeCourseMode, type CourseMode } from '@/services/courseService';
import { useDbCourseProgress } from '@/hooks/useDbCourseProgress';
import { ALL_CATEGORIES, COURSE_CATEGORY_LABELS, DIFFICULTY_LABELS, type CourseMetadata, type TrainingPack } from '@/types';
import { playSound } from '@/utils/soundEffects';
import { useGrowthStore } from '@/stores/growthStore';
import { PageShell, PageHeader, SectionHead } from '@/components/layout/PageShell';

const MODE_LABELS: Record<CourseMode, { title: string; subtitle: string }> = {
  coding: {
    title: '编程实战',
    subtitle: '补全 starter，运行并命中预期输出',
  },
  typing: {
    title: '训练包发现',
    subtitle: '',
  },
};

// 难度标签（纸面风格：墨色中性为主，极难用砖红、进阶用赭黄、入门用墨绿）
const DIFFICULTY_COLORS: Record<string, string> = {
  beginner: 'cs-tag cs-tag-ok',
  basic: 'cs-tag',
  intermediate: 'cs-tag',
  advanced: 'cs-tag cs-tag-warn',
  hell: 'cs-tag cs-tag-err',
};

const DIFFICULTY_ORDER: Record<string, number> = {
  beginner: 1, basic: 2, intermediate: 3, advanced: 4, hell: 5,
};

/** 训练包的领域分组：按 track 归并为四个方向（未列出的 track 落入"其他"） */
const PACK_TRACK_GROUPS: Array<{ label: string; tracks: string[] }> = [
  { label: '前端', tracks: ['前端高频代码手感', '前端与 Node 高频 loop'] },
  { label: '数据与脚本', tracks: ['数据查询高频模板', '脚本与数据处理肌肉记忆'] },
  { label: '后端', tracks: ['后端接口骨架'] },
  { label: '编辑器', tracks: ['编辑器动作爆点'] },
];

// 全部内容区:课程相关性分组顺序(course.json 的 group 字段;未标注的归「其他」兜底)
const COURSE_GROUP_ORDER = [
  '基础手感', '基础实战',
  '逻辑重建', '从零手写', '从零盖项目',
  'AI 代码审查',
  '代码调优',
  '算法训练', '算法实战',
  '真实项目连载', '真实项目切片', '应用小项目', '接口与 API', '文件与数据脚本',
  '集合与函数式', '面向对象', 'Spring 全家桶', 'React 进阶', 'AI 与 GPU',
  '后端实战', '全栈实战 · TypeScript 接口', '全栈实战 · 中间件与 HTTP', '全栈实战 · FastAPI', '全栈实战 · 后端与数据层', '全栈实战 · CI/CD 与 Nginx', '数据库', '编辑器',
  '我的导入项目',
];


// 侧栏筛选顺序（mockup 02 左栏）
const LANG_ORDER = ['javascript', 'typescript', 'python', 'java', 'sql', 'vim', 'cpp', 'devops'];
const LANG_LABELS: Record<string, string> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  python: 'Python',
  java: 'Java',
  sql: 'SQL',
  vim: 'Vim',
  cpp: 'C++',
};

// ==================== TrainingPackCard ====================

function TrainingPackCard({ pack, course }: { pack: TrainingPack; course?: CourseMetadata }) {
  const getCourseProgress = useCourseSessionStore((s) => s.getCourseProgress);
  const packGrowth = useGrowthStore((s) => s.packGrowth[pack.id]);
  const refreshPackGrowth = useGrowthStore((s) => s.refreshPackGrowth);

  useEffect(() => {
    refreshPackGrowth(pack.id);
  }, [pack.id, refreshPackGrowth]);

  const progress = getCourseProgress(pack.id);
  const completedCount = progress?.completedSteps?.length || 0;
  const stepCount = course?.stepsCount ?? 0;
  const masteryPercent = Math.round(Math.max(
    packGrowth?.masteryPercent ?? 0,
    stepCount > 0 ? Math.round((completedCount / stepCount) * 100) : 0,
  ));
  const hasPracticeStats = Boolean(packGrowth?.lastPracticedAt || (packGrowth?.bestWpm ?? 0) > 0 || (packGrowth?.bestCombo ?? 0) > 0 || completedCount > 0);
  const todayDelta = packGrowth?.todayDelta ?? 0;
  const todayDeltaLabel = todayDelta > 0
    ? `+${todayDelta}%`
    : hasPracticeStats
    ? '已训练'
    : '待训练';

  const challengeModes = [
    { mode: 'speed-30s' as const, label: '30s' },
    { mode: 'focus-3min' as const, label: '3min' },
    { mode: 'perfect-run' as const, label: 'Perfect' },
    { mode: 'combo-rush' as const, label: 'Combo' },
  ];

  const metrics: { label: string; value: string | number; tone: string }[] = [
    {
      label: '今日提升',
      value: todayDeltaLabel,
      tone: hasPracticeStats || todayDelta > 0 ? 'text-success-400' : 'text-text-muted',
    },
    { label: '熟练度', value: `${masteryPercent}%`, tone: 'text-text-primary' },
    {
      label: '最佳 WPM',
      value: (packGrowth?.bestWpm ?? 0) > 0 ? packGrowth?.bestWpm ?? '--' : '--',
      tone: (packGrowth?.bestWpm ?? 0) > 0 ? 'text-text-primary' : 'text-text-muted',
    },
    {
      label: '最佳 Combo',
      value: (packGrowth?.bestCombo ?? 0) > 0 ? `×${packGrowth?.bestCombo}` : '--',
      tone: (packGrowth?.bestCombo ?? 0) > 0 ? 'text-warning-400' : 'text-text-muted',
    },
  ];

  return (
    <div className="cs-card transition-colors hover:border-text-primary">
      <Link
        to={`/learn/${pack.id}?mode=typing`}
        onClick={() => playSound('click')}
        className="block p-5 pb-4"
      >
        {/* 头部 */}
        <div className="flex items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="cs-tag cs-tag-solid">训练包</span>
            <span className="lbl truncate">{pack.track}</span>
          </div>
          <span className={`${DIFFICULTY_COLORS[pack.difficulty] ?? 'cs-tag'} flex-shrink-0`}>
            {DIFFICULTY_LABELS[pack.difficulty].label}
          </span>
        </div>

        <h3 className="text-[15.5px] font-semibold tracking-[-0.01em] text-text-primary truncate">
          {pack.title}
        </h3>
        <p className="mt-1 text-xs text-text-muted truncate">
          {pack.patterns.map((p) => p.targetSkill).join(' · ')}
        </p>

        {/* 四项关键指标 */}
        <div className="mt-4 grid grid-cols-4 border border-line divide-x divide-line">
          {metrics.map((m) => (
            <div key={m.label} className="px-2.5 py-2.5 min-w-0">
              <div className={`font-mono text-[13px] font-semibold leading-none truncate ${m.tone}`}>
                {m.value}
              </div>
              <div className="mt-2 text-[10px] text-text-muted truncate">{m.label}</div>
            </div>
          ))}
        </div>

        {/* 底部元信息 */}
        <div className="mt-3 flex items-center gap-2.5 font-mono text-[10px] text-text-muted">
          <span className="uppercase">{pack.language}</span>
          <span className="text-line-strong">/</span>
          <span>{pack.patterns.length} 个模式</span>
          <span className="text-line-strong">/</span>
          <span>{pack.durationModes.join(' · ')}</span>
          {course && (
            <>
              <span className="text-line-strong">/</span>
              <span>{course.stepsCount} 段</span>
            </>
          )}
        </div>
      </Link>

      {/* 挑战入口 */}
      <div className="flex items-center gap-1.5 px-5 py-2.5 border-t border-line">
        <span className="lbl mr-1.5">挑战</span>
        {challengeModes.map(({ mode, label }) => (
          <Link
            key={mode}
            to={`/learn/${pack.id}?mode=typing&challenge=${mode}`}
            onClick={(e) => { e.stopPropagation(); playSound('click'); }}
            className="cs-tag cs-tag-dim transition-colors hover:border-text-primary hover:text-text-primary"
          >
            {label}
          </Link>
        ))}
      </div>
    </div>
  );
}

// ==================== CourseRow（行表式课程条目） ====================

function CourseRow({ course, mode, progress }: { course: CourseMetadata; mode: CourseMode; progress?: { completed: number; total: number; percent: number } }) {
  const completedCount = progress?.completed ?? 0;
  const totalSteps = progress?.total || course.stepsCount;
  const progressPercent = totalSteps > 0 ? Math.min(Math.round((completedCount / totalSteps) * 100), 100) : 0;
  const hasProgress = completedCount > 0;
  const isComplete = progressPercent >= 100;
  const status = statusOf(progressPercent);

  return (
    <Link
      to={`/learn/${course.id}?mode=${mode}${isComplete ? '&restart=1' : ''}`}
      onClick={() => playSound('click')}
      className="group grid grid-cols-[auto_1fr_auto] md:grid-cols-[auto_1fr_150px_auto] items-center gap-4 px-4 py-3.5 bg-bg-panel transition-colors hover:bg-bg-surface/70"
    >
      {/* 语言官方图标（devicon） */}
      <LanguageTile language={course.language} size={36} />

      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h3 className="text-[13.5px] font-semibold text-text-primary truncate">
            {course.title}
          </h3>
          <span className={`${DIFFICULTY_COLORS[course.difficulty] ?? 'cs-tag'} flex-shrink-0`}>
            {DIFFICULTY_LABELS[course.difficulty].label}
          </span>
          <span className={`${STATUS_TAG[status].classes} flex-shrink-0 md:hidden`}>
            {STATUS_TAG[status].label}
          </span>
        </div>
        <p className="text-xs text-text-muted truncate mt-0.5">{course.description}</p>
      </div>

      {/* 进度列（桌面端） */}
      <div className="hidden md:flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className={`${STATUS_TAG[status].classes}`}>
            {STATUS_TAG[status].label}
          </span>
          <span className="font-mono text-[10.5px] text-text-muted tabular-nums">
            {completedCount}/{totalSteps}
          </span>
        </div>
        <div className="cs-progress">
          <span
            className={isComplete ? '!bg-success-500' : ''}
            style={{ width: `${Math.min(progressPercent, 100)}%` }}
          />
        </div>
      </div>

      {/* 动作文案 */}
      <span className="flex items-center justify-end gap-1 text-xs font-medium text-text-primary whitespace-nowrap w-[76px]">
        <span className="hidden sm:inline">
          {isComplete ? '重新练习' : hasProgress ? '继续练习' : '开始练习'}
        </span>
        <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
      </span>
    </Link>
  );
}

// 侧栏筛选按钮样式
function sidebarBtn(active: boolean) {
  return `w-full flex items-center justify-between px-2.5 py-1.5 rounded-[2px] text-[12.5px] transition-colors ${
    active
      ? 'bg-bg-elevated text-text-primary font-medium'
      : 'text-text-secondary hover:bg-bg-surface hover:text-text-primary'
  }`;
}

function chipBtn(active: boolean) {
  return `px-2 py-1 rounded-[2px] text-[11px] transition-colors ${
    active
      ? 'bg-bg-elevated text-text-primary font-medium'
      : 'text-text-secondary hover:bg-bg-surface hover:text-text-primary'
  }`;
}

type StatusFilter = 'all' | 'not_started' | 'in_progress' | 'completed';

// 状态筛选 Tag（线框 3.3-B）
const STATUS_TAG: Record<string, { label: string; classes: string }> = {
  not_started: { label: '未开始', classes: 'cs-tag cs-tag-dim' },
  in_progress: { label: '学习中', classes: 'cs-tag cs-tag-solid' },
  completed: { label: '已完成', classes: 'cs-tag cs-tag-ok' },
};

function statusOf(progressPercent: number): Exclude<StatusFilter, 'all'> {
  if (progressPercent >= 100) return 'completed';
  if (progressPercent > 0) return 'in_progress';
  return 'not_started';
}

function GroupLabel({ label, count, unit }: { label: string; count?: number; unit?: string }) {
  return (
    <div className="flex items-center gap-2.5 mb-2">
      <h3 className="text-[12.5px] font-semibold text-text-primary">{label}</h3>
      {typeof count === 'number' && (
        <span className="font-mono text-[10px] text-text-muted">{count} {unit}</span>
      )}
      <span className="flex-1 h-px bg-line" />
    </div>
  );
}

// ==================== CoursesPage ====================

export function CoursesPage() {
  const [searchParams] = useSearchParams();
  const mode = normalizeCourseMode(searchParams.get('mode'));
  const modeLabel = MODE_LABELS[mode];
  const isCodingMode = mode === 'coding';

  const {
    courses,
    loadCourses,
    selectedCategory,
    selectedLanguage,
    selectedDifficulty,
    setCategory,
    setLanguage,
    setDifficulty,
  } = useCourseCatalogStore();

  useEffect(() => {
    loadCourses(mode);
  }, [loadCourses, mode]);

  useEffect(() => {
    if (!isCodingMode) {
      useGrowthStore.getState().refreshMultiplePackGrowth(DEFAULT_TRAINING_PACK_IDS);
    }
  }, [isCodingMode]);

  const filteredCourses = courses.filter((c) => {
    const matchCat = selectedCategory === 'all' || c.category === selectedCategory;
    const matchLang = selectedLanguage === 'all' || c.language === selectedLanguage;
    const matchDiff = selectedDifficulty === 'all' || c.difficulty === selectedDifficulty;
    return matchCat && matchLang && matchDiff;
  });

  const displayCourses =
    filteredCourses.length > 0 || (selectedCategory === 'all' && selectedLanguage === 'all' && selectedDifficulty === 'all')
      ? filteredCourses
      : courses;

  const trainingPackIdSet = new Set(DEFAULT_TRAINING_PACK_IDS);
  const displayCourseList = displayCourses.filter((course) => !trainingPackIdSet.has(course.id));

  const sortedCourses = [...displayCourseList].sort((a, b) => {
    const orderA = DIFFICULTY_ORDER[a.difficulty] || 0;
    const orderB = DIFFICULTY_ORDER[b.difficulty] || 0;
    return orderA - orderB;
  });

  const courseById = new Map(courses.map((course) => [course.id, course]));
  // 编程实战模式下不展示跟敲训练包（它们是 typing 专属内容）
  const visibleTrainingPacks = isCodingMode
    ? []
    : FEATURED_TRAINING_PACKS.filter((pack) => {
        const matchLang = selectedLanguage === 'all' || pack.language === selectedLanguage;
        const matchDiff = selectedDifficulty === 'all' || pack.difficulty === selectedDifficulty;
        const matchCat = selectedCategory === 'all' || courseById.get(pack.id)?.category === selectedCategory;
        return matchLang && matchDiff && matchCat;
      });

  // 侧栏语言计数（基于完整课程目录）
  const langCounts: Record<string, number> = {};
  for (const c of courses) {
    langCounts[c.language] = (langCounts[c.language] ?? 0) + 1;
  }

  // 状态筛选 + 搜索
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');
  const dbProgress = useDbCourseProgress(!isCodingMode);
  const getCourseProgress = useCourseSessionStore((s) => s.getCourseProgress);

  // DB 真实进度 + 会话进度合并（取完成数较大的一方）
  const mergedProgress: Record<string, { completed: number; total: number; percent: number }> = {};
  const putProgress = (id: string, total: number, completed: number) => {
    const cur = mergedProgress[id];
    if (!cur || completed > cur.completed) {
      mergedProgress[id] = { completed, total, percent: total > 0 ? Math.min(Math.round((completed / total) * 100), 100) : 0 };
    }
  };
  for (const c of courses) putProgress(c.id, c.stepsCount, 0);
  for (const [id, p] of Object.entries(dbProgress)) putProgress(id, p.totalSteps, p.completedSteps);
  for (const c of courses) {
    const s = getCourseProgress(c.id);
    if (s) putProgress(c.id, c.stepsCount, s.completedSteps?.length ?? 0);
  }

  const packStatus = new Map(visibleTrainingPacks.map((pack) => {
    const pct = mergedProgress[pack.id]?.percent ?? 0;
    return [pack.id, statusOf(pct)] as const;
  }));
  const courseStatus = new Map(sortedCourses.map((course) => [course.id, statusOf(mergedProgress[course.id]?.percent ?? 0)] as const));

  const matchStatus = (id: string, map: Map<string, Exclude<StatusFilter, 'all'>>) =>
    statusFilter === 'all' || map.get(id) === statusFilter;
  const matchQuery = (...fields: (string | undefined)[]) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return fields.some((f) => (f ?? '').toLowerCase().includes(q));
  };

  const filteredPacks = visibleTrainingPacks.filter(
    (pack) => matchStatus(pack.id, packStatus) && matchQuery(pack.title, courseById.get(pack.id)?.description),
  );
  const statusFilteredCourses = sortedCourses.filter(
    (course) => matchStatus(course.id, courseStatus) && matchQuery(course.title, course.description),
  );

  // 进行中课程默认排前
  const STATUS_ORDER: Record<string, number> = { in_progress: 0, not_started: 1, completed: 2 };
  const sortedFilteredCourses = [...statusFilteredCourses].sort((a, b) => {
    const statusDiff = (STATUS_ORDER[courseStatus.get(a.id) ?? 'not_started'] ?? 1) - (STATUS_ORDER[courseStatus.get(b.id) ?? 'not_started'] ?? 1);
    return statusDiff;
  });

  // 按相关性聚合分组(course.json 的 group 字段;组内进行中优先,再按 groupIndex 排)
  const groupedCourses: Array<{ label: string; items: typeof sortedFilteredCourses }> = (() => {
    const byGroup = new Map<string, typeof sortedFilteredCourses>();
    for (const c of sortedFilteredCourses) {
      const g = c.group?.trim() || '其他';
      const arr = byGroup.get(g);
      if (arr) arr.push(c);
      else byGroup.set(g, [c]);
    }
    const rank = (label: string) => {
      const i = COURSE_GROUP_ORDER.indexOf(label);
      return i === -1 ? COURSE_GROUP_ORDER.length : i;
    };
    const statusRank = (id: string) => STATUS_ORDER[courseStatus.get(id) ?? 'not_started'] ?? 1;
    const out: Array<{ label: string; items: typeof sortedFilteredCourses }> = [];
    for (const label of [...byGroup.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'zh'))) {
      const items = byGroup.get(label)!;
      items.sort((a, b) => statusRank(a.id) - statusRank(b.id) || (a.groupIndex ?? 999) - (b.groupIndex ?? 999));
      out.push({ label, items });
    }
    return out;
  })();

  const visibleResultCount = filteredPacks.length + sortedFilteredCourses.length;

  // 移动端：筛选栏默认折叠为一行“筛选”；桌面端（≥1024px）常开展示
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches,
  );
  const [filtersOpen, setFiltersOpen] = useState(isDesktop);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    if (isDesktop) setFiltersOpen(true);
  }, [isDesktop]);
  const activeFilterCount =
    (selectedLanguage !== 'all' ? 1 : 0) +
    (selectedDifficulty !== 'all' ? 1 : 0) +
    (selectedCategory !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0);

  return (
    <div className="h-full overflow-y-auto animate-fade-in">
      <PageShell className="py-8 pb-14">
        <PageHeader
          kicker={`COURSE LIBRARY · 共 ${visibleResultCount} 个内容`}
          title={modeLabel.title}
          description={modeLabel.subtitle}
          actions={
            <div className="relative">
              <svg className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索课程…"
                className="cs-input w-52 pl-8 pr-3 text-xs"
              />
            </div>
          }
        />

        <div className="grid lg:grid-cols-[210px_1fr] gap-8 lg:gap-10 items-start pt-7">
          {/* 左侧筛选栏（桌面粘性；移动端折叠为一行） */}
          <aside className="w-full lg:sticky lg:top-2">
            <details
              open={filtersOpen}
              onToggle={(e) => {
                if (!isDesktop) setFiltersOpen(e.currentTarget.open);
              }}
              className="group"
            >
              <summary className="lg:hidden flex items-center justify-between gap-2 cs-card px-3.5 py-3 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
                <span className="lbl">筛选 · FILTERS</span>
                <span className="font-mono text-[10px] text-text-muted">
                  {activeFilterCount > 0 ? `已选 ${activeFilterCount} 项` : '全部'}
                  <span aria-hidden="true" className="inline-block ml-1.5 transition-transform group-open:rotate-180">▾</span>
                </span>
              </summary>
              <div className="space-y-5 pt-5 lg:pt-0 lg:space-y-6">
            <div>
              <h3 className="lbl mb-2">模式 · MODE</h3>
              <div className="space-y-0.5">
                <Link to="/courses?mode=typing" className={sidebarBtn(!isCodingMode)}>
                  <span>跟敲模式</span>
                  {!isCodingMode && <span className="font-mono text-[10px] text-text-muted">01</span>}
                </Link>
                <Link to="/courses?mode=coding" className={sidebarBtn(isCodingMode)}>
                  <span>编程实战</span>
                  {isCodingMode && <span className="font-mono text-[10px] text-text-muted">02</span>}
                </Link>
              </div>
            </div>

            <div>
              <h3 className="lbl mb-2">语言 · LANGUAGE</h3>
              <div className="flex lg:flex-col flex-wrap gap-0.5">
                <button
                  onClick={() => { setLanguage('all'); playSound('click'); }}
                  className={sidebarBtn(selectedLanguage === 'all')}
                >
                  <span>全部</span>
                  <span className="font-mono text-[10.5px] text-text-muted">{courses.length}</span>
                </button>
                {LANG_ORDER.filter((lang) => (langCounts[lang] ?? 0) > 0).map((lang) => (
                  <button
                    key={lang}
                    onClick={() => { setLanguage(lang); playSound('click'); }}
                    className={sidebarBtn(selectedLanguage === lang)}
                  >
                    <span>{LANG_LABELS[lang]}</span>
                    <span className="font-mono text-[10.5px] text-text-muted">{langCounts[lang]}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="lbl mb-2">难度 · LEVEL</h3>
              <div className="flex flex-wrap gap-1">
                <button onClick={() => { setDifficulty('all'); playSound('click'); }} className={chipBtn(selectedDifficulty === 'all')}>
                  全部
                </button>
                {(Object.keys(DIFFICULTY_ORDER) as (keyof typeof DIFFICULTY_LABELS)[]).map((diff) => (
                  <button key={diff} onClick={() => { setDifficulty(diff); playSound('click'); }} className={chipBtn(selectedDifficulty === diff)}>
                    {DIFFICULTY_LABELS[diff].label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="lbl mb-2">状态 · STATUS</h3>
              <div className="flex flex-wrap gap-1">
                {([['all', '全部'], ['not_started', '未开始'], ['in_progress', '学习中'], ['completed', '已完成']] as [StatusFilter, string][]).map(
                  ([value, label]) => (
                    <button key={value} onClick={() => { setStatusFilter(value); playSound('click'); }} className={chipBtn(statusFilter === value)}>
                      {label}
                    </button>
                  ),
                )}
              </div>
            </div>

            <div>
              <h3 className="lbl mb-2">分类 · TRACK</h3>
              <div className="flex flex-wrap gap-1">
                <button onClick={() => { setCategory('all'); playSound('click'); }} className={chipBtn(selectedCategory === 'all')}>
                  全部
                </button>
                {ALL_CATEGORIES.map((cat) => (
                  <button key={cat} onClick={() => { setCategory(cat); playSound('click'); }} className={chipBtn(selectedCategory === cat)}>
                    {COURSE_CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>
            </div>
              </div>
            </details>
          </aside>

          {/* 主内容列 */}
          <div className="min-w-0 space-y-10">

            {/* === 入学诊断入口 === */}
            <Link
              to="/diagnostic"
              onClick={() => playSound('click')}
              className="group flex items-center justify-between gap-4 cs-card px-4 py-3.5 transition-colors hover:border-text-primary"
            >
              <div className="flex items-center gap-4 min-w-0">
                <span className="font-mono text-[11px] text-text-muted flex-shrink-0">00</span>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-text-primary">不知道从哪门课开始？</div>
                  <div className="text-xs text-text-muted mt-0.5">20 题 · 约 3 分钟 · 推荐起点轨道</div>
                </div>
              </div>
              <span className="flex-shrink-0 inline-flex items-center gap-1 text-xs font-medium text-text-primary whitespace-nowrap">
                开始诊断
                <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
              </span>
            </Link>

            {/* === 训练包（置顶，按领域分组）=== */}
            {filteredPacks.length > 0 && (
              <section>
                <SectionHead
                  index="01"
                  kicker="TRAINING PACKS"
                  title="推荐训练包"
                />
                {PACK_TRACK_GROUPS.map(({ label, tracks }) => {
                  const groupPacks = filteredPacks.filter((pack) => tracks.includes(pack.track));
                  if (groupPacks.length === 0) return null;
                  return (
                    <div key={label} className="mb-6 last:mb-0">
                      <GroupLabel label={label} count={groupPacks.length} unit="个" />
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {groupPacks.map((pack) => (
                          <TrainingPackCard
                            key={pack.id}
                            pack={pack}
                            course={courseById.get(pack.id)}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
                {(() => {
                  // 兜底：未归入任何分组的 track
                  const known = new Set(PACK_TRACK_GROUPS.flatMap((g) => g.tracks));
                  const others = filteredPacks.filter((pack) => !known.has(pack.track));
                  if (others.length === 0) return null;
                  return (
                    <div className="mb-6 last:mb-0">
                      <GroupLabel label="其他" count={others.length} unit="个" />
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {others.map((pack) => (
                          <TrainingPackCard
                            key={pack.id}
                            pack={pack}
                            course={courseById.get(pack.id)}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </section>
            )}

            {/* === 全部内容（行表式列表，按相关性分组）=== */}
            {sortedFilteredCourses.length > 0 && (
              <section>
                <SectionHead
                  index="02"
                  kicker="ALL COURSES"
                  title="全部内容"
                  description={`${sortedFilteredCourses.length} 门课程${selectedCategory !== 'all' ? ` · ${COURSE_CATEGORY_LABELS[selectedCategory]}` : ''}${selectedDifficulty !== 'all' ? ` · ${DIFFICULTY_LABELS[selectedDifficulty].label}` : ''}`}
                />
                {groupedCourses.map(({ label, items }) => (
                  <div key={label} className="mb-7 last:mb-0">
                    <GroupLabel label={label} count={items.length} unit="门" />
                    <div className="border border-line rounded-[2px] divide-y divide-line overflow-hidden">
                      {items.map((course) => (
                        <CourseRow key={course.id} course={course} mode={mode} progress={mergedProgress[course.id]} />
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )}

            {/* 空状态 */}
            {filteredPacks.length === 0 && sortedFilteredCourses.length === 0 && (
              <div className="text-center py-16 border border-dashed border-line-strong rounded-[2px]">
                <div className="lbl">NO RESULT</div>
                <p className="mt-2 text-sm text-text-secondary">
                  {query.trim() || selectedCategory !== 'all' || selectedDifficulty !== 'all' || selectedLanguage !== 'all' || statusFilter !== 'all'
                    ? '没有匹配的训练内容，试试调整筛选或搜索词'
                    : '暂无训练内容，敬请期待更多内容'}
                </p>
              </div>
            )}
          </div>
        </div>
      </PageShell>
    </div>
  );
}
