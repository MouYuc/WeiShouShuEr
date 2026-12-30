import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeSyntax } from '@/utils/codeHighlight';
import { playSound } from '@/utils/soundEffects';
import { executeOnce } from '@/utils/judge';
import {
  evaluateOptimizeSubmission,
  isTimingGateEnabled,
  lastErrorLine,
  type OptimizeSubmissionResult,
} from '@/utils/optimize';
import { CodeMirrorEditor } from '@/components/editor/CodeMirrorEditor';
import { MarkdownLite } from '@/components/learn/MarkdownLite';
import type { OptimizeStep } from '@/types';

export interface OptimizeCompleteData {
  firstTry: boolean;
  attempts: number;
}

interface OptimizeEditorProps {
  step: OptimizeStep;
  language: string;
  onComplete: (data: OptimizeCompleteData) => void;
}

interface BaselineState {
  status: 'idle' | 'running' | 'done' | 'error';
  ms?: number;
  error?: string;
}

/**
 * 代码调优编辑器（optimize 步骤）：
 * 左侧 AI 原版（只读，可跑基准）→ 右侧重写 → 等价用例 + 相对时间闸门（参考解耗时 × 倍数）。
 */
export function OptimizeEditor({ step, language, onComplete }: OptimizeEditorProps) {
  const spec = step.optimize;
  const [code, setCode] = useState(spec.code);
  const [bottleneckChoice, setBottleneckChoice] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<BaselineState>({ status: 'idle' });
  const [result, setResult] = useState<OptimizeSubmissionResult | null>(null);
  const [running, setRunning] = useState(false);
  const [passed, setPassed] = useState(false);
  const [passedFirstTry, setPassedFirstTry] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const attemptsRef = useRef(0);
  const [showReference, setShowReference] = useState(false);

  const timeGateEnabled = isTimingGateEnabled(spec);
  const hasChecks = Boolean((spec.staticChecks && spec.staticChecks.length > 0) || (spec.forbiddenChecks && spec.forbiddenChecks.length > 0));

  // 切换步骤时重置（父组件通常用 key 重建，这里兜底）
  useEffect(() => {
    setCode(spec.code);
    setBottleneckChoice(null);
    setBaseline({ status: 'idle' });
    setResult(null);
    setRunning(false);
    setPassed(false);
    setPassedFirstTry(false);
    setAttempts(0);
    attemptsRef.current = 0;
    setShowReference(false);
  }, [step, spec.code]);

  const lines = useMemo(() => {
    const rows: { start: number; text: string }[] = [];
    let start = 0;
    for (let i = 0; i < spec.code.length; i += 1) {
      if (spec.code[i] === '\n') {
        rows.push({ start, text: spec.code.slice(start, i) });
        start = i + 1;
      }
    }
    if (start < spec.code.length) rows.push({ start, text: spec.code.slice(start) });
    return rows;
  }, [spec.code]);

  const syntax = useMemo(() => computeSyntax(spec.code, language), [spec.code, language]);

  const handleReset = () => {
    if (passed || running) return;
    playSound('click');
    setCode(spec.code);
    setBottleneckChoice(null);
    setResult(null);
  };

  // 第一步：先量——跑原版在基准输入上的真实耗时
  const handleBenchmark = async () => {
    if (!spec.benchmark || baseline.status === 'running') return;
    setBaseline({ status: 'running' });
    try {
      const r = await executeOnce(language, spec.code, spec.benchmark.stdin ?? '');
      if (r.success) {
        setBaseline({ status: 'done', ms: r.execution_time_ms });
      } else {
        setBaseline({ status: 'error', error: lastErrorLine(r.error) || '执行失败' });
      }
    } catch (err) {
      setBaseline({ status: 'error', error: String(err) });
    }
  };

  const handleSubmit = useCallback(async () => {
    if (passed || running) return;
    setRunning(true);
    let evaluation: OptimizeSubmissionResult;
    try {
      evaluation = await evaluateOptimizeSubmission({
        language,
        spec,
        code,
        bottleneckChoice,
        runOnce: executeOnce,
      });
    } catch (err) {
      evaluation = {
        changed: false,
        bottleneckOk: false,
        checksOk: false,
        checksMessages: null,
        equivOk: false,
        caseResults: null,
        gate: null,
        gateError: null,
        refError: null,
        runError: String(err),
        timingSkipped: false,
        timingOk: false,
        overall: false,
      };
    }
    const attemptsBefore = attemptsRef.current;
    attemptsRef.current = attemptsBefore + 1;
    setAttempts(attemptsBefore + 1);
    setResult(evaluation);
    setRunning(false);

    if (evaluation.overall) {
      setPassed(true);
      setPassedFirstTry(attemptsBefore === 0);
      playSound('success');
      onComplete({ firstTry: attemptsBefore === 0, attempts: attemptsBefore + 1 });
    } else {
      playSound('error');
    }
  }, [passed, running, spec, bottleneckChoice, code, language, onComplete]);

  const passedCases = result?.caseResults?.filter((c) => c.passed).length ?? 0;
  const totalCases = result?.caseResults?.length ?? 0;

  const pill = (active: boolean) =>
    `px-2.5 py-1.5 rounded-[2px] border font-mono text-xs leading-none transition-colors disabled:cursor-default ${
      active
        ? 'bg-text-primary text-bg-app border-text-primary'
        : 'border-line-strong text-text-secondary hover:text-text-primary hover:bg-bg-surface'
    }`;

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-bg-panel">
      {/* 卡头 */}
      <div className="flex items-center justify-between gap-2 h-11 px-4 bg-bg-panel border-b border-line flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <svg className="w-3.5 h-3.5 text-text-muted flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M13 10V3L4 14h7v7l9-11h-7z" />
          </svg>
          <span className="text-xs text-text-secondary truncate">
            {timeGateEnabled ? '代码调优 · 先量再改' : '代码调优 · 可读性重构'}
          </span>
          {spec.source && (
            <span className="cs-tag cs-tag-dim flex-shrink-0">{spec.source}</span>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {spec.benchmark && (
            <button
              onClick={handleBenchmark}
              disabled={baseline.status === 'running'}
              className="cs-btn-ghost h-7 px-2 text-[11px] border border-line-strong disabled:opacity-50"
              title="用原版代码跑一遍大规模基准输入，先看看它到底多慢"
            >
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
              {baseline.status === 'running' ? '跑基准中…' : '跑基准'}
            </button>
          )}
          {!passed && (
            <button
              onClick={handleReset}
              className="cs-btn-ghost h-7 px-2 text-[11px]"
            >
              重置
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 bg-bg-panel space-y-3">
        {/* 左右分栏：AI 原版（只读） | 你的优化（可编辑） */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="rounded-[2px] border border-line bg-bg-panel overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-3 py-2 border-b border-line bg-bg-surface/60">
              <span className="text-[11px] font-semibold text-text-primary">AI 原版 · 只读</span>
              <span className="font-mono text-[10px] text-text-muted">{spec.benchmark ? '先跑基准，再动手' : '先读懂，再重构'}</span>
            </div>
            <div className="px-3 py-2.5 font-mono text-[13px] leading-[1.85] overflow-auto max-h-[340px]">
              {lines.map((line, idx) => (
                <div key={idx} className="flex">
                  <span className="w-8 flex-shrink-0 pr-3 text-right text-[10.5px] leading-[1.85] select-none text-text-disabled">
                    {idx + 1}
                  </span>
                  <span className="whitespace-pre flex-1 min-w-0 text-text-primary">
                    {line.text.split('').map((char, offset) => (
                      <span key={offset} className={syntax[line.start + offset] || undefined}>
                        {char}
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
            {spec.benchmark && (
              <div className="px-3 py-2 border-t border-line text-[11px] font-mono mt-auto">
                {baseline.status === 'idle' && (
                  <span className="text-text-muted">
                    基准{spec.benchmark.note ? `「${spec.benchmark.note}」` : ''}：点右上角「跑基准」测原版耗时
                  </span>
                )}
                {baseline.status === 'running' && <span className="text-text-secondary animate-pulse">原版基准运行中…</span>}
                {baseline.status === 'done' && (
                  <span className="text-warning-400">
                    原版基准{spec.benchmark.note ? `（${spec.benchmark.note}）` : ''}：{baseline.ms} ms
                  </span>
                )}
                {baseline.status === 'error' && (
                  <span className="text-error-400">基准运行失败：{baseline.error}</span>
                )}
              </div>
            )}
          </div>

          <div className="rounded-[2px] border border-line bg-bg-panel overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-3 py-2 border-b border-line bg-bg-surface/60">
              <span className="text-[11px] font-semibold text-text-primary">你的优化 · 可编辑（Ctrl+Enter 提交）</span>
            </div>
            <CodeMirrorEditor
              value={code}
              onChange={setCode}
              language={language}
              readOnly={passed}
              onSubmit={handleSubmit}
              minHeight="240px"
              ariaLabel="优化代码编辑器"
              className="max-h-[340px] overflow-auto"
            />
          </div>
        </div>

        {/* 先判瓶颈 */}
        {spec.bottleneck && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-text-secondary flex-shrink-0">{spec.bottleneck.prompt || '先判瓶颈：原版的主要问题是？'}</span>
            {spec.bottleneck.options.map((opt) => {
              const active = bottleneckChoice === opt;
              return (
                <button
                  key={opt}
                  onClick={() => !passed && setBottleneckChoice(opt)}
                  aria-pressed={active}
                  disabled={passed}
                  className={pill(active)}
                >
                  {opt}
                </button>
              );
            })}
            {result && (
              <span className={`text-[11px] ${result.bottleneckOk ? 'text-success-400' : 'text-error-400'}`}>
                {result.bottleneckOk ? '✓ 瓶颈判断正确' : '✗ 瓶颈判断不对'}
              </span>
            )}
          </div>
        )}

        {/* 提交 */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleSubmit}
            disabled={running || passed}
            className="cs-btn-sm h-8 px-4"
          >
            {running ? '验证中…' : passed ? '已通过' : '提交调优'}
          </button>
          {attempts >= 3 && !passed && spec.referenceFix && (
            <button
              onClick={() => {
                setShowReference(true);
                setCode(spec.referenceFix);
              }}
              className="cs-link text-[11px]"
            >
              查看参考优化
            </button>
          )}
          {attempts > 0 && !passed && (
            <span className="text-[11px] text-text-muted">
              已提交 {attempts} 次 · 要通过：{changedHint(spec)}等价用例{timeGateEnabled ? ' + 时间闸门' : ''}
            </span>
          )}
        </div>

        {/* 反馈 */}
        <div aria-live="polite" aria-atomic="true">
          {result && !passed && (
            <div className="rounded-[2px] border border-error-500/40 bg-error-500/5 px-3.5 py-3 text-xs">
              <div className="font-semibold text-error-400 mb-1.5">还没通过，看看差在哪一步</div>
              <ul className="space-y-0.5 text-text-secondary">
                {spec.bottleneck && (
                  <li>{result.bottleneckOk ? '✓' : '✗'} ① 瓶颈判断</li>
                )}
                {hasChecks && (
                  <li>{result.checksOk ? '✓' : '✗'} 重构要求</li>
                )}
                <li>
                  {result.equivOk ? '✓' : '✗'} 等价用例
                  {result.caseResults && result.caseResults.length > 0 && (
                    <span className="ml-1 text-text-muted">（{passedCases}/{totalCases}）</span>
                  )}
                </li>
                {timeGateEnabled && (
                  <li>
                    {result.gate && result.gate.passed ? '✓' : '✗'} 时间闸门
                    {result.gate && (
                      <span className="ml-1 font-mono text-text-muted">
                        你的 {result.gate.userMs}ms · 阈值 ≤ {result.gate.thresholdMs}ms（参考 {result.gate.referenceMs}ms × {result.gate.speedupFactor}）
                      </span>
                    )}
                    {result.timingSkipped && <span className="ml-1 text-text-muted">（等价用例没全过，先不测时间）</span>}
                    {result.gateError && <span className="ml-1 text-error-400">运行失败：{result.gateError}</span>}
                    {result.refError && <span className="ml-1 text-error-400">{result.refError}</span>}
                  </li>
                )}
              </ul>
              {!result.changed && (
                <div className="mt-1.5 text-[11px] text-error-400">
                  优化后的代码和原版一模一样——先动手重写，再提交。
                </div>
              )}
              {!result.checksOk && result.checksMessages && result.checksMessages.length > 0 && (
                <ul className="mt-1.5 space-y-0.5 text-[11px] text-error-400 list-disc pl-4">
                  {result.checksMessages.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              )}
              {result.caseResults && result.caseResults.length > 0 && (
                <div className="mt-2 rounded-[2px] border border-line bg-bg-panel px-3 py-2 space-y-1">
                  {result.caseResults.map((c) => (
                    <div key={c.index} className={`font-mono text-[11px] ${c.passed ? 'text-success-400' : 'text-error-400'}`}>
                      {c.passed ? '✓' : '✗'} 用例 {c.index + 1}
                      {c.note ? ` · ${c.note}` : ''}
                      {!c.passed && (
                        <div className="pl-4 text-text-secondary">
                          {c.error
                            ? `错误：${lastErrorLine(c.error) || '执行失败'}`
                            : `输出 ${c.actual?.trim() || '(空)'} · 预期 ${c.expected?.trim() ?? ''}`}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {result.runError && (
                <div className="mt-1.5 text-[11px] text-error-400">运行环境不可用：{result.runError.slice(0, 100)}</div>
              )}
            </div>
          )}

          {passed && (
            <div className="rounded-[2px] border border-success-500/40 bg-success-500/5 px-3.5 py-3 text-xs space-y-2">
              <div className="font-semibold text-success-400">
                调优通过！{passedFirstTry ? '（首答全对）' : `（第 ${attempts} 次提交通过）`}
              </div>

              {/* 取舍卡 */}
              {(spec.complexity || result?.gate) && (
                <div className="rounded-[2px] border border-line bg-bg-panel px-3 py-2.5">
                  <div className="lbl mb-1.5">取舍卡</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[11px] text-text-secondary">
                    {spec.complexity && (
                      <>
                        <div>时间复杂度：{spec.complexity.timeBefore} → <span className="text-success-400">{spec.complexity.timeAfter}</span></div>
                        {(spec.complexity.spaceBefore || spec.complexity.spaceAfter) && (
                          <div>空间复杂度：{spec.complexity.spaceBefore ?? '—'} → <span className="text-text-primary">{spec.complexity.spaceAfter ?? '—'}</span></div>
                        )}
                      </>
                    )}
                    {result?.gate && (
                      <div className="sm:col-span-2">
                        基准耗时：{baseline.status === 'done' ? `原版 ${baseline.ms}ms → ` : ''}
                        <span className="text-text-primary">参考 {result.gate.referenceMs}ms</span> →{' '}
                        <span className="text-success-400">你的 {result.gate.userMs}ms</span>
                        <span className="text-text-muted">（阈值 ≤ {result.gate.thresholdMs}ms）</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {spec.lesson && (
                <MarkdownLite text={spec.lesson} className="text-text-secondary leading-relaxed whitespace-pre-wrap" />
              )}
              {spec.explanation && (
                <MarkdownLite text={spec.explanation} className="text-text-secondary leading-relaxed whitespace-pre-wrap" />
              )}
              {spec.referenceFix && (
                <div>
                  <button
                    onClick={() => setShowReference((v) => !v)}
                    className="cs-link text-[11px]"
                  >
                    {showReference ? '收起参考优化' : '查看参考优化'}
                  </button>
                  {showReference && (
                    <pre className="mt-2 rounded-[2px] border border-line bg-bg-panel p-3 font-mono text-[11px] leading-relaxed text-text-primary overflow-auto whitespace-pre">
                      {spec.referenceFix}
                    </pre>
                  )}
                </div>
              )}
              <div className="flex items-center gap-1.5 text-success-400 font-semibold">
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 13l4 4L19 7" />
                </svg>
                步骤通过！
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function changedHint(spec: OptimizeStep['optimize']): string {
  const hasBottleneck = Boolean(spec.bottleneck);
  const hasChecks = Boolean((spec.staticChecks && spec.staticChecks.length > 0) || (spec.forbiddenChecks && spec.forbiddenChecks.length > 0));
  const parts = ['真的改动代码'];
  if (hasBottleneck) parts.push('瓶颈判断');
  if (hasChecks) parts.push('重构要求');
  return parts.join(' + ') + ' + ';
}
