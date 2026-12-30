import { useEffect, useMemo, useRef, useState } from 'react';
import { computeSyntax } from '@/utils/codeHighlight';
import { playSound } from '@/utils/soundEffects';
import {
  checkPrediction,
  diffPrediction,
  predictRetries,
  DEFAULT_PREDICT_PROMPT,
} from '@/utils/predict';
import type { PredictSpec, TypingStep } from '@/types';

export interface PredictResult {
  firstTry: boolean;
  attempts: number;
  skipped: boolean;
  durationMs: number;
}

interface PredictGateProps {
  step: TypingStep;
  spec: PredictSpec;
  language?: string;
  /** 预测阶段结束（答对 / 用尽机会后开始跟敲 / 跳过）时回调一次 */
  onStartTyping: (result: PredictResult) => void;
}

type GateStatus = 'answering' | 'wrong' | 'passed' | 'exhausted';

/**
 * 预测门：逻辑重建课型的前置阶段。
 * 先写出对代码输出的预测 → 提交对照 → 再进入跟敲（随后由运行演示做真实验证）。
 */
export function PredictGate({ step, spec, language, onStartTyping }: PredictGateProps) {
  const [input, setInput] = useState('');
  const [attempts, setAttempts] = useState(0);
  const [status, setStatus] = useState<GateStatus>('answering');
  const [lastWrong, setLastWrong] = useState<string | null>(null);
  const startedAtRef = useRef(Date.now());
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setInput('');
    setAttempts(0);
    setStatus('answering');
    setLastWrong(null);
    startedAtRef.current = Date.now();
    textareaRef.current?.focus();
  }, [step]);

  const lines = useMemo(() => {
    const rows: { start: number; text: string }[] = [];
    let start = 0;
    for (let i = 0; i < step.targetCode.length; i += 1) {
      if (step.targetCode[i] === '\n') {
        rows.push({ start, text: step.targetCode.slice(start, i) });
        start = i + 1;
      }
    }
    rows.push({ start, text: step.targetCode.slice(start) });
    return rows;
  }, [step.targetCode]);

  const syntax = useMemo(
    () => computeSyntax(step.targetCode, language),
    [step.targetCode, language],
  );

  const retries = predictRetries(spec);
  const promptText = spec.prompt || DEFAULT_PREDICT_PROMPT;

  const finish = (result: Omit<PredictResult, 'durationMs'>) => {
    onStartTyping({ ...result, durationMs: Date.now() - startedAtRef.current });
  };

  const handleSubmit = () => {
    if (status === 'passed') {
      finish({ firstTry: attempts === 1, attempts, skipped: false });
      return;
    }
    if (status === 'exhausted') {
      finish({ firstTry: false, attempts, skipped: false });
      return;
    }
    const nextAttempts = attempts + 1;
    if (checkPrediction(input, spec)) {
      setAttempts(nextAttempts);
      setStatus('passed');
      playSound('success');
      return;
    }
    setAttempts(nextAttempts);
    setLastWrong(input);
    playSound('error');
    // 已用尽机会（首答 + retries 次重试）→ 揭示答案
    setStatus(nextAttempts > retries ? 'exhausted' : 'wrong');
  };

  const handleSkip = () => {
    playSound('click');
    finish({ firstTry: false, attempts, skipped: true });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const diff = lastWrong !== null && status !== 'passed' ? diffPrediction(lastWrong, spec) : null;

  const stageTag = (active: boolean, done: boolean) =>
    `px-2 py-1 rounded-[2px] font-mono text-[10.5px] leading-none border ${
      active
        ? 'bg-text-primary text-bg-app border-text-primary'
        : done
          ? 'border-line-strong text-text-secondary'
          : 'border-line text-text-muted'
    }`;

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* 卡头：阶段指示 */}
      <div className="flex items-center justify-between gap-3 h-11 px-4 bg-bg-panel border-b border-line flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <svg className="w-3.5 h-3.5 text-text-muted flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 12l2 2 4-4M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z" />
          </svg>
          <span className="text-xs text-text-secondary truncate">先预测，再跟敲</span>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <span className={stageTag(status !== 'passed' && status !== 'exhausted', status === 'passed' || status === 'exhausted')}>① 预测</span>
          <span className="text-line-strong text-[10px]">→</span>
          <span className={stageTag(false, false)}>② 跟敲</span>
          <span className="text-line-strong text-[10px]">→</span>
          <span className={stageTag(false, false)}>③ 运行</span>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-5 bg-bg-panel">
        {/* 只读代码卡 */}
        <div className="rounded-[2px] border border-line bg-bg-surface/50 px-4 py-3 mb-5">
          <div className="font-mono text-[15px] leading-[1.85]">
            {lines.map((line, rowIdx) => (
              <div key={rowIdx} className="flex">
                <span className="w-9 flex-shrink-0 pr-3 text-right text-[11px] leading-[1.85] select-none text-text-disabled">
                  {rowIdx + 1}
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
        </div>

        {/* 预测输入 */}
        <div className="mb-3">
          <label htmlFor="predict-input" className="block text-xs font-medium text-text-primary mb-2">
            {promptText}
          </label>
          <textarea
            id="predict-input"
            ref={textareaRef}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (status === 'wrong') setStatus('answering');
            }}
            onKeyDown={handleKeyDown}
            readOnly={status === 'passed' || status === 'exhausted'}
            rows={3}
            spellCheck={false}
            placeholder="逐行推演后，在这里写下输出…（Enter 换行，Ctrl+Enter 提交）"
            className="w-full resize-none rounded-[2px] border border-line-strong bg-bg-panel px-3 py-2.5 font-mono text-[13px] leading-relaxed text-text-primary placeholder:text-text-disabled focus:outline-none focus:border-text-primary"
          />
          <div className="mt-2.5 flex items-center gap-2 flex-wrap">
            <button
              onClick={handleSubmit}
              disabled={status === 'passed' || status === 'exhausted'}
              className="cs-btn-sm h-8 px-4"
            >
              {status === 'passed' || status === 'exhausted' ? '请查看下方结果' : attempts > 0 ? '再提交一次' : '提交预测'}
            </button>
            {status !== 'passed' && status !== 'exhausted' && (
              <button onClick={handleSkip} className="cs-btn-ghost">
                直接跟敲（跳过预测）
              </button>
            )}
            <span className="ml-auto font-mono text-[10.5px] text-text-muted hidden sm:inline">Ctrl + Enter 提交</span>
          </div>
        </div>

        {/* 反馈区 */}
        <div aria-live="polite" aria-atomic="true">
          {status === 'wrong' && diff && (
            <div className="rounded-[2px] border border-error-500/40 bg-error-500/5 px-3.5 py-3 text-xs text-error-400">
              <div className="font-semibold mb-1">还不对 · 第 {attempts} 次尝试</div>
              <div className="font-mono text-[11px] text-text-secondary">
                第 {diff.line} 行不一致：你写的是
                <span className="text-error-400">
                  「{diff.actualLine === '' ? '(缺少这一行)' : diff.actualLine}」
                </span>
                <span className="ml-2 text-text-muted">再推演一遍</span>
              </div>
              <div className="mt-1 text-text-secondary">
                还有 {Math.max(retries - attempts + 1, 0)} 次机会；用完了才会揭示答案和逐行解读。
              </div>
            </div>
          )}

          {status === 'passed' && (
            <div className="rounded-[2px] border border-success-500/40 bg-success-500/5 px-3.5 py-3 text-xs text-success-400">
              <div className="font-semibold">
                预测正确！{attempts === 1 ? '（一次命中）' : `（第 ${attempts} 次尝试命中）`}
              </div>
              <p className="mt-1 text-text-secondary leading-6">
                逻辑在线。接下来把这段代码亲手敲一遍，敲完会自动真运行一次，看看你的预测是否和机器一致。
              </p>
              <button
                onClick={handleSubmit}
                autoFocus
                className="cs-btn-sm mt-2.5 h-8 px-4"
              >
                开始跟敲 →
              </button>
            </div>
          )}

          {status === 'exhausted' && (
            <div className="rounded-[2px] border border-error-500/40 bg-error-500/5 px-3.5 py-3 text-xs">
              <div className="font-semibold text-error-400 mb-1">
                机会用完了 · 正确答案：<span className="font-mono text-success-400">{spec.answer}</span>
              </div>
              {lastWrong !== null && (
                <div className="font-mono text-[11px] text-text-muted mb-2">
                  你的最后一次预测：{lastWrong.trim() === '' ? '(空)' : lastWrong.replace(/\n/g, ' ⏎ ')}
                </div>
              )}
              {spec.reveal && (
                <div className="border-l-2 border-text-primary bg-bg-panel px-3 py-2 mb-2.5">
                  <div className="lbl mb-1">逐行解读</div>
                  <p className="text-xs text-text-secondary leading-6 whitespace-pre-wrap">{spec.reveal}</p>
                </div>
              )}
              <button
                onClick={handleSubmit}
                autoFocus
                className="cs-btn-sm h-8 px-4"
              >
                看懂了，开始跟敲 →
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
