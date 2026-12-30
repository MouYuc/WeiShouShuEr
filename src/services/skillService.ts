import { invoke } from '@tauri-apps/api/core';
import { isTauri } from './env';

/** 能力训练类型：预测（思维）/ 审查 / 调优 / 手写 */
export type SkillKind = 'predict' | 'review' | 'optimize' | 'write';

export interface SkillAttemptPayload {
  courseId: string;
  stepIndex: number;
  stepKind: SkillKind;
  /** 首次作答即通过（或一次命中） */
  firstTry: boolean;
  /** 总作答次数（不含跳过） */
  attempts: number;
  /** 用户跳过了本步的能力作答 */
  skipped: boolean;
  durationMs: number;
  /** YYYY-MM-DD（本地日） */
  localDay: string;
}

export interface SkillKindSummary {
  kind: string;
  total: number;
  firstTry: number;
  skipped: number;
}

class SkillService {
  async recordAttempt(payload: SkillAttemptPayload): Promise<void> {
    if (!isTauri()) return; // Web demo 不持久化能力训练记录
    try {
      await invoke('record_skill_attempt', { payload });
    } catch (error) {
      console.error('[SkillService] Failed to record skill attempt:', error);
    }
  }

  async getSummary(): Promise<SkillKindSummary[]> {
    if (!isTauri()) return [];
    try {
      return await invoke<SkillKindSummary[]>('get_skill_summary');
    } catch (error) {
      console.error('[SkillService] Failed to get skill summary:', error);
      return [];
    }
  }
}

export const skillService = new SkillService();
