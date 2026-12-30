import {
  evaluateForbiddenChecks,
  evaluateStaticChecks,
  evaluateTimingGate,
  executeOnce,
  runJudgeCases,
  type CaseResult,
  type TimingGateResult,
} from './judge';
import type { ExecutionResult, OptimizeSpec, ReviewCase } from '@/types';

/** 一次「提交调优」的完整判定结果 */
export interface OptimizeSubmissionResult {
  /** 代码相对原版是否有实质改动 */
  changed: boolean;
  /** 瓶颈判断是否正确（未配置 bottleneck 时视为正确） */
  bottleneckOk: boolean;
  /** 静态 / 禁止规则是否全部通过（未配置时视为 true） */
  checksOk: boolean;
  /** 未通过的静态规则提示 */
  checksMessages: string[] | null;
  /** 等价用例是否全部通过 */
  equivOk: boolean;
  caseResults: CaseResult[] | null;
  /** 时间闸门结果（仅等价通过且启用时间闸门时计算） */
  gate: TimingGateResult | null;
  /** 用户版本在基准输入上运行失败 */
  gateError: string | null;
  /** 参考解在基准输入上运行失败 */
  refError: string | null;
  /** 执行器调用本身异常（如运行环境不可用） */
  runError: string | null;
  /** 等价用例未通过，跳过了计时 */
  timingSkipped: boolean;
  /** 时间闸门是否满足（未启用时间闸门时视为 true） */
  timingOk: boolean;
  /** 是否通过整道调优题 */
  overall: boolean;
}

export type OptimizeRunner = (language: string, code: string, stdin?: string) => Promise<ExecutionResult>;
export type OptimizeCaseRunner = (language: string, code: string, cases: ReviewCase[]) => Promise<CaseResult[]>;

export interface EvaluateOptimizeOptions {
  language: string;
  spec: OptimizeSpec;
  code: string;
  bottleneckChoice: string | null;
  /** 可注入，便于测试；默认走真实 Tauri 执行器 */
  runOnce?: OptimizeRunner;
  runCases?: OptimizeCaseRunner;
}

export function lastErrorLine(error: string | null | undefined): string {
  if (!error) return '';
  const rows = error.split('\n').map((r) => r.trim()).filter(Boolean);
  return (rows[rows.length - 1] ?? '').slice(0, 160);
}

/** 时间闸门是否对该题启用：配置了 benchmark 且 timeGate 不为 false */
export function isTimingGateEnabled(spec: OptimizeSpec): boolean {
  return Boolean(spec.benchmark) && spec.timeGate !== false;
}

/** 允许是参考解耗时的多少倍：非法或未配置时回退 5 */
export function resolveSpeedupFactor(spec: OptimizeSpec): number {
  return spec.speedupFactor && spec.speedupFactor > 0 ? spec.speedupFactor : 5;
}

/**
 * 判定一次调优提交：
 * ① 瓶颈判断 → ② 静态/禁止规则 → ③ 是否真的改动 → ④ 等价用例 → ⑤ 时间闸门（参考解耗时 × 倍数）
 * 不论前面是否已失败，能测的都会测完，方便学习者一次看到所有差距。
 */
export async function evaluateOptimizeSubmission(opts: EvaluateOptimizeOptions): Promise<OptimizeSubmissionResult> {
  const { language, spec, code, bottleneckChoice } = opts;
  const runOnce = opts.runOnce ?? executeOnce;
  const runCases = opts.runCases ?? runJudgeCases;

  const bottleneckOk = !spec.bottleneck || bottleneckChoice === spec.bottleneck.answer;
  const changed = code.trim() !== spec.code.trim();
  const staticChecks = spec.staticChecks ?? [];
  const forbiddenChecks = spec.forbiddenChecks ?? [];

  let checksOk = true;
  let checksMessages: string[] | null = null;
  if (staticChecks.length > 0 || forbiddenChecks.length > 0) {
    const req = evaluateStaticChecks(code, staticChecks);
    const forb = evaluateForbiddenChecks(code, forbiddenChecks);
    checksMessages = [...req.failedMessages, ...forb.failedMessages];
    checksOk = req.passed && forb.passed;
  }

  let caseResults: CaseResult[] | null = null;
  let equivOk = true;
  const cases = spec.cases ?? [];
  if (cases.length > 0) {
    caseResults = await runCases(language, code, cases);
    equivOk = caseResults.every((c) => c.passed);
  }

  const timeGateEnabled = isTimingGateEnabled(spec);
  const speedupFactor = resolveSpeedupFactor(spec);
  let gate: TimingGateResult | null = null;
  let gateError: string | null = null;
  let refError: string | null = null;
  let runError: string | null = null;
  let timingSkipped = false;

  if (timeGateEnabled) {
    if (!equivOk) {
      timingSkipped = true;
    } else {
      const benchIn = spec.benchmark?.stdin ?? '';
      try {
        const refR = await runOnce(language, spec.referenceFix, benchIn);
        const userR = await runOnce(language, code, benchIn);
        if (!refR.success) {
          refError = lastErrorLine(refR.error) || '参考解运行失败';
        } else if (!userR.success) {
          gateError = lastErrorLine(userR.error) || '执行失败';
        } else {
          gate = evaluateTimingGate(refR.execution_time_ms, userR.execution_time_ms, speedupFactor);
        }
      } catch (err) {
        runError = String(err);
      }
    }
  }

  const timingOk = timeGateEnabled ? Boolean(gate && gate.passed) : true;
  const overall = changed && bottleneckOk && checksOk && equivOk && timingOk;

  return {
    changed,
    bottleneckOk,
    checksOk,
    checksMessages,
    equivOk,
    caseResults,
    gate,
    gateError,
    refError,
    runError,
    timingSkipped,
    timingOk,
    overall,
  };
}
