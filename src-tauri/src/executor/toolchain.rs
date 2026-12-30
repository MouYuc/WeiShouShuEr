//! 工具链解析与用户配置
//!
//! 查找顺序：用户手动配置路径 → 应用内置轻量运行时目录 → 系统 PATH。
//! 重型工具链（JDK、g++/clang++）只探测与引导；轻量运行时（Python/Node/tsc.js）以后可放进内置目录。

use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct ToolchainConfig {
    pub python_path: Option<String>,
    pub node_path: Option<String>,
    pub javac_path: Option<String>,
    pub java_path: Option<String>,
    pub gpp_path: Option<String>,
    pub clang_path: Option<String>,
    /// TypeScript 编译器入口：可以是 tsc.js（推荐）或 tsc 可执行文件 / .cmd
    pub tsc_path: Option<String>,
}

pub struct ToolchainState(Mutex<ToolchainConfig>);

impl ToolchainState {
    pub fn new(config: ToolchainConfig) -> Self {
        Self(Mutex::new(config))
    }

    pub fn snapshot(&self) -> ToolchainConfig {
        self.0.lock().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn replace(&self, config: ToolchainConfig) {
        if let Ok(mut guard) = self.0.lock() {
            *guard = config;
        }
    }
}

pub fn config_file(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("toolchain.json")
}

pub fn load_config(app_data_dir: &Path) -> ToolchainConfig {
    std::fs::read_to_string(config_file(app_data_dir))
        .ok()
        .and_then(|raw| serde_json::from_str::<ToolchainConfig>(&raw).ok())
        .unwrap_or_default()
}

pub fn save_config(app_data_dir: &Path, config: &ToolchainConfig) -> Result<(), String> {
    std::fs::create_dir_all(app_data_dir).map_err(|e| format!("创建配置目录失败: {e}"))?;
    let text = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    std::fs::write(config_file(app_data_dir), text).map_err(|e| format!("写入工具链配置失败: {e}"))
}

/// 内置轻量运行时目录：环境变量优先，其次可执行文件旁的 runtime / resources/runtime
pub fn bundled_runtime_dir() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("WEISHOUSHUER_RUNTIME_DIR") {
        let p = PathBuf::from(dir);
        if p.is_dir() {
            return Some(p);
        }
    }
    let exe = std::env::current_exe().ok()?;
    let base = exe.parent()?;
    for rel in ["runtime", "resources/runtime", "../Resources/runtime"] {
        let p = base.join(rel);
        if p.is_dir() {
            return Some(p);
        }
    }
    None
}

fn bundled_candidates(dir: &Path, name: &str) -> Vec<PathBuf> {
    let file = if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    };
    vec![
        dir.join(&file),
        dir.join(name).join(&file),
        dir.join(format!("{name}-runtime")).join(&file),
    ]
}

/// 按「配置路径 → 内置运行时 → 系统 PATH」解析一个工具的可执行文件路径
pub fn resolve_tool(configured: Option<&str>, name: &str) -> Option<PathBuf> {
    if let Some(raw) = configured.map(str::trim).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(raw);
        if p.is_file() {
            return Some(p);
        }
    }
    if let Some(dir) = bundled_runtime_dir() {
        for cand in bundled_candidates(&dir, name) {
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    which::which(name).ok()
}

/// 探测一个工具能否真正运行（用于避开损坏的 PATH 占位符，例如只剩 javapath 壳的 javac）
fn tool_runs(program: &Path, flag: &str) -> bool {
    std::process::Command::new(program)
        .arg(flag)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

/// JDK 常见安装位置补充候选（JAVA_HOME 与 Windows 常见目录）
pub fn java_candidates(name: &str) -> Vec<PathBuf> {
    let file = if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    };
    let mut out = Vec::new();
    if let Ok(home) = std::env::var("JAVA_HOME") {
        let p = PathBuf::from(home).join("bin").join(&file);
        if p.is_file() {
            out.push(p);
        }
    }
    let roots = [
        r"C:\Program Files\Java",
        r"C:\Program Files\Eclipse Adoptium",
        r"C:\Program Files\Eclipse Foundation",
        r"C:\Program Files\Amazon Corretto",
        r"C:\Program Files\Microsoft",
    ];
    for root in roots {
        let Ok(entries) = std::fs::read_dir(root) else { continue };
        for entry in entries.flatten() {
            let dir = entry.path();
            let direct = dir.join("bin").join(&file);
            if direct.is_file() {
                out.push(direct);
                continue;
            }
            // Microsoft / Adoptium 等会多一层 jdk-xx 子目录
            if let Ok(sub) = std::fs::read_dir(&dir) {
                for s in sub.flatten() {
                    let nested = s.path().join("bin").join(&file);
                    if nested.is_file() {
                        out.push(nested);
                    }
                }
            }
        }
    }
    out
}

/// 解析 Java 工具（javac / java）：配置路径 → 内置 → PATH → JAVA_HOME/常见目录。
/// 自动探测时会实际运行 `-version`，跳过损坏的占位符；用户手动配置的路径直接信任。
pub fn resolve_java_tool(configured: Option<&str>, name: &str) -> Option<PathBuf> {
    if let Some(raw) = configured.map(str::trim).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(raw);
        if p.is_file() {
            return Some(p);
        }
    }
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(dir) = bundled_runtime_dir() {
        candidates.extend(bundled_candidates(&dir, name));
    }
    if let Ok(p) = which::which(name) {
        candidates.push(p);
    }
    candidates.extend(java_candidates(name));
    for cand in &candidates {
        if cand.is_file() && tool_runs(cand, "-version") {
            return Some(cand.clone());
        }
    }
    None
}

fn is_zig_binary(path: &Path) -> bool {
    path.file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.eq_ignore_ascii_case("zig"))
        .unwrap_or(false)
}

/// 解析 C++ 编译器：配置/PATH g++ → 配置/PATH clang++ → PATH/bundled zig（以 `zig c++` 调用）。
/// 返回 (可执行文件, 是否需要前置 `c++` 子命令)。
pub fn resolve_cpp_compiler(cfg: &ToolchainConfig) -> Option<(PathBuf, bool)> {
    if let Some(p) = resolve_tool(cfg.gpp_path.as_deref(), "g++") {
        let is_zig = is_zig_binary(&p);
        return Some((p, is_zig));
    }
    if let Some(p) = resolve_tool(cfg.clang_path.as_deref(), "clang++") {
        let is_zig = is_zig_binary(&p);
        return Some((p, is_zig));
    }
    if let Some(p) = resolve_tool(None, "zig") {
        return Some((p, true));
    }
    None
}

/// TypeScript 编译器入口类型
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TscEntry {
    /// tsc.js：用 node 运行
    Js(PathBuf),
    /// .cmd / .bat 包装脚本：用 cmd /C 运行
    Shim(PathBuf),
    /// 原生可执行文件
    Exe(PathBuf),
}

fn classify_tsc(path: PathBuf) -> TscEntry {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if ext == "js" || ext == "cjs" || ext == "mjs" {
        TscEntry::Js(path)
    } else if ext == "cmd" || ext == "bat" {
        TscEntry::Shim(path)
    } else if ext.is_empty() {
        // 无扩展名的 shell 脚本（如 node_modules/.bin/tsc）广泛存在于 Unix；Windows 上若同名 .cmd 存在优先用 .cmd
        let cmd_with_ext = path.with_extension("cmd");
        if cfg!(windows) && cmd_with_ext.is_file() {
            TscEntry::Shim(cmd_with_ext)
        } else {
            TscEntry::Exe(path)
        }
    } else {
        TscEntry::Exe(path)
    }
}

/// 解析 tsc 入口：配置路径 → 内置 typescript/lib/tsc.js → PATH 中的 tsc
pub fn resolve_tsc(configured: Option<&str>) -> Option<TscEntry> {
    if let Some(raw) = configured.map(str::trim).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(raw);
        if p.is_file() {
            return Some(classify_tsc(p));
        }
    }
    if let Some(dir) = bundled_runtime_dir() {
        for rel in [
            "typescript/lib/tsc.js",
            "tsc.js",
            "tsc/tsc.js",
        ] {
            let cand = dir.join(rel);
            if cand.is_file() {
                return Some(TscEntry::Js(cand));
            }
        }
    }
    which::which("tsc").ok().map(classify_tsc)
}

/// 构造运行 tsc 的命令行（程序 + 前置参数），供同步检测与异步执行共用
pub fn tsc_command_parts(node: &Path, entry: &TscEntry) -> (PathBuf, Vec<OsString>) {
    match entry {
        TscEntry::Js(js) => (node.to_path_buf(), vec![js.clone().into_os_string()]),
        TscEntry::Shim(shim) => {
            if cfg!(windows) {
                (
                    PathBuf::from("cmd"),
                    vec![OsString::from("/C"), shim.clone().into_os_string()],
                )
            } else {
                (shim.clone(), Vec::new())
            }
        }
        TscEntry::Exe(exe) => (exe.clone(), Vec::new()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_roundtrip_in_temp_dir() {
        let dir = std::env::temp_dir().join(format!("weishoushuer_tc_{}", uuid::Uuid::new_v4()));
        let cfg = ToolchainConfig {
            python_path: Some("C:/Python/python.exe".into()),
            node_path: None,
            javac_path: None,
            java_path: None,
            gpp_path: Some("C:/mingw/bin/g++.exe".into()),
            clang_path: None,
            tsc_path: Some("C:/typescript/lib/tsc.js".into()),
        };
        save_config(&dir, &cfg).unwrap();
        let loaded = load_config(&dir);
        assert_eq!(loaded, cfg);
        // 缺失字段的旧配置也能解析（serde default）
        std::fs::write(config_file(&dir), r#"{"pythonPath":"x"}"#).unwrap();
        let partial = load_config(&dir);
        assert_eq!(partial.python_path.as_deref(), Some("x"));
        assert!(partial.node_path.is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_prefers_existing_configured_path() {
        let dir = std::env::temp_dir().join(format!("weishoushuer_tc_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let fake = dir.join("fake-tool");
        std::fs::write(&fake, "x").unwrap();
        assert_eq!(resolve_tool(fake.to_str(), "definitely-not-on-path-xyz"), Some(fake.clone()));
        // 配置路径不存在时回退 PATH；找不到返回 None
        assert!(resolve_tool(Some("Z:/nope/nope.exe"), "definitely-not-on-path-xyz").is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn classify_tsc_entries() {
        assert_eq!(classify_tsc(PathBuf::from("a/tsc.js")), TscEntry::Js(PathBuf::from("a/tsc.js")));
        assert_eq!(classify_tsc(PathBuf::from("a/tsc.cmd")), TscEntry::Shim(PathBuf::from("a/tsc.cmd")));
        assert_eq!(classify_tsc(PathBuf::from("a/tsc.exe")), TscEntry::Exe(PathBuf::from("a/tsc.exe")));
    }
}
