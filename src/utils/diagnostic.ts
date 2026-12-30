import {
  DIAGNOSTIC_QUESTIONS,
  type DiagnosticDimension,
  type DiagnosticQuestion,
} from '@/data/diagnostic';

export type DiagnosticTrack = 'A' | 'B';

export interface DimensionScore {
  correct: number;
  total: number;
}

export interface DiagnosticResult {
  /** 答对题数 */
  score: number;
  total: number;
  /** 各维度答对/总题数 */
  byDimension: Record<DiagnosticDimension, DimensionScore>;
  /** 推荐轨道：A 打基础 / B 脱拐实战 */
  track: DiagnosticTrack;
  /** 最近一次作答时间（ISO） */
  completedAt: string;
  /** 逐题作答（-1 表示未答） */
  answers: number[];
}

/** 达到该正确率（含）推荐脱拐实战轨道 B */
export const TRACK_B_RATIO = 0.6;

export function createEmptyDimensionScores(): Record<DiagnosticDimension, DimensionScore> {
  return {
    predict: { correct: 0, total: 0 },
    read: { correct: 0, total: 0 },
    debug: { correct: 0, total: 0 },
    write: { correct: 0, total: 0 },
    review: { correct: 0, total: 0 },
  };
}

export function recommendTrack(score: number, total: number): DiagnosticTrack {
  if (total <= 0) return 'A';
  return score / total >= TRACK_B_RATIO ? 'B' : 'A';
}

/** 根据作答评分（answers 为每题所选选项下标，null/-1 视为未答） */
export function evaluateDiagnostic(
  answers: Array<number | null>,
  questions: DiagnosticQuestion[] = DIAGNOSTIC_QUESTIONS,
  completedAt: string = new Date().toISOString(),
): DiagnosticResult {
  const byDimension = createEmptyDimensionScores();
  let score = 0;
  const normalized: number[] = [];

  questions.forEach((q, i) => {
    const picked = answers[i];
    byDimension[q.dimension].total += 1;
    if (typeof picked === 'number' && picked === q.answer) {
      byDimension[q.dimension].correct += 1;
      score += 1;
    }
    normalized.push(typeof picked === 'number' ? picked : -1);
  });

  return {
    score,
    total: questions.length,
    byDimension,
    track: recommendTrack(score, questions.length),
    completedAt,
    answers: normalized,
  };
}

// ==================== 双轨推荐路线 ====================

export interface TrackStage {
  /** 阶段说明 */
  label: string;
  courseId: string;
  mode: 'typing' | 'coding';
  courseTitle: string;
  reason: string;
}

export interface TrackInfo {
  track: DiagnosticTrack;
  name: string;
  tagline: string;
  description: string;
  stages: TrackStage[];
}

export const TRACK_INFO: Record<DiagnosticTrack, TrackInfo> = {
  A: {
    track: 'A',
    name: '打基础轨道',
    tagline: '先把手感、读代码和预测执行打牢，再进入手写与审查',
    description:
      '你目前对代码执行过程还不够熟。先在跟敲里建立肌肉记忆，用预测门练「运行前先想结果」，再从零手写第一段完整程序，最后学会审查 AI 代码。',
    stages: [
      {
        label: '第 1 步 · 基础手感',
        courseId: 'python-hello',
        mode: 'typing',
        courseTitle: 'Python 入门：Hello World',
        reason: '从最短的代码片段开始跟敲，先把语法和手速练顺。',
      },
      {
        label: '第 2 步 · 逻辑重建',
        courseId: 'logic-state',
        mode: 'typing',
        courseTitle: '逻辑重建 · 01 变量与状态',
        reason: '每段代码先预测执行结果再跟敲，训练编程思维。',
      },
      {
        label: '第 3 步 · 从零手写',
        courseId: 'write-basics',
        mode: 'coding',
        courseTitle: '从零手写 · 01 输入输出与循环',
        reason: '不带 starter，从空白文件写出完整程序并通过隐藏用例。',
      },
      {
        label: '第 4 步 · AI 代码审查',
        courseId: 'review-basics',
        mode: 'coding',
        courseTitle: 'AI 代码审查 · 01 先读懂再判断',
        reason: '学会给 AI 代码下结论、指出缺陷行并写出修复。',
      },
    ],
  },
  B: {
    track: 'B',
    name: '脱拐实战轨道',
    tagline: '直接从从零手写起步，把被 AI 代劳的编程能力找回来',
    description:
      '你已经能读懂代码，缺的是脱离 AI 独立写出正确程序的手感。跳过基础语法跟敲，直接用隐藏用例检验手写，再练代码审查与调优。',
    stages: [
      {
        label: '第 1 步 · 热身',
        courseId: 'logic-state',
        mode: 'typing',
        courseTitle: '逻辑重建 · 01 变量与状态',
        reason: '快速把「读执行过程」的状态机重新拉起来。',
      },
      {
        label: '第 2 步 · 从零手写入门',
        courseId: 'write-basics',
        mode: 'coding',
        courseTitle: '从零手写 · 01 输入输出与循环',
        reason: '无提示从空白文件写完整程序，公开样例 + 隐藏用例判定。',
      },
      {
        label: '第 3 步 · 从零手写进阶',
        courseId: 'write-collections',
        mode: 'coding',
        courseTitle: '从零手写 · 02 列表字典与排序',
        reason: '列表、字典、排序与并列规则，补强数据结构手写。',
      },
      {
        label: '第 4 步 · 代码审查',
        courseId: 'review-basics',
        mode: 'coding',
        courseTitle: 'AI 代码审查 · 01 先读懂再判断',
        reason: '练出对 AI 代码的判断力：找缺陷、写修复、过隐藏用例。',
      },
      {
        label: '第 5 步 · 代码调优',
        courseId: 'opt-basics',
        mode: 'coding',
        courseTitle: '代码调优 · 01 复杂度与瓶颈定位',
        reason: '先跑基准定位瓶颈，再亲手重写等价且更快的实现。',
      },
    ],
  },
};

// ==================== 本地持久化 ====================

export const DIAGNOSTIC_STORAGE_KEY = 'weishoushuer-diagnostic-result-v1';

export function loadDiagnosticResult(): DiagnosticResult | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(DIAGNOSTIC_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DiagnosticResult>;
    if (
      typeof parsed.score !== 'number' ||
      typeof parsed.total !== 'number' ||
      (parsed.track !== 'A' && parsed.track !== 'B') ||
      !parsed.byDimension
    ) {
      return null;
    }
    return parsed as DiagnosticResult;
  } catch {
    return null;
  }
}

export function saveDiagnosticResult(result: DiagnosticResult): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DIAGNOSTIC_STORAGE_KEY, JSON.stringify(result));
  } catch {
    /* 存储失败不影响结果展示 */
  }
}

export function clearDiagnosticResult(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(DIAGNOSTIC_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
