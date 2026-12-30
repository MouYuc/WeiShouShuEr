import { describe, it, expect } from 'vitest';
import {
  compareCaseOutput,
  evaluateStaticChecks,
  evaluateForbiddenChecks,
  evaluateTimingGate,
  TIMING_FLOOR_MS,
  toCaseResult,
  mapBatchResults,
} from '../judge';

describe('evaluateTimingGate', () => {
  it('参考解较慢时：按参考耗时 × 倍数 判定', () => {
    const r = evaluateTimingGate(100, 480, 5);
    expect(r.thresholdMs).toBe(500);
    expect(r.passed).toBe(true);
    expect(evaluateTimingGate(100, 520, 5).passed).toBe(false);
  });
  it('参考解很快时使用 15ms 噪声下限', () => {
    const r = evaluateTimingGate(3, 60, 5);
    expect(r.thresholdMs).toBe(TIMING_FLOOR_MS * 5);
    expect(r.passed).toBe(true);
    expect(evaluateTimingGate(3, 80, 5).passed).toBe(false);
  });
  it('支持自定义倍数与非法倍数回退为 5', () => {
    expect(evaluateTimingGate(100, 250, 2).passed).toBe(false);
    expect(evaluateTimingGate(100, 499, 0).speedupFactor).toBe(5);
  });
});

describe('compareCaseOutput', () => {
  it('归一化行尾空白与换行后比较', () => {
    expect(compareCaseOutput('6\r\n', '6')).toBe(true);
    expect(compareCaseOutput('1 2 3 \n', '1 2 3')).toBe(true);
    expect(compareCaseOutput('a\nb\n', 'a\nb')).toBe(true);
  });
  it('输出不同返回 false', () => {
    expect(compareCaseOutput('5', '6')).toBe(false);
  });
  it('未给出 expectedOutput 时只要求执行成功（由调用方保证）', () => {
    expect(compareCaseOutput('anything', undefined)).toBe(true);
  });
});

describe('evaluateStaticChecks', () => {
  const checks = [
    { pattern: 'int\\s*\\(', message: '用 int() 解析' },
    { pattern: '\\braise\\b', message: '缺失时 raise' },
  ];
  it('全部命中通过', () => {
    expect(evaluateStaticChecks('x = int(a)\nraise ValueError()', checks).passed).toBe(true);
  });
  it('未命中时返回对应提示', () => {
    const r = evaluateStaticChecks('x = float(a)', checks);
    expect(r.passed).toBe(false);
    expect(r.failedMessages).toHaveLength(2);
  });
});

describe('evaluateForbiddenChecks', () => {
  const forbidden = [{ pattern: '\\beval\\s*\\(', message: '不能再用 eval()' }];
  it('命中禁止规则即失败', () => {
    const r = evaluateForbiddenChecks('x = eval(input())', forbidden);
    expect(r.passed).toBe(false);
    expect(r.failedMessages[0]).toBe('不能再用 eval()');
  });
  it('未命中通过', () => {
    expect(evaluateForbiddenChecks('x = int(input())', forbidden).passed).toBe(true);
  });
});

describe('mapBatchResults', () => {
  it('按顺序映射批量结果：成功输出归一化比较，编译错误使全部用例失败', () => {
    const cases = [
      { stdin: '1 2', expectedOutput: '3', note: '普通' },
      { stdin: '10 20', expectedOutput: '30', note: '两位数' },
    ];
    const ok = mapBatchResults(cases, [
      { success: true, output: '3\n', error: null, execution_time_ms: 20, error_type: 'None' },
      { success: true, output: '30', error: null, execution_time_ms: 15, error_type: 'None' },
    ]);
    expect(ok.every((r) => r.passed)).toBe(true);
    expect(ok[0].index).toBe(0);
    expect(ok[1].note).toBe('两位数');

    const compileErr = mapBatchResults(cases, [
      { success: false, output: '', error: 'error: expected ;', execution_time_ms: 5, error_type: 'CompileError' },
      { success: false, output: '', error: 'error: expected ;', execution_time_ms: 5, error_type: 'CompileError' },
    ]);
    expect(compileErr.every((r) => !r.passed)).toBe(true);
    expect(compileErr[1].error).toContain('expected');
  });

  it('结果缺项时该用例判失败而不是抛错', () => {
    const cases = [
      { stdin: '', expectedOutput: 'a' },
      { stdin: '', expectedOutput: 'b' },
    ];
    const res = mapBatchResults(cases, [
      { success: true, output: 'a', error: null, execution_time_ms: 1, error_type: 'None' },
    ]);
    expect(res[0].passed).toBe(true);
    expect(res[1].passed).toBe(false);
    expect(res[1].error).toContain('缺失');
  });
});

describe('toCaseResult', () => {
  it('执行成功且输出一致才算通过', () => {
    const ok = toCaseResult(0, { stdin: '', expectedOutput: '6', note: '求和' }, {
      success: true, output: '6\n', error: null, execution_time_ms: 12,
    });
    expect(ok.passed).toBe(true);
    expect(ok.note).toBe('求和');

    const failed = toCaseResult(0, { stdin: '', expectedOutput: '6' }, {
      success: false, output: '', error: 'Traceback...', execution_time_ms: 3,
    });
    expect(failed.passed).toBe(false);
    expect(failed.error).toBe('Traceback...');
  });
});
