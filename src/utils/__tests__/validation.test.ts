import { describe, expect, it } from 'vitest';
import { evaluateCodingStep, evaluateValidation, hasEffectiveValidation, normalizeOutput } from '@/utils/validation';

describe('hasEffectiveValidation', () => {
  it('无条件的 contains 规则视为不校验源码（手写步骤用）', () => {
    expect(hasEffectiveValidation({ type: 'contains' })).toBe(false);
    expect(hasEffectiveValidation({ type: 'contains', keywords: [] })).toBe(false);
    expect(hasEffectiveValidation(undefined)).toBe(false);
    expect(hasEffectiveValidation(null)).toBe(false);
  });

  it('带关键词 / value / pattern 的规则生效', () => {
    expect(hasEffectiveValidation({ type: 'contains', value: 'def' })).toBe(true);
    expect(hasEffectiveValidation({ type: 'contains', keywords: ['return'] })).toBe(true);
    expect(hasEffectiveValidation({ type: 'regex', pattern: '\\w+' })).toBe(true);
    expect(hasEffectiveValidation({ type: 'regex' })).toBe(false);
    expect(hasEffectiveValidation({ type: 'exact', value: 'x' })).toBe(true);
    expect(hasEffectiveValidation({ type: 'ast' })).toBe(true);
  });
});

describe('evaluateValidation', () => {
  it('无校验内容时直接通过', () => {
    expect(evaluateValidation('', { type: 'contains' }).passed).toBe(true);
  });

  it('关键词缺失时报出缺失项', () => {
    const r = evaluateValidation('print(1)', { type: 'contains', keywords: ['def', 'return'] });
    expect(r.passed).toBe(false);
    expect(r.message).toContain('def');
    expect(r.message).toContain('return');
  });
});

describe('evaluateCodingStep（手写步骤：只靠输出判定）', () => {
  const rule = { type: 'contains' as const };

  it('输出与预期一致（忽略换行符与行尾空白）即通过', () => {
    const r = evaluateCodingStep({
      executionSuccess: true,
      stdout: '3 4\r\n',
      expectedOutput: '3 4\n',
      sourceCode: 'print(3, 4)',
      validation: rule,
    });
    expect(r.passed).toBe(true);
  });

  it('输出不一致时给出预期与实际', () => {
    const r = evaluateCodingStep({
      executionSuccess: true,
      stdout: '3 5',
      expectedOutput: '3 4',
      sourceCode: 'print(3, 5)',
      validation: rule,
    });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain('预期');
    expect(r.reason).toContain('实际');
  });

  it('执行失败则不通过，即使输出碰巧匹配', () => {
    const r = evaluateCodingStep({
      executionSuccess: false,
      stdout: '3 4',
      expectedOutput: '3 4',
      sourceCode: 'print(3, 4); raise SystemExit(1)',
      validation: rule,
    });
    expect(r.passed).toBe(false);
  });

  it('normalizeOutput 统一换行并去尾部空白', () => {
    expect(normalizeOutput('a\r\nb  \r\n')).toBe('a\nb');
  });
});
