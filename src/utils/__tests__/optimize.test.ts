import { describe, it, expect, vi } from 'vitest';
import {
  evaluateOptimizeSubmission,
  isTimingGateEnabled,
  resolveSpeedupFactor,
  lastErrorLine,
} from '../optimize';
import type { CaseResult } from '../judge';
import type { ExecutionResult, OptimizeSpec, ReviewCase } from '@/types';

const spec: OptimizeSpec = {
  code: 'print(sum(range(1000)))\n',
  referenceFix: 'print(999 * 1000 // 2)\n',
  cases: [
    { stdin: '', expectedOutput: '100', note: '用例一' },
    { stdin: '', expectedOutput: '200', note: '用例二' },
  ],
  benchmark: { stdin: 'bench-in', note: 'n=100000' },
  timeGate: true,
  speedupFactor: 5,
  bottleneck: { prompt: '复杂度？', options: ['O(n)', 'O(n²)'], answer: 'O(n)' },
  complexity: { timeBefore: 'O(n)', timeAfter: 'O(1)' },
};

const goodCode = 'print(999 * 1000 // 2)\nprint("ok")\n';
const goodAnswer = 'O(n)';

function ok(ms: number, output = 'ok'): ExecutionResult {
  return { success: true, output, error: null, execution_time_ms: ms, error_type: 'None' };
}
function fail(error: string, ms = 5): ExecutionResult {
  return { success: false, output: '', error, execution_time_ms: ms, error_type: 'RuntimeError' };
}

function fakeCases(passes: boolean[]) {
  const fn = vi.fn(async (_lang: string, _code: string, cases: ReviewCase[]): Promise<CaseResult[]> =>
    cases.map((c, i) => ({
      index: i,
      passed: passes[i] ?? true,
      note: c.note,
      stdin: c.stdin,
      expected: c.expectedOutput,
      actual: passes[i] ? c.expectedOutput : 'wrong',
      error: null,
      timeMs: 1,
    })),
  );
  return fn;
}

function fakeRunner(userResult: ExecutionResult, refResult: ExecutionResult = ok(40, 'ref')) {
  const fn = vi.fn(async (_lang: string, code: string, _stdin?: string) =>
    code === spec.referenceFix ? refResult : userResult,
  );
  return fn;
}

function base(overrides: Partial<Parameters<typeof evaluateOptimizeSubmission>[0]> = {}) {
  return {
    language: 'python',
    spec,
    code: goodCode,
    bottleneckChoice: goodAnswer,
    runCases: fakeCases([true, true]),
    runOnce: fakeRunner(ok(150, 'user')),
    ...overrides,
  };
}

describe('evaluateOptimizeSubmission', () => {
  it('四关全过：改动 + 瓶颈 + 等价 + 时间闸门（参考 40ms × 5 = 200ms）', async () => {
    const runCases = fakeCases([true, true]);
    const runOnce = fakeRunner(ok(150, 'user'));
    const r = await evaluateOptimizeSubmission(base({ runCases, runOnce }));
    expect(r.overall).toBe(true);
    expect(r.changed).toBe(true);
    expect(r.bottleneckOk).toBe(true);
    expect(r.checksOk).toBe(true);
    expect(r.equivOk).toBe(true);
    expect(r.timingOk).toBe(true);
    expect(r.gate).toMatchObject({ referenceMs: 40, userMs: 150, thresholdMs: 200, speedupFactor: 5, passed: true });
    expect(runOnce).toHaveBeenCalledTimes(2);
    expect(runOnce).toHaveBeenCalledWith('python', spec.referenceFix, 'bench-in');
    expect(runOnce).toHaveBeenCalledWith('python', goodCode, 'bench-in');
  });

  it('代码和原版一模一样（忽略首尾空白）不算通过', async () => {
    const r = await evaluateOptimizeSubmission(base({ code: `  ${spec.code}\n\n` }));
    expect(r.changed).toBe(false);
    expect(r.overall).toBe(false);
    expect(r.equivOk).toBe(true);
  });

  it('瓶颈选错：其余全对也不通过', async () => {
    const r = await evaluateOptimizeSubmission(base({ bottleneckChoice: 'O(n²)' }));
    expect(r.bottleneckOk).toBe(false);
    expect(r.overall).toBe(false);
  });

  it('未配置 bottleneck 时视为判断正确', async () => {
    const { bottleneck: _omit, ...rest } = spec;
    const r = await evaluateOptimizeSubmission(base({ spec: rest, bottleneckChoice: null }));
    expect(r.bottleneckOk).toBe(true);
    expect(r.overall).toBe(true);
  });

  it('静态规则未满足 → checksOk=false 并返回提示文案', async () => {
    const withStatic: OptimizeSpec = {
      ...spec,
      timeGate: false,
      staticChecks: [
        { pattern: '^PASS_SCORE\\s*=\\s*60', message: '缺少具名常量 PASS_SCORE' },
        { pattern: '^def is_ok\\(', message: '缺少函数 is_ok' },
      ],
    };
    const r = await evaluateOptimizeSubmission(base({ spec: withStatic, code: 'def is_ok(x):\n    return True\n' }));
    expect(r.checksOk).toBe(false);
    expect(r.checksMessages).toEqual(['缺少具名常量 PASS_SCORE']);
    expect(r.overall).toBe(false);
  });

  it('禁止规则命中 → checksOk=false 并返回提示文案', async () => {
    const withForbidden: OptimizeSpec = {
      ...spec,
      timeGate: false,
      forbiddenChecks: [{ pattern: '==\\s*True\\b', message: '不要用 == True 比较布尔值' }],
    };
    const r = await evaluateOptimizeSubmission(
      base({ spec: withForbidden, code: 'if ok == True:\n    print(1)\n' }),
    );
    expect(r.checksOk).toBe(false);
    expect(r.checksMessages).toEqual(['不要用 == True 比较布尔值']);
    expect(r.overall).toBe(false);
  });

  it('等价用例失败：跳过计时，不调用基准运行', async () => {
    const runOnce = fakeRunner(ok(10, 'user'));
    const r = await evaluateOptimizeSubmission(base({ runCases: fakeCases([true, false]), runOnce }));
    expect(r.equivOk).toBe(false);
    expect(r.timingSkipped).toBe(true);
    expect(r.gate).toBeNull();
    expect(r.timingOk).toBe(false);
    expect(r.overall).toBe(false);
    expect(runOnce).not.toHaveBeenCalled();
  });

  it('等价但太慢：用户耗时超过阈值不通过', async () => {
    const r = await evaluateOptimizeSubmission(base({ runOnce: fakeRunner(ok(260, 'user')) }));
    expect(r.equivOk).toBe(true);
    expect(r.timingOk).toBe(false);
    expect(r.gate?.passed).toBe(false);
    expect(r.gate?.thresholdMs).toBe(200);
    expect(r.overall).toBe(false);
  });

  it('用户版本在基准输入上运行失败 → gateError', async () => {
    const r = await evaluateOptimizeSubmission(
      base({ runOnce: fakeRunner(fail('Traceback...\nIndexError: boom')) }),
    );
    expect(r.gate).toBeNull();
    expect(r.gateError).toBe('IndexError: boom');
    expect(r.timingOk).toBe(false);
    expect(r.overall).toBe(false);
  });

  it('参考解在基准输入上运行失败 → refError', async () => {
    const r = await evaluateOptimizeSubmission(
      base({ runOnce: fakeRunner(ok(10, 'user'), fail('SyntaxError: bad')) }),
    );
    expect(r.gate).toBeNull();
    expect(r.refError).toBe('SyntaxError: bad');
    expect(r.overall).toBe(false);
  });

  it('执行器抛异常 → runError 且不通过', async () => {
    const runOnce = vi.fn(async () => {
      throw new Error('executor unavailable');
    });
    const r = await evaluateOptimizeSubmission(base({ runOnce }));
    expect(r.runError).toContain('executor unavailable');
    expect(r.timingOk).toBe(false);
    expect(r.overall).toBe(false);
  });

  it('timeGate=false（可读性重构题）：不跑基准，等价 + 静态规则决定结果', async () => {
    const readable: OptimizeSpec = {
      code: 'x = 1\nprint(x * 100)\n',
      referenceFix: 'RATE = 100\nx = 1\nprint(x * RATE)\n',
      cases: [{ stdin: '', expectedOutput: '100', note: '普通' }],
      timeGate: false,
      staticChecks: [{ pattern: '^RATE\\s*=\\s*100', message: '提取具名常量 RATE' }],
      bottleneck: { prompt: '问题？', options: ['魔法数', '太慢'], answer: '魔法数' },
    };
    const runOnce = vi.fn(async () => ok(999));
    const r = await evaluateOptimizeSubmission({
      language: 'python',
      spec: readable,
      code: 'RATE = 100\nprint(1 * RATE)\n',
      bottleneckChoice: '魔法数',
      runCases: fakeCases([true]),
      runOnce,
    });
    expect(runOnce).not.toHaveBeenCalled();
    expect(r.checksOk).toBe(true);
    expect(r.timingOk).toBe(true);
    expect(r.gate).toBeNull();
    expect(r.overall).toBe(true);
  });
});

describe('optimize 辅助函数', () => {
  it('isTimingGateEnabled：配置 benchmark 且未显式关闭', () => {
    expect(isTimingGateEnabled(spec)).toBe(true);
    expect(isTimingGateEnabled({ ...spec, timeGate: false })).toBe(false);
    expect(isTimingGateEnabled({ ...spec, benchmark: undefined })).toBe(false);
    expect(isTimingGateEnabled({ ...spec, timeGate: undefined })).toBe(true);
  });

  it('resolveSpeedupFactor：非法值回退 5', () => {
    expect(resolveSpeedupFactor(spec)).toBe(5);
    expect(resolveSpeedupFactor({ ...spec, speedupFactor: 3 })).toBe(3);
    expect(resolveSpeedupFactor({ ...spec, speedupFactor: 0 })).toBe(5);
    expect(resolveSpeedupFactor({ ...spec, speedupFactor: -2 })).toBe(5);
    expect(resolveSpeedupFactor({ ...spec, speedupFactor: undefined })).toBe(5);
  });

  it('lastErrorLine：取最后一条非空行并截断', () => {
    expect(lastErrorLine('Traceback...\n  File "x.py"\n\nValueError: bad input\n')).toBe('ValueError: bad input');
    expect(lastErrorLine(null)).toBe('');
    expect(lastErrorLine('a'.repeat(300)).length).toBe(160);
  });
});
