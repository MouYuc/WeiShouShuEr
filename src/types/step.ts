import type { Difficulty } from './course';

export type StepType = 'coding' | 'typing' | 'review' | 'optimize';

export type ValidationType = 'contains' | 'regex' | 'exact' | 'ast';

export interface ValidationRule {
  type: ValidationType;
  value?: string;
  pattern?: string;
  keywords?: string[];
  exactMatch?: boolean;
}

export interface ExecutionResult {
  success: boolean;
  output: string;
  error: string | null;
  execution_time_ms: number;
  error_type: 'None' | 'CompileError' | 'RuntimeError' | 'Timeout' | 'Unsupported';
  /** 非致命提示（如未找到 tsc 时仅运行、未做类型检查） */
  warning?: string | null;
}

export interface BaseStep {
  id: string;
  type: StepType;
  title: string;
  concept: string;
  difficulty: Difficulty;
  instruction: string;
  hint?: string;
  encouragement?: string;
  expectedOutput?: string;
}

/** 跟敲前的「预测门」：先交出预测，再进入跟敲（逻辑重建课型） */
export interface PredictSpec {
  /** 预测题干（可选；缺省使用「运行前先预测：这段代码会输出什么？」） */
  prompt?: string;
  /** 标准答案（归一化后比较） */
  answer: string;
  /** 其他可接受的等价写法 */
  accept?: string[];
  /** 答完（答对或跳过）后展示的逐行解读 / 状态推演 */
  reveal?: string;
  /** 答错后允许重试的次数（默认 1，即最多答 2 次） */
  retries?: number;
}

export interface CodingStep extends BaseStep {
  type: 'coding';
  starter?: string;
  answer: string;
  validation: ValidationRule;
  stdin?: string;
  /**
   * 隐藏用例（手写层）：点「运行」时逐条在沙箱执行，全部通过才算过。
   * 未通过时只报用例编号与说明，不向用户暴露输入与预期输出。
   */
  hiddenCases?: ReviewCase[];
  /**
   * 手写模式：无 starter（从空编辑器开始），查看参考解需先至少提交一次；
   * 通过后记录「手写」能力数据（stepKind: 'write'）。
   */
  handWrite?: boolean;
  /** 通过后展示的参考解思路拆解（MarkdownLite 渲染） */
  explanation?: string;
}

export interface TypingStep extends BaseStep {
  type: 'typing';
  targetCode: string;
  patternId?: string;
  /** 可选：跟敲完成后自动运行示例的 stdin（配合 expectedOutput 展示运行演示） */
  stdin?: string;
  /** 可选：跟敲前的预测门（先预测输出，再跟敲） */
  predict?: PredictSpec;
}

export interface TypingStats {
  wpm: number;
  accuracy: number;
  errors: number;
  totalKeystrokes: number;
  correctKeystrokes: number;
  backspaces: number;
}

// ==================== AI 代码审查（review 步骤） ====================

/** 审查结论：可直接合并 / 需修改 / 必须重写 */
export type ReviewVerdict = 'merge' | 'revise' | 'rewrite';

/** 验证修复用的用例（stdin → 预期输出） */
export interface ReviewCase {
  stdin?: string;
  expectedOutput?: string;
  /** 用例说明（展示给用户；隐藏用例可不写） */
  note?: string;
}

/** 规则校验：修复代码必须匹配的正则（用于无法运行的配置类代码） */
export interface ReviewStaticCheck {
  pattern: string;
  /** 未通过时给用户的提示 */
  message: string;
}

export interface ReviewRepro {
  stdin?: string;
  /** 复现用例的说明 */
  note?: string;
  /** 期望输出（原代码跑出这个才算没问题） */
  expectedOutput?: string;
}

export interface ReviewSpec {
  /** 代码来源标签，如「AI 助手生成 · 6 行」 */
  source?: string;
  /** 待审代码（「AI 生成」的版本，通常含缺陷） */
  code: string;
  /** 正确的审查结论 */
  verdict: ReviewVerdict;
  /** 缺陷所在行（1-based，可多选） */
  defectLines: number[];
  /** 缺陷类型（从 typeOptions 中选，可多选） */
  defectTypes: string[];
  /** 缺陷类型选项 */
  typeOptions: string[];
  /** 修复编辑器的初始内容 */
  fixStarter?: string;
  /** 参考修复（通过后展示） */
  referenceFix?: string;
  /** 隐藏用例：修复后的代码必须全部通过 */
  cases?: ReviewCase[];
  /** 静态规则校验（没有可运行用例时使用；修复代码必须命中这些正则） */
  staticChecks?: ReviewStaticCheck[];
  /** 禁止规则：修复代码命中任一正则即不通过（如禁止保留 eval()） */
  forbiddenChecks?: ReviewStaticCheck[];
  /** 「复现问题」按钮运行的用例（用原代码跑） */
  repro?: ReviewRepro;
  /** 通过后的「AI 的坑」小结 */
  lesson?: string;
  /** 通过后的逐行解释 */
  explanation?: string;
}

export interface ReviewStep extends BaseStep {
  type: 'review';
  review: ReviewSpec;
}

// ==================== 代码调优（optimize 步骤） ====================

/** 先判瓶颈：单选题 */
export interface OptimizeBottleneck {
  prompt?: string;
  options: string[];
  answer: string;
}

/** 通过后的取舍卡：复杂度变化 */
export interface OptimizeComplexity {
  timeBefore: string;
  timeAfter: string;
  spaceBefore?: string;
  spaceAfter?: string;
}

/** 时间闸门的基准输入 */
export interface OptimizeBenchmark {
  stdin?: string;
  note?: string;
}

export interface OptimizeSpec {
  /** 来源标签，如「AI 生成 · 正确但慢（约 12 行）」 */
  source?: string;
  /** 待优化的原始代码（正确但慢 / 臃肿） */
  code: string;
  /** 参考优化解（时间闸门的基准来自它） */
  referenceFix: string;
  /** 等价性用例：优化后的代码必须全部通过 */
  cases: ReviewCase[];
  /** 基准输入；有 benchmark 且 timeGate 不为 false 时启用时间闸门 */
  benchmark?: OptimizeBenchmark;
  /** 是否启用时间闸门（可读性重构类题目为 false，仅判等价 + 规则） */
  timeGate?: boolean;
  /** 允许耗时是参考解（同一台机器）的多少倍，默认 5 */
  speedupFactor?: number;
  /** 先判瓶颈 */
  bottleneck?: OptimizeBottleneck;
  /** 通过后展示的复杂度取舍卡 */
  complexity?: OptimizeComplexity;
  /** 通过后展示的取舍小结（为什么这么优化 / AI 为什么常写原版） */
  lesson?: string;
  /** 通过后展示的逐行解释 */
  explanation?: string;
  /** 修复代码必须命中的规则（可读性重构题常用） */
  staticChecks?: ReviewStaticCheck[];
  /** 修复代码不得命中的规则 */
  forbiddenChecks?: ReviewStaticCheck[];
}

export interface OptimizeStep extends BaseStep {
  type: 'optimize';
  optimize: OptimizeSpec;
}

export type Step = CodingStep | TypingStep | ReviewStep | OptimizeStep;