pub mod sandbox;
pub mod toolchain;

use crate::models::executor::{ExecutionErrorType, ExecutionResult};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};
use thiserror::Error;
use toolchain::{
    resolve_cpp_compiler, resolve_java_tool, resolve_tool, resolve_tsc, tsc_command_parts,
    ToolchainConfig,
};

/// 智能解码：优先 UTF-8，失败则尝试 GBK（Windows 中文系统）
fn smart_decode(bytes: &[u8]) -> String {
    if let Ok(s) = std::str::from_utf8(bytes) {
        return s.to_string();
    }
    let (decoded, _, _) = encoding_rs::GBK.decode(bytes);
    decoded.into_owned()
}

#[derive(Error, Debug)]
pub enum ExecutionError {
    #[error("Compilation error: {0}")]
    CompileError(String),
    #[error("Runtime error: {0}")]
    RuntimeError(String),
    #[error("Timeout: execution exceeded {0}ms")]
    Timeout(u64),
    #[error("IO error: {0}")]
    IoError(#[from] std::io::Error),
    #[error("Unsupported language: {0}")]
    UnsupportedLanguage(String),
}

const RUN_TIMEOUT_SECS: u64 = 5;
const COMPILE_TIMEOUT_SECS: u64 = 10;
const TSC_TIMEOUT_SECS: u64 = 15;
/// C++ 首次编译（尤其 zig 首次预热缓存）可能较慢，单独给更宽裕的编译超时
const CPP_COMPILE_TIMEOUT_SECS: u64 = 60;

/// TypeScript 单文件执行时注入的全局声明（Node 脚本常用 require/fs/process/console）
const TS_GLOBALS_DTS: &str = r#"declare function require(id: string): any;
declare const module: any;
declare const exports: any;
declare const __dirname: string;
declare const console: {
  log(...args: any[]): void;
  info(...args: any[]): void;
  warn(...args: any[]): void;
  error(...args: any[]): void;
};
declare const process: {
  stdin: any;
  stdout: any;
  stderr: any;
  argv: string[];
  exit(code?: number): never;
};
declare function setTimeout(callback: (...args: any[]) => void, ms?: number): any;
declare function clearTimeout(handle: any): void;
declare module "fs" {
  export function readFileSync(fd: number | string, encoding?: string): any;
  export function writeFileSync(...args: any[]): void;
  export function existsSync(path: string): boolean;
  export function readdirSync(path: string, options?: any): any[];
}
declare module "node:fs" {
  export function readFileSync(fd: number | string, encoding?: string): any;
  export function writeFileSync(...args: any[]): void;
  export function existsSync(path: string): boolean;
  export function readdirSync(path: string, options?: any): any[];
}
"#;

const MSG_NO_PYTHON: &str =
    "未找到 Python 运行环境：请安装 Python 3 并在「学习中心 → 运行环境」检查，或手动指定 python 路径";
const MSG_NO_NODE: &str =
    "未找到 Node.js 运行环境：请安装 Node.js 22.6+（TypeScript 需要类型剥离支持）并在「学习中心 → 运行环境」检查，或手动指定 node 路径";
const MSG_NO_TSC: &str =
    "未找到 TypeScript 类型检查器（tsc）：本次仅运行、未做类型检查。可在「学习中心 → 运行环境」指定 tsc.js 路径（如 node_modules/typescript/lib/tsc.js）";
const MSG_NO_JAVAC: &str =
    "未找到 Java 编译器 javac：运行 Java 代码需要 JDK（17+），只装 JRE 不够；可在「学习中心 → 运行环境」指定 javac / java 路径";
const MSG_NO_JAVA: &str =
    "未找到 java 运行时：请安装 JDK/JRE 并在「学习中心 → 运行环境」检查，或手动指定 java 路径";
const MSG_NO_CPP: &str =
    "未找到 C++ 编译器：请安装 MinGW-w64（g++）或 LLVM（clang++），或在「学习中心 → 运行环境」手动指定编译器路径";

enum RunOutcome {
    Finished(std::process::Output, u64),
    SpawnError(String),
    TimedOut,
}

pub struct Executor {
    toolchain: ToolchainConfig,
}

impl Executor {
    pub fn new() -> Self {
        Self {
            toolchain: ToolchainConfig::default(),
        }
    }

    pub fn with_toolchain(toolchain: ToolchainConfig) -> Self {
        Self { toolchain }
    }

    /// 单次执行（等价于只有一条用例的批量执行）
    pub async fn execute(
        &self,
        language: &str,
        code: &str,
        stdin: Option<&str>,
    ) -> Result<ExecutionResult, ExecutionError> {
        let results = self
            .execute_batch(language, code, vec![stdin.map(|s| s.to_string())])
            .await?;
        results
            .into_iter()
            .next()
            .ok_or_else(|| ExecutionError::RuntimeError("empty execution result".into()))
    }

    /// 批量执行：同一份代码编译/类型检查一次，依次在每条输入上运行。
    /// 返回值与 `stdins` 一一对应；编译失败时每条用例都会得到相同的编译错误结果。
    pub async fn execute_batch(
        &self,
        language: &str,
        code: &str,
        stdins: Vec<Option<String>>,
    ) -> Result<Vec<ExecutionResult>, ExecutionError> {
        if stdins.is_empty() {
            return Ok(Vec::new());
        }
        let id = uuid::Uuid::new_v4().to_string();
        let temp_dir = std::env::temp_dir().join(format!("weishoushuer_exec_{}", id));
        std::fs::create_dir_all(&temp_dir)?;

        let lang = language.to_ascii_lowercase();
        let result = match lang.as_str() {
            "java" => self.run_java_batch(&temp_dir, code, &stdins).await,
            "python" => self.run_script_batch(&temp_dir, ScriptKind::Python, code, &stdins).await,
            "javascript" | "js" => {
                self.run_script_batch(&temp_dir, ScriptKind::JavaScript, code, &stdins).await
            }
            "typescript" | "ts" => self.run_typescript_batch(&temp_dir, code, &stdins).await,
            "cpp" | "c++" => self.run_cpp_batch(&temp_dir, code, &stdins).await,
            _ => Err(ExecutionError::UnsupportedLanguage(language.to_string())),
        };

        let _ = std::fs::remove_dir_all(&temp_dir);
        result
    }

    // ============ 通用工具 ============

    fn missing_results(count: usize, message: &str) -> Vec<ExecutionResult> {
        (0..count)
            .map(|_| ExecutionResult {
                success: false,
                output: String::new(),
                error: Some(message.to_string()),
                execution_time_ms: 0,
                error_type: ExecutionErrorType::Unsupported,
                warning: None,
            })
            .collect()
    }

    // ============ Python / JavaScript ============

    async fn run_script_batch(
        &self,
        temp_dir: &Path,
        kind: ScriptKind,
        code: &str,
        stdins: &[Option<String>],
    ) -> Result<Vec<ExecutionResult>, ExecutionError> {
        let (program, file_name) = match kind {
            ScriptKind::Python => {
                let program = resolve_tool(self.toolchain.python_path.as_deref(), "python")
                    .or_else(|| resolve_tool(None, "python3"))
                    .or_else(|| resolve_tool(None, "py"));
                match program {
                    Some(p) => (p, "main.py"),
                    None => return Ok(Self::missing_results(stdins.len(), MSG_NO_PYTHON)),
                }
            }
            ScriptKind::JavaScript => {
                let program = resolve_tool(self.toolchain.node_path.as_deref(), "node");
                match program {
                    Some(p) => (p, "main.js"),
                    None => return Ok(Self::missing_results(stdins.len(), MSG_NO_NODE)),
                }
            }
        };

        let file_path = temp_dir.join(file_name);
        std::fs::write(&file_path, code)?;
        let args = vec![file_path.into_os_string()];

        let mut results = Vec::with_capacity(stdins.len());
        for stdin in stdins {
            results.push(
                run_process(&program, &args, Some(temp_dir), stdin.as_deref(), RUN_TIMEOUT_SECS, None)
                    .await,
            );
        }
        Ok(results)
    }

    // ============ TypeScript ============

    async fn run_typescript_batch(
        &self,
        temp_dir: &Path,
        code: &str,
        stdins: &[Option<String>],
    ) -> Result<Vec<ExecutionResult>, ExecutionError> {
        let Some(node) = resolve_tool(self.toolchain.node_path.as_deref(), "node") else {
            return Ok(Self::missing_results(stdins.len(), MSG_NO_NODE));
        };
        let file_path = temp_dir.join("main.ts");
        std::fs::write(&file_path, code)?;

        // 先做类型检查（有 tsc 才做；没有则降级为仅运行并附 warning）
        let mut warning: Option<String> = None;
        if let Some(entry) = resolve_tsc(self.toolchain.tsc_path.as_deref()) {
            let globals_path = temp_dir.join("weishoushuer-globals.d.ts");
            std::fs::write(&globals_path, TS_GLOBALS_DTS)?;
            let (prog, mut args) = tsc_command_parts(&node, &entry);
            for flag in [
                "--noEmit",
                "--strict",
                "--target",
                "ES2020",
                "--module",
                "commonjs",
                "--skipLibCheck",
                "--lib",
                "ES2020",
            ] {
                args.push(OsString::from(flag));
            }
            args.push(file_path.clone().into_os_string());
            args.push(globals_path.into_os_string());

            match run_capture(&prog, &args, Some(temp_dir), None, TSC_TIMEOUT_SECS, None).await {
                RunOutcome::Finished(output, ms) => {
                    if !output.status.success() {
                        let stdout = smart_decode(&output.stdout);
                        let stderr = smart_decode(&output.stderr);
                        let message = combine_output(&stdout, &stderr);
                        let message = if message.trim().is_empty() {
                            "TypeScript 类型检查未通过".to_string()
                        } else {
                            message
                        };
                        return Ok(vec![
                            ExecutionResult {
                                success: false,
                                output: String::new(),
                                error: Some(message),
                                execution_time_ms: ms,
                                error_type: ExecutionErrorType::CompileError,
                                warning: None,
                            };
                            stdins.len()
                        ]);
                    }
                }
                RunOutcome::TimedOut => {
                    return Ok(vec![
                        ExecutionResult {
                            success: false,
                            output: String::new(),
                            error: Some(format!("类型检查超时 ({}s)", TSC_TIMEOUT_SECS)),
                            execution_time_ms: TSC_TIMEOUT_SECS * 1000,
                            error_type: ExecutionErrorType::Timeout,
                            warning: None,
                        };
                        stdins.len()
                    ]);
                }
                RunOutcome::SpawnError(e) => {
                    warning = Some(format!(
                        "tsc 启动失败（{e}）：本次仅运行、未做类型检查。可在「学习中心 → 运行环境」检查 tsc.js 路径"
                    ));
                }
            }
        } else {
            warning = Some(MSG_NO_TSC.to_string());
        }

        // 再运行代码（Node 22.6+ 类型剥离；失败时兼容旧版 flag）
        let mut results = Vec::with_capacity(stdins.len());
        for stdin in stdins {
            let start = Instant::now();
            let run_result = tokio::time::timeout(
                Duration::from_secs(RUN_TIMEOUT_SECS),
                run_typescript_with_node(&node, &file_path, stdin.as_deref()),
            )
            .await;
            let elapsed = start.elapsed().as_millis() as u64;
            let mut res = match run_result {
                Ok(Ok(output)) => result_from_output(output, elapsed),
                Ok(Err(e)) => error_result(e.to_string(), elapsed, ExecutionErrorType::RuntimeError),
                Err(_) => error_result(
                    format!("执行超时 ({}s)", RUN_TIMEOUT_SECS),
                    elapsed,
                    ExecutionErrorType::Timeout,
                ),
            };
            res.warning = warning.clone();
            results.push(res);
        }
        Ok(results)
    }

    // ============ Java ============

    async fn run_java_batch(
        &self,
        temp_dir: &Path,
        code: &str,
        stdins: &[Option<String>],
    ) -> Result<Vec<ExecutionResult>, ExecutionError> {
        let javac = resolve_java_tool(self.toolchain.javac_path.as_deref(), "javac");
        let java = resolve_java_tool(self.toolchain.java_path.as_deref(), "java");
        if javac.is_none() {
            return Ok(Self::missing_results(stdins.len(), MSG_NO_JAVAC));
        }
        if java.is_none() {
            return Ok(Self::missing_results(stdins.len(), MSG_NO_JAVA));
        }
        let javac = javac.unwrap();
        let java = java.unwrap();

        let file_path = temp_dir.join("Main.java");
        std::fs::write(&file_path, code)?;

        // 编译一次（-encoding UTF-8 避免 Windows 默认 GBK 下中文注释编译失败）
        let compile_args = vec![
            OsString::from("-encoding"),
            OsString::from("UTF-8"),
            file_path.into_os_string(),
        ];
        let compile = run_capture(
            &javac,
            &compile_args,
            Some(temp_dir),
            None,
            COMPILE_TIMEOUT_SECS,
            None,
        )
        .await;
        if let Some(failed) = compile_failure_results(compile, stdins.len(), "编译超时", COMPILE_TIMEOUT_SECS) {
            return Ok(failed);
        }

        let run_args = vec![OsString::from("Main")];
        let mut results = Vec::with_capacity(stdins.len());
        for stdin in stdins {
            results.push(
                run_process(&java, &run_args, Some(temp_dir), stdin.as_deref(), RUN_TIMEOUT_SECS, None)
                    .await,
            );
        }
        Ok(results)
    }

    // ============ C++ ============

    async fn run_cpp_batch(
        &self,
        temp_dir: &Path,
        code: &str,
        stdins: &[Option<String>],
    ) -> Result<Vec<ExecutionResult>, ExecutionError> {
        let Some((compiler, is_zig)) = resolve_cpp_compiler(&self.toolchain) else {
            return Ok(Self::missing_results(stdins.len(), MSG_NO_CPP));
        };

        let file_path = temp_dir.join("main.cpp");
        std::fs::write(&file_path, code)?;
        let binary_path = temp_dir.join(if cfg!(windows) { "main.exe" } else { "main" });
        let compiler_dir = compiler.parent().map(|p| p.to_path_buf());

        // 编译一次；把编译器所在目录加入 PATH，确保运行时能找到 libstdc++ 等 DLL
        let mut compile_args: Vec<OsString> = Vec::new();
        if is_zig {
            compile_args.push(OsString::from("c++"));
        }
        compile_args.extend([
            OsString::from("-std=c++17"),
            OsString::from("-O2"),
            OsString::from("-o"),
            binary_path.clone().into_os_string(),
            file_path.into_os_string(),
        ]);
        let compile = run_capture(
            &compiler,
            &compile_args,
            Some(temp_dir),
            None,
            CPP_COMPILE_TIMEOUT_SECS,
            compiler_dir.as_deref(),
        )
        .await;
        if let Some(failed) = compile_failure_results(compile, stdins.len(), "编译超时", CPP_COMPILE_TIMEOUT_SECS) {
            return Ok(failed);
        }

        let run_args: Vec<OsString> = Vec::new();
        let mut results = Vec::with_capacity(stdins.len());
        for stdin in stdins {
            results.push(
                run_process(
                    &binary_path,
                    &run_args,
                    Some(temp_dir),
                    stdin.as_deref(),
                    RUN_TIMEOUT_SECS,
                    compiler_dir.as_deref(),
                )
                .await,
            );
        }
        Ok(results)
    }
}

#[derive(Clone, Copy)]
enum ScriptKind {
    Python,
    JavaScript,
}

fn error_result(error: String, elapsed_ms: u64, error_type: ExecutionErrorType) -> ExecutionResult {
    ExecutionResult {
        success: false,
        output: String::new(),
        error: Some(error),
        execution_time_ms: elapsed_ms,
        error_type,
        warning: None,
    }
}

fn result_from_output(output: std::process::Output, elapsed_ms: u64) -> ExecutionResult {
    let success = output.status.success();
    ExecutionResult {
        success,
        output: smart_decode(&output.stdout),
        error: if success {
            None
        } else {
            Some(smart_decode(&output.stderr))
        },
        execution_time_ms: elapsed_ms,
        error_type: if success {
            ExecutionErrorType::None
        } else {
            ExecutionErrorType::RuntimeError
        },
        warning: None,
    }
}

fn combine_output(stdout: &str, stderr: &str) -> String {
    let out = stdout.trim_end();
    let err = stderr.trim_end();
    match (out.is_empty(), err.is_empty()) {
        (false, false) => format!("{out}\n{err}"),
        (false, true) => out.to_string(),
        (true, false) => err.to_string(),
        (true, true) => String::new(),
    }
}

/// 把编译阶段结果转成「所有用例共同的失败结果」；编译成功返回 None
fn compile_failure_results(
    outcome: RunOutcome,
    count: usize,
    timeout_prefix: &str,
    timeout_secs: u64,
) -> Option<Vec<ExecutionResult>> {
    match outcome {
        RunOutcome::Finished(output, _) if output.status.success() => None,
        RunOutcome::Finished(output, ms) => {
            let message = combine_output(&smart_decode(&output.stdout), &smart_decode(&output.stderr));
            let message = if message.is_empty() {
                "编译失败".to_string()
            } else {
                message
            };
            Some(vec![
                error_result(message, ms, ExecutionErrorType::CompileError);
                count
            ])
        }
        RunOutcome::TimedOut => Some(vec![
            error_result(
                format!("{timeout_prefix} ({}s)", timeout_secs),
                timeout_secs * 1000,
                ExecutionErrorType::Timeout,
            );
            count
        ]),
        RunOutcome::SpawnError(e) => Some(vec![
            error_result(
                format!("无法启动编译命令：{e}"),
                0,
                ExecutionErrorType::CompileError,
            );
            count
        ]),
    }
}

/// 运行 TypeScript 文件：`node main.ts` → 仅当失败与「不认识 .ts / 需要 strip-types」有关时，
/// 用 `--experimental-strip-types` 重试（兼容 Node 22.6–23.5）；若当前 Node 不识别该参数，提示升级到 Node 22.6+。
async fn run_typescript_with_node(
    node: &Path,
    file_path: &Path,
    stdin: Option<&str>,
) -> Result<std::process::Output, std::io::Error> {
    let first = run_with_stdin(node, &[], file_path, stdin).await?;
    if first.status.success() {
        return Ok(first);
    }
    let stderr = smart_decode(&first.stderr);
    let needs_ts_flag = stderr.contains("ERR_UNKNOWN_FILE_EXTENSION")
        || stderr.contains("Unknown file extension")
        || stderr.contains("--experimental-strip-types");
    if !needs_ts_flag {
        return Ok(first);
    }
    let second = run_with_stdin(node, &["--experimental-strip-types"], file_path, stdin).await?;
    if second.status.success() {
        return Ok(second);
    }
    if smart_decode(&second.stderr).contains("bad option") {
        let mut out = first;
        out.stderr = b"TypeScript execution requires Node.js 22.6+ (node main.ts type stripping); please upgrade Node.js.".to_vec();
        return Ok(out);
    }
    Ok(second)
}

/// 带额外参数执行脚本（program 为可执行文件路径）
async fn run_with_stdin(
    program: &Path,
    args: &[&str],
    file_path: &Path,
    stdin: Option<&str>,
) -> Result<std::process::Output, std::io::Error> {
    let mut cmd = tokio::process::Command::new(program);
    cmd.args(args)
        .arg(file_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if stdin.is_some() {
        cmd.stdin(Stdio::piped());
    }
    run_command(cmd, stdin).await
}

async fn run_command(
    mut cmd: tokio::process::Command,
    stdin: Option<&str>,
) -> Result<std::process::Output, std::io::Error> {
    if let Some(input) = stdin {
        let mut child = cmd.spawn()?;
        use tokio::io::AsyncWriteExt;
        if let Some(mut child_stdin) = child.stdin.take() {
            child_stdin.write_all(input.as_bytes()).await?;
        }
        child.wait_with_output().await
    } else {
        cmd.output().await
    }
}

/// 执行命令并区分「正常结束 / 启动失败 / 超时」；可选把某个目录加到 PATH 前面
async fn run_capture(
    program: &Path,
    args: &[OsString],
    cwd: Option<&Path>,
    stdin: Option<&str>,
    timeout_secs: u64,
    path_prefix: Option<&Path>,
) -> RunOutcome {
    let start = Instant::now();
    let mut cmd = tokio::process::Command::new(program);
    cmd.args(args).stdout(Stdio::piped()).stderr(Stdio::piped());
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    if let Some(dir) = path_prefix {
        let mut paths: Vec<PathBuf> = vec![dir.to_path_buf()];
        if let Some(existing) = std::env::var_os("PATH") {
            paths.extend(std::env::split_paths(&existing));
        }
        if let Ok(joined) = std::env::join_paths(paths) {
            cmd.env("PATH", joined);
        }
    }
    if stdin.is_some() {
        cmd.stdin(Stdio::piped());
    }

    match tokio::time::timeout(Duration::from_secs(timeout_secs), run_command(cmd, stdin)).await {
        Ok(Ok(output)) => RunOutcome::Finished(output, start.elapsed().as_millis() as u64),
        Ok(Err(e)) => RunOutcome::SpawnError(e.to_string()),
        Err(_) => RunOutcome::TimedOut,
    }
}

/// 执行命令并把结果映射为 ExecutionResult（启动失败归为 RuntimeError，超时归为 Timeout）
async fn run_process(
    program: &Path,
    args: &[OsString],
    cwd: Option<&Path>,
    stdin: Option<&str>,
    timeout_secs: u64,
    path_prefix: Option<&Path>,
) -> ExecutionResult {
    let start = Instant::now();
    match run_capture(program, args, cwd, stdin, timeout_secs, path_prefix).await {
        RunOutcome::Finished(output, ms) => result_from_output(output, ms),
        RunOutcome::SpawnError(e) => {
            error_result(e, start.elapsed().as_millis() as u64, ExecutionErrorType::RuntimeError)
        }
        RunOutcome::TimedOut => error_result(
            format!("执行超时 ({}s)", timeout_secs),
            start.elapsed().as_millis() as u64,
            ExecutionErrorType::Timeout,
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node_available() -> bool {
        resolve_tool(None, "node").is_some()
    }

    fn repo_tsc_js() -> Option<PathBuf> {
        let p = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("node_modules")
            .join("typescript")
            .join("lib")
            .join("tsc.js");
        if p.is_file() {
            Some(p)
        } else {
            None
        }
    }

    fn executor_with_tsc() -> Executor {
        let mut cfg = ToolchainConfig::default();
        cfg.tsc_path = repo_tsc_js().map(|p| p.to_string_lossy().to_string());
        Executor::with_toolchain(cfg)
    }

    #[test]
    fn typescript_runs_with_type_stripping_and_stdin() {
        if !node_available() {
            eprintln!("skip: node not available");
            return;
        }
        let code = r#"
interface User { id: number; name: string }
type Result<T> = { ok: true; value: T } | { ok: false; error: string };
function parse(raw: string): Result<number> {
  const n = Number(raw.trim());
  if (!Number.isFinite(n) || n <= 0) return { ok: false, error: "bad" };
  return { ok: true, value: n * 2 };
}
const raw = require("fs").readFileSync(0, "utf8");
const user: User = { id: 1, name: "demo" };
console.log(user.name, JSON.stringify(parse(raw)));
"#;
        let rt = tokio::runtime::Runtime::new().unwrap();
        let res = rt
            .block_on(Executor::new().execute("typescript", code, Some("21")))
            .unwrap();
        assert!(res.success, "stderr: {:?}", res.error);
        assert_eq!(res.output.trim(), "demo {\"ok\":true,\"value\":42}");
    }

    #[test]
    fn typescript_reports_runtime_error() {
        if !node_available() {
            eprintln!("skip: node not available");
            return;
        }
        let code = "const xs: number[] = [1, 2];\nconsole.log((xs as any)[5].toFixed(2));\n";
        let rt = tokio::runtime::Runtime::new().unwrap();
        let res = rt
            .block_on(Executor::new().execute("typescript", code, None))
            .unwrap();
        assert!(!res.success);
        assert!(res.error.unwrap_or_default().contains("TypeError"));
    }

    #[test]
    fn typescript_type_error_is_compile_error_with_tsc() {
        if !node_available() {
            eprintln!("skip: node not available");
            return;
        }
        if repo_tsc_js().is_none() {
            eprintln!("skip: repo typescript not installed");
            return;
        }
        let code = "const n: number = \"not a number\";\nconsole.log(n);\n";
        let rt = tokio::runtime::Runtime::new().unwrap();
        let res = rt
            .block_on(executor_with_tsc().execute("typescript", code, None))
            .unwrap();
        assert!(!res.success);
        assert_eq!(res.error_type, ExecutionErrorType::CompileError);
        let err = res.error.unwrap_or_default();
        assert!(err.contains("TS2322"), "unexpected tsc error: {err}");
    }

    #[test]
    fn typescript_batch_type_checks_once_and_runs_all_cases() {
        if !node_available() || repo_tsc_js().is_none() {
            eprintln!("skip: node or repo tsc not available");
            return;
        }
        let code = r#"
const fs = require("fs");
function twice(x: number): number { return x * 2; }
const data = fs.readFileSync(0, "utf8").trim().split(/\s+/).map((s: string) => Number(s));
console.log(data.map(twice).join(" "));
"#;
        let rt = tokio::runtime::Runtime::new().unwrap();
        let results = rt
            .block_on(executor_with_tsc().execute_batch(
                "typescript",
                code,
                vec![Some("1 2 3\n".into()), Some("10 20\n".into())],
            ))
            .unwrap();
        assert_eq!(results.len(), 2);
        assert!(results[0].success, "{:?}", results[0].error);
        assert_eq!(results[0].output.trim(), "2 4 6");
        assert_eq!(results[1].output.trim(), "20 40");
    }

    #[test]
    fn typescript_without_tsc_still_runs_with_warning() {
        if !node_available() {
            eprintln!("skip: node not available");
            return;
        }
        if resolve_tsc(None).is_some() {
            eprintln!("skip: system tsc exists, can't test missing-tsc fallback");
            return;
        }
        let rt = tokio::runtime::Runtime::new().unwrap();
        let res = rt
            .block_on(Executor::new().execute("typescript", "console.log(6 * 7);\n", None))
            .unwrap();
        assert!(res.success);
        assert_eq!(res.output.trim(), "42");
        assert!(res.warning.unwrap_or_default().contains("tsc"));
    }

    #[test]
    fn python_batch_runs_all_cases() {
        if resolve_tool(None, "python").is_none() && resolve_tool(None, "python3").is_none() && resolve_tool(None, "py").is_none() {
            eprintln!("skip: python not available");
            return;
        }
        let rt = tokio::runtime::Runtime::new().unwrap();
        let results = rt
            .block_on(Executor::new().execute_batch(
                "python",
                "import sys\nprint(int(sys.stdin.readline()) * 2)\n",
                vec![Some("3\n".into()), Some("5\n".into())],
            ))
            .unwrap();
        assert_eq!(results.len(), 2);
        assert!(results[0].success && results[1].success);
        assert_eq!(results[0].output.trim(), "6");
        assert_eq!(results[1].output.trim(), "10");
    }

    fn java_executor() -> Option<Executor> {
        // 优先用环境变量指定的 JDK，其次仓库旁 .tools 里的便携 JDK，最后系统可用的 JDK
        let mut cfg = ToolchainConfig::default();
        if let (Ok(javac), Ok(java)) = (std::env::var("WEISHOUSHUER_TEST_JAVAC"), std::env::var("WEISHOUSHUER_TEST_JAVA")) {
            if PathBuf::from(&javac).is_file() && PathBuf::from(&java).is_file() {
                cfg.javac_path = Some(javac);
                cfg.java_path = Some(java);
                return Some(Executor::with_toolchain(cfg));
            }
        }
        let portable = PathBuf::from(r"G:\Code-step\.tools\jdk-21.0.13.1+2\bin");
        if portable.join("javac.exe").is_file() && portable.join("java.exe").is_file() {
            cfg.javac_path = Some(portable.join("javac.exe").to_string_lossy().to_string());
            cfg.java_path = Some(portable.join("java.exe").to_string_lossy().to_string());
            return Some(Executor::with_toolchain(cfg));
        }
        if resolve_java_tool(None, "javac").is_some() && resolve_java_tool(None, "java").is_some() {
            return Some(Executor::new());
        }
        None
    }

    #[test]
    fn java_batch_compiles_once_and_reports_compile_error_for_all_cases() {
        let Some(java_exec) = java_executor() else {
            eprintln!("skip: jdk not available");
            return;
        };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let code = "import java.util.*;\npublic class Main {\n  public static void main(String[] args) {\n    Scanner sc = new Scanner(System.in);\n    long a = sc.nextLong();\n    long b = sc.nextLong();\n    System.out.println(a + b);\n  }\n}\n";
        let results = rt
            .block_on(java_exec.execute_batch(
                "java",
                code,
                vec![
                    Some("1 2\n".into()),
                    Some("10 20\n".into()),
                    Some("-3 3\n".into()),
                ],
            ))
            .unwrap();
        assert_eq!(results.len(), 3);
        for r in &results {
            assert!(r.success, "java error: {:?}", r.error);
        }
        assert_eq!(results[0].output.trim(), "3");
        assert_eq!(results[1].output.trim(), "30");
        assert_eq!(results[2].output.trim(), "0");

        // 编译错误：每条用例都得到同一个 CompileError
        let bad = rt
            .block_on(java_exec.execute_batch(
                "java",
                "public class Main { void broken( }\n",
                vec![Some("1\n".into()), Some("2\n".into())],
            ))
            .unwrap();
        assert_eq!(bad.len(), 2);
        assert!(bad.iter().all(|r| !r.success && r.error_type == ExecutionErrorType::CompileError));
        assert_eq!(bad[0].error, bad[1].error);
    }

    #[test]
    fn cpp_missing_compiler_reports_helpful_message() {
        if resolve_cpp_compiler(&ToolchainConfig::default()).is_some() {
            eprintln!("skip: a C++ compiler exists on PATH");
            return;
        }
        let mut cfg = ToolchainConfig::default();
        cfg.gpp_path = Some("Z:/definitely-missing/g++.exe".into());
        cfg.clang_path = Some("Z:/definitely-missing/clang++.exe".into());
        let rt = tokio::runtime::Runtime::new().unwrap();
        let results = rt
            .block_on(Executor::with_toolchain(cfg).execute_batch(
                "cpp",
                "int main() { return 0; }",
                vec![None, Some("1\n".into())],
            ))
            .unwrap();
        assert_eq!(results.len(), 2);
        for r in &results {
            assert!(!r.success);
            assert_eq!(r.error_type, ExecutionErrorType::Unsupported);
            assert!(r.error.as_deref().unwrap_or_default().contains("C++ 编译器"));
        }
    }

    fn cpp_executor() -> Option<Executor> {
        let mut cfg = ToolchainConfig::default();
        if let Ok(p) = std::env::var("WEISHOUSHUER_TEST_CPP") {
            if PathBuf::from(&p).is_file() {
                cfg.gpp_path = Some(p);
                return Some(Executor::with_toolchain(cfg));
            }
        }
        // 本地测试用的便携 zig（放在仓库外 .tools，不进仓库）
        for portable in [
            r"G:\Code-step\.tools\zigpkg\ziglang\zig.exe",
            r"G:\Code-step\.tools\w64devkit\bin\g++.exe",
        ] {
            let p = PathBuf::from(portable);
            if p.is_file() {
                cfg.gpp_path = Some(p.to_string_lossy().to_string());
                return Some(Executor::with_toolchain(cfg));
            }
        }
        if resolve_cpp_compiler(&cfg).is_some() {
            Some(Executor::new())
        } else {
            None
        }
    }

    #[test]
    fn cpp_compiles_and_runs_batch_when_compiler_available() {
        let Some(cpp_exec) = cpp_executor() else {
            eprintln!("skip: no C++ compiler available");
            return;
        };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let code = "#include <iostream>\nint main() {\n  long long a, b;\n  std::cin >> a >> b;\n  std::cout << a + b << \"\\n\";\n  return 0;\n}\n";
        let results = rt
            .block_on(cpp_exec.execute_batch(
                "cpp",
                code,
                vec![Some("1 2\n".into()), Some("10 20\n".into())],
            ))
            .unwrap();
        assert_eq!(results.len(), 2);
        assert!(results[0].success, "{:?}", results[0].error);
        assert_eq!(results[0].output.trim(), "3");
        assert_eq!(results[1].output.trim(), "30");

        let bad = rt
            .block_on(cpp_exec.execute_batch(
                "cpp",
                "int main() { this is not cpp }\n",
                vec![None, None],
            ))
            .unwrap();
        assert!(bad.iter().all(|r| r.error_type == ExecutionErrorType::CompileError));
    }

    #[test]
    fn unsupported_language_errors() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        let err = rt
            .block_on(Executor::new().execute("cobol", "DISPLAY 1.", None))
            .unwrap_err();
        assert!(matches!(err, ExecutionError::UnsupportedLanguage(_)));
    }
}
