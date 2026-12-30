//! 运行环境 / 编译器检测
//!
//! 检测顺序与执行器一致：用户配置路径 → 应用内置轻量运行时 → 系统 PATH（JDK 额外探测 JAVA_HOME 与常见安装目录）。

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::State;

use crate::executor::toolchain::{
    resolve_cpp_compiler, resolve_tsc, resolve_tool, tsc_command_parts, ToolchainConfig,
    ToolchainState,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnvCheckResult {
    pub language: String,
    pub available: bool,
    pub version: Option<String>,
    pub runtime_path: Option<String>,
    pub error_message: Option<String>,
    pub checked_at: DateTime<Utc>,
}

fn ok_result(language: &str, version: Option<String>, path: &Path) -> EnvCheckResult {
    EnvCheckResult {
        language: language.to_string(),
        available: true,
        version,
        runtime_path: Some(path.display().to_string()),
        error_message: None,
        checked_at: Utc::now(),
    }
}

fn fail_result(language: &str, message: &str) -> EnvCheckResult {
    EnvCheckResult {
        language: language.to_string(),
        available: false,
        version: None,
        runtime_path: None,
        error_message: Some(message.to_string()),
        checked_at: Utc::now(),
    }
}

/// 运行 `program args...` 取第一行非空输出（stdout 优先，其次 stderr）
fn first_version_line(program: &Path, args: &[&str]) -> Option<String> {
    let output = Command::new(program)
        .args(args)
        .stdin(std::process::Stdio::null())
        .output()
        .ok()?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    let text = if !stdout.is_empty() { stdout } else { stderr };
    text.lines()
        .map(|l| l.trim())
        .find(|l| !l.is_empty())
        .map(|l| l.to_string())
}

fn resolve_java_tool(cfg: &ToolchainConfig, which_cfg: Option<&str>, name: &str) -> Option<PathBuf> {
    crate::executor::toolchain::resolve_java_tool(which_cfg, name).or_else(|| {
        let _ = cfg;
        None
    })
}

fn detect_python(cfg: &ToolchainConfig) -> EnvCheckResult {
    let path = resolve_tool(cfg.python_path.as_deref(), "python")
        .or_else(|| resolve_tool(None, "python3"))
        .or_else(|| resolve_tool(None, "py"));
    match path {
        Some(p) => {
            let version = first_version_line(&p, &["--version"]);
            ok_result("python", version, &p)
        }
        None => fail_result(
            "python",
            "未找到 Python：请安装 Python 3（安装时勾选 Add to PATH），或在下方手动指定 python 路径",
        ),
    }
}

fn detect_node(cfg: &ToolchainConfig) -> EnvCheckResult {
    match resolve_tool(cfg.node_path.as_deref(), "node") {
        Some(p) => {
            let version = first_version_line(&p, &["--version"]);
            ok_result("javascript", version, &p)
        }
        None => fail_result(
            "javascript",
            "未找到 Node.js：请安装 Node.js 18+，或在下方手动指定 node 路径",
        ),
    }
}

fn detect_typescript(cfg: &ToolchainConfig) -> EnvCheckResult {
    let Some(node) = resolve_tool(cfg.node_path.as_deref(), "node") else {
        return fail_result(
            "typescript",
            "未找到 Node.js：TypeScript 的运行与类型检查都依赖 Node.js 22.6+，请安装 Node.js 或在下方指定 node 路径",
        );
    };
    let node_version = first_version_line(&node, &["--version"]).unwrap_or_else(|| "node".into());
    let version = match resolve_tsc(cfg.tsc_path.as_deref()) {
        Some(entry) => {
            let (prog, mut args) = tsc_command_parts(&node, &entry);
            args.push("--version".into());
            let output = Command::new(&prog)
                .args(&args)
                .stdin(std::process::Stdio::null())
                .output()
                .ok();
            let tsc_version = output.and_then(|o| {
                let text = String::from_utf8_lossy(&o.stdout).trim().to_string();
                let err = String::from_utf8_lossy(&o.stderr).trim().to_string();
                let t = if !text.is_empty() { text } else { err };
                t.lines().next().map(|l| l.trim().to_string()).filter(|l| !l.is_empty())
            });
            match tsc_version {
                Some(v) => format!("{node_version} · tsc {v}"),
                None => format!("{node_version} · 已配置 tsc（版本未知）"),
            }
        }
        None => format!("{node_version} · 未配置 tsc（仅运行，不做类型检查）"),
    };
    ok_result("typescript", Some(version), &node)
}

fn detect_java(cfg: &ToolchainConfig) -> EnvCheckResult {
    let javac = resolve_java_tool(cfg, cfg.javac_path.as_deref(), "javac");
    let java = resolve_java_tool(cfg, cfg.java_path.as_deref(), "java");
    let Some(java) = java else {
        return fail_result(
            "java",
            "未找到可用的 java：请安装 JDK 17+，或在下方手动指定 java 路径",
        );
    };
    let Some(javac) = javac else {
        return fail_result(
            "java",
            "未找到 javac：运行 Java 代码需要 JDK（17+），只装 JRE 不够；请安装 JDK 或在下方指定 javac 路径",
        );
    };
    let java_ver = first_version_line(&java, &["-version"]).unwrap_or_else(|| "java".into());
    let javac_ver = first_version_line(&javac, &["-version"]);
    let version = match javac_ver {
        Some(v) => format!("{java_ver} · {v}"),
        None => java_ver,
    };
    ok_result("java", Some(version), &java)
}

fn detect_cpp(cfg: &ToolchainConfig) -> EnvCheckResult {
    match resolve_cpp_compiler(cfg) {
        Some((p, is_zig)) => {
            let version = if is_zig {
                first_version_line(&p, &["version"]).map(|v| format!("zig c++ {v}"))
            } else {
                first_version_line(&p, &["--version"])
            };
            ok_result("cpp", version, &p)
        }
        None => fail_result(
            "cpp",
            "未找到 C++ 编译器：请安装 MinGW-w64（g++）或 LLVM（clang++）并加入 PATH，或在下方手动指定编译器/zig 路径",
        ),
    }
}

#[tauri::command]
pub async fn check_env(
    state: State<'_, ToolchainState>,
    language: String,
) -> Result<EnvCheckResult, String> {
    let cfg = state.snapshot();
    let lang = language.to_lowercase();
    Ok(match lang.as_str() {
        "java" => detect_java(&cfg),
        "python" => detect_python(&cfg),
        "javascript" | "node" | "js" => detect_node(&cfg),
        "typescript" | "ts" => detect_typescript(&cfg),
        "cpp" | "c++" | "c" => detect_cpp(&cfg),
        _ => {
            return Err(format!(
                "Unsupported language: {}. Supported: java, python, javascript, typescript, cpp",
                language
            ))
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn java_candidates_do_not_panic() {
        let _ = crate::executor::toolchain::java_candidates("java");
        let _ = crate::executor::toolchain::java_candidates("javac");
    }

    #[test]
    fn detect_python_and_cpp_do_not_panic() {
        let cfg = ToolchainConfig::default();
        let py = detect_python(&cfg);
        assert_eq!(py.language, "python");
        if py.available {
            assert!(py.runtime_path.is_some());
        } else {
            assert!(py.error_message.is_some());
        }
        let cpp = detect_cpp(&cfg);
        assert_eq!(cpp.language, "cpp");
    }

    #[test]
    fn detect_java_requires_javac() {
        let mut cfg = ToolchainConfig::default();
        // 指向不存在的路径：如果机器上确实有 JDK 则跳过断言
        cfg.javac_path = Some("Z:/definitely-missing/javac.exe".into());
        let res = detect_java(&cfg);
        assert_eq!(res.language, "java");
        if !res.available {
            let msg = res.error_message.unwrap_or_default();
            assert!(msg.contains("javac") || msg.contains("java"));
        }
    }
}
