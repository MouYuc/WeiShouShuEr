import { describe, it, expect } from 'vitest';
import { normalizePredictText, checkPrediction, diffPrediction, predictRetries } from '../predict';

describe('normalizePredictText', () => {
  it('统一换行并去掉首尾空行', () => {
    expect(normalizePredictText('\r\n  A\r\nB  \r\n\r\n')).toBe('A\nB');
  });

  it('折叠行内多余空白但保留换行结构', () => {
    expect(normalizePredictText('1   60')).toBe('1 60');
    expect(normalizePredictText('1\n60')).toBe('1\n60');
  });

  it('保留有意义的空行', () => {
    expect(normalizePredictText('A\n\nB')).toBe('A\n\nB');
  });
});

describe('checkPrediction', () => {
  const spec = { answer: '3\n4\n8', accept: ['3 4 8'] };

  it('标准答案命中', () => {
    expect(checkPrediction('3\n4\n8', spec)).toBe(true);
  });

  it('可接受写法命中（空白差异也应命中）', () => {
    expect(checkPrediction(' 3   4  8 ', spec)).toBe(true);
  });

  it('答错返回 false', () => {
    expect(checkPrediction('3\n4\n4', spec)).toBe(false);
    expect(checkPrediction('', spec)).toBe(false);
  });

  it('accept 属于可选字段', () => {
    expect(checkPrediction('pass', { answer: 'pass' })).toBe(true);
  });
});

describe('diffPrediction', () => {
  it('返回第一条不一致的行', () => {
    const d = diffPrediction('3\n4\n4', { answer: '3\n4\n8' });
    expect(d.line).toBe(3);
    expect(d.actualLine).toBe('4');
    expect(d.expectedLine).toBe('8');
  });

  it('行数不足时指出缺少的行', () => {
    const d = diffPrediction('3', { answer: '3\n4' });
    expect(d.line).toBe(2);
    expect(d.actualLine).toBe('');
    expect(d.expectedLine).toBe('4');
  });

  it('完全一致时 line 为 null', () => {
    expect(diffPrediction('a\nb', { answer: 'a\nb' }).line).toBeNull();
  });
});

describe('predictRetries', () => {
  it('缺省重试 1 次', () => {
    expect(predictRetries({ answer: 'x' })).toBe(1);
  });
  it('尊重显式设置，0 表示只有一次机会', () => {
    expect(predictRetries({ answer: 'x', retries: 0 })).toBe(0);
    expect(predictRetries({ answer: 'x', retries: 2 })).toBe(2);
  });
});
