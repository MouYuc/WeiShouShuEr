import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LlmConfig } from '@/services/importService';

export const DEFAULT_LLM_CONFIG: LlmConfig = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
};

interface ImportStore {
  /** 用户自填的 LLM 配置（仅保存在本机） */
  llm: LlmConfig;
  /** 生成学习包时是否调用 LLM 补充讲解 */
  useLlm: boolean;
  setLlm: (partial: Partial<LlmConfig>) => void;
  setUseLlm: (value: boolean) => void;
}

export const useImportStore = create<ImportStore>()(
  persist(
    (set) => ({
      llm: DEFAULT_LLM_CONFIG,
      useLlm: true,
      setLlm: (partial) => set((state) => ({ llm: { ...state.llm, ...partial } })),
      setUseLlm: (value) => set({ useLlm: value }),
    }),
    { name: 'weishoushuer-import-llm' },
  ),
);
