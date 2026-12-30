import { afterEach, describe, expect, it } from 'vitest';
import {
  DIAGNOSTIC_DIMENSIONS,
  DIAGNOSTIC_QUESTIONS,
  type DiagnosticDimension,
} from '@/data/diagnostic';
import {
  DIAGNOSTIC_STORAGE_KEY,
  TRACK_INFO,
  clearDiagnosticResult,
  evaluateDiagnostic,
  loadDiagnosticResult,
  recommendTrack,
  saveDiagnosticResult,
  type DiagnosticResult,
} from '@/utils/diagnostic';

describe('诊断题库完整性', () => {
  it('共 20 题，5 个维度各 4 题', () => {
    expect(DIAGNOSTIC_QUESTIONS).toHaveLength(20);
    expect(DIAGNOSTIC_DIMENSIONS).toHaveLength(5);
    const counts: Record<string, number> = {};
    for (const q of DIAGNOSTIC_QUESTIONS) counts[q.dimension] = (counts[q.dimension] ?? 0) + 1;
    for (const dim of DIAGNOSTIC_DIMENSIONS) {
      expect(counts[dim.key], `${dim.key} 题数`).toBe(4);
    }
  });

  it('每题 4 个选项、答案下标合法、id 唯一、题干与解析非空', () => {
    const ids = new Set<string>();
    for (const q of DIAGNOSTIC_QUESTIONS) {
      expect(ids.has(q.id), `重复 id: ${q.id}`).toBe(false);
      ids.add(q.id);
      expect(q.options.length, q.id).toBe(4);
      expect(Number.isInteger(q.answer), q.id).toBe(true);
      expect(q.answer, q.id).toBeGreaterThanOrEqual(0);
      expect(q.answer, q.id).toBeLessThan(q.options.length);
      expect(q.stem.trim().length, q.id).toBeGreaterThan(5);
      expect(q.explanation.trim().length, q.id).toBeGreaterThan(5);
      for (const opt of q.options) expect(opt.trim().length, q.id).toBeGreaterThan(0);
    }
  });

  it('两条轨道各有完整阶段（A 4 步 / B 5 步）', () => {
    expect(TRACK_INFO.A.name).toContain('打基础');
    expect(TRACK_INFO.B.name).toContain('脱拐');
    expect(TRACK_INFO.A.stages.length).toBe(4);
    expect(TRACK_INFO.B.stages.length).toBe(5);
    for (const track of ['A', 'B'] as const) {
      const info = TRACK_INFO[track];
      expect(info.tagline.length).toBeGreaterThan(5);
      for (const stage of info.stages) {
        expect(stage.courseId.length).toBeGreaterThan(0);
        expect(['typing', 'coding']).toContain(stage.mode);
        expect(stage.courseTitle.length).toBeGreaterThan(0);
        expect(stage.reason.length).toBeGreaterThan(0);
      }
    }
  });

});

describe('推荐轨道与评分', () => {
  it('达到 60% 推荐脱拐实战轨道 B，否则 A', () => {
    expect(recommendTrack(12, 20)).toBe('B');
    expect(recommendTrack(11, 20)).toBe('A');
    expect(recommendTrack(20, 20)).toBe('B');
    expect(recommendTrack(0, 20)).toBe('A');
    expect(recommendTrack(3, 5)).toBe('B');
    expect(recommendTrack(0, 0)).toBe('A');
  });

  it('全对：20/20，各维度 4/4，轨道 B', () => {
    const answers = DIAGNOSTIC_QUESTIONS.map((q) => q.answer);
    const res = evaluateDiagnostic(answers, DIAGNOSTIC_QUESTIONS, '2026-01-01T00:00:00.000Z');
    expect(res.score).toBe(20);
    expect(res.total).toBe(20);
    expect(res.track).toBe('B');
    expect(res.completedAt).toBe('2026-01-01T00:00:00.000Z');
    for (const dim of DIAGNOSTIC_DIMENSIONS) {
      expect(res.byDimension[dim.key]).toEqual({ correct: 4, total: 4 });
    }
  });

  it('未答（null）记为错并归一化为 -1，不破坏分母', () => {
    const answers: Array<number | null> = DIAGNOSTIC_QUESTIONS.map((q) => q.answer);
    answers[0] = null;
    answers[5] = null;
    const res = evaluateDiagnostic(answers);
    expect(res.score).toBe(18);
    expect(res.answers[0]).toBe(-1);
    expect(res.answers[5]).toBe(-1);
    expect(res.byDimension.predict).toEqual({ correct: 3, total: 4 });
    expect(res.byDimension.read).toEqual({ correct: 3, total: 4 });
    expect(res.track).toBe('B');
  });

  it('刚好 12 题答对 → B；11 题 → A', () => {
    const bank = DIAGNOSTIC_QUESTIONS;
    const twelve = bank.map((q, i) => (i < 12 ? q.answer : (q.answer + 1) % q.options.length));
    const eleven = bank.map((q, i) => (i < 11 ? q.answer : (q.answer + 1) % q.options.length));
    expect(evaluateDiagnostic(twelve).score).toBe(12);
    expect(evaluateDiagnostic(twelve).track).toBe('B');
    expect(evaluateDiagnostic(eleven).score).toBe(11);
    expect(evaluateDiagnostic(eleven).track).toBe('A');
  });

  it('维度统计只落在对应维度上', () => {
    const byDim = (dim: DiagnosticDimension) => DIAGNOSTIC_QUESTIONS.map((q) => (q.dimension === dim ? q.answer : -1));
    const res = evaluateDiagnostic(byDim('review'));
    expect(res.score).toBe(4);
    expect(res.byDimension.review).toEqual({ correct: 4, total: 4 });
    expect(res.byDimension.write).toEqual({ correct: 0, total: 4 });
    expect(res.track).toBe('A');
  });
});

describe('诊断结果本地持久化', () => {
  const store = new Map<string, string>();
  const fakeLocalStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };

  afterEach(() => {
    store.clear();
    delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
  });

  it('保存 / 读取 / 清除往返一致', () => {
    (globalThis as unknown as { localStorage?: unknown }).localStorage = fakeLocalStorage;
    const res: DiagnosticResult = evaluateDiagnostic(DIAGNOSTIC_QUESTIONS.map((q) => q.answer));
    saveDiagnosticResult(res);
    expect(store.has(DIAGNOSTIC_STORAGE_KEY)).toBe(true);
    const loaded = loadDiagnosticResult();
    expect(loaded).not.toBeNull();
    expect(loaded!.score).toBe(20);
    expect(loaded!.track).toBe('B');
    expect(loaded!.byDimension).toEqual(res.byDimension);
    clearDiagnosticResult();
    expect(loadDiagnosticResult()).toBeNull();
  });

  it('损坏或结构不完整的存档返回 null，而不是抛错', () => {
    (globalThis as unknown as { localStorage?: unknown }).localStorage = fakeLocalStorage;
    localStorage.setItem(DIAGNOSTIC_STORAGE_KEY, '{not json');
    expect(loadDiagnosticResult()).toBeNull();
    localStorage.setItem(DIAGNOSTIC_STORAGE_KEY, JSON.stringify({ score: 3 }));
    expect(loadDiagnosticResult()).toBeNull();
    localStorage.setItem(DIAGNOSTIC_STORAGE_KEY, JSON.stringify({ score: 3, total: 20, track: 'C', byDimension: {} }));
    expect(loadDiagnosticResult()).toBeNull();
  });
});
