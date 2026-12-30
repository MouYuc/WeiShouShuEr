import { useState, useRef, useEffect, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { CodingStep, ExecutionResult } from '@/types';
import { evaluateValidation, evaluateCodingStep, hasEffectiveValidation } from '@/utils/validation';
import { executeBatch, mapBatchResults, type CaseResult } from '@/utils/judge';
import { playSound } from '@/utils/soundEffects';
import { CodeMirrorEditor } from './CodeMirrorEditor';
import { MarkdownLite } from '@/components/learn/MarkdownLite';
import { EnvPreflightBanner } from '@/components/learn/EnvPreflightBanner';

/** 手写层通过时回传的成绩（普通 coding 步骤不传） */
export interface WriteCompleteData {
  firstTry: boolean;
  attempts: number;
  /** 通过前曾查看参考解 */
  skipped: boolean;
}

interface CodeEditorProps {
  step: CodingStep;
  language: string;
  onComplete: (data?: WriteCompleteData) => void;
}

function lastErrorLine(error: string | null | undefined): string {
  if (!error) return '';
  const rows = error.split('\n').map((r) => r.trim()).filter(Boolean);
  return (rows[rows.length - 1] ?? '').slice(0, 160);
}

export function CodeEditor({ step, language, onComplete }: CodeEditorProps) {
  const handWrite = Boolean(step.handWrite);
  const hiddenCases = step.hiddenCases ?? [];
  const [code, setCode] = useState(step.starter || '');
  const [isRunning, setIsRunning] = useState(false);
  const [execResult, setExecResult] = useState<ExecutionResult | null>(null);
  const [validationMsg, setValidationMsg] = useState<{ passed: boolean; message: string } | null>(null);
  const [hiddenResults, setHiddenResults] = useState<CaseResult[] | null>(null);
  const [publicPassed, setPublicPassed] = useState<boolean | null>(null);
  const [passed, setPassed] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [passedAttempts, setPassedAttempts] = useState(1);
  const [passedSkipped, setPassedSkipped] = useState(false);
  const completedRef = useRef(false);
  const attemptsRef = useRef(0);
  const viewedAnswerRef = useRef(false);

  // 切换步骤时重置状态
  useEffect(() => {
    setCode(step.starter || '');
    setExecResult(null);
    setValidationMsg(null);
    setHiddenResults(null);
    setPublicPassed(null);
    setPassed(false);
    setShowAnswer(false);
    setAttempts(0);
    setPassedAttempts(1);
    setPassedSkipped(false);
    completedRef.current = false;
    attemptsRef.current = 0;
    viewedAnswerRef.current = false;
  }, [step]);

  const handleReset = useCallback(() => {
    setCode(step.starter || '');
    setExecResult(null);
    setValidationMsg(null);
    setHiddenResults(null);
    setPublicPassed(null);
    setPassed(false);
  }, [step]);

  const answerLocked = handWrite && attempts === 0 && !showAnswer;
  const answerDisabled = answerLocked || (handWrite && passed);

  const handleShowAnswer = useCallback(() => {
    if (answerLocked) return;
    if (handWrite) {
      // 手写模式：提交过一版才解锁；点击后把参考解填入编辑器，方便对照重写
      setCode(step.answer);
      viewedAnswerRef.current = true;
      setShowAnswer(true);
      return;
    }
    if (showAnswer) {
      setShowAnswer(false);
    } else {
      const confirmed = window.confirm('确定查看答案？查看后将无法获得该步骤的学习成就。');
      if (confirmed) {
        setCode(step.answer);
        setShowAnswer(true);
      }
    }
  }, [answerLocked, handWrite, showAnswer, step.answer]);

  const handleRun = useCallback(async () => {
    if (isRunning || passed) return;

    setIsRunning(true);
    setValidationMsg(null);
    setExecResult(null);
    setHiddenResults(null);
    setPublicPassed(null);

    // 步骤1：前端验证（无实际条件的 contains 规则跳过，只跑用例）
    if (hasEffectiveValidation(step.validation)) {
      const vr = evaluateValidation(code, step.validation);
      setValidationMsg(vr);
      if (!vr.passed) {
        setIsRunning(false);
        return;
      }
    }

    // 记录一次提交（因校验失败未真正执行的不计入）
    const attemptNo = attemptsRef.current + 1;
    attemptsRef.current = attemptNo;
    setAttempts(attemptNo);

    const markPassed = () => {
      if (completedRef.current) return;
      completedRef.current = true;
      setPassed(true);
      setPassedAttempts(attemptNo);
      setPassedSkipped(viewedAnswerRef.current);
      playSound('success');
      onComplete(
        handWrite
          ? { firstTry: attemptNo === 1, attempts: attemptNo, skipped: viewedAnswerRef.current }
          : undefined,
      );
    };
    const settle = (ok: boolean) => {
      if (ok) markPassed();
      else if (handWrite) playSound('error');
    };

    // 步骤2：执行
    try {
      if (hiddenCases.length > 0) {
        // 批量：公开样例 + 隐藏用例一次提交；编译型语言只编译一次、TypeScript 只类型检查一次
        const batch = await executeBatch(language, code, [step.stdin, ...hiddenCases.map((c) => c.stdin)]);
        const result = batch[0];
        if (!result) throw new Error('批量执行未返回结果');
        setExecResult(result);

        const evalResult = evaluateCodingStep({
          executionSuccess: result.success,
          stdout: result.output,
          expectedOutput: step.expectedOutput,
          sourceCode: code,
          validation: step.validation,
        });
        setPublicPassed(evalResult.passed);

        const cases = mapBatchResults(hiddenCases, batch.slice(1));
        setHiddenResults(cases);
        settle(evalResult.passed && cases.every((r) => r.passed));
      } else {
        const result = await invoke<ExecutionResult>('execute_code', {
          language,
          code,
          stdin: step.stdin ?? null,
        });
        setExecResult(result);
        const evalResult = evaluateCodingStep({
          executionSuccess: result.success,
          stdout: result.output,
          expectedOutput: step.expectedOutput,
          sourceCode: code,
          validation: step.validation,
        });
        setPublicPassed(evalResult.passed);
        settle(evalResult.passed);
      }
    } catch (err) {
      setExecResult({
        success: false,
        output: '',
        error: String(err),
        execution_time_ms: 0,
        error_type: 'RuntimeError',
      });
      setPublicPassed(false);
    } finally {
      setIsRunning(false);
    }
  }, [code, step, language, isRunning, passed, onComplete, handWrite, hiddenCases]);

  const hiddenPassCount = hiddenResults ? hiddenResults.filter((r) => r.passed).length : 0;

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-bg-panel">
      <EnvPreflightBanner language={language} />
      {/* 工具栏 */}
      <div className="flex items-center justify-between gap-3 h-11 px-4 bg-bg-panel border-b border-line flex-shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-xs text-text-secondary font-mono flex items-center gap-1.5">
            <svg className="w-3.5 h-3.5 text-text-muted flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            {language === 'java' ? 'Main.java' : language === 'python' ? 'main.py' : language === 'typescript' ? 'main.ts' : language === 'cpp' || language === 'c++' ? 'main.cpp' : 'main.js'}
          </span>
          {handWrite && (
            <span className="cs-tag cs-tag-solid">
              从零手写 · {attempts === 0 ? '尚未提交' : `第 ${attempts} 次提交`}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            onClick={handleRun}
            disabled={isRunning || passed}
            className="cs-btn-sm h-8 px-3.5"
          >
            {isRunning ? (
              <>
                <svg className="w-3.5 h-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                运行中…
              </>
            ) : (
              <>
                <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M8 5v14l11-7z" />
                </svg>
                {handWrite ? '提交运行' : '运行'}
              </>
            )}
          </button>
          <button
            onClick={handleReset}
            className="cs-btn-ghost"
          >
            重置
          </button>
          <button
            onClick={handleShowAnswer}
            disabled={answerDisabled}
            title={answerLocked ? '先提交一版（点「提交运行」），再看参考解' : undefined}
            className={`h-8 px-3 rounded-[2px] border text-xs leading-none transition-colors ${
              showAnswer
                ? 'text-warning-400 bg-[rgb(var(--c-warn-bg))] border-[rgb(var(--c-warn-bd))]'
                : answerDisabled
                  ? 'text-text-disabled border-line cursor-not-allowed'
                  : 'text-text-secondary border-line hover:text-text-primary hover:border-line-strong'
            }`}
          >
            {handWrite
              ? passed && !showAnswer
                ? '已通过'
                : showAnswer
                  ? '已参考 · 可重写'
                  : answerLocked
                    ? '先交一版再看参考'
                    : '查看参考'
              : showAnswer ? '已查看答案' : '查看答案'}
          </button>
        </div>
      </div>

      {/* 代码编辑区（CodeMirror 6：语法高亮 / 括号匹配 / 自动缩进，Ctrl+Enter 运行） */}
      <CodeMirrorEditor
        value={code}
        onChange={(value) => {
          if (!passed) setCode(value);
        }}
        language={language}
        readOnly={passed}
        onSubmit={handleRun}
        minHeight="200px"
        ariaLabel="代码编辑器"
        className={`flex-1 min-h-0 overflow-auto ${passed ? 'opacity-60' : ''}`}
      />

      {/* 结果区域 */}
      <div className="border-t border-line bg-bg-surface/50 overflow-auto flex-shrink-0" style={{ maxHeight: '14rem' }}>
        {execResult || validationMsg || hiddenResults ? (
          <div className="p-4 space-y-2.5 text-xs">
            {/* 校验结果 */}
            {validationMsg && (
              <div className={`flex items-center gap-2 px-3 py-2 rounded-[2px] border ${
                validationMsg.passed
                  ? 'border-success-500/40 bg-success-500/5 text-success-400'
                  : 'border-error-500/40 bg-error-500/5 text-error-400'
              }`}>
                {validationMsg.passed ? (
                  <svg className="w-3.5 h-3.5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  <svg className="w-3.5 h-3.5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="15" y1="9" x2="9" y2="15" />
                    <line x1="9" y1="9" x2="15" y2="15" />
                  </svg>
                )}
                <span>校验: {validationMsg.message}</span>
              </div>
            )}

            {/* 非致命提示（如未找到 tsc：仅运行、未做类型检查） */}
            {execResult?.warning && (
              <div className="flex items-start gap-2 px-3 py-2 rounded-[2px] border border-[rgb(var(--c-warn-bd))] bg-[rgb(var(--c-warn-bg))] text-warning-400">
                <svg className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
                </svg>
                <span>{execResult.warning}</span>
              </div>
            )}

            {/* 执行结果 */}
            {execResult && (
              <div className={`px-3 py-2.5 rounded-[2px] border ${
                execResult.success
                  ? 'border-success-500/40 bg-success-500/5'
                  : 'border-error-500/40 bg-error-500/5'
              }`}>
                <div className={`flex items-center gap-2 ${
                  execResult.success ? 'text-success-400' : 'text-error-400'
                }`}>
                  {execResult.success ? (
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 13l4 4L19 7" />
                    </svg>
                  ) : (
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="15" y1="9" x2="9" y2="15" />
                      <line x1="9" y1="9" x2="15" y2="15" />
                    </svg>
                  )}
                  <span className="font-semibold">
                    {handWrite ? '公开样例 · ' : ''}
                    {execResult.success
                      ? '执行成功'
                      : execResult.error_type === 'CompileError'
                        ? '编译失败'
                        : execResult.error_type === 'Timeout'
                          ? '执行超时'
                          : '执行失败'}
                  </span>
                  {handWrite && publicPassed !== null && execResult.success && (
                    <span className={`cs-tag ${publicPassed ? 'cs-tag-ok' : 'cs-tag-err'}`}>
                      {publicPassed ? '输出匹配' : '输出不匹配'}
                    </span>
                  )}
                  <span className="font-mono text-[10.5px] text-text-muted ml-auto">
                    {execResult.execution_time_ms}ms
                  </span>
                </div>

                {/* 输出 */}
                {execResult.output && (
                  <div className="mt-2.5">
                    <div className="lbl mb-1">输出</div>
                    <pre className="text-text-primary font-mono whitespace-pre-wrap bg-bg-panel p-3 rounded-[2px] border border-line">
                      {execResult.output || '(无输出)'}
                    </pre>
                  </div>
                )}

                {/* 公开样例未匹配时给出预期，方便对照 */}
                {handWrite && publicPassed === false && step.expectedOutput && execResult.success && (
                  <div className="mt-2.5">
                    <div className="lbl mb-1">示例预期输出</div>
                    <pre className="text-text-primary font-mono whitespace-pre-wrap bg-bg-panel p-3 rounded-[2px] border border-line">
                      {step.expectedOutput}
                    </pre>
                  </div>
                )}

                {/* 错误信息 */}
                {execResult.error && (
                  <div className="mt-2.5">
                    <div className="lbl mb-1">错误信息</div>
                    <pre className="text-error-400 font-mono whitespace-pre-wrap bg-[rgb(var(--c-err-bg))] p-3 rounded-[2px] border border-[rgb(var(--c-err-bd))]">
                      {execResult.error}
                    </pre>
                  </div>
                )}
              </div>
            )}

            {/* 隐藏用例结果（只报是否通过，不展示输入与预期输出） */}
            {hiddenResults && hiddenResults.length > 0 && (
              <div className={`px-3 py-2.5 rounded-[2px] border ${
                hiddenPassCount === hiddenResults.length
                  ? 'border-success-500/40 bg-success-500/5'
                  : 'border-line bg-bg-panel'
              }`}>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className={`font-semibold ${hiddenPassCount === hiddenResults.length ? 'text-success-400' : 'text-text-primary'}`}>
                    隐藏用例 {hiddenPassCount}/{hiddenResults.length} 通过
                  </span>
                  <span className="text-[10px] text-text-muted">未通过的用例不展示输入与预期输出</span>
                </div>
                <div className="space-y-1">
                  {hiddenResults.map((r) => (
                    <div key={r.index} className="flex items-center gap-2 text-[11px]">
                      {r.passed ? (
                        <svg className="w-3.5 h-3.5 flex-shrink-0 text-success-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 13l4 4L19 7" />
                        </svg>
                      ) : (
                        <svg className="w-3.5 h-3.5 flex-shrink-0 text-error-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                          <path d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      )}
                      <span className={r.passed ? 'text-text-primary' : 'text-text-secondary'}>
                        用例 {r.index + 1}
                        {r.note ? `（${r.note}）` : ''}
                      </span>
                      {!r.passed && (
                        <span className="ml-auto font-mono text-text-muted truncate max-w-[55%]" title={r.error || undefined}>
                          {r.error ? lastErrorLine(r.error) || '运行出错' : '输出不匹配'}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 步骤通过提示 */}
            {passed && (
              <div className="pt-2.5 pb-1 border-t border-line">
                <div className="flex items-center gap-2 text-success-400 font-semibold">
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 13l4 4L19 7" />
                  </svg>
                  <span>步骤通过！</span>
                  {handWrite && (
                    <span className="text-[11px] font-normal text-text-secondary">
                      {passedSkipped
                        ? `第 ${passedAttempts} 次提交通过（参考过答案）`
                        : passedAttempts === 1
                          ? '一次通过！'
                          : `第 ${passedAttempts} 次提交通过`}
                    </span>
                  )}
                </div>
                {passed && step.explanation && (
                  <div className="mt-2.5 p-3 rounded-[2px] border border-line bg-bg-panel text-text-secondary">
                    <div className="lbl !text-text-primary mb-1.5">参考解思路</div>
                    <MarkdownLite text={step.explanation} className="leading-relaxed" />
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="h-20 flex items-center justify-center text-xs text-text-muted px-4 text-center">
            <svg className="w-4 h-4 mr-2 text-text-muted flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
            {handWrite
              ? hiddenCases.length > 0
                ? `从空白文件写出完整程序，点「提交运行」过 ${hiddenCases.length} 个隐藏用例（公开样例见左侧说明）`
                : '从空白文件写出完整程序，点「提交运行」验证'
              : '点击「运行」按钮验证代码'}
          </div>
        )}
      </div>
    </div>
  );
}
