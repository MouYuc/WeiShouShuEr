import type { PredictSpec } from '@/types';

/**
 * 归一化「预测输出」文本：
 * - 统一换行符为 \n
 * - 每一行去掉首尾空白，并把行内连续空白折叠为一个空格
 * - 去掉开头 / 结尾的空行
 */
export function normalizePredictText(input: string): string {
  const lines = input
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim().replace(/[ \t]+/g, ' '));
  while (lines.length > 0 && lines[0] === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}

/** 判断用户的预测是否命中标准答案（或任一可接受写法） */
export function checkPrediction(input: string, spec: PredictSpec): boolean {
  const actual = normalizePredictText(input);
  const candidates = [spec.answer, ...(spec.accept ?? [])].map(normalizePredictText);
  return candidates.includes(actual);
}

export interface PredictionDiff {
  /** 第一条不一致的行号（从 1 开始）；完全一致时为 null */
  line: number | null;
  expectedLine: string;
  actualLine: string;
}

/** 找出用户预测与实际答案的第一处不同（用于答错时的对照反馈） */
export function diffPrediction(input: string, spec: PredictSpec): PredictionDiff {
  const actual = normalizePredictText(input).split('\n');
  const expected = normalizePredictText(spec.answer).split('\n');
  const max = Math.max(actual.length, expected.length);
  for (let i = 0; i < max; i += 1) {
    const a = i < actual.length ? actual[i] : '';
    const e = i < expected.length ? expected[i] : '';
    if (a !== e) {
      return { line: i + 1, expectedLine: e, actualLine: a };
    }
  }
  return { line: null, expectedLine: '', actualLine: '' };
}

/** 允许答错的次数（不含首答） */
export function predictRetries(spec: PredictSpec): number {
  return typeof spec.retries === 'number' && spec.retries >= 0 ? spec.retries : 1;
}

/** 缺省预测题干 */
export const DEFAULT_PREDICT_PROMPT = '运行前先预测：这段代码会输出什么？';
