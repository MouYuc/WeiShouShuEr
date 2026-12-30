import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { playSound } from '@/utils/soundEffects';
import { isTauri } from '@/services/env';
import { DIAGNOSTIC_DIMENSIONS, DIAGNOSTIC_QUESTIONS } from '@/data/diagnostic';
import {
  TRACK_INFO,
  clearDiagnosticResult,
  evaluateDiagnostic,
  loadDiagnosticResult,
  saveDiagnosticResult,
  type DiagnosticResult,
} from '@/utils/diagnostic';
import { PageShell, PageHeader } from '@/components/layout/PageShell';

type Phase = 'intro' | 'quiz' | 'result';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export function DiagnosticPage() {
  const saved = useMemo(() => loadDiagnosticResult(), []);
  const [phase, setPhase] = useState<Phase>(saved ? 'result' : 'intro');
  const [result, setResult] = useState<DiagnosticResult | null>(saved);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Array<number | null>>(() =>
    Array(DIAGNOSTIC_QUESTIONS.length).fill(null),
  );

  const total = DIAGNOSTIC_QUESTIONS.length;
  const question = DIAGNOSTIC_QUESTIONS[index];
  const answeredCount = answers.filter((a) => a !== null).length;
  const picked = answers[index];

  const startQuiz = () => {
    playSound('click');
    setAnswers(Array(total).fill(null));
    setIndex(0);
    setResult(null);
    setPhase('quiz');
  };

  const restart = () => {
    playSound('click');
    clearDiagnosticResult();
    startQuiz();
  };

  const selectOption = (optionIndex: number) => {
    playSound('click');
    setAnswers((prev) => {
      const next = [...prev];
      next[index] = optionIndex;
      return next;
    });
  };

  const goPrev = () => {
    if (index <= 0) return;
    playSound('click');
    setIndex(index - 1);
  };

  const goNext = () => {
    if (picked === null || picked === undefined) return;
    playSound('click');
    if (index < total - 1) {
      setIndex(index + 1);
      return;
    }
    const res = evaluateDiagnostic(answers);
    saveDiagnosticResult(res);
    setResult(res);
    setPhase('result');
    playSound('success');
  };

  // ==================== 介绍页 ====================
  if (phase === 'intro') {
    return (
      <div className="h-full overflow-y-auto bg-bg-app">
        <PageShell className="py-12 pb-16 animate-fade-in">
          <div className="grid lg:grid-cols-12 gap-10 xl:gap-14 items-start">

            {/* 左：主张 + 入口 */}
            <div className="lg:col-span-7">
              <div className="lbl">DIAGNOSTIC · 入学诊断</div>
              <h1 className="mt-3 text-[30px] md:text-[38px] font-semibold tracking-[-0.025em] leading-[1.18] text-text-primary">
                3 分钟，
                <br className="hidden sm:block" />
                找到你的起点。
              </h1>
              <p className="mt-5 max-w-[56ch] text-[14px] leading-7 text-text-secondary">
                20 道选择题测五个维度，给出适合你的起点轨道。
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button onClick={startQuiz} className="cs-btn h-10 px-5">
                  开始诊断（20 题）<span aria-hidden="true">→</span>
                </button>
                <Link to="/courses" onClick={() => playSound('click')} className="cs-btn-outline h-10 px-5">
                  直接逛课程
                </Link>
              </div>

              <div className="mt-10 pt-6 border-t border-line grid grid-cols-3 gap-4 max-w-md">
                <div>
                  <div className="font-mono text-[22px] font-semibold leading-none text-text-primary">20</div>
                  <div className="lbl mt-2">道选择题</div>
                </div>
                <div>
                  <div className="font-mono text-[22px] font-semibold leading-none text-text-primary">~3<span className="ml-0.5 text-xs font-normal text-text-muted">min</span></div>
                  <div className="lbl mt-2">预计用时</div>
                </div>
                <div>
                  <div className="font-mono text-[22px] font-semibold leading-none text-text-primary">2</div>
                  <div className="lbl mt-2">条起点轨道</div>
                </div>
              </div>
            </div>

            {/* 右：维度与轨道 */}
            <aside className="lg:col-span-5 space-y-3">
              <div className="cs-card p-5">
                <div className="lbl mb-3">五个维度 · FIVE DIMENSIONS</div>
                <ol className="divide-y divide-line border-t border-line">
                  {DIAGNOSTIC_DIMENSIONS.map((dim, i) => (
                    <li key={dim.key} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-[10.5px] text-text-muted flex-shrink-0">{String(i + 1).padStart(2, '0')}</span>
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-text-primary">{dim.label}</div>
                          <div className="text-[11px] text-text-muted mt-0.5 truncate">{dim.short}</div>
                        </div>
                      </div>
                      <span className="font-mono text-[10.5px] text-text-muted flex-shrink-0">4 题</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="cs-card p-5">
                <div className="lbl mb-3">两条起点轨道 · TRACKS</div>
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <span className="cs-tag cs-tag-solid flex-shrink-0">轨道 A</span>
                    <p className="text-xs leading-6 text-text-secondary">
                      <span className="text-text-primary font-medium">打基础轨道</span>
                      ：跟敲手感 → 逻辑重建（预测执行）→ 从零手写 → 代码审查。
                    </p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="cs-tag cs-tag-solid flex-shrink-0">轨道 B</span>
                    <p className="text-xs leading-6 text-text-secondary">
                      <span className="text-text-primary font-medium">脱拐实战轨道</span>
                      ：逻辑重建热身 → 从零手写 → 列表字典手写 → 代码审查 → 代码调优。
                    </p>
                  </div>
                </div>
                <p className="mt-4 pt-3.5 border-t border-line text-[11px] leading-5 text-text-muted">
                  结果仅保存在本机。
                </p>
              </div>
            </aside>
          </div>
        </PageShell>
      </div>
    );
  }

  // ==================== 答题页（居中专注模式） ====================
  if (phase === 'quiz' && question) {
    const dimMeta = DIAGNOSTIC_DIMENSIONS.find((d) => d.key === question.dimension);
    const progress = Math.round(((index + 1) / total) * 100);
    return (
      <div className="h-full overflow-y-auto bg-bg-app">
        <div className="max-w-[760px] mx-auto px-6 py-10 space-y-5 animate-fade-in">
          {/* 进度 */}
          <div>
            <div className="flex items-center justify-between gap-3 font-mono text-[10.5px] mb-2.5">
              <span className="text-text-primary tracking-[0.08em]">
                QUESTION <span className="tabular-nums">{String(index + 1).padStart(2, '0')}</span> / {String(total).padStart(2, '0')}
              </span>
              <span className="text-text-muted">已作答 {answeredCount} / {total}</span>
            </div>
            <div className="cs-progress">
              <span style={{ width: `${progress}%` }} />
            </div>
          </div>

          {/* 题目卡 */}
          <div className="cs-card p-6 md:p-7 space-y-5">
            <div className="flex items-center gap-2">
              {dimMeta && <span className="cs-tag cs-tag-solid">{dimMeta.label}</span>}
              <span className="font-mono text-[10.5px] text-text-muted">{question.id}</span>
            </div>

            <h2 className="text-[17px] md:text-[19px] font-semibold tracking-[-0.01em] text-text-primary leading-relaxed">
              {question.stem}
            </h2>

            {question.code && (
              <pre className="rounded-[2px] border border-line bg-bg-surface px-4 py-3.5 font-mono text-[12.5px] leading-[1.8] text-text-primary overflow-x-auto whitespace-pre">
                {question.code}
              </pre>
            )}

            <div className="space-y-2">
              {question.options.map((opt, i) => {
                const active = picked === i;
                return (
                  <button
                    key={i}
                    onClick={() => selectOption(i)}
                    className={`w-full text-left flex items-start gap-3 rounded-[2px] border px-4 py-3 transition-colors ${
                      active
                        ? 'border-text-primary bg-bg-surface'
                        : 'border-line bg-bg-panel hover:border-line-strong'
                    }`}
                  >
                    <span
                      className={`mt-0.5 h-5 w-5 rounded-[2px] flex items-center justify-center text-[10.5px] font-mono font-semibold flex-shrink-0 border ${
                        active
                          ? 'border-text-primary bg-text-primary text-bg-app'
                          : 'border-line-strong text-text-muted'
                      }`}
                    >
                      {OPTION_LETTERS[i] ?? i + 1}
                    </span>
                    <span className={`text-[13px] leading-relaxed whitespace-pre-wrap font-mono ${active ? 'text-text-primary' : 'text-text-secondary'}`}>{opt}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 操作 */}
          <div className="flex items-center justify-between gap-3">
            <button
              onClick={goPrev}
              disabled={index === 0}
              className="cs-btn-outline h-9 px-4 text-xs"
            >
              ← 上一题
            </button>
            <button
              onClick={goNext}
              disabled={picked === null || picked === undefined}
              className="cs-btn h-9 px-5 text-xs"
            >
              {index === total - 1 ? '查看诊断结果' : '下一题 →'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 结果页 ====================
  if (!result) {
    return (
      <div className="h-full flex items-center justify-center bg-bg-app">
        <button onClick={startQuiz} className="cs-btn h-10 px-5">开始诊断</button>
      </div>
    );
  }

  const trackInfo = TRACK_INFO[result.track];
  const totalQuestions = result.total || DIAGNOSTIC_QUESTIONS.length;
  const scorePercent = Math.round((result.score / totalQuestions) * 100);
  const tauri = isTauri();
  const firstStage = trackInfo.stages[0];
  const firstStageAccessible = firstStage && !(firstStage.mode === 'coding' && !tauri);

  return (
    <div className="h-full overflow-y-auto bg-bg-app">
      <PageShell className="py-8 pb-14 animate-fade-in">
        <PageHeader
          kicker="DIAGNOSTIC REPORT · 诊断结果"
          title="入学诊断结果"
          backTo="/courses"
          backLabel="返回课程"
          actions={<span className="font-mono text-[10.5px] text-text-muted">本机保存 · 可随时重测</span>}
        />

        <div className="grid lg:grid-cols-12 gap-6 lg:gap-8 items-start pt-7">

          {/* 左：成绩卡 + 操作（粘性） */}
          <aside className="lg:col-span-4 min-w-0">
            <div className="lg:sticky lg:top-2 space-y-3">
              <div className="cs-card p-6">
                <div className="lbl">SCORE · 答对题数</div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="font-mono text-[64px] font-semibold leading-none tracking-[-0.03em] text-text-primary tabular-nums">{result.score}</span>
                  <span className="font-mono text-[16px] text-text-muted">/ {totalQuestions}</span>
                </div>
                <div className="mt-4 pt-4 border-t border-line flex items-center justify-between">
                  <span className="lbl">正确率</span>
                  <span className="font-mono text-[20px] font-semibold text-text-primary tabular-nums">{scorePercent}%</span>
                </div>
                <div className="mt-3 cs-progress">
                  <span style={{ width: `${scorePercent}%` }} />
                </div>
                <div className="mt-4 pt-4 border-t border-line flex items-center justify-between gap-2">
                  <span className="lbl">推荐轨道</span>
                  <span className="cs-tag cs-tag-solid">轨道 {result.track} · {trackInfo.name}</span>
                </div>
              </div>

              <div className="cs-card p-5 space-y-2">
                {firstStageAccessible && (
                  <Link
                    to={`/learn/${firstStage.courseId}?mode=${firstStage.mode}`}
                    onClick={() => playSound('click')}
                    className="cs-btn h-9 w-full text-xs"
                  >
                    从第 1 步开始 <span aria-hidden="true">→</span>
                  </Link>
                )}
                <button onClick={restart} className="cs-btn-outline h-9 w-full text-xs">
                  重新诊断
                </button>
                <Link to="/courses" onClick={() => playSound('click')} className="cs-btn-outline h-9 w-full text-xs">
                  浏览全部课程
                </Link>
              </div>
            </div>
          </aside>

          {/* 右：维度 + 推荐轨道 */}
          <div className="lg:col-span-8 min-w-0 space-y-3">

            {/* 五个维度 */}
            <div className="cs-card p-5">
              <div className="lbl mb-4">五个维度 · DIMENSIONS</div>
              <div className="space-y-3.5">
                {DIAGNOSTIC_DIMENSIONS.map((dim) => {
                  const sc = result.byDimension[dim.key] ?? { correct: 0, total: 0 };
                  const pct = sc.total > 0 ? Math.round((sc.correct / sc.total) * 100) : 0;
                  return (
                    <div key={dim.key}>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-text-primary">{dim.label}</span>
                          <span className="font-mono text-[10px] text-text-muted">{dim.short}</span>
                        </div>
                        <span className="font-mono text-[11px] text-text-secondary tabular-nums">{sc.correct}/{sc.total}</span>
                      </div>
                      <div className="cs-progress">
                        <span style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 推荐轨道 */}
            <div className="cs-card p-6">
              <div className="flex items-center gap-2.5">
                <span className="cs-tag cs-tag-solid">轨道 {result.track}</span>
                <h2 className="text-[19px] font-semibold tracking-[-0.01em] text-text-primary">{trackInfo.name}</h2>
              </div>
              <p className="mt-2.5 text-[13px] font-medium text-text-primary">{trackInfo.tagline}</p>
              <p className="mt-1.5 text-xs text-text-secondary leading-6">{trackInfo.description}</p>

              <div className="mt-5 border-t border-line">
                {trackInfo.stages.map((stage, i) => {
                  const lockedInWeb = stage.mode === 'coding' && !tauri;
                  const inner = (
                    <>
                      <div className="flex items-start gap-4 min-w-0">
                        <span className="font-mono text-[11px] text-text-muted leading-5 flex-shrink-0 w-5">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <div className="min-w-0">
                          <div className="lbl">{stage.label}</div>
                          <div className="mt-0.5 text-[13.5px] font-semibold text-text-primary truncate">{stage.courseTitle}</div>
                          <div className="text-[11.5px] text-text-muted mt-1">{stage.reason}</div>
                        </div>
                      </div>
                      <span className={`text-xs flex-shrink-0 ml-3 mt-4 inline-flex items-center gap-1 ${lockedInWeb ? 'text-text-muted' : 'text-text-primary font-medium'}`}>
                        {lockedInWeb ? '桌面端可用' : '开始'}
                        {!lockedInWeb && <span aria-hidden="true">→</span>}
                      </span>
                    </>
                  );
                  return lockedInWeb ? (
                    <div
                      key={`${stage.courseId}-${i}`}
                      className="flex items-center justify-between border-b border-line last:border-b-0 py-3.5"
                    >
                      {inner}
                    </div>
                  ) : (
                    <Link
                      key={`${stage.courseId}-${i}`}
                      to={`/learn/${stage.courseId}?mode=${stage.mode}`}
                      onClick={() => playSound('click')}
                      className="group flex items-center justify-between border-b border-line last:border-b-0 py-3.5 px-2 -mx-2 transition-colors hover:bg-bg-surface/70"
                    >
                      {inner}
                    </Link>
                  );
                })}
              </div>
              {!tauri && (
                <p className="mt-3.5 text-[11px] text-text-muted">
                  浏览器演示模式：仅跟敲课程可直接体验，其余需桌面端。
                </p>
              )}
            </div>
          </div>
        </div>
      </PageShell>
    </div>
  );
}
