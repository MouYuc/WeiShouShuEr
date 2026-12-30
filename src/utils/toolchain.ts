import { invoke } from '@tauri-apps/api/core';
import { isTauri } from '@/services/env';

/** 工具链路径配置（空串 / null 表示未配置，回退自动探测） */
export interface ToolchainConfig {
  pythonPath?: string | null;
  nodePath?: string | null;
  javacPath?: string | null;
  javaPath?: string | null;
  gppPath?: string | null;
  clangPath?: string | null;
  tscPath?: string | null;
}

export const TOOLCHAIN_FIELDS: Array<{
  key: keyof ToolchainConfig;
  label: string;
  placeholder: string;
}> = [
  { key: 'pythonPath', label: 'Python 路径', placeholder: '例如 C:\\Python311\\python.exe' },
  { key: 'nodePath', label: 'Node.js 路径', placeholder: '例如 C:\\Program Files\\nodejs\\node.exe' },
  { key: 'javacPath', label: 'javac 路径', placeholder: '例如 C:\\Program Files\\Java\\jdk-21\\bin\\javac.exe' },
  { key: 'javaPath', label: 'java 路径', placeholder: '例如 C:\\Program Files\\Java\\jdk-21\\bin\\java.exe' },
  { key: 'gppPath', label: 'C++ 编译器（g++ / zig）', placeholder: '例如 C:\\mingw64\\bin\\g++.exe' },
  { key: 'clangPath', label: 'Clang++ 路径', placeholder: '例如 C:\\Program Files\\LLVM\\bin\\clang++.exe' },
  { key: 'tscPath', label: 'tsc.js 路径（TypeScript 类型检查）', placeholder: '例如 ...\\node_modules\\typescript\\lib\\tsc.js' },
];

export async function getToolchainConfig(): Promise<ToolchainConfig> {
  if (!isTauri()) return {};
  try {
    return await invoke<ToolchainConfig>('get_toolchain_config');
  } catch (error) {
    console.error('[Toolchain] Failed to load config:', error);
    return {};
  }
}

export async function saveToolchainConfig(config: ToolchainConfig): Promise<ToolchainConfig> {
  if (!isTauri()) return config;
  return invoke<ToolchainConfig>('save_toolchain_config', { config });
}
