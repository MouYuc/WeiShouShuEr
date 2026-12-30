import { invoke } from '@tauri-apps/api/core';
import { normalizeOutput } from './validation';
import type { ExecutionResult, ReviewCase, ReviewStaticCheck } from '@/types';

export interface CaseResult {
  index: number;
  passed: boolean;
  note?: string;
  stdin?: string;
  expected?: string;
  actual?: string;
  error?: string | null;
  timeMs?: number;
}

/** 输出对比：归一化换行与行尾空白后精确比较；未给出 expectedOutput 时只要求执行成功 */
export function compareCaseOutput(actual: string, expected: string | undefined): boolean {
  if (expected === undefined) return true;
  return normalizeOutput(actual) === normalizeOutput(expected);
}

export interface TimingGateResult {
  /** 参考解在基准输入上的耗时（ms） */
  referenceMs: number;
  /** 用户优化版在基准输入上的耗时（ms） */
  userMs: number;
  /** 通过阈值（ms） */
  thresholdMs: number;
  /** 允许是参考解耗时的多少倍 */
  speedupFactor: number;
  passed: boolean;
}

/** 时间闸门的安全下限：参考解过快时避免测量噪声误杀 */
export const TIMING_FLOOR_MS = 15;

/**
 * 时间闸门：不写死毫秒数，而是以「同一台机器上参考解的耗时」为基准。
 * 通过条件：用户耗时 <= max(参考耗时, 15ms) * speedupFactor（默认 5 倍）。
 */
export function evaluateTimingGate(referenceMs: number, userMs: number, speedupFactor = 5): TimingGateResult {
  const factor = speedupFactor > 0 ? speedupFactor : 5;
  const effectiveRef = Math.max(referenceMs, TIMING_FLOOR_MS);
  const thresholdMs = Math.round(effectiveRef * factor);
  const passed = userMs <= thresholdMs;
  return { referenceMs, userMs, thresholdMs, speedupFactor: factor, passed };
}

/** 静态规则校验（无法运行的语言/配置类代码用）：所有正则都必须命中 */
export function evaluateStaticChecks(
  code: string,
  checks: ReviewStaticCheck[],
): { passed: boolean; failedMessages: string[] } {
  const failedMessages: string[] = [];
  for (const check of checks) {
    let ok = false;
    try {
      ok = new RegExp(check.pattern, 'm').test(code);
    } catch {
      ok = false;
    }
    if (!ok) failedMessages.push(check.message);
  }
  return { passed: failedMessages.length === 0, failedMessages };
}

/** 禁止规则校验：命中任一正则即失败（pattern 命中 → 返回该条 message） */
export function evaluateForbiddenChecks(
  code: string,
  checks: ReviewStaticCheck[],
): { passed: boolean; failedMessages: string[] } {
  const failedMessages: string[] = [];
  for (const check of checks) {
    let hit = false;
    try {
      hit = new RegExp(check.pattern, 'm').test(code);
    } catch {
      hit = false;
    }
    if (hit) failedMessages.push(check.message);
  }
  return { passed: failedMessages.length === 0, failedMessages };
}

/** 把执行结果转成一个用例的判定结果 */
export function toCaseResult(
  index: number,
  caseDef: ReviewCase,
  result: Pick<ExecutionResult, 'success' | 'output' | 'error' | 'execution_time_ms'>,
): CaseResult {
  const passed = result.success && compareCaseOutput(result.output, caseDef.expectedOutput);
  return {
    index,
    passed,
    note: caseDef.note,
    stdin: caseDef.stdin,
    expected: caseDef.expectedOutput,
    actual: result.output,
    error: result.error,
    timeMs: result.execution_time_ms,
  };
}

/** 在真实执行器里运行一段代码（一次输入） */
export async function executeOnce(
  language: string,
  code: string,
  stdin?: string,
): Promise<ExecutionResult> {
  return invoke<ExecutionResult>('execute_code', {
    language,
    code,
    stdin: stdin ?? null,
  });
}

/** 把批量执行结果按用例定义映射为 CaseResult（缺项视为失败） */
export function mapBatchResults(cases: ReviewCase[], results: ExecutionResult[]): CaseResult[] {
  return cases.map((caseDef, i) => {
    const r = results[i];
    if (!r) {
      return {
        index: i,
        passed: false,
        note: caseDef.note,
        stdin: caseDef.stdin,
        expected: caseDef.expectedOutput,
        actual: '',
        error: '批量执行结果缺失',
        timeMs: 0,
      };
    }
    return toCaseResult(i, caseDef, r);
  });
}

/** 批量执行一组用例：同一份代码只编译/类型检查一次，再逐条运行（编译型语言判题必用） */
export async function executeBatch(
  language: string,
  code: string,
  stdins: Array<string | undefined>,
): Promise<ExecutionResult[]> {
  return invoke<ExecutionResult[]>('execute_code_batch', {
    language,
    code,
    cases: stdins.map((s) => s ?? null),
  });
}

function failedCaseResult(index: number, caseDef: ReviewCase, err: unknown): CaseResult {
  return {
    index,
    passed: false,
    note: caseDef.note,
    stdin: caseDef.stdin,
    expected: caseDef.expectedOutput,
    actual: '',
    error: String(err),
    timeMs: 0,
  };
}

/**
 * 多用例判定：优先走批量执行（编译一次、复用可执行文件）；
 * 批量入口不可用时（如旧版后端 / 测试桩只实现了 execute_code）回退为逐条执行。
 */
export async function runJudgeCases(
  language: string,
  code: string,
  cases: ReviewCase[],
): Promise<CaseResult[]> {
  if (cases.length === 0) return [];
  try {
    const results = await executeBatch(language, code, cases.map((c) => c.stdin));
    if (Array.isArray(results) && results.length === cases.length) {
      return mapBatchResults(cases, results);
    }
  } catch {
    // 回退逐条执行
  }
  const results: CaseResult[] = [];
  for (let i = 0; i < cases.length; i += 1) {
    const caseDef = cases[i];
    try {
      const r = await executeOnce(language, code, caseDef.stdin);
      results.push(toCaseResult(i, caseDef, r));
    } catch (err) {
      results.push(failedCaseResult(i, caseDef, err));
    }
  }
  return results;
}
