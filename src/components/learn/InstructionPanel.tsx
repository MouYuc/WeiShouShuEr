import { DIFFICULTY_LABELS, type Difficulty, type Step } from '@/types';
import { LanguageTile } from '@/components/LanguageIcon';
import { MarkdownLite } from '@/components/learn/MarkdownLite';

interface InstructionPanelProps {
  step: Step;
  courseTitle?: string;
  language?: string;
  difficulty?: Difficulty;
  stepIndex?: number;
  totalSteps?: number;
  /** 章节列表（普通模式传入；挑战模式循环片段不提供） */
  steps?: Array<{ title: string; done: boolean }>;
  /** 点击章节跳转 */
  onSelectStep?: (index: number) => void;
  /** 预测答完（答对或跳过）后展示的逐行解读 */
  reveal?: string;
  /** 桌面端是否折叠为细条（由页面控制） */
  collapsed?: boolean;
  /** 切换折叠 */
  onToggleCollapse?: () => void;
}

const DIFFICULTY_TAG: Record<string, string> = {
  beginner: 'cs-tag cs-tag-ok',
  basic: 'cs-tag',
  intermediate: 'cs-tag',
  advanced: 'cs-tag cs-tag-warn',
  hell: 'cs-tag cs-tag-err',
};

/**
 * 左侧边注栏（纸面社论式，无卡片外框）：
 * 片段序号眉标 → 课程 / 章节标题 / 说明 / 提示批注 / 系列课程目录（常显可点）/ 鼓励语
 * 折叠时只保留一枚展开按钮与概念缩写。
 */
export function InstructionPanel({
  step,
  courseTitle,
  language,
  difficulty,
  stepIndex,
  totalSteps,
  steps,
  onSelectStep,
  reveal,
  collapsed = false,
  onToggleCollapse,
}: InstructionPanelProps) {
  if (collapsed) {
    return (
      <div className="flex flex-col items-center gap-3">
        <button
          onClick={onToggleCollapse}
          title="展开任务栏"
          className="cs-icon-btn w-8 h-8 border border-line bg-bg-panel text-text-secondary hover:text-text-primary"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
        <span className="w-4 h-px bg-line" aria-hidden="true" />
        <span className="w-8 h-8 grid place-items-center text-[10px] font-mono font-semibold rounded-[2px] border border-line-strong text-text-secondary bg-bg-panel">
          {step.concept.substring(0, 2)}
        </span>
      </div>
    );
  }

  const stepNo = typeof stepIndex === 'number' ? String(stepIndex + 1).padStart(2, '0') : null;
  const totalNo = typeof totalSteps === 'number' ? String(totalSteps).padStart(2, '0') : null;
  const completedCount = steps ? steps.filter((s) => s.done).length : 0;

  return (
    <div className="flex flex-col">
      {/* 眉标：片段序号 + 折叠 */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-line">
        <div className="lbl flex items-center gap-2">
          {stepNo && <span className="text-text-primary">{stepNo}</span>}
          {stepNo && totalNo && <span className="text-line-strong">/</span>}
          {totalNo && <span className="tabular-nums">{totalNo}</span>}
          <span className="w-4 h-px bg-line-strong" aria-hidden="true" />
          <span>当前片段 · STEP</span>
        </div>
        <button
          onClick={onToggleCollapse}
          title="折叠任务栏"
          className="hidden lg:inline-flex cs-icon-btn w-7 h-7 -my-1.5 -mr-1.5 text-text-muted hover:text-text-primary"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 19l-7-7 7-7" />
          </svg>
        </button>
      </div>

      {/* 当前课程 */}
      {courseTitle && (
        <div className="flex items-center gap-2.5 mt-4">
          <LanguageTile language={language ?? ''} size={28} />
          <span className="text-[12.5px] font-medium text-text-secondary truncate flex-1">{courseTitle}</span>
          {difficulty && (
            <span className={`${DIFFICULTY_TAG[difficulty] ?? 'cs-tag'} flex-shrink-0`}>
              {DIFFICULTY_LABELS[difficulty].label}
            </span>
          )}
        </div>
      )}

      {/* 章节标题 */}
      <h2 className="mt-3 text-[21px] font-semibold tracking-[-0.02em] leading-snug text-text-primary">
        {step.title}
      </h2>

      {/* 章节说明 */}
      <MarkdownLite text={step.instruction} className="mt-2 text-[13px] leading-6 text-text-secondary whitespace-pre-wrap" />

      {/* 逐行解读（预测答完或跳过后才展示，避免提前泄露答案） */}
      {reveal && (
        <div className="mt-4 border-l-2 border-text-primary bg-bg-surface px-3 py-2.5">
          <div className="lbl !text-text-secondary mb-1.5">逐行解读</div>
          <MarkdownLite text={reveal} className="text-xs leading-6 text-text-secondary whitespace-pre-wrap" />
        </div>
      )}

      {/* 提示：竖线批注，不做卡片 */}
      {step.hint && (
        <div className="mt-4 border-l-2 border-warning-400 pl-3">
          <div className="flex items-center gap-1.5 lbl !text-warning-400 mb-1">
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a9 9 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
            </svg>
            提示
          </div>
          <p className="text-[12.5px] leading-6 text-text-secondary">{step.hint}</p>
        </div>
      )}

      {/* 系列课程：常显目录（桌面端） */}
      {steps && steps.length > 0 && (
        <div className="hidden lg:block mt-5 pt-4 border-t border-line">
          <div className="flex items-center justify-between lbl mb-2">
            <span>系列课程 · SEGMENTS</span>
            <span className="tabular-nums text-text-secondary">{completedCount}/{steps.length}</span>
          </div>
          <ol className="-mx-2">
            {steps.map((s, i) => {
              const isCurrent = i === stepIndex;
              return (
                <li key={`${s.title}-${i}`}>
                  <button
                    onClick={() => {
                      if (!isCurrent) onSelectStep?.(i);
                    }}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-[2px] text-left text-xs transition-colors ${
                      isCurrent
                        ? 'bg-bg-elevated text-text-primary font-semibold'
                        : 'text-text-secondary hover:bg-bg-surface hover:text-text-primary'
                    }`}
                  >
                    <span className={`font-mono text-[10px] w-4 flex-shrink-0 tabular-nums ${isCurrent ? 'text-text-primary' : 'text-text-muted'}`}>
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate flex-1">{s.title}</span>
                    {s.done ? (
                      <svg className="w-3 h-3 text-success-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 13l4 4L19 7" />
                      </svg>
                    ) : isCurrent ? (
                      <span className="w-1 h-1 rounded-full bg-text-primary flex-shrink-0" aria-hidden="true" />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
