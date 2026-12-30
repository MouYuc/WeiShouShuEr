import { invoke } from '@tauri-apps/api/core';
import { isTauri } from './env';

export interface LangStat {
  lang: string;
  files: number;
  bytes: number;
}

export interface ModuleInfo {
  path: string;
  files: number;
  learnable: number;
  bytes: number;
}

export interface RepoProfile {
  id: string;
  name: string;
  source: string;
  repoDir: string;
  isLocal: boolean;
  license: string | null;
  fileCount: number;
  totalBytes: number;
  learnableFiles: number;
  languages: LangStat[];
  modules: ModuleInfo[];
  suggestions: string[];
}

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface GenerateRequest {
  repoDir: string;
  repoName: string;
  source: string;
  modules: string[];
  maxSteps: number;
  useLlm: boolean;
  llm: LlmConfig;
}

export interface GeneratedCourse {
  id: string;
  title: string;
  lang: string;
  module: string;
  steps: number;
  /** typing：跟敲学习包；coding：自动挖掘的代码审查实战 */
  mode?: 'typing' | 'coding';
}

export interface GenerateResult {
  packId: string;
  courses: GeneratedCourse[];
  llmUsed: boolean;
  notes: string[];
}

const NOT_DESKTOP = '项目导入与拆解仅桌面版可用（Web 演示版没有本地文件与命令执行环境）';

/** 拉取（或读取本地目录）一个仓库并返回画像 */
export async function importRepo(source: string): Promise<RepoProfile> {
  if (!isTauri()) throw new Error(NOT_DESKTOP);
  return invoke<RepoProfile>('import_repo', { source });
}

/** 把已拉取的仓库按所选模块拆解为跟敲学习包（可选：用用户自填 Key 的 LLM 补充讲解） */
export async function generateImportPack(req: GenerateRequest): Promise<GenerateResult> {
  if (!isTauri()) throw new Error(NOT_DESKTOP);
  return invoke<GenerateResult>('generate_import_pack', { req });
}
