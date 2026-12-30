import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeSyntax } from '@/utils/codeHighlight';
import { playSound } from '@/utils/soundEffects';
import {
  compareCaseOutput,
  evaluateForbiddenChecks,
  evaluateStaticChecks,
  executeOnce,
  runJudgeCases,
  type CaseResult,
} from '@/utils/judge';
import { CodeMirrorEditor } from '@/components/editor/CodeMirrorEditor';
import { MarkdownLite } from '@/components/learn/MarkdownLite';
import { EnvPreflightBanner } from '@/components/learn/EnvPreflightBanner';
import type { ExecutionResult, ReviewStep, ReviewVerdict } from '@/types';

export interface ReviewCompleteData {
  firstTry: boolean;
  attempts: number;
}

interface ReviewEditorProps {
  step: ReviewStep;
  language: string;
  onComplete: (data: ReviewCompleteData) => void;
}

const VERDICT_OPTIONS: Array<{ value: ReviewVerdict; label: string }> = [
  { value: 'merge', label: '可直接合并' },
  { value: 'revise', label: '需修改' },
  { value: 'rewrite', label: '必须重写' },
];

interface SubmitResult {
  verdictOk: boolean;
  linesOk: boolean;
  typesOk: boolean;
  fixOk: boolean;
  fixUnchanged: boolean;
  caseResults: CaseResult[] | null;
  staticMessages: string[] | null;
  runError: string | null;
}

function sameSet<T>(selected: Set<T>, expected: T[]): boolean {
  if (selected.size !== expected.length) return false;
  return expected.every((item) => selected.has(item));
}

function lastErrorLine(error: string | null | undefined): string {
  if (!error) return '';
  const rows = error.split('\n').map((r) => r.trim()).filter(Boolean);
  return (rows[rows.length - 1] ?? '').slice(0, 160);
}

/**
 * AI 代码审查编辑器（review 步骤）：
 * ① 结论 → ② 缺陷行（点选行号）→ ③ 缺陷类型（多选标签）→ ④ 写修复代码并过隐藏用例
 */
export function ReviewEditor({ step, language, onComplete }: ReviewEditorProps) {
  const spec = step.review;
  const [verdict, setVerdict] = useState<ReviewVerdict | null>(null);
  const [selectedLines, setSelectedLines] = useState<Set<number>>(new Set());
  const [selectedTypes, setSelectedTypes] = useState<Set<string>>(new Set());
  const [fixCode, setFixCode] = useState(spec.fixStarter ?? '');
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [running, setRunning] = useState(false);
  const [passed, setPassed] = useState(false);
  const [passedFirstTry, setPassedFirstTry] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const attemptsRef = useRef(0);
  const [showReference, setShowReference] = useState(false);
  const [reproRunning, setReproRunning] = useState(false);
  const [reproResult, setReproResult] = useState<{ result: ExecutionResult; matched: boolean } | null>(null);

  // 切换步骤时重置（父组件通常用 key 重建，这里兜底）
  useEffect(() => {
    setVerdict(null);
    setSelectedLines(new Set());
    setSelectedTypes(new Set());
    setFixCode(spec.fixStarter ?? '');
    setResult(null);
    setRunning(false);
    setPassed(false);
    setPassedFirstTry(false);
    setAttempts(0);
    attemptsRef.current = 0;
    setShowReference(false);
    setReproResult(null);
  }, [step, spec.fixStarter]);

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

  const toggleLine = (lineNo: number) => {
    if (passed) return;
    setSelectedLines((prev) => {
      const next = new Set(prev);
      if (next.has(lineNo)) next.delete(lineNo);
      else next.add(lineNo);
      return next;
    });
  };

  const toggleType = (type: string) => {
    if (passed) return;
    setSelectedTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  const handleReset = () => {
    if (passed) return;
    playSound('click');
    setVerdict(null);
    setSelectedLines(new Set());
    setSelectedTypes(new Set());
    setFixCode(spec.fixStarter ?? '');
    setResult(null);
  };

  const handleRepro = async () => {
    if (!spec.repro || reproRunning) return;
    setReproRunning(true);
    setReproResult(null);
    try {
      const r = await executeOnce(language, spec.code, spec.repro.stdin);
      const matched = r.success && compareCaseOutput(r.output, spec.repro.expectedOutput);
      setReproResult({ result: r, matched });
    } catch (err) {
      setReproResult({
        result: { success: false, output: '', error: String(err), execution_time_ms: 0, error_type: 'RuntimeError' },
        matched: false,
      });
    } finally {
      setReproRunning(false);
    }
  };

  const handleSubmit = useCallback(async () => {
    if (passed || running) return;
    const verdictOk = verdict === spec.verdict;
    const linesOk = sameSet(selectedLines, spec.defectLines);
    const typesOk = sameSet(selectedTypes, spec.defectTypes);
    const cases = spec.cases ?? [];
    const staticChecks = spec.staticChecks ?? [];
    const forbiddenChecks = spec.forbiddenChecks ?? [];

    setRunning(true);
    let caseResults: CaseResult[] | null = null;
    let staticMessages: string[] | null = null;
    let runError: string | null = null;
    let fixOk = true;

    // 需修改 / 必须重写 时，修复代码必须真的改过（不能原样提交）
    const fixUnchanged = spec.verdict !== 'merge' && fixCode.trim() === spec.code.trim();
    if (fixUnchanged) fixOk = false;

    if (cases.length > 0) {
      caseResults = await runJudgeCases(language, fixCode, cases);
      fixOk = fixOk && caseResults.every((c) => c.passed);
    }
    if (staticChecks.length > 0 || forbiddenChecks.length > 0) {
      const required = evaluateStaticChecks(fixCode, staticChecks);
      const forbidden = evaluateForbiddenChecks(fixCode, forbiddenChecks);
      staticMessages = [...required.failedMessages, ...forbidden.failedMessages];
      fixOk = fixOk && required.passed && forbidden.passed;
    }
    if (cases.length === 0 && staticChecks.length === 0 && forbiddenChecks.length === 0) {
      // 未配置判定：要求修复代码非空且与待审代码不同
      fixOk = fixOk && fixCode.trim().length > 0 && fixCode.trim() !== spec.code.trim();
    }

    const overall = verdictOk && linesOk && typesOk && fixOk;
    const attemptsBefore = attemptsRef.current;
    attemptsRef.current = attemptsBefore + 1;
    setAttempts(attemptsBefore + 1);
    setResult({ verdictOk, linesOk, typesOk, fixOk, fixUnchanged, caseResults, staticMessages, runError });
    setRunning(false);

    if (overall) {
      setPassed(true);
      setPassedFirstTry(attemptsBefore === 0);
      playSound('success');
      onComplete({ firstTry: attemptsBefore === 0, attempts: attemptsBefore + 1 });
    } else {
      playSound('error');
    }
  }, [passed, running, verdict, selectedLines, selectedTypes, spec, language, fixCode, onComplete]);

  const selectedLineList = [...selectedLines].sort((a, b) => a - b);
  const passedCases = result?.caseResults?.filter((c) => c.passed).length ?? 0;
  const totalCases = result?.caseResults?.length ?? 0;

  const pill = (active: boolean) =>
    `px-2.5 py-1.5 rounded-[2px] border text-xs leading-none transition-colors disabled:cursor-default ${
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
            <path d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
          </svg>
          <span className="text-xs text-text-secondary truncate">AI 代码审查 · 审查四问</span>
          {spec.source && (
            <span className="cs-tag cs-tag-dim flex-shrink-0">{spec.source}</span>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {spec.repro && (
            <button
              onClick={handleRepro}
              disabled={reproRunning}
              className="cs-btn-ghost h-7 px-2 text-[11px] border border-line-strong disabled:opacity-50"
              title="用待审代码跑一个触发用例，先看到问题再下结论"
            >
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
              {reproRunning ? '运行中…' : '复现问题'}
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

      <EnvPreflightBanner language={language} />

      <div className="flex-1 overflow-auto p-4 bg-bg-panel space-y-3">
        {/* 待审代码卡（行号可点选） */}
        <div className="rounded-[2px] border border-line bg-bg-surface/50 px-3 py-2.5">
          <div className="lbl mb-2">点击行号或整行，标记你认为有缺陷的代码行</div>
          <div className="font-mono text-[13px] leading-[1.85]">
            {lines.map((line, idx) => {
              const lineNo = idx + 1;
              const selected = selectedLines.has(lineNo);
              return (
                <div
                  key={lineNo}
                  role="button"
                  tabIndex={passed ? -1 : 0}
                  aria-pressed={selected}
                  aria-label={`第 ${lineNo} 行${selected ? '，已标记为缺陷行' : ''}`}
                  onClick={() => toggleLine(lineNo)}
                  onKeyDown={(e) => {
                    if (!passed && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      toggleLine(lineNo);
                    }
                  }}
                  className={`flex rounded-[2px] transition-colors ${
                    passed
                      ? 'cursor-default'
                      : 'cursor-pointer hover:bg-bg-surface focus:outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-text-primary'
                  } ${selected ? 'bg-[rgb(var(--c-err-bg))] ring-1 ring-inset ring-[rgb(var(--c-err-bd))]' : ''}`}
                >
                  <span className={`w-9 flex-shrink-0 pr-3 text-right text-[10.5px] leading-[1.85] select-none ${selected ? 'text-error-400 font-semibold' : 'text-text-disabled'}`}>
                    {lineNo}
                  </span>
                  <span className="whitespace-pre flex-1 min-w-0 text-text-primary">
                    {line.text.split('').map((char, offset) => (
                      <span key={offset} className={syntax[line.start + offset] || undefined}>
                        {char}
                      </span>
                    ))}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 复现结果 */}
        {reproResult && spec.repro && (
          <div
            aria-live="polite"
            className={`rounded-[2px] border px-3 py-2 text-[11px] font-mono ${
              reproResult.matched
                ? 'border-success-500/40 bg-success-500/5 text-success-400'
                : 'border-[rgb(var(--c-warn-bd))] bg-[rgb(var(--c-warn-bg))] text-warning-400'
            }`}
          >
            <span className="font-semibold">▶ 复现{spec.repro.note ? `「${spec.repro.note}」` : ''}：</span>
            {reproResult.matched ? (
              <span>运行通过{spec.repro.expectedOutput !== undefined ? '，输出符合预期' : ''}</span>
            ) : reproResult.result.success ? (
              <span className="text-text-secondary">
                输出 <span className="text-warning-400">{reproResult.result.output.trim() || '(空)'}</span>
                {spec.repro.expectedOutput !== undefined && (
                  <>
                    {' '}· 预期 <span className="text-success-400">{spec.repro.expectedOutput.trim() || '(空)'}</span>
                  </>
                )}
              </span>
            ) : (
              <span className="text-error-400">
                {lastErrorLine(reproResult.result.error) || '运行失败'}
              </span>
            )}
          </div>
        )}

        {/* ① 结论 */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="lbl flex-shrink-0">① 结论</span>
          {VERDICT_OPTIONS.map((opt) => {
            const active = verdict === opt.value;
            return (
              <button
                key={opt.value}
                onClick={() => !passed && setVerdict(opt.value)}
                aria-pressed={active}
                disabled={passed}
                className={pill(active)}
              >
                {opt.label}
              </button>
            );
          })}
          {result && (
            <span className={`ml-auto text-[11px] ${result.verdictOk ? 'text-success-400' : 'text-error-400'}`}>
              {result.verdictOk ? '✓ 结论正确' : '✗ 结论不对：能不能用、要不要改、还是推倒重来？'}
            </span>
          )}
        </div>

        {/* ② 缺陷行 + ③ 缺陷类型 */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="lbl flex-shrink-0">② 缺陷行</span>
          <span className={`font-mono text-[11px] ${selectedLineList.length ? 'text-error-400' : 'text-text-muted'}`}>
            {selectedLineList.length > 0 ? `第 ${selectedLineList.join('、')} 行` : '（在上方代码上点选）'}
          </span>
          {result && (
            <span className={`text-[11px] ${result.linesOk ? 'text-success-400' : 'text-error-400'}`}>
              {result.linesOk ? '✓ 缺陷行正确' : '✗ 缺陷行不对：还没选全，或多选了无关的行'}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="lbl flex-shrink-0 mr-0.5">③ 缺陷类型</span>
          {spec.typeOptions.map((type) => {
            const active = selectedTypes.has(type);
            return (
              <button
                key={type}
                onClick={() => toggleType(type)}
                aria-pressed={active}
                disabled={passed}
                className={pill(active)}
              >
                {type}
              </button>
            );
          })}
          {result && (
            <span className={`text-[11px] ${result.typesOk ? 'text-success-400' : 'text-error-400'}`}>
              {result.typesOk ? '✓ 类型正确' : '✗ 类型不对：多选或少选了'}
            </span>
          )}
        </div>

        {/* ④ 修复 */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs text-text-secondary">④ 修复 · 写出修复后的完整代码（Ctrl+Enter 提交审查）</span>
            {!passed && attempts >= 3 && spec.referenceFix && (
              <button
                onClick={() => {
                  setShowReference(true);
                  setFixCode(spec.referenceFix ?? '');
                }}
                className="cs-link text-[11px]"
              >
                查看参考修复
              </button>
            )}
          </div>
          <div className="rounded-[2px] border border-line bg-bg-panel overflow-hidden">
            <CodeMirrorEditor
              value={fixCode}
              onChange={setFixCode}
              language={language}
              readOnly={passed}
              onSubmit={handleSubmit}
              minHeight="170px"
              ariaLabel="修复代码编辑器"
              className="max-h-[320px] overflow-auto"
            />
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              onClick={handleSubmit}
              disabled={running || passed}
              className="cs-btn-sm h-8 px-4"
            >
              {running ? '运行验证中…' : passed ? '已通过' : '提交审查'}
            </button>
            {attempts > 0 && !passed && (
              <span className="text-[11px] text-text-muted">已提交 {attempts} 次 · 四问全对且修复通过隐藏用例才算过</span>
            )}
          </div>
        </div>

        {/* 提交反馈 */}
        <div aria-live="polite" aria-atomic="true">
          {result && !passed && (
            <div className="rounded-[2px] border border-error-500/40 bg-error-500/5 px-3.5 py-3 text-xs">
              <div className="font-semibold text-error-400 mb-1.5">还没通过，看看哪一问差一点</div>
              <ul className="space-y-0.5 text-text-secondary">
                <li>{result.verdictOk ? '✓' : '✗'} ① 结论</li>
                <li>{result.linesOk ? '✓' : '✗'} ② 缺陷行</li>
                <li>{result.typesOk ? '✓' : '✗'} ③ 缺陷类型</li>
                <li>
                  {result.fixOk ? '✓' : '✗'} ④ 修复
                  {result.caseResults && result.caseResults.length > 0 && (
                    <span className="ml-1 text-text-muted">（隐藏用例 {passedCases}/{totalCases}）</span>
                  )}
                  {result.runError && <span className="ml-1 text-error-400">运行环境不可用：{result.runError.slice(0, 80)}</span>}
                </li>
              </ul>
              {!result.fixUnchanged && result.staticMessages && result.staticMessages.length > 0 && (
                <ul className="mt-1.5 space-y-0.5 text-[11px] text-error-400 list-disc pl-4">
                  {result.staticMessages.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              )}
              {result.fixUnchanged && (
                <div className="mt-1.5 text-[11px] text-error-400">
                  修复代码和待审代码一模一样——结论是需修改 / 必须重写时，要真的把代码改掉
                </div>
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
            </div>
          )}

          {passed && (
            <div className="rounded-[2px] border border-success-500/40 bg-success-500/5 px-3.5 py-3 text-xs">
              <div className="font-semibold text-success-400">
                审查通过！{passedFirstTry ? '（首答四问全对）' : `（第 ${attempts} 次提交通过）`}
              </div>
              {spec.lesson && (
                <div className="mt-2.5 rounded-[2px] border border-line bg-bg-panel px-3 py-2.5">
                  <div className="lbl mb-1.5">AI 的坑</div>
                  <MarkdownLite text={spec.lesson} className="text-text-secondary leading-relaxed whitespace-pre-wrap" />
                </div>
              )}
              {spec.explanation && (
                <MarkdownLite text={spec.explanation} className="mt-2.5 text-text-secondary leading-relaxed whitespace-pre-wrap" />
              )}
              {spec.referenceFix && (
                <div className="mt-2.5">
                  <button
                    onClick={() => setShowReference((v) => !v)}
                    className="cs-link text-[11px]"
                  >
                    {showReference ? '收起参考修复' : '查看参考修复'}
                  </button>
                  {showReference && (
                    <pre className="mt-2 rounded-[2px] border border-line bg-bg-panel p-3 font-mono text-[11px] leading-relaxed text-text-primary overflow-auto whitespace-pre">
                      {spec.referenceFix}
                    </pre>
                  )}
                </div>
              )}
              <div className="mt-2.5 flex items-center gap-1.5 text-success-400 font-semibold">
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
