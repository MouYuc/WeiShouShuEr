import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { useTypingStatsStore } from '@/stores/typingStatsStore';
import { useComboStore } from '@/stores/comboStore';
import { useCourseSessionStore } from '@/stores/courseSessionStore';
import { normalizeCourseMode } from '@/services/courseService';
import { playSound, initSound } from '@/utils/soundEffects';
import { useGrowthStore } from '@/stores/growthStore';
import { useChallengeStore } from '@/stores/challengeStore';
import { challengeService } from '@/services/challengeService';
import { ShareCard } from '@/components/learn/ShareCard';
import { PageShell, PageHeader } from '@/components/layout/PageShell';
import type { ChallengeMode, ChallengeRunResult, WeakTokenStat } from '@/types';

function buildQuery(modeParam: string | null, restart = false, challenge?: string | null) {
  const params = new URLSearchParams();
  if (modeParam) params.set('mode', normalizeCourseMode(modeParam));
  if (restart) params.set('restart', '1');
  if (challenge) params.set('challenge', challenge);
  const query = params.toString();
  return query ? `?${query}` : '';
}

function ResultStat({
  label,
  value,
  tone = 'text-text-primary',
  sub,
  delta,
}: {
  label: string;
  value: string | number;
  tone?: string;
  sub?: string;
  delta?: number;
}) {
  return (
    <div className="bg-bg-panel p-4 sm:p-5 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="lbl">{label}</span>
        {typeof delta === 'number' && delta > 0 && (
          <span className="font-mono text-[10.5px] font-semibold text-success-400">▲ +{delta}</span>
        )}
      </div>
      <div className={`mt-3 font-mono text-[28px] sm:text-[32px] font-semibold leading-none tabular-nums tracking-[-0.02em] ${tone}`}>
        {value}
      </div>
      {sub && <div className="mt-2.5 text-[11px] text-text-muted font-mono">{sub}</div>}
    </div>
  );
}

const CHALLENGE_LABELS: Record<string, string> = {
  'speed-30s': '30秒极速',
  'focus-3min': '3分钟训练',
  'perfect-run': 'Perfect Run',
  'combo-rush': 'Combo Rush',
};

export function CompletePage() {
  const { courseId } = useParams<{ courseId: string }>();
  const [searchParams] = useSearchParams();
  const modeParam = searchParams.get('mode');
  const challengeParam = searchParams.get('challenge') as ChallengeMode | null;
  const runIdParam = searchParams.get('runId');
  const coursesQuery = buildQuery(modeParam);
  const restartQuery = buildQuery(modeParam, true, challengeParam);
  const typingStats = useTypingStatsStore((s) => s.typingStats);
  const { maxCombo } = useComboStore();
  const currentCourse = useCourseSessionStore((s) => s.currentCourse);
  const [showContent, setShowContent] = useState(false);
  const latestResult = useChallengeStore((s) => s.latestResult);

  // Load challenge run result
  const [challengeResult, setChallengeResult] = useState<ChallengeRunResult | null>(latestResult);
  const [leaderboard, setLeaderboard] = useState<ChallengeRunResult[]>([]);

  const isChallenge = Boolean(challengeParam);

  useEffect(() => {
    try { initSound(); } catch (_) { /* ignore */ }
    playSound('complete');

    const timer = setTimeout(() => setShowContent(true), 120);
    return () => clearTimeout(timer);
  }, []);

  // Load challenge data
  useEffect(() => {
    if (!isChallenge || !courseId || !challengeParam) return;

    // Try store first, then load by runId
    const stored = useChallengeStore.getState().latestResult;
    if (stored && stored.challengeMode === challengeParam && stored.packId === courseId) {
      setChallengeResult(stored);
    } else if (runIdParam) {
      challengeService.getRun(Number(runIdParam)).then((run) => {
        if (run && run.challengeMode === challengeParam && run.packId === courseId) {
          setChallengeResult(run);
        }
      });
    }

    // Load leaderboard
    challengeService.getLeaderboard(courseId, challengeParam, 5).then(setLeaderboard);
    // Refresh best
    useChallengeStore.getState().refreshBest(courseId, challengeParam);
  }, [isChallenge, courseId, challengeParam, runIdParam]);

  const trainingStats = useGrowthStore((s) => (courseId ? s.packGrowth[courseId] : null));

  useEffect(() => {
    if (courseId) {
      useGrowthStore.getState().refreshPackGrowth(courseId);
    }
  }, [courseId]);

  const flowScore = isChallenge && challengeResult
    ? challengeResult.flowScore
    : Math.max(
        0,
        Math.round((typingStats.wpm * typingStats.accuracy) / 100 + maxCombo * 0.4 - typingStats.errors * 1.5 + ((typingStats.backspaces === 0 && typingStats.errors === 0) ? 8 : 0)),
      );
  const hasTypingResult = isChallenge ? Boolean(challengeResult) : typingStats.totalKeystrokes > 0;
  const isBestWpm =
    hasTypingResult && trainingStats?.bestWpm ? typingStats.wpm >= trainingStats.bestWpm : false;
  const isBestCombo =
    isChallenge ? (challengeResult?.isNewBest ?? false) : (maxCombo > 0 && trainingStats?.bestCombo ? maxCombo >= trainingStats.bestCombo : false);
  const isBestFlowScore =
    hasTypingResult && trainingStats?.bestFlowScore ? flowScore >= trainingStats.bestFlowScore : false;
  const hasRecord = challengeResult?.isNewBest || (!isChallenge && (isBestWpm || isBestCombo || isBestFlowScore));
  const isTopTen = challengeResult?.isTopTen ?? false;

  const resultWpm = isChallenge && challengeResult ? challengeResult.wpm : typingStats.wpm;
  const resultAccuracy = isChallenge && challengeResult ? challengeResult.accuracy : typingStats.accuracy;
  const resultMaxCombo = isChallenge && challengeResult ? challengeResult.maxCombo : maxCombo;
  const otherModes: ChallengeMode[] = (['speed-30s', 'focus-3min', 'perfect-run', 'combo-rush'] as ChallengeMode[])
    .filter((m) => m !== challengeParam);

  // 本轮弱点：挑战用本局 weakTokens，普通训练用全局弱点统计
  const [globalWeakTokens, setGlobalWeakTokens] = useState<WeakTokenStat[]>([]);
  useEffect(() => {
    if (isChallenge) return;
    invoke<WeakTokenStat[]>('get_weak_token_stats')
      .then((tokens) => setGlobalWeakTokens(tokens))
      .catch(() => setGlobalWeakTokens([]));
  }, [isChallenge]);

  const weakList: { token: string; count: number }[] = isChallenge
    ? (challengeResult?.weakTokens ?? []).slice(0, 4).map((t) => ({ token: t, count: 0 }))
    : globalWeakTokens.slice(0, 4).map((w) => ({ token: w.token, count: w.count }));

  // 本轮亮点
  const highlights: string[] = [];
  if (hasTypingResult) {
    if (resultAccuracy >= 95) highlights.push(`准确率 ${resultAccuracy}%`);
    if (resultMaxCombo >= 20) highlights.push(`最高连击 ×${resultMaxCombo}`);
    if (!isChallenge && typingStats.backspaces === 0 && typingStats.errors === 0) highlights.push('零退格 · 零错误');
    if (isBestWpm || isBestFlowScore || challengeResult?.isNewBest) highlights.push('刷新个人最佳');
    if (highlights.length === 0) highlights.push('完成本轮训练');
  }

  // 新纪录礼花（纸面色系：墨色 / 墨绿 / 赭黄）
  const confettiPieces = useMemo(() => {
    if (!hasRecord) return [];
    const colors = ['#191817', '#15803D', '#96691B', '#C9C6BE'];
    return Array.from({ length: 20 }, (_, i) => ({
      id: i,
      left: Math.round(Math.random() * 96),
      dx: Math.round(Math.random() * 120 - 60),
      dy: Math.round(260 + Math.random() * 140),
      rot: Math.round(360 + Math.random() * 540),
      dur: (1.1 + Math.random() * 0.9).toFixed(2),
      delay: (Math.random() * 0.6).toFixed(2),
      color: colors[i % colors.length],
      w: Math.round(4 + Math.random() * 3),
      h: Math.round(6 + Math.random() * 5),
    }));
  }, [hasRecord]);

  const recordLabel = challengeResult?.isNewBest
    ? '新纪录！'
    : isBestWpm && isBestFlowScore ? 'WPM 和 Flow 新纪录'
    : isBestWpm && isBestCombo ? 'WPM 和 Combo 新纪录'
    : isBestFlowScore && isBestCombo ? 'Flow 和 Combo 新纪录'
    : isBestWpm ? 'WPM 新纪录'
    : isBestFlowScore ? 'Flow 新纪录'
    : 'Combo 新纪录';

  return (
    <div className="min-h-full bg-bg-app">
      <PageShell className="py-8 pb-14">
        <div className={showContent ? 'animate-slide-up-fade' : 'opacity-0'}>

          <PageHeader
            kicker="SESSION REPORT · 训练结算"
            title={isChallenge ? '挑战完成' : '训练完成'}
            description={
              <>
                {currentCourse?.title ?? '训练包'}
                {isChallenge && <> · {CHALLENGE_LABELS[challengeParam!]}</>}
              </>
            }
          />

          <div className="grid lg:grid-cols-12 gap-6 lg:gap-8 items-start pt-7">

            {/* ===== 左：结算主栏（8 列） ===== */}
            <div className="lg:col-span-8 min-w-0 space-y-3">

              {/* 结算主卡 */}
              <div className="relative cs-card overflow-hidden grid grid-cols-1 md:grid-cols-[1fr_1fr]">
                {/* 主结果 */}
                <div className="relative p-6 sm:p-7 flex flex-col justify-center">
                  <span className="result-sweep" />
                  <div className="flex items-center gap-2 mb-4">
                    {isChallenge ? (
                      <span className="cs-tag cs-tag-solid">{CHALLENGE_LABELS[challengeParam!]}</span>
                    ) : (
                      <span className="cs-tag cs-tag-ok">已完成</span>
                    )}
                    <span className="font-mono text-[10.5px] text-text-muted truncate">
                      {isChallenge ? 'CHALLENGE RUN' : 'TYPING SESSION'}
                    </span>
                  </div>

                  {isChallenge ? (
                    <>
                      <div className="lbl">FLOW SCORE</div>
                      <div className="mt-2 font-mono text-[60px] sm:text-[68px] font-semibold leading-none tracking-[-0.03em] text-text-primary tabular-nums">
                        {flowScore}
                      </div>
                    </>
                  ) : (
                    <p className="text-[26px] sm:text-[30px] font-semibold tracking-[-0.02em] leading-tight text-text-primary">
                      训练已完成
                    </p>
                  )}

                  {(hasRecord || isTopTen) && (
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      {hasRecord && (
                        <span className="cs-tag cs-tag-warn font-semibold tracking-[0.04em]">
                          <svg className="h-3 w-3 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                          </svg>
                          {recordLabel}
                        </span>
                      )}
                      {isTopTen && (
                        <span className="cs-tag cs-tag-dim">
                          进入 TOP 10{challengeResult?.rank && ` · 第 ${challengeResult.rank} 名`}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* 四项指标 */}
                <div className="grid grid-cols-2 gap-px bg-line border-t md:border-t-0 md:border-l border-line">
                  <ResultStat
                    label="WPM"
                    value={hasTypingResult ? resultWpm : '--'}
                    tone={isBestWpm ? 'text-warning-400' : 'text-text-primary'}
                    delta={hasTypingResult && trainingStats?.bestWpm ? resultWpm - trainingStats.bestWpm : undefined}
                    sub={trainingStats?.bestWpm ? `最佳 ${trainingStats.bestWpm}` : '待记录'}
                  />
                  <ResultStat
                    label="准确率 ACC"
                    value={hasTypingResult ? `${resultAccuracy}%` : '--'}
                    tone={resultAccuracy >= 95 ? 'text-success-400' : resultAccuracy > 0 ? 'text-warning-400' : 'text-text-primary'}
                    sub={isChallenge ? `${challengeResult?.charsTyped ?? 0} 字符` : hasTypingResult ? `${typingStats.totalKeystrokes} 键` : '未记录'}
                  />
                  <ResultStat
                    label="MAX COMBO"
                    value={resultMaxCombo > 0 ? `×${resultMaxCombo}` : '--'}
                    tone={isBestCombo ? 'text-warning-400' : 'text-text-primary'}
                    delta={resultMaxCombo > 0 && trainingStats?.bestCombo ? resultMaxCombo - trainingStats.bestCombo : undefined}
                    sub={trainingStats?.bestCombo ? `最佳 ×${trainingStats.bestCombo}` : '待记录'}
                  />
                  <ResultStat
                    label="FLOW SCORE"
                    value={hasTypingResult ? flowScore : '--'}
                    tone={isBestFlowScore || challengeResult?.isNewBest ? 'text-warning-400' : 'text-text-primary'}
                    delta={hasTypingResult && trainingStats?.bestFlowScore ? flowScore - trainingStats.bestFlowScore : undefined}
                    sub={isChallenge
                      ? `${challengeResult?.completedSegments ?? 0} 片段 · ${challengeResult?.perfectSegments ?? 0} Perfect`
                      : trainingStats?.bestFlowScore ? `最佳 ${trainingStats.bestFlowScore}` : '节奏分'}
                  />
                </div>

                {hasRecord &&
                  confettiPieces.map((p) => (
                    <span
                      key={p.id}
                      className="result-confetti-piece"
                      style={
                        {
                          left: `${p.left}%`,
                          background: p.color,
                          width: p.w,
                          height: p.h,
                          '--dx': `${p.dx}px`,
                          '--dy': `${p.dy}px`,
                          '--rot': `${p.rot}deg`,
                          '--dur': `${p.dur}s`,
                          '--delay': `${p.delay}s`,
                        } as CSSProperties
                      }
                    />
                  ))}
              </div>

              {/* 本轮亮点 / 弱点 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="cs-card p-5">
                  <h3 className="lbl !text-success-400 mb-3.5 flex items-center gap-1.5">
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 13l4 4L19 7" />
                    </svg>
                    本轮亮点 · HIGHLIGHTS
                  </h3>
                  <ul className="space-y-2">
                    {highlights.map((h, i) => (
                      <li key={h} className="flex items-start gap-2.5 text-[13px] text-text-secondary">
                        <span className="font-mono text-[10.5px] text-text-muted mt-1 flex-shrink-0">{String(i + 1).padStart(2, '0')}</span>
                        {h}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="cs-card p-5">
                  <h3 className="lbl !text-warning-400 mb-3.5 flex items-center gap-1.5">
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
                    </svg>
                    本轮最易错点 · TO REVIEW
                  </h3>
                  {weakList.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {weakList.map((w) => (
                        <span key={w.token} className="cs-tag !text-xs !py-1.5 !px-2.5 font-mono text-text-primary">
                          {w.token}
                          {w.count > 0 && <span className="ml-1 text-[10px] text-warning-400">×{w.count}</span>}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[13px] text-text-secondary">本轮没有明显短板</p>
                  )}
                </div>
              </div>

              {/* 挑战排行榜 */}
              {isChallenge && leaderboard.length > 0 && (
                <div className="cs-card overflow-hidden">
                  <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
                    <h3 className="lbl !text-text-primary">{CHALLENGE_LABELS[challengeParam!]} · TOP 5</h3>
                    <span className="font-mono text-[10px] text-text-muted">本地排行榜</span>
                  </div>
                  <div className="divide-y divide-line">
                    {leaderboard.map((r, i) => (
                      <div
                        key={r.id}
                        className={`flex items-center justify-between gap-3 px-5 py-2.5 text-xs ${
                          r.id === challengeResult?.id ? 'bg-bg-surface' : ''
                        }`}
                      >
                        <div className="flex items-center gap-4 min-w-0">
                          <span className={`w-5 font-mono text-[11px] font-semibold tabular-nums ${i === 0 ? 'text-warning-400' : i < 3 ? 'text-text-primary' : 'text-text-muted'}`}>
                            {String(i + 1).padStart(2, '0')}
                          </span>
                          <span className="font-mono text-[13px] font-semibold text-text-primary tabular-nums">{r.flowScore}</span>
                          <span className="lbl">FLOW</span>
                          {r.id === challengeResult?.id && <span className="cs-tag cs-tag-ok hidden sm:inline-flex">本次</span>}
                        </div>
                        <div className="flex items-center gap-4 font-mono text-[11px] text-text-muted tabular-nums flex-shrink-0">
                          <span>{r.wpm} WPM</span>
                          <span>{r.accuracy}%</span>
                          <span>×{r.maxCombo}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 分享成绩图（挑战模式） */}
              {isChallenge && challengeResult && (
                <div className="cs-card p-5">
                  <h3 className="lbl !text-text-primary mb-3.5">SHARE · 分享成绩图</h3>
                  <ShareCard
                    result={challengeResult}
                    packTitle={currentCourse?.title ?? challengeResult.packId}
                  />
                </div>
              )}
            </div>

            {/* ===== 右：粘性操作栏（4 列） ===== */}
            <aside className="lg:col-span-4 min-w-0">
              <div className="lg:sticky lg:top-2 space-y-3">

                {/* 下一步 */}
                <div className="cs-card p-5">
                  <div className="lbl mb-3">NEXT · 下一步</div>
                  <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-text-primary">
                    {isChallenge ? '再来一局' : '保持手感'}
                  </h2>

                  <Link
                    to={courseId ? `/learn/${courseId}${restartQuery}` : `/courses${coursesQuery}`}
                    onClick={() => playSound('click')}
                    className="cs-btn h-9 w-full mt-4"
                  >
                    {isChallenge ? `再来${CHALLENGE_LABELS[challengeParam!]}` : '再来一轮'}
                    <span aria-hidden="true">→</span>
                  </Link>

                  <div className="mt-2 space-y-2">
                    {isChallenge && otherModes.length > 0 && (
                      <Link
                        to={`/learn/${courseId}?mode=typing&challenge=${otherModes[0]}`}
                        onClick={() => playSound('click')}
                        className="cs-btn-outline h-9 w-full text-xs"
                      >
                        换{CHALLENGE_LABELS[otherModes[0]]}
                      </Link>
                    )}
                    {!isChallenge && (
                      <>
                        <Link
                          to={`/courses${coursesQuery}`}
                          onClick={() => playSound('click')}
                          className="cs-btn-outline h-9 w-full text-xs"
                        >
                          下一组训练
                        </Link>
                        <Link
                          to={courseId ? `/learn/${courseId}?mode=typing&challenge=focus-3min` : `/courses${coursesQuery}`}
                          onClick={() => playSound('click')}
                          className="cs-btn-outline h-9 w-full text-xs"
                        >
                          针对错误复练
                        </Link>
                      </>
                    )}
                  </div>

                  {isChallenge && otherModes.length > 1 && (
                    <div className="mt-4 pt-3.5 border-t border-line">
                      <div className="lbl mb-2">其他挑战模式</div>
                      <div className="flex flex-wrap gap-1.5">
                        {otherModes.slice(1).map((m) => (
                          <Link
                            key={m}
                            to={`/learn/${courseId}?mode=typing&challenge=${m}`}
                            onClick={() => playSound('click')}
                            className="cs-tag cs-tag-dim transition-colors hover:border-text-primary hover:text-text-primary"
                          >
                            {CHALLENGE_LABELS[m]}
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 本次训练信息 */}
                <div className="cs-card p-5">
                  <div className="lbl mb-3.5">SESSION · 本次训练</div>
                  <dl className="divide-y divide-line border-t border-line text-xs">
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-text-muted">模式</dt>
                      <dd className="font-mono text-text-primary">{isChallenge ? CHALLENGE_LABELS[challengeParam!] : '跟敲模式'}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-text-muted flex-shrink-0">训练包</dt>
                      <dd className="text-text-primary truncate">{currentCourse?.title ?? '—'}</dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-text-muted">历史最佳</dt>
                      <dd className="font-mono text-text-primary tabular-nums">
                        WPM {trainingStats?.bestWpm ?? '--'} · FLOW {trainingStats?.bestFlowScore ?? '--'}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </PageShell>
    </div>
  );
}
