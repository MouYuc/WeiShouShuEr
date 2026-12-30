import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { useCourseSessionStore } from '@/stores/courseSessionStore';
import { useTypingStatsStore } from '@/stores/typingStatsStore';
import { useComboStore } from '@/stores/comboStore';
import { normalizeCourseMode } from '@/services/courseService';
import { isTauri } from '@/services/env';
import { normalizeOutput } from '@/utils/validation';
import { playSound } from '@/utils/soundEffects';
import { InstructionPanel } from '@/components/learn/InstructionPanel';
import { ProgressDots } from '@/components/learn/ProgressDots';
import { PredictGate, type PredictResult } from '@/components/learn/PredictGate';
import { TypingEditor } from '@/components/editor/TypingEditor';
import { CodeEditor, type WriteCompleteData } from '@/components/editor/CodeEditor';
import { ReviewEditor, type ReviewCompleteData } from '@/components/editor/ReviewEditor';
import { OptimizeEditor, type OptimizeCompleteData } from '@/components/editor/OptimizeEditor';
import { skillService } from '@/services/skillService';
import { ComboDisplay, ComboFlashOverlay } from '@/components/learn/ComboDisplay';
import { CoreStatsBar } from '@/components/learn/CoreStatsBar';
import { PageShell } from '@/components/layout/PageShell';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { PerfectStrike } from '@/components/learn/PerfectStrike';
import { useChartStore } from '@/stores/chartStore';
import { useUserStore } from '@/stores/userStore';
import { growthService } from '@/services/growthService';
import { useGrowthStore } from '@/stores/growthStore';
import { challengeService } from '@/services/challengeService';
import { useChallengeStore } from '@/stores/challengeStore';
import { publishObsStats } from '@/services/obsStatsPublisher';
import { buildWeakFirstStepOrder, getTypingStepPatternId } from '@/utils/stepOrder';
import { segmentFlowScore, challengeFlowScore } from '@/utils/flowScore';
import type { TypingStep, TypingAttemptPayload, ChallengeMode, ChallengeRunPayload, ExecutionResult } from '@/types';
import type { TypingCompleteData } from '@/components/editor/TypingEditor';

const AUTO_NEXT_DELAY_MS = 1200;

interface StepSummary {
  wpm: number;
  accuracy: number;
  errors: number;
  maxCombo: number;
  flowScore: number;
  perfectSegments: number;
  durationMs: number;
  backspaces: number;
  perfect: boolean;
}

/** 最近输入趋势，不重复显示指标数值（纸面：墨色 / 墨绿细条） */
function BarSparkline({ data, slots = 9, tone }: { data: number[]; slots?: number; tone: 'amber' | 'green' }) {
  const slice = data.slice(-slots);
  const max = Math.max(...slice, tone === 'amber' ? 60 : 100, 1);
  const padCount = Math.max(0, slots - slice.length);
  const full = [...Array(padCount).fill(0), ...slice];
  return (
    <div className="flex items-end gap-[3px] h-5 flex-shrink-0">
      {Array.from({ length: slots }).map((_, i) => {
        const v = full[i] ?? 0;
        const h = v > 0 ? Math.max((Math.min(v, max) / max) * 18, 3) : 3;
        const active = v > 0;
        return (
          <div
            key={i}
            className={`w-1 rounded-[0.5px] ${active ? (tone === 'amber' ? 'bg-text-primary' : 'bg-success-500') : 'bg-line-strong'}`}
            style={{ height: `${h}px` }}
          />
        );
      })}
    </div>
  );
}

// 弱项优先排序与 Flow Score 计算已抽取到 src/utils/stepOrder.ts / flowScore.ts（含单测）

export function LearnPage() {
  const { courseId } = useParams<{ courseId: string }>();
  const [searchParams] = useSearchParams();
  const modeParam = searchParams.get('mode');
  const restartParam = searchParams.get('restart');
  const mode = modeParam ? normalizeCourseMode(modeParam) : undefined;
  const coursesQuery = modeParam ? `?mode=${mode}` : '';
  const navigate = useNavigate();
  const prevComboRef = useRef(0);
  // 步骤输入完成标记（独立于 store 的 currentStepCompleted）
  const [stepInputDone, setStepInputDone] = useState(false);
  const [stepSummary, setStepSummary] = useState<StepSummary | null>(null);
  const [autoAdvancePercent, setAutoAdvancePercent] = useState(0);
  const [autoAdvancePaused, setAutoAdvancePaused] = useState(false);
  const [replayKey, setReplayKey] = useState(0);
  // 桌面端左侧任务栏是否折叠（折叠后编辑器列自动加宽）
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  // 预测门（逻辑重建课型）：本步的预测阶段是否已结束（答对 / 用尽机会 / 跳过）
  const [predictDone, setPredictDone] = useState(false);
  const autoAdvanceTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const stepStartedAtRef = useRef(Date.now());
  const challengeStartedAtRef = useRef(Date.now());
  const weakTokenCountsRef = useRef<Record<string, number>>({});
  // 完美一击
  const [perfectStrikeVisible, setPerfectStrikeVisible] = useState(false);
  const [perfectRunFailed, setPerfectRunFailed] = useState(false);
  // 跟敲完成后的运行演示（step 带 stdin 时自动执行 targetCode）
  const [runDemo, setRunDemo] = useState<{
    status: 'running' | 'done' | 'error';
    output: string;
    error: string | null;
    expected: string | null;
    match: boolean | null;
    timeMs: number;
  } | null>(null);
  // 光标位置（用于片段进度条）
  const [kbPosition, setKbPosition] = useState(0);

  // ===== 挑战模式状态 =====
  const challengeParam = searchParams.get('challenge') as ChallengeMode | null;
  const challengeMode: ChallengeMode | null =
    challengeParam && ['speed-30s', 'focus-3min', 'perfect-run', 'combo-rush'].includes(challengeParam)
      ? challengeParam
      : null;
  const challengeRunIdRef = useRef<number | null>(null);
  const challengeStepOrderRef = useRef<number[]>([]);
  const challengeOrderPositionRef = useRef(0);
  const challengeStatsRef = useRef({
    charsTyped: 0,
    correctChars: 0,
    completedSegments: 0,
    perfectSegments: 0,
    perfectFailed: false,
    maxCombo: 0,
    totalErrors: 0,
    totalBackspaces: 0,
  });
  const challengeSettledRef = useRef(false);
  const segmentWeakTokenCountsRef = useRef<Record<string, number>>({});

  // 倒计时 (秒)
  const getInitialCountdown = () => {
    if (challengeMode === 'speed-30s') return 30;
    if (challengeMode === 'focus-3min') return 180;
    return 0;
  };
  const [challengeCountdown, setChallengeCountdown] = useState(getInitialCountdown);
  const challengeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Combo rush idle 计时
  const comboIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearChallengeTimer = useCallback(() => {
    if (challengeTimerRef.current) {
      clearInterval(challengeTimerRef.current);
      challengeTimerRef.current = null;
    }
  }, []);

  const isTimedChallenge = challengeMode === 'speed-30s' || challengeMode === 'focus-3min';
  const wpm = useTypingStatsStore((s) => s.typingStats.wpm);
  const accuracy = useTypingStatsStore((s) => s.typingStats.accuracy);
  const errors = useTypingStatsStore((s) => s.typingStats.errors);
  const totalKeystrokes = useTypingStatsStore((s) => s.typingStats.totalKeystrokes);
  const wpmHistory = useChartStore((s) => s.wpmHistory);
  const accuracyHistory = useChartStore((s) => s.accuracyHistory);
  const {
    currentCourse,
    currentStepIndex,
    completedSteps,
    startCourse,
    nextStep,
    prevStep,
    markStepCompleted,
  } = useCourseSessionStore();
  const recordTypingKeystroke = useTypingStatsStore((s) => s.recordTypingKeystroke);
  const resetTypingStats = useTypingStatsStore((s) => s.resetTypingStats);
  const { currentCombo, maxCombo, incrementCombo, resetCombo } = useComboStore();
  const addCompletedCourse = useUserStore((s) => s.addCompletedCourse);

  // currentStepCompleted 由 completedSteps 推导
  const currentStepCompleted = completedSteps.has(currentStepIndex);

  const clearAutoAdvanceTimers = useCallback(() => {
    autoAdvanceTimersRef.current.forEach(clearTimeout);
    autoAdvanceTimersRef.current = [];
  }, []);

  useEffect(() => {
    challengeRunIdRef.current = null;
    challengeStepOrderRef.current = [];
    challengeOrderPositionRef.current = 0;
    challengeSettledRef.current = false;
    challengeStartedAtRef.current = Date.now();
    segmentWeakTokenCountsRef.current = {};
    challengeStatsRef.current = {
      charsTyped: 0,
      correctChars: 0,
      completedSegments: 0,
      perfectSegments: 0,
      perfectFailed: false,
      maxCombo: 0,
      totalErrors: 0,
      totalBackspaces: 0,
    };
    setPerfectRunFailed(false);
    setChallengeCountdown(getInitialCountdown());
    clearChallengeTimer();
    if (comboIdleTimerRef.current) clearTimeout(comboIdleTimerRef.current);
    useChallengeStore.getState().setMode(challengeMode);
  }, [challengeMode, clearChallengeTimer, courseId]);

  // 进入课程时加载；带 restart=1 时在加载完成后清空（内存 + DB）进度，从头开始
  useEffect(() => {
    if (!courseId) return;
    let cancelled = false;
    useComboStore.getState().resetAllCombo();
    useTypingStatsStore.getState().resetTypingStats();
    startCourse(courseId, mode).then(() => {
      if (cancelled) return;
      if (restartParam === '1') {
        useCourseSessionStore.getState().restartCourse();
        useChartStore.getState().resetChart();
        stepStartedAtRef.current = Date.now();
        weakTokenCountsRef.current = {};
      }
    });
    return () => {
      cancelled = true;
    };
  }, [courseId, mode, restartParam, startCourse]);

  // 切换步骤时重置输入完成标记
  useEffect(() => {
    setStepInputDone(false);
    setStepSummary(null);
    setAutoAdvancePercent(0);
    setAutoAdvancePaused(false);
    setRunDemo(null);
    setPredictDone(false);
    clearAutoAdvanceTimers();
    stepStartedAtRef.current = Date.now();
    segmentWeakTokenCountsRef.current = {};
    if (!challengeMode) {
      weakTokenCountsRef.current = {};
      // 普通模式：每个片段是一次独立连击，切换片段时清零（挑战模式跨片段连击是有意保留的）
      useComboStore.getState().resetAllCombo();
    }
  }, [challengeMode, clearAutoAdvanceTimers, currentStepIndex]);

  // 连击中断时更新引用
  useEffect(() => {
    prevComboRef.current = currentCombo;
  }, [currentCombo]);

  // 切换步骤时重置图表
  useEffect(() => {
    useChartStore.getState().resetChart();
  }, [currentStepIndex]);

  // ===== 挑战模式：倒计时 =====
  useEffect(() => {
    if (!isTimedChallenge || !currentCourse || stepInputDone || challengeSettledRef.current) {
      clearChallengeTimer();
      return;
    }

    challengeTimerRef.current = setInterval(() => {
      setChallengeCountdown((prev) => {
        if (prev <= 1) {
          // 时间到，结算挑战
          clearChallengeTimer();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return clearChallengeTimer;
  }, [clearChallengeTimer, currentCourse, isTimedChallenge, stepInputDone]);

  // 倒计时到 0 自动结算
  useEffect(() => {
    if (challengeCountdown === 0 && isTimedChallenge && !challengeSettledRef.current) {
      handleChallengeSettle();
    }
  }, [challengeCountdown]);

  const currentStep = currentCourse?.steps[currentStepIndex];
  // 手写 / 审查 / 调优步骤：通过后停在解析面板，由用户看完后手动进入下一段（不自动跳走）
  const isManualAdvance = Boolean(currentStep && currentStep.type !== 'typing');

  useEffect(() => {
    let cancelled = false;

    if (!challengeMode || !currentCourse || !courseId) {
      challengeStepOrderRef.current = [];
      challengeOrderPositionRef.current = 0;
      return;
    }

    const fallbackOrder = currentCourse.steps.map((_, index) => index);
    challengeStepOrderRef.current = fallbackOrder;
    challengeOrderPositionRef.current = 0;

    const applyOrder = (order: number[]) => {
      if (cancelled || order.length === 0) return;

      challengeStepOrderRef.current = order;
      const liveIndex = useCourseSessionStore.getState().currentStepIndex;
      const livePosition = order.indexOf(liveIndex);

      if (
        challengeStatsRef.current.charsTyped === 0 &&
        !stepInputDone &&
        !challengeSettledRef.current
      ) {
        challengeOrderPositionRef.current = 0;
        useCourseSessionStore.setState({ currentStepIndex: order[0] });
        return;
      }

      challengeOrderPositionRef.current = livePosition >= 0 ? livePosition : 0;
    };

    applyOrder(fallbackOrder);

    growthService.getTrainingPackPatternMastery(courseId).then((patternMastery) => {
      applyOrder(buildWeakFirstStepOrder(currentCourse.steps, patternMastery));
    });

    return () => {
      cancelled = true;
    };
  }, [challengeMode, courseId, currentCourse, stepInputDone]);

  useEffect(() => {
    if (!currentCourse || !currentStep) return;

    publishObsStats({
      wpm,
      accuracy,
      combo: maxCombo,
      lesson: [
        currentCourse.title,
        `${currentStepIndex + 1}/${currentCourse.steps.length}`,
        currentStep.title,
      ].filter(Boolean).join(' - '),
      tagline: stepInputDone
        ? 'Segment complete'
        : challengeMode
        ? `Challenge: ${challengeMode}`
        : 'Live training',
    });
  }, [accuracy, challengeMode, currentCourse, currentStep, currentStepIndex, maxCombo, stepInputDone, wpm]);

  const normalizeWeakToken = (token: string) => {
    if (token === ' ') return 'space';
    if (token === '\n') return 'enter';
    if (token === '\t') return 'tab';
    if (token === '    ') return 'tab spaces';
    return token;
  };

  // 打字按键回调：更新打字统计 + 连击
  const handleKeystroke = (isCorrect: boolean, info?: { expected: string; input: string; position: number }) => {
    recordTypingKeystroke(isCorrect);
    if (challengeMode) {
      challengeStatsRef.current.charsTyped++;
      if (isCorrect) challengeStatsRef.current.correctChars++;
      if (!isCorrect) challengeStatsRef.current.totalErrors++;
    }
    if (isCorrect) {
      incrementCombo();
      if (challengeMode) {
        const latestMaxCombo = useComboStore.getState().maxCombo;
        challengeStatsRef.current.maxCombo = Math.max(challengeStatsRef.current.maxCombo, latestMaxCombo);
      }
      // combo-rush: reset idle timer on correct keystroke
      if (challengeMode === 'combo-rush') {
        if (comboIdleTimerRef.current) clearTimeout(comboIdleTimerRef.current);
        comboIdleTimerRef.current = setTimeout(() => {
          resetCombo();
        }, 3000);
      }
    } else {
      resetCombo();
      // perfect-run: mark failed on first error/backspace
      if (challengeMode === 'perfect-run') {
        challengeStatsRef.current.perfectFailed = true;
        setPerfectRunFailed(true);
      }
      if (info?.expected) {
        const token = normalizeWeakToken(info.expected);
        weakTokenCountsRef.current[token] = (weakTokenCountsRef.current[token] ?? 0) + 1;
        segmentWeakTokenCountsRef.current[token] = (segmentWeakTokenCountsRef.current[token] ?? 0) + 1;
      }
    }
  };

  const handleBackspace = () => {
    if (!challengeMode) return;
    challengeStatsRef.current.totalBackspaces++;
    if (challengeMode === 'perfect-run') {
      challengeStatsRef.current.perfectFailed = true;
      setPerfectRunFailed(true);
    }
  };

  // TypingEditor 打完字时的回调：只标记输入完成，不触发跳转
  const buildStepSummary = (data: TypingCompleteData) => {
    const { typingStats } = useTypingStatsStore.getState();
    const { maxCombo: latestMaxCombo } = useComboStore.getState();
    const flowScore = segmentFlowScore({
      wpm: typingStats.wpm,
      accuracy: typingStats.accuracy,
      maxCombo: latestMaxCombo,
      errors: typingStats.errors,
      backspaces: data.backspaces,
    });

    return {
      wpm: typingStats.wpm,
      accuracy: typingStats.accuracy,
      errors: typingStats.errors,
      maxCombo: latestMaxCombo,
      flowScore,
      perfectSegments: (data.backspaces === 0 && typingStats.errors === 0) ? 1 : 0,
      durationMs: data.durationMs,
      backspaces: data.backspaces,
      perfect: data.backspaces === 0 && typingStats.errors === 0,
    };
  };

  const recordTypingAttemptToDb = async (
    summary: StepSummary,
    weakTokenCounts: Record<string, number> = weakTokenCountsRef.current,
  ) => {
    if (!courseId || !currentCourse || !currentStep) return;

    const weakTokens = Object.entries(weakTokenCounts)
      .sort(([, countA], [, countB]) => countB - countA)
      .slice(0, 10)
      .map(([token]) => token);

    const stepTypingStep = currentStep as TypingStep;
    const patternId = getTypingStepPatternId(stepTypingStep);
    const localDay = new Date().toISOString().slice(0, 10);

    const payload: TypingAttemptPayload = {
      courseId,
      stepIndex: currentStepIndex,
      patternId,
      wpm: summary.wpm,
      rawWpm: Math.round(summary.wpm * 1.05),
      accuracy: summary.accuracy,
      errors: summary.errors,
      backspaces: summary.backspaces,
      maxCombo: summary.maxCombo,
      flowScore: summary.flowScore,
      durationMs: summary.durationMs,
      perfect: summary.perfect,
      weakTokens,
      localDay,
    };

    await growthService.recordTypingAttempt(payload);
    useGrowthStore.getState().refreshPackGrowth(courseId);
    useGrowthStore.getState().refreshSummary();
  };

  const handleTypingComplete = (data: TypingCompleteData) => {
    const summary = buildStepSummary(data);
    setStepInputDone(true);
    setStepSummary(summary);
    if (!challengeMode) {
      recordTypingAttemptToDb(summary);
    }

    // 跟敲完成 → 自动运行示例（step 附带运行样例时；跟敲已逐字校验，代码必然等于 targetCode）
    // 注意:stdin 允许为空串,只要 stdin/expectedOutput 字段存在即触发运行演示
    const ts = currentStep as TypingStep | null;
    if (!challengeMode && ts?.type === 'typing' && ts.stdin != null && isTauri() && currentCourse) {
      setRunDemo({ status: 'running', output: '', error: null, expected: ts.expectedOutput ?? null, match: null, timeMs: 0 });
      invoke<ExecutionResult>('execute_code', { language: currentCourse.language, code: ts.targetCode, stdin: ts.stdin })
        .then((r) => {
          const match = r.success
            ? (ts.expectedOutput ? normalizeOutput(r.output) === normalizeOutput(ts.expectedOutput) : true)
            : false;
          setRunDemo({ status: 'done', output: r.output, error: r.error, expected: ts.expectedOutput ?? null, match, timeMs: r.execution_time_ms });
        })
        .catch((err) => {
          setRunDemo({ status: 'error', output: '', error: String(err), expected: null, match: false, timeMs: 0 });
        });
    } else {
      setRunDemo(null);
    }

    // 挑战模式：累加片段统计
    if (challengeMode) {
      recordTypingAttemptToDb(summary, segmentWeakTokenCountsRef.current);
      challengeStatsRef.current.completedSegments++;
      challengeStatsRef.current.maxCombo = Math.max(challengeStatsRef.current.maxCombo, summary.maxCombo);
      if (summary.perfect) challengeStatsRef.current.perfectSegments++;
      // backspace counts as error for perfect-run
      if (challengeMode === 'perfect-run' && (data.backspaces > 0 || summary.errors > 0)) {
        challengeStatsRef.current.perfectFailed = true;
        setPerfectRunFailed(true);
      }
    }
  };

  // 挑战结算：计算 Flow Score，写入 DB，导航到完成页
  const handleChallengeSettle = async () => {
    if (!courseId || challengeSettledRef.current) return;
    challengeSettledRef.current = true;

    clearChallengeTimer();

    const stats = challengeStatsRef.current;
    const totalDurationMs = isTimedChallenge
      ? (getInitialCountdown() - challengeCountdown) * 1000
      : Date.now() - challengeStartedAtRef.current;
    const durationMinutes = Math.max(totalDurationMs / 60000, 1 / 60000);
    const runWpm = Math.round((stats.correctChars / 5) / durationMinutes);
    const runRawWpm = Math.round((stats.charsTyped / 5) / durationMinutes);
    const runAccuracy = stats.charsTyped > 0
      ? Math.round((stats.correctChars / stats.charsTyped) * 100)
      : 100;

    // 计算 Flow Score（含模式加成）
    const flowScore = challengeFlowScore({
      challengeMode: challengeMode!,
      runWpm,
      runAccuracy,
      maxCombo: stats.maxCombo,
      totalErrors: stats.totalErrors,
      totalBackspaces: stats.totalBackspaces,
      perfectSegments: stats.perfectSegments,
      perfectFailed: stats.perfectFailed,
      completedSegments: stats.completedSegments,
      durationMs: totalDurationMs,
    });

    const weakTokens = Object.entries(weakTokenCountsRef.current)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10)
      .map(([t]) => t);

    const payload: ChallengeRunPayload = {
      packId: courseId,
      challengeMode: challengeMode!,
      durationMs: totalDurationMs,
      charsTyped: stats.charsTyped,
      correctChars: stats.correctChars,
      completedSegments: stats.completedSegments,
      wpm: runWpm,
      rawWpm: runRawWpm,
      accuracy: runAccuracy,
      errors: stats.totalErrors,
      backspaces: stats.totalBackspaces,
      maxCombo: stats.maxCombo,
      perfectSegments: stats.perfectSegments,
      perfectFailed: stats.perfectFailed,
      flowScore,
      rankScore: flowScore,
      weakTokens,
    };

    const result = await challengeService.recordRun(payload);
    if (result) {
      challengeRunIdRef.current = result.id;
      useChallengeStore.getState().setLatestResult(result);
    }

    // 同时写入成长系统
    await growthService.recordTypingAttempt({
      courseId,
      stepIndex: 0,
      patternId: challengeMode!,
      wpm: runWpm,
      rawWpm: runRawWpm,
      accuracy: runAccuracy,
      errors: stats.totalErrors,
      backspaces: stats.totalBackspaces,
      maxCombo: stats.maxCombo,
      flowScore,
      durationMs: totalDurationMs,
      perfect: stats.perfectSegments > 0 && !stats.perfectFailed,
      weakTokens,
      localDay: new Date().toISOString().slice(0, 10),
    });
    useGrowthStore.getState().refreshPackGrowth(courseId);
    useGrowthStore.getState().refreshSummary();

    const runId = challengeRunIdRef.current;
    navigate(`/complete/${courseId}?mode=typing&challenge=${challengeMode}&runId=${runId}`);
  };

  // CodeEditor 通过时的回调：只标记输入完成，不触发跳转；手写步骤额外记录「手写」能力数据
  const handleCodingComplete = (data?: WriteCompleteData) => {
    const durationMs = Date.now() - stepStartedAtRef.current;
    const summary = buildStepSummary({ backspaces: 0, perfect: false, durationMs });
    setStepInputDone(true);
    setStepSummary(summary);
    recordTypingAttemptToDb(summary);
    if (data && courseId) {
      skillService.recordAttempt({
        courseId,
        stepIndex: currentStepIndex,
        stepKind: 'write',
        firstTry: data.firstTry,
        attempts: data.attempts,
        skipped: data.skipped,
        durationMs,
        localDay: new Date().toISOString().slice(0, 10),
      });
    }
  };

  // ReviewEditor 通过时的回调：标记步骤完成 + 记录审查能力数据
  const handleReviewComplete = (data: ReviewCompleteData) => {
    const durationMs = Date.now() - stepStartedAtRef.current;
    const summary = buildStepSummary({ backspaces: 0, perfect: false, durationMs });
    setStepInputDone(true);
    setStepSummary(summary);
    if (courseId) {
      skillService.recordAttempt({
        courseId,
        stepIndex: currentStepIndex,
        stepKind: 'review',
        firstTry: data.firstTry,
        attempts: data.attempts,
        skipped: false,
        durationMs,
        localDay: new Date().toISOString().slice(0, 10),
      });
    }
  };

  // OptimizeEditor 通过时的回调：标记步骤完成 + 记录调优能力数据
  const handleOptimizeComplete = (data: OptimizeCompleteData) => {
    const durationMs = Date.now() - stepStartedAtRef.current;
    const summary = buildStepSummary({ backspaces: 0, perfect: false, durationMs });
    setStepInputDone(true);
    setStepSummary(summary);
    if (courseId) {
      skillService.recordAttempt({
        courseId,
        stepIndex: currentStepIndex,
        stepKind: 'optimize',
        firstTry: data.firstTry,
        attempts: data.attempts,
        skipped: false,
        durationMs,
        localDay: new Date().toISOString().slice(0, 10),
      });
    }
  };

  // 预测门结束（答对 / 用尽机会 / 跳过）：切到跟敲阶段，并记录预测成绩
  const handlePredictStart = useCallback((result: PredictResult) => {
    setPredictDone(true);
    stepStartedAtRef.current = Date.now();
    if (!courseId) return;
    skillService.recordAttempt({
      courseId,
      stepIndex: currentStepIndex,
      stepKind: 'predict',
      firstTry: result.firstTry,
      attempts: result.attempts,
      skipped: result.skipped,
      durationMs: result.durationMs,
      localDay: new Date().toISOString().slice(0, 10),
    });
  }, [courseId, currentStepIndex]);

  // 完美一击回调
  const handlePerfectStrike = useCallback(() => {
    setPerfectStrikeVisible(true);
  }, []);

  const handlePerfectStrikeComplete = useCallback(() => {
    setPerfectStrikeVisible(false);
  }, []);

  const resetSegmentInput = (options?: { preserveWeakTokens?: boolean; preserveCombo?: boolean }) => {
    clearAutoAdvanceTimers();
    setStepInputDone(false);
    setStepSummary(null);
    setAutoAdvancePercent(0);
    setAutoAdvancePaused(false);
    setRunDemo(null);
    setPredictDone(false);
    stepStartedAtRef.current = Date.now();
    segmentWeakTokenCountsRef.current = {};
    if (!options?.preserveWeakTokens) {
      weakTokenCountsRef.current = {};
    }
    setReplayKey((value) => value + 1);
    resetTypingStats();
    if (!options?.preserveCombo) {
      resetCombo();
    }
    useChartStore.getState().resetChart();
  };

  const advanceChallengeSegment = () => {
    const { currentCourse: course, currentStepIndex: index } = useCourseSessionStore.getState();
    if (!course) return;
    const order = challengeStepOrderRef.current.length > 0
      ? challengeStepOrderRef.current
      : course.steps.map((_, stepIndex) => stepIndex);
    if (order.length === 0) return;
    const currentPosition = order.indexOf(index);
    const nextPosition = currentPosition >= 0
      ? (currentPosition + 1) % order.length
      : (challengeOrderPositionRef.current + 1) % order.length;
    challengeOrderPositionRef.current = nextPosition;
    const nextIndex = order[nextPosition];
    useCourseSessionStore.setState({ currentStepIndex: nextIndex });
    resetSegmentInput({ preserveWeakTokens: true, preserveCombo: true });
  };

  // 用户主动确认进入下一步
  const handleGoNext = (force = false) => {
    clearAutoAdvanceTimers();
    setAutoAdvancePaused(false);

    if (!force && !stepInputDone && !currentStepCompleted) return;

    // 挑战模式：片段完成后进入下一个训练片段，末尾循环回第一段
    if (challengeMode && !challengeSettledRef.current) {
      advanceChallengeSegment();
      return;
    }

    // 标记步骤完成到 store
    if (!currentStepCompleted) {
      markStepCompleted();
    }

    // 判断是否是最后一步（从 store 实时读取，避免闭包问题）
    const { currentCourse: course, currentStepIndex: idx } = useCourseSessionStore.getState();
    const isLast = course && idx === course.steps.length - 1;

    if (isLast) {
      if (courseId) {
        addCompletedCourse(courseId);
      }
      navigate(`/complete/${courseId}${coursesQuery}`);
    } else {
      nextStep();
    }
  };

  const handleReplayStep = () => {
    resetSegmentInput({
      preserveWeakTokens: Boolean(challengeMode),
      preserveCombo: false,
    });
  };

  // 章节列表跳转（普通模式）：只切换片段，进度记录仍由各步骤完成逻辑负责
  const handleJumpToStep = useCallback((index: number) => {
    if (challengeMode || !currentCourse) return;
    if (index === currentStepIndex) return;
    useCourseSessionStore.setState({ currentStepIndex: index });
  }, [challengeMode, currentCourse, currentStepIndex]);

  const handleStopTraining = () => {
    clearAutoAdvanceTimers();
    setAutoAdvancePaused(false);
    clearChallengeTimer();
    if (comboIdleTimerRef.current) clearTimeout(comboIdleTimerRef.current);
    useChallengeStore.getState().clearChallenge();
    navigate(`/courses${coursesQuery}`);
  };

  const handleToggleAutoAdvance = () => {
    if (isLastStep) return;
    if (!autoAdvancePaused) {
      clearAutoAdvanceTimers();
    }
    setAutoAdvancePaused((value) => !value);
  };

  useEffect(() => {
    if (!stepInputDone || !stepSummary) return;

    // 带运行演示的步骤：等运行结果返回后再启动自动推进，保证演示可见
    if (runDemo && runDemo.status === 'running') {
      clearAutoAdvanceTimers();
      return;
    }

    if (!challengeMode && !currentStepCompleted) {
      markStepCompleted();
    }

    // 非跟敲步骤（手写 / 审查 / 调优）：不自动推进，留出时间阅读解析与思路拆解
    if (isManualAdvance) {
      clearAutoAdvanceTimers();
      setAutoAdvancePercent(100);
      return;
    }

    if (autoAdvancePaused) {
      clearAutoAdvanceTimers();
      return;
    }

    const startPercent = autoAdvancePercent;
    const remainingMs = Math.max(
      0,
      Math.round(AUTO_NEXT_DELAY_MS * (1 - startPercent / 100)),
    );
    const startedAt = Date.now();
    const tick = () => {
      const elapsed = Date.now() - startedAt;
      const nextPercent = remainingMs === 0
        ? 100
        : startPercent + Math.round((elapsed / remainingMs) * (100 - startPercent));
      setAutoAdvancePercent(Math.min(100, nextPercent));
      if (elapsed < remainingMs) {
        autoAdvanceTimersRef.current.push(setTimeout(tick, 80));
      }
    };

    tick();
    autoAdvanceTimersRef.current.push(setTimeout(() => handleGoNext(true), remainingMs));

    return () => {
      clearAutoAdvanceTimers();
    };
  }, [autoAdvancePaused, challengeMode, clearAutoAdvanceTimers, currentStepCompleted, isManualAdvance, markStepCompleted, runDemo, stepInputDone, stepSummary]);

  useKeyboardShortcuts(
    {
      arrowleft: prevStep,
      arrowright: (stepInputDone || currentStepCompleted) ? handleGoNext : undefined,
      escape: () => navigate(`/courses${coursesQuery}`),
    },
    !!currentCourse,
  );

  // 桌面端断点：必须在"加载中"提前 return 之前调用，保证每次渲染 hooks 数量一致
  const isLg = useMediaQuery('(min-width: 1024px)');

  const handleRestartCourse = useCallback(() => {
    playSound('click');
    useCourseSessionStore.getState().restartCourse();
    useComboStore.getState().resetAllCombo();
    resetTypingStats();
    useChartStore.getState().resetChart();
    stepStartedAtRef.current = Date.now();
    weakTokenCountsRef.current = {};
  }, [resetTypingStats]);

  if (!currentCourse || !currentStep) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center px-8">
        <div className="lbl mb-2">LOADING</div>
        <h3 className="text-[17px] font-semibold text-text-primary mb-1">加载课程中…</h3>
        <p className="text-[13px] text-text-muted font-mono">课程 ID: {courseId || '未知'}</p>
        <button
          onClick={() => window.location.reload()}
          className="cs-btn-outline mt-5 h-8 px-3 text-xs"
        >
          重新加载
        </button>
      </div>
    );
  }

  const isLastStep = currentCourse && currentStepIndex === currentCourse.steps.length - 1;

  // 课程全部章节已完成 → 提供持久化的"重新开始"入口
  // 注意：useCallback 必须位于下方"加载中"提前 return 之前（hooks 顺序不能随渲染分支变化）
  const isCourseFullyCompleted = Boolean(
    currentCourse && !challengeMode && currentCourse.steps.length > 0 && completedSteps.size >= currentCourse.steps.length,
  );

  const challengeLabel: Record<string, string> = {
    'speed-30s': '30秒极速',
    'focus-3min': '3分钟训练',
    'perfect-run': 'Perfect Run',
    'combo-rush': 'Combo Rush',
  };

  const liveFlowScore = Math.max(0, Math.round((wpm * accuracy) / 100 + maxCombo * 0.4 - errors * 1.5));
  const typingStepTarget = currentStep?.type === 'typing' ? (currentStep as TypingStep).targetCode : '';
  // 预测门：只有带 predict 的跟敲步骤、且不在挑战模式时才出现
  const predictSpec = currentStep?.type === 'typing' && !challengeMode ? (currentStep as TypingStep).predict : undefined;
  const showPredictGate = Boolean(predictSpec) && !predictDone;
  const codeLength = typingStepTarget.length;
  const kbPercent = codeLength > 0 ? Math.min(Math.round((kbPosition / codeLength) * 100), 100) : 0;
  const isTyping = totalKeystrokes > 0 && !stepInputDone;
  // 打字工作台配件（状态条 / 核心统计 / 进度 / 节奏守则）只在跟敲且未处于预测门时出现
  const showTypingChrome = currentStep?.type === 'typing' && !showPredictGate;
  // 桌面端边注栏折叠：仅在 lg+ 生效，折叠后舞台列自动占满
  const marginCollapsed = isLg && panelCollapsed;
  // 桌面端两栏模板：边注栏（296px）+ 舞台（1fr）
  const bodyGridCols = marginCollapsed
    ? 'lg:grid-cols-[40px_minmax(0,1fr)]'
    : 'lg:grid-cols-[296px_minmax(0,1fr)]';

  return (
    <div className="flex flex-col h-full bg-bg-app">
      {/* 顶部工具条：与站点 PageShell 对齐 */}
      <div className="flex-shrink-0 bg-bg-panel border-b border-line">
        <PageShell className="h-12 flex items-center gap-2.5">
          <button
            onClick={handleStopTraining}
            className="cs-btn-ghost h-7 px-2 -ml-2 text-xs flex-shrink-0"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 19l-7-7 7-7" />
            </svg>
            退出
          </button>
          <span className="hidden sm:block w-px h-3.5 bg-line flex-shrink-0" />
          {/* 挑战模式标签 */}
          {challengeMode && (
            <span className="cs-tag cs-tag-warn flex-shrink-0">{challengeLabel[challengeMode]}</span>
          )}
          <span className="text-[13px] font-semibold text-text-primary truncate">{currentCourse.title}</span>
          {/* 非挑战模式显示步骤进度 */}
          {!challengeMode && (
            <>
              <span className="hidden md:block w-px h-3.5 bg-line flex-shrink-0" />
              <span className="hidden md:flex items-center flex-shrink-0">
                <ProgressDots total={currentCourse.steps.length} current={currentStepIndex} />
              </span>
              <span className="font-mono text-[10.5px] text-text-muted tabular-nums flex-shrink-0">
                {currentStepIndex + 1} / {currentCourse.steps.length}
              </span>
            </>
          )}
          {/* 右侧：重置 / 挑战状态 / 连击 */}
          <div className="ml-auto flex items-center gap-2 flex-shrink-0">
            {/* 课程已完成：持久化重置入口 */}
            {isCourseFullyCompleted && (
              <button
                onClick={handleRestartCourse}
                title="清空本课程进度，从头开始"
                className="cs-tag cs-tag-dim transition-colors hover:border-text-primary hover:text-text-primary flex-shrink-0"
              >
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                重新开始
              </button>
            )}
            {/* 挑战模式：倒计时 + segment 计数 */}
            {challengeMode && (
              <span className="font-mono text-[11px] text-text-muted tabular-nums flex items-center gap-3 flex-shrink-0">
                {isTimedChallenge && (
                  <span className={`font-semibold ${challengeCountdown <= 10 ? 'text-error-400' : challengeCountdown <= 30 ? 'text-warning-400' : 'text-text-primary'}`}>
                    {Math.floor(challengeCountdown / 60)}:{String(challengeCountdown % 60).padStart(2, '0')}
                  </span>
                )}
                <span>片段 {challengeStatsRef.current.completedSegments}</span>
              </span>
            )}
            {/* perfect-run 状态徽章 */}
            {challengeMode === 'perfect-run' && (
              <span className={`flex-shrink-0 ${perfectRunFailed ? 'cs-tag cs-tag-err' : 'cs-tag cs-tag-ok'}`}>
                {perfectRunFailed ? 'PERFECT FAILED' : 'PERFECT'}
              </span>
            )}
            {/* 紧凑型 Combo 显示 */}
            <ComboDisplay compact />
          </div>
        </PageShell>
      </div>

      {/* 挑战倒计时条 */}
      {isTimedChallenge && (
        <div className="h-[2px] bg-bg-surface flex-shrink-0">
          <div
            className={`h-full transition-all duration-1000 ${
              challengeCountdown <= 10 ? 'bg-error-500' : challengeCountdown <= 30 ? 'bg-warning-400' : 'bg-text-primary'
            }`}
            style={{ width: `${(challengeCountdown / getInitialCountdown()) * 100}%` }}
          />
        </div>
      )}

      {/* 主内容区：桌面端「边注栏 + 舞台」两栏，移动端堆叠滚动 */}
      <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
        <PageShell className="lg:h-full lg:flex lg:flex-col">
          <div className={`flex flex-col gap-3 py-4 lg:flex-1 lg:min-h-0 lg:grid lg:grid-rows-[minmax(0,1fr)] lg:items-stretch lg:gap-8 lg:py-4 ${bodyGridCols}`}>
            {/* 左侧边注栏：片段说明 + 系列课程目录 + 节奏守则（桌面端可折叠） */}
            <aside className={`flex flex-col min-h-0 lg:overflow-hidden ${marginCollapsed ? 'items-center' : ''}`}>
              {marginCollapsed ? (
                <InstructionPanel
                  step={currentStep}
                  collapsed
                  onToggleCollapse={() => setPanelCollapsed((v) => !v)}
                />
              ) : (
                <div className="flex-1 min-h-0 lg:overflow-auto lg:pr-2 lg:-mr-2">
                  <InstructionPanel
                    step={currentStep}
                    courseTitle={currentCourse.title}
                    language={currentCourse.language}
                    difficulty={currentCourse.difficulty}
                    stepIndex={currentStepIndex}
                    totalSteps={currentCourse.steps.length}
                    steps={!challengeMode ? currentCourse.steps.map((s, i) => ({ title: s.title, done: completedSteps.has(i) })) : undefined}
                    onSelectStep={handleJumpToStep}
                    reveal={predictSpec && predictDone ? predictSpec.reveal : undefined}
                    collapsed={false}
                    onToggleCollapse={() => setPanelCollapsed((v) => !v)}
                  />
                </div>
              )}
            </aside>

            {/* 右侧舞台：一张工作卡（状态 + 编辑器 + 进度 + 结算）+ 数据账条 */}
            <main className="relative flex flex-col gap-3 min-w-0 lg:min-h-0">
              <ComboFlashOverlay />
              <div className="flex flex-col flex-1 min-h-[380px] lg:min-h-0 rounded-[2px] border border-line bg-bg-panel overflow-hidden">
                {/* 状态与趋势：工作卡首行 */}
                {showTypingChrome && (
                  <div className="flex-shrink-0 flex flex-wrap items-center gap-x-6 gap-y-1.5 px-4 min-h-10 py-1.5 border-b border-line">
                    <span className={`flex items-center gap-2 font-mono text-[10.5px] tracking-[0.06em] uppercase ${isTyping ? 'text-success-400' : 'text-text-secondary'}`}>
                      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${isTyping ? 'bg-success-500 animate-pulse' : stepInputDone ? 'bg-text-primary' : 'bg-line-strong'}`} />
                      {stepInputDone ? '片段已完成' : isTyping ? '训练进行中' : '准备就绪'}
                    </span>
                    <div className="ml-auto flex items-center gap-5" aria-label="最近输入趋势">
                      <div className="flex items-center gap-2">
                        <span className="lbl">速度趋势</span>
                        <BarSparkline data={wpmHistory} tone="amber" />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="lbl">准确趋势</span>
                        <BarSparkline data={accuracyHistory} tone="green" />
                      </div>
                    </div>
                  </div>
                )}
            {currentStep?.type === 'typing' && showPredictGate && predictSpec && (
              <PredictGate
                key={`predict-${currentStepIndex}-${replayKey}`}
                step={currentStep as TypingStep}
                spec={predictSpec}
                language={currentCourse.language}
                onStartTyping={handlePredictStart}
              />
            )}
            {currentStep?.type === 'typing' && !showPredictGate && (
              <TypingEditor
                key={`${currentStepIndex}-${replayKey}`}
                step={currentStep as TypingStep}
                onComplete={handleTypingComplete}
                onKeystroke={handleKeystroke}
                onBackspace={handleBackspace}
                onReset={resetTypingStats}
                onPerfectStrike={handlePerfectStrike}
                language={currentCourse.language}
                onReplay={handleReplayStep}
                onCursorChange={setKbPosition}
              />
            )}
            {currentStep?.type === 'coding' && (
              <CodeEditor
                key={`${currentStepIndex}-${replayKey}`}
                step={currentStep}
                language={currentCourse.language}
                onComplete={handleCodingComplete}
              />
            )}
            {currentStep?.type === 'review' && (
              <ReviewEditor
                key={`${currentStepIndex}-${replayKey}`}
                step={currentStep}
                language={currentCourse.language}
                onComplete={handleReviewComplete}
              />
            )}
            {currentStep?.type === 'optimize' && (
              <OptimizeEditor
                key={`${currentStepIndex}-${replayKey}`}
                step={currentStep}
                language={currentCourse.language}
                onComplete={handleOptimizeComplete}
              />
            )}

            {/* 练习进度：贴在工作卡底部 */}
            {showTypingChrome && (
              <div className="flex-shrink-0 flex items-center gap-3 px-4 h-9 border-t border-line">
                <span className="lbl flex-shrink-0">
                  练习进度 <span className="text-text-primary ml-1 tabular-nums">{currentStepIndex + 1}/{currentCourse.steps.length}</span>
                </span>
                <div className="flex-1 cs-progress">
                  <span style={{ width: `${kbPercent}%` }} />
                </div>
                <span className="font-mono text-[10.5px] text-text-muted flex-shrink-0 hidden sm:inline">
                  代码长度 <span className="text-text-primary tabular-nums">{codeLength}</span>
                </span>
                <span className="font-mono text-[10.5px] text-text-muted flex-shrink-0">
                  已完成 <span className="text-text-primary tabular-nums">{kbPercent}%</span>
                </span>
              </div>
            )}

            {/* 轻量结算 - 贴在工作卡底部 */}
            {stepInputDone && !challengeSettledRef.current && (
              <div className="flex-shrink-0 border-t border-line bg-bg-panel">
              <div className="px-4 py-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-7 h-7 rounded-[2px] border border-success-500/50 bg-success-500/10 text-success-400 flex items-center justify-center text-xs font-bold flex-shrink-0">
                      ✓
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[13px] font-semibold text-text-primary leading-tight">片段完成</h3>
                      <p className="text-[11px] text-text-muted mt-0.5">
                        {challengeMode
                          ? isTimedChallenge
                            ? `剩余 ${challengeCountdown} 秒，继续下一个片段`
                            : '继续下一个片段'
                          : isLastStep
                          ? '正在进入本轮结果'
                          : isManualAdvance
                          ? '已通过 · 看完解析后点「下一段」继续'
                          : autoAdvancePaused
                          ? '自动下一段已暂停'
                          : `${AUTO_NEXT_DELAY_MS / 1000} 秒后进入下一段`}
                      </p>
                    </div>
                  </div>

                  {stepSummary && (
                    <div className="hidden md:flex items-center gap-6">
                      <div>
                        <div className="font-mono text-[16px] font-semibold text-text-primary leading-none tabular-nums">{stepSummary.wpm}</div>
                        <div className="lbl mt-1.5">WPM</div>
                      </div>
                      <div>
                        <div className="font-mono text-[16px] font-semibold text-success-400 leading-none tabular-nums">{stepSummary.accuracy}%</div>
                        <div className="lbl mt-1.5">准确率</div>
                      </div>
                      <div>
                        <div className={`font-mono text-[16px] font-semibold leading-none tabular-nums ${stepSummary.errors > 0 ? 'text-error-400' : 'text-text-muted'}`}>{stepSummary.errors}</div>
                        <div className="lbl mt-1.5">错误</div>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button onClick={handleReplayStep} className="cs-btn-ghost">
                      再来
                    </button>
                    {challengeMode && (
                      <button onClick={handleChallengeSettle} className="cs-btn-sm ml-1">
                        结束挑战
                      </button>
                    )}
                    {!challengeMode && (
                      <>
                        <button onClick={handleStopTraining} className="cs-btn-ghost">
                          停止
                        </button>
                        {!isLastStep && !isManualAdvance && (
                          <button onClick={handleToggleAutoAdvance} className="cs-btn-ghost">
                            {autoAdvancePaused ? '继续自动' : '暂停自动'}
                          </button>
                        )}
                      </>
                    )}
                    <button onClick={() => handleGoNext(true)} className="cs-btn-sm ml-1">
                      {isLastStep && !challengeMode ? '看结果' : '下一段'}
                      <span aria-hidden="true">→</span>
                    </button>
                  </div>
                </div>

                {/* 跟敲完成后的运行演示：真实执行刚敲完的解法代码 */}
                {runDemo && (
                  <div className={`mt-2.5 rounded-[2px] border px-3 py-2 font-mono text-[11px] flex flex-wrap items-center gap-x-3 gap-y-1 ${
                    runDemo.status === 'running'
                      ? 'border-line bg-bg-surface text-text-secondary'
                      : runDemo.status === 'done' && runDemo.match
                      ? 'border-success-500/40 bg-success-500/5 text-success-400'
                      : 'border-error-500/40 bg-error-500/5 text-error-400'
                  }`}>
                    <span className="flex-shrink-0 font-semibold">▶ 跟敲代码真实运行</span>
                    {runDemo.status === 'running' && <span className="animate-pulse">运行中…</span>}
                    {runDemo.status === 'done' && (
                      <>
                        <span className="font-semibold">{runDemo.match ? '✓ 输出正确' : '✗ 输出不符'}</span>
                        <span className="text-text-secondary">输出: {runDemo.output.trim() || '(空)'}</span>
                        {runDemo.expected && !runDemo.match && (
                          <span className="text-error-400">预期: {runDemo.expected.trim()}</span>
                        )}
                        <span className="ml-auto text-text-muted">{runDemo.timeMs}ms</span>
                      </>
                    )}
                    {runDemo.status === 'error' && (
                      <>
                        <span className="font-semibold">⚠ 运行环境不可用</span>
                        <span className="text-text-secondary truncate max-w-[480px]">
                          {(runDemo.error ?? '').split('\n')[0].slice(0, 100)}（跟敲本身已通过，可继续）
                        </span>
                      </>
                    )}
                  </div>
                )}

                {!challengeMode && (
                  <div className="mt-2.5 h-[2px] bg-bg-surface overflow-hidden">
                    <div
                      className="h-full bg-text-primary transition-all duration-100"
                      style={{ width: `${autoAdvancePercent}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
          )}
              </div>

              {/* 核心统计条 */}
              {showTypingChrome && (
                <CoreStatsBar wpm={wpm} accuracy={accuracy} errors={errors} maxCombo={maxCombo} flowScore={liveFlowScore} />
              )}

              {/* 完美一击特效 */}
              <PerfectStrike
                visible={perfectStrikeVisible}
                onComplete={handlePerfectStrikeComplete}
              />
            </main>
          </div>
        </PageShell>
      </div>
    </div>
  );
}
