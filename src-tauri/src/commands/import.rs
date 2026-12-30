//! GitHub 项目导入与拆解学习
//!
//! 流程：拉取快照（HTTPS tarball，curl 下载 + 内置 gzip/tar 解压）→ 仓库画像 → 按模块切片为跟敲课程
//! → 可选：用用户自己填写的 API Key 调 OpenAI 兼容接口，为切片补充中文讲解
//! → 从 Python 真实源码自动生成代码审查实战题（AI 改写注入缺陷 + 静态规则判定）。
//!
//! 生成的学习包写入 `app_data_dir/imported_courses/{mode}/{lang}/{courseId}/`，
//! 与内置课程同格式，由 course.rs 一并扫描进课程目录（分组「我的导入项目」）。

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::Manager;

const SKIP_DIRS: &[&str] = &[
    ".git", "node_modules", "dist", "build", "vendor", ".venv", "venv", "__pycache__",
    "target", ".next", ".nuxt", "coverage", ".idea", ".vscode", "site-packages",
    "third_party", "assets", "static", "public", "images", "img", "docs",
];
const MAX_FILES_SCAN: usize = 20_000;
const SNIPPET_MIN_LINES: usize = 4;
const SNIPPET_MAX_LINES: usize = 18;

// ============================================================================
// 数据结构
// ============================================================================

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LangStat {
    pub lang: String,
    pub files: u32,
    pub bytes: u64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ModuleInfo {
    pub path: String,
    pub files: u32,
    pub learnable: u32,
    pub bytes: u64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RepoProfile {
    pub id: String,
    pub name: String,
    pub source: String,
    pub repo_dir: String,
    pub is_local: bool,
    pub license: Option<String>,
    pub file_count: u32,
    pub total_bytes: u64,
    pub learnable_files: u32,
    pub languages: Vec<LangStat>,
    pub modules: Vec<ModuleInfo>,
    pub suggestions: Vec<String>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LlmConfig {
    pub base_url: String,
    pub api_key: String,
    pub model: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateRequest {
    pub repo_dir: String,
    pub repo_name: String,
    pub source: String,
    pub modules: Vec<String>,
    pub max_steps: Option<u32>,
    pub use_llm: Option<bool>,
    pub llm: Option<LlmConfig>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedCourse {
    pub id: String,
    pub title: String,
    pub lang: String,
    pub module: String,
    pub steps: u32,
    /// "typing"（跟敲）或 "coding"（自动挖掘的代码审查实战）
    pub mode: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GenerateResult {
    pub pack_id: String,
    pub courses: Vec<GeneratedCourse>,
    pub llm_used: bool,
    pub notes: Vec<String>,
}

// ============================================================================
// 工具函数
// ============================================================================

fn sanitize_id(s: &str) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for ch in s.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' {
            out.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash {
            out.push('-');
            last_dash = true;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() { "item".to_string() } else { trimmed.chars().take(40).collect() }
}

fn valid_gh_name(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 100
        && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
        && !s.starts_with('.')
}

struct GitHubRef {
    owner: String,
    repo: String,
}

fn parse_github_source(source: &str) -> Option<GitHubRef> {
    let s = source.trim().trim_end_matches('/');
    let without_scheme = s
        .strip_prefix("https://")
        .or_else(|| s.strip_prefix("http://"))
        .unwrap_or(s);
    let without_www = without_scheme.strip_prefix("www.").unwrap_or(without_scheme);
    let (rest, is_url) = if let Some(r) = without_www.strip_prefix("github.com/") {
        (r, true)
    } else {
        if without_www.contains("://")
            || without_www.contains(' ')
            || without_www.contains('\\')
            || without_www.contains(':')
        {
            return None;
        }
        // 短形式 owner/repo：不接受带点号的域名（如 gitlab.com/a/b）
        (without_www, false)
    };
    let parts: Vec<&str> = rest.split('/').filter(|p| !p.is_empty()).collect();
    if is_url {
        if parts.len() < 2 {
            return None;
        }
    } else if parts.len() != 2 || parts[0].contains('.') {
        return None;
    }
    let owner = parts[0].to_string();
    let repo = parts[1].trim_end_matches(".git").to_string();
    if valid_gh_name(&owner) && valid_gh_name(&repo) {
        Some(GitHubRef { owner, repo })
    } else {
        None
    }
}

fn run_cmd(program: &str, args: &[String]) -> Result<std::process::Output, String> {
    Command::new(program)
        .args(args)
        .output()
        .map_err(|e| format!("无法执行 {program}: {e}"))
}

/// 解压 GitHub tarball 到 `snap_dir`。
/// 不依赖系统 `tar`：跳过符号链接/硬链接等特殊条目（Windows 普通用户无权创建软链接，
/// 许多真实仓库的 tarball 里带有软链接，交给系统 tar 会整包失败），
/// 并通过 canonicalize 得到的 `\\?\` 长路径前缀规避 MAX_PATH 限制。
fn extract_tarball(archive: &Path, snap_dir: &Path) -> Result<(), String> {
    use std::path::Component;

    let file = fs::File::open(archive).map_err(|e| format!("解压失败：无法打开压缩包：{e}"))?;
    let decoder = flate2::read::GzDecoder::new(file);
    let mut tar = tar::Archive::new(decoder);
    let base = fs::canonicalize(snap_dir).map_err(|e| format!("解压失败：读取解压目录失败：{e}"))?;
    let entries = tar.entries().map_err(|e| format!("解压失败：{e}"))?;

    for entry in entries {
        let mut entry = entry.map_err(|e| format!("解压失败：{e}"))?;
        let rel = entry.path().map_err(|e| format!("解压失败：{e}"))?.into_owned();
        let safe_rel = !rel.is_absolute()
            && rel.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
        if !safe_rel {
            return Err(format!("解压失败：压缩包包含非法路径 {}", rel.display()));
        }

        let kind = entry.header().entry_type();
        let dest = base.join(&rel);
        if kind.is_dir() {
            fs::create_dir_all(&dest).map_err(|e| format!("解压失败：{}：{e}", rel.display()))?;
        } else if kind.is_file() {
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("解压失败：{}：{e}", rel.display()))?;
            }
            entry
                .unpack(&dest)
                .map_err(|e| format!("解压失败：{}：{e}", rel.display()))?;
        }
        // 符号链接、硬链接、设备文件、pax/gnu 扩展头等条目直接跳过
    }
    Ok(())
}

fn fetch_tarball(gh: &GitHubRef, snap_dir: &Path) -> Result<PathBuf, String> {
    let archive = snap_dir.join("__repo.tar.gz");
    let url = format!("https://github.com/{}/{}/archive/HEAD.tar.gz", gh.owner, gh.repo);
    let out = run_cmd(
        "curl",
        &[
            "-fsSL".into(),
            "--max-time".into(),
            "180".into(),
            "-o".into(),
            archive.to_string_lossy().to_string(),
            url,
        ],
    )?;
    if !out.status.success() {
        let _ = fs::remove_file(&archive);
        return Err(format!(
            "下载失败：{}（请确认仓库公开可访问，或改用本地文件夹导入）",
            String::from_utf8_lossy(&out.stderr).trim().chars().take(200).collect::<String>()
        ));
    }
    let extract_result = extract_tarball(&archive, snap_dir);
    let _ = fs::remove_file(&archive);
    extract_result?;
    let child = fs::read_dir(snap_dir)
        .map_err(|e| format!("读取解压目录失败: {e}"))?
        .flatten()
        .map(|e| e.path())
        .find(|p| p.is_dir())
        .ok_or_else(|| "解压后未找到项目目录".to_string())?;
    Ok(child)
}

fn should_skip_file(rel: &str) -> bool {
    let lower = rel.to_ascii_lowercase();
    let name = lower.rsplit('/').next().unwrap_or(&lower);
    if name.contains(".min.") || name.ends_with(".lock") || name == "package-lock.json" || name == "yarn.lock" || name == "pnpm-lock.yaml" {
        return true;
    }
    let segments: Vec<&str> = lower.split('/').collect();
    for seg in &segments[..segments.len().saturating_sub(1)] {
        if matches!(*seg, "test" | "tests" | "__tests__" | "spec" | "specs" | "fixtures" | "mocks" | "examples" | "docs" | "migrations" | "locales" | "locale" | "i18n") {
            return true;
        }
    }
    name.contains(".test.") || name.contains(".spec.") || name.starts_with("test_") || name.ends_with("_test.py") || name.ends_with("_test.go")
}

fn classify_lang(rel: &str) -> Option<&'static str> {
    let name = rel.rsplit('/').next().unwrap_or(rel).to_ascii_lowercase();
    if name == "dockerfile" || name.starts_with("dockerfile.") || name == "makefile" || name.starts_with("docker-compose") || name.starts_with("compose.") {
        return Some("devops");
    }
    if name.starts_with("nginx") && name.ends_with(".conf") {
        return Some("devops");
    }
    let ext = name.rsplit_once('.').map(|(_, e)| e).unwrap_or("");
    match ext {
        "py" => Some("python"),
        "ts" | "tsx" => Some("typescript"),
        "js" | "jsx" | "mjs" | "cjs" => Some("javascript"),
        "go" => Some("go"),
        "rs" => Some("rust"),
        "java" | "kt" => Some("java"),
        "c" | "h" | "cpp" | "hpp" | "cc" => Some("cpp"),
        "sql" => Some("sql"),
        "sh" | "bash" => Some("devops"),
        "yml" | "yaml" | "conf" => Some("devops"),
        _ => None,
    }
}

fn lang_label(lang: &str) -> &'static str {
    match lang {
        "python" => "Python",
        "typescript" => "TypeScript",
        "javascript" => "JavaScript",
        "go" => "Go",
        "rust" => "Rust",
        "java" => "Java",
        "cpp" => "C/C++",
        "sql" => "SQL",
        "devops" => "DevOps 配置",
        _ => "代码",
    }
}

fn collect_files(root: &Path, max_files: usize) -> Vec<String> {
    fn walk(root: &Path, dir: &Path, depth: usize, out: &mut Vec<String>, max_files: usize) {
        if depth > 8 || out.len() >= max_files {
            return;
        }
        let Ok(rd) = fs::read_dir(dir) else { return };
        for entry in rd.flatten() {
            if out.len() >= max_files {
                return;
            }
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let Ok(ft) = entry.file_type() else { continue };
            if ft.is_dir() {
                let lower = name.to_ascii_lowercase();
                if SKIP_DIRS.contains(&lower.as_str()) {
                    continue;
                }
                if name.starts_with('.') && name != ".github" {
                    continue;
                }
                walk(root, &path, depth + 1, out, max_files);
            } else if ft.is_file() {
                if let Ok(rel) = path.strip_prefix(root) {
                    out.push(rel.to_string_lossy().replace('\\', "/"));
                }
            }
        }
    }
    let mut out = Vec::new();
    walk(root, root, 0, &mut out, max_files);
    out
}

fn module_of(rel: &str) -> String {
    match rel.find('/') {
        Some(idx) => rel[..idx].to_string(),
        None => "(根目录)".to_string(),
    }
}

fn detect_license(repo_dir: &Path) -> Option<String> {
    let rd = fs::read_dir(repo_dir).ok()?;
    for entry in rd.flatten() {
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if name.starts_with("license") || name.starts_with("licence") || name.starts_with("copying") {
            let content = fs::read_to_string(entry.path()).ok()?;
            let head: String = content.chars().take(4000).collect::<String>().to_ascii_lowercase();
            let table: &[(&str, &str)] = &[
                ("agpl", "AGPL-3.0"),
                ("gnu affero", "AGPL-3.0"),
                ("lgpl", "LGPL"),
                ("gnu lesser", "LGPL"),
                ("gpl", "GPL"),
                ("gnu general public", "GPL"),
                ("apache", "Apache-2.0"),
                ("mit license", "MIT"),
                ("permission is hereby granted, free of charge", "MIT"),
                ("bsd", "BSD"),
                ("mozilla public", "MPL-2.0"),
                ("cc0", "CC0-1.0"),
                ("unlicense", "Unlicense"),
                ("isc", "ISC"),
            ];
            for (key, label) in table {
                if head.contains(key) {
                    return Some((*label).to_string());
                }
            }
            return Some("未识别（请查看 LICENSE 原文）".to_string());
        }
    }
    None
}

fn is_ascii_line(line: &str) -> bool {
    line.chars().all(|c| (c as u32) < 0x80)
}

struct Snippet {
    start: usize,
    end: usize,
    code: String,
}

/// 从文件内容里挑出最长 / 最合适的一段「连续纯 ASCII 行」作为跟敲切片（1-based 行号）。
fn extract_snippet(content: &str) -> Option<Snippet> {
    let lines: Vec<&str> = content.lines().collect();
    let mut best: Option<(i32, usize, usize)> = None;
    let mut i = 0;
    while i < lines.len() {
        if !is_ascii_line(lines[i]) {
            i += 1;
            continue;
        }
        let run_start = i;
        while i < lines.len() && is_ascii_line(lines[i]) {
            i += 1;
        }
        let mut s = run_start;
        let mut e = i;
        while s < e && lines[s].trim().is_empty() {
            s += 1;
        }
        while e > s && lines[e - 1].trim().is_empty() {
            e -= 1;
        }
        let len = e - s;
        if len < SNIPPET_MIN_LINES {
            continue;
        }
        let score = if (6..=SNIPPET_MAX_LINES).contains(&len) {
            100 + len as i32
        } else if len > SNIPPET_MAX_LINES {
            70
        } else {
            30 + len as i32
        };
        if best.map(|(bs, _, _)| score > bs).unwrap_or(true) {
            best = Some((score, s, e));
        }
    }
    let (_, s, e) = best?;
    let capped_end = (s + SNIPPET_MAX_LINES).min(e);
    let code = lines[s..capped_end].join("\n");
    let code = code.trim_end().to_string();
    if code.lines().count() < SNIPPET_MIN_LINES {
        return None;
    }
    Some(Snippet {
        start: s + 1,
        end: capped_end,
        code,
    })
}

fn file_score(rel: &str, bytes: u64) -> i32 {
    let lower = rel.to_ascii_lowercase();
    let mut score = 0i32;
    if (800..=8000).contains(&bytes) {
        score += 30;
    } else if bytes <= 20_000 {
        score += 12;
    } else if bytes > 60_000 {
        score -= 60;
    }
    for kw in [
        "main", "app", "index", "server", "router", "route", "api", "core", "service",
        "model", "handler", "controller", "middleware", "auth", "config", "cli", "cmd", "engine",
    ] {
        if lower.contains(kw) {
            score += 8;
        }
    }
    if lower.ends_with(".yml") || lower.ends_with(".yaml") || lower.ends_with(".conf") || lower.contains("dockerfile") {
        score += 6;
    }
    score -= rel.matches('/').count() as i32 * 2;
    score
}

// ============================================================================
// 拉取 + 画像
// ============================================================================

fn analyze_repo(
    repo_dir: &Path,
    name: &str,
    owner: Option<&str>,
    source: &str,
    is_local: bool,
) -> Result<RepoProfile, String> {
    let files = collect_files(repo_dir, MAX_FILES_SCAN);
    let mut total_bytes = 0u64;
    let mut lang_stats: BTreeMap<String, (u32, u64)> = BTreeMap::new();
    let mut mod_stats: BTreeMap<String, (u32, u32, u64)> = BTreeMap::new();
    let mut learnable_files = 0u32;

    for rel in &files {
        let size = fs::metadata(repo_dir.join(rel)).map(|m| m.len()).unwrap_or(0);
        total_bytes += size;
        let module = module_of(rel);
        let entry = mod_stats.entry(module).or_insert((0, 0, 0));
        entry.0 += 1;
        entry.2 += size;
        if let Some(lang) = classify_lang(rel) {
            if size <= 80_000 && size >= 60 && !should_skip_file(rel) {
                learnable_files += 1;
                entry.1 += 1;
                let le = lang_stats.entry(lang.to_string()).or_insert((0, 0));
                le.0 += 1;
                le.1 += size;
            }
        }
    }

    let mut languages: Vec<LangStat> = lang_stats
        .into_iter()
        .map(|(lang, (files, bytes))| LangStat { lang, files, bytes })
        .collect();
    languages.sort_by(|a, b| b.bytes.cmp(&a.bytes));

    let mut modules: Vec<ModuleInfo> = mod_stats
        .into_iter()
        .map(|(path, (files, learnable, bytes))| ModuleInfo { path, files, learnable, bytes })
        .collect();
    modules.sort_by(|a, b| b.learnable.cmp(&a.learnable).then(a.path.cmp(&b.path)));

    let license = detect_license(repo_dir);
    let mut suggestions = Vec::new();
    if let Some(lic) = &license {
        if lic.contains("GPL") || lic == "未识别（请查看 LICENSE 原文）" {
            suggestions.push(format!("许可证为 {lic}：生成的学习包仅限本机个人学习，请勿导出或分发。"));
        }
    } else {
        suggestions.push("未找到 LICENSE 文件：请确认仓库允许你以学习目的使用其代码。".into());
    }
    suggestions.push("导入过程只做静态读取与切片，不会运行仓库里的代码。".into());
    if learnable_files == 0 {
        suggestions.push("没有找到可切片的源码文件：可以试试导入一个代码仓库。".into());
    }

    Ok(RepoProfile {
        id: sanitize_id(&format!("{}-{}", owner.unwrap_or("local"), name)),
        name: name.to_string(),
        source: source.to_string(),
        repo_dir: repo_dir.to_string_lossy().to_string(),
        is_local,
        license,
        file_count: files.len() as u32,
        total_bytes,
        learnable_files,
        languages,
        modules,
        suggestions,
    })
}

fn import_repo_blocking(app: &tauri::AppHandle, source: &str) -> Result<RepoProfile, String> {
    let data_dir = app.path().app_data_dir().map_err(|e| format!("无法定位应用数据目录: {e}"))?;
    import_repo_core(&data_dir, source)
}

fn import_repo_core(data_dir: &Path, source: &str) -> Result<RepoProfile, String> {
    let src = source.trim();
    if src.is_empty() {
        return Err("请输入 GitHub 仓库链接或本地项目文件夹".into());
    }

    // 1) 本地目录
    let local_candidate = PathBuf::from(src.trim_matches('"').trim_matches('\''));
    if local_candidate.is_dir() {
        let canon = fs::canonicalize(&local_candidate).map_err(|e| format!("无法读取本地目录: {e}"))?;
        let name = canon
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("local-repo")
            .to_string();
        return analyze_repo(&canon, &name, None, src, true);
    }

    // 2) GitHub 仓库：下载 tarball 并解压到应用数据目录
    let gh = parse_github_source(src).ok_or_else(|| {
        "无法识别的地址：请输入 GitHub 仓库链接（如 https://github.com/owner/repo）或一个存在的本地文件夹"
            .to_string()
    })?;
    let pack_dir = data_dir
        .join("imported_repos")
        .join(format!("{}__{}", sanitize_id(&gh.owner), sanitize_id(&gh.repo)));
    if pack_dir.exists() {
        let _ = fs::remove_dir_all(&pack_dir);
    }
    let snap_dir = pack_dir.join("snapshot");
    fs::create_dir_all(&snap_dir).map_err(|e| format!("创建缓存目录失败: {e}"))?;
    let extracted = fetch_tarball(&gh, &snap_dir)?;
    analyze_repo(&extracted, &gh.repo, Some(&gh.owner), src, false)
}

#[tauri::command]
pub async fn import_repo(app: tauri::AppHandle, source: String) -> Result<RepoProfile, String> {
    tauri::async_runtime::spawn_blocking(move || import_repo_blocking(&app, &source))
        .await
        .map_err(|e| e.to_string())?
}

// ============================================================================
// LLM（OpenAI 兼容 chat/completions，用户自填 Key）
// ============================================================================

fn llm_chat(cfg: &LlmConfig, system: &str, user: &str) -> Result<String, String> {
    let key = cfg.api_key.trim();
    if key.is_empty() {
        return Err("未填写 API Key".into());
    }
    let base = cfg.base_url.trim().trim_end_matches('/');
    if base.is_empty() {
        return Err("未填写接口地址（Base URL）".into());
    }
    let url = if base.ends_with("/chat/completions") {
        base.to_string()
    } else {
        format!("{base}/chat/completions")
    };
    let body = serde_json::json!({
        "model": cfg.model.trim(),
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user}
        ],
        "temperature": 0.2,
        "max_tokens": 2048,
        "stream": false
    });
    let tmp = std::env::temp_dir().join(format!("weishoushuer_llm_{}.json", uuid::Uuid::new_v4()));
    fs::write(&tmp, serde_json::to_vec(&body).map_err(|e| e.to_string())?)
        .map_err(|e| format!("写入请求体失败: {e}"))?;

    let out = run_cmd(
        "curl",
        &[
            "-sS".into(),
            "--max-time".into(),
            "120".into(),
            "-X".into(),
            "POST".into(),
            url,
            "-H".into(),
            "Content-Type: application/json".into(),
            "-H".into(),
            format!("Authorization: Bearer {key}"),
            "--data-binary".into(),
            format!("@{}", tmp.to_string_lossy()),
        ],
    );
    let _ = fs::remove_file(&tmp);
    let out = out?;
    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    let parsed: serde_json::Value = serde_json::from_str(&stdout)
        .map_err(|_| format!("接口返回不是合法 JSON：{}", stdout.chars().take(160).collect::<String>()))?;
    if let Some(err) = parsed.get("error") {
        let msg = err
            .get("message")
            .and_then(|m| m.as_str())
            .unwrap_or("未知错误");
        return Err(format!("接口报错：{msg}"));
    }
    parsed
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|c| c.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| "接口返回中缺少 choices[0].message.content".to_string())
}

fn extract_json_object(content: &str) -> Option<&str> {
    let start = content.find('{')?;
    let end = content.rfind('}')?;
    if end > start {
        Some(&content[start..=end])
    } else {
        None
    }
}

// ============================================================================
// 拆解：生成学习包
// ============================================================================

#[derive(Clone)]
struct StepDraft {
    rel: String,
    start: usize,
    end: usize,
    code: String,
    lang: String,
    title: String,
    concept: String,
    explain: Option<String>,
    hint: Option<String>,
}

#[derive(Clone)]
struct CourseDraft {
    id: String,
    title: String,
    description: String,
    lang: String,
    module: String,
    steps: Vec<StepDraft>,
}

fn llm_enhance(courses: &mut [CourseDraft], cfg: &LlmConfig, notes: &mut Vec<String>) -> bool {
    const SYSTEM: &str = "你是一位严谨的编程讲师。用户会给你若干来自真实开源项目的代码片段（JSON 数组，每项含 i/file/lines/code）。请用简体中文为每个片段写：title（不超过 18 字的标题）、concept（2 到 6 字的知识点标签）、explain（60 到 120 字：这段代码做什么、关键写法是什么、在项目里起什么作用）、hint（不超过 30 字的一句话提示）。只输出 JSON 对象：{\"description\":\"一句话说明本模块在项目里的作用\",\"steps\":[{\"i\":0,\"title\":\"...\",\"concept\":\"...\",\"explain\":\"...\",\"hint\":\"...\"}]}，不要输出 Markdown 代码块或任何其它文字。";
    let mut used_any = false;

    for course in courses.iter_mut() {
        // 只把总字符数不超过 7000 的前若干步交给模型，避免超长
        let mut items: Vec<serde_json::Value> = Vec::new();
        let mut chars = 0usize;
        for (i, s) in course.steps.iter().enumerate() {
            if chars + s.code.len() > 7000 && !items.is_empty() {
                break;
            }
            chars += s.code.len();
            items.push(serde_json::json!({
                "i": i,
                "file": s.rel,
                "lines": format!("{}-{}", s.start, s.end),
                "code": s.code
            }));
        }
        let user = serde_json::to_string(&items).unwrap_or_default();
        match llm_chat(cfg, SYSTEM, &user) {
            Ok(content) => {
                let Some(json_str) = extract_json_object(&content) else {
                    notes.push(format!("《{}》LLM 返回无法解析，已保留离线版讲解", course.title));
                    continue;
                };
                let Ok(val) = serde_json::from_str::<serde_json::Value>(json_str) else {
                    notes.push(format!("《{}》LLM 返回的 JSON 无法解析，已保留离线版讲解", course.title));
                    continue;
                };
                if let Some(desc) = val.get("description").and_then(|d| d.as_str()) {
                    if !desc.trim().is_empty() {
                        course.description = format!(
                            "{}（模块导语由 {} 生成）",
                            desc.trim(),
                            cfg.model.trim()
                        );
                    }
                }
                let mut applied = 0u32;
                if let Some(arr) = val.get("steps").and_then(|s| s.as_array()) {
                    for s in arr {
                        let Some(idx) = s.get("i").and_then(|v| v.as_u64()).map(|v| v as usize) else { continue };
                        let Some(step) = course.steps.get_mut(idx) else { continue };
                        if let Some(t) = s.get("title").and_then(|v| v.as_str()) {
                            if !t.trim().is_empty() {
                                step.title = t.trim().chars().take(28).collect();
                            }
                        }
                        if let Some(c) = s.get("concept").and_then(|v| v.as_str()) {
                            if !c.trim().is_empty() {
                                step.concept = c.trim().chars().take(16).collect();
                            }
                        }
                        if let Some(e) = s.get("explain").and_then(|v| v.as_str()) {
                            if !e.trim().is_empty() {
                                step.explain = Some(e.trim().to_string());
                            }
                        }
                        if let Some(h) = s.get("hint").and_then(|v| v.as_str()) {
                            if !h.trim().is_empty() {
                                step.hint = Some(h.trim().to_string());
                            }
                        }
                        applied += 1;
                    }
                }
                if applied > 0 {
                    used_any = true;
                } else {
                    notes.push(format!("《{}》LLM 未返回可用的讲解", course.title));
                }
            }
            Err(err) => {
                notes.push(format!("《{}》LLM 调用失败：{}（已保留离线版讲解）", course.title, err));
            }
        }
    }
    used_any
}

// ============================================================================
// P4b：从导入项目真实源码自动生成「代码审查」题（AI 改写注入缺陷 + 静态规则判定）
// ============================================================================

const REVIEW_TYPE_OPTIONS: [&str; 4] = ["安全漏洞", "性能问题", "逻辑错误", "可维护性"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ReviewRule {
    /// 把真实代码里的 `is None` / `is not None` 改坏为 `== None` / `!= None`
    NoneCompare,
    /// 把真实代码里的 `except SomeError:` 改坏为裸 `except:`
    BareExcept,
}

impl ReviewRule {
    fn type_label(self) -> &'static str {
        "可维护性"
    }

    fn hint(self) -> &'static str {
        match self {
            ReviewRule::NoneCompare => "看看哪里用 == / != 直接和 None 比较，Python 里应该用 is",
            ReviewRule::BareExcept => "看看有没有不带异常类型的裸 except:",
        }
    }

    fn fix_summary(self) -> &'static str {
        match self {
            ReviewRule::NoneCompare => {
                "**与 None 比较**：应使用 `is None` / `is not None`，不要用 `== None` / `!= None`（AI 改写真实代码时常把 `is None` 写错）。"
            }
            ReviewRule::BareExcept => {
                "**裸 except**：`except:` 会吞掉包括 `KeyboardInterrupt`、`SystemExit` 在内的所有异常，也会掩盖真正的 bug。应写回具体异常类型（如 `except ValueError:` 或 `except (A, B):`）。"
            }
        }
    }

    fn problem_name(self) -> &'static str {
        match self {
            ReviewRule::NoneCompare => "与 None 比较写法错误（== / != None）",
            ReviewRule::BareExcept => "裸 except 捕获过宽",
        }
    }
}

#[derive(Debug, Clone)]
struct ReviewStepDraft {
    rel: String,
    /// 1-based 起止行（相对原文件）
    start: usize,
    end: usize,
    /// 被 AI「改坏」后的待审片段
    code: String,
    /// 原始真实代码（即参考修复）
    reference_fix: String,
    defect_lines: Vec<usize>,
    defect_types: Vec<String>,
    required: Vec<(String, String)>,
    forbidden: Vec<(String, String)>,
    rules: Vec<ReviewRule>,
}

fn is_ident_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

/// 在代码行（排除字符串与注释）里查找 `is None` / `is not None`。
/// 返回 (start, end, is_not) 字节区间（ASCII 边界，可安全切片）。
fn find_is_none(line: &str) -> Option<(usize, usize, bool)> {
    let bytes = line.as_bytes();
    let mut i = 0usize;
    let mut quote: Option<u8> = None;
    while i < bytes.len() {
        let b = bytes[i];
        if let Some(q) = quote {
            if b == b'\\' {
                i += 2;
                continue;
            }
            if b == q {
                quote = None;
            }
            i += 1;
            continue;
        }
        if b == b'\'' || b == b'"' {
            quote = Some(b);
            i += 1;
            continue;
        }
        if b == b'#' {
            break;
        }
        let left_ok = i == 0 || !is_ident_byte(bytes[i - 1]);
        if b == b'i' && i + 1 < bytes.len() && bytes[i + 1] == b's' && left_ok {
            let right_ok = i + 2 >= bytes.len() || !is_ident_byte(bytes[i + 2]);
            if right_ok {
                let mut j = i + 2;
                let ws_start = j;
                while j < bytes.len() && (bytes[j] == b' ' || bytes[j] == b'\t') {
                    j += 1;
                }
                if j > ws_start {
                    let mut is_not = false;
                    if bytes[j..].starts_with(b"not") {
                        let after_not = j + 3;
                        let not_boundary = after_not >= bytes.len() || !is_ident_byte(bytes[after_not]);
                        if not_boundary {
                            let mut k = after_not;
                            let ws2 = k;
                            while k < bytes.len() && (bytes[k] == b' ' || bytes[k] == b'\t') {
                                k += 1;
                            }
                            if k > ws2 {
                                is_not = true;
                                j = k;
                            }
                        }
                    }
                    if bytes[j..].starts_with(b"None") {
                        let end = j + 4;
                        let boundary = end >= bytes.len() || !is_ident_byte(bytes[end]);
                        if boundary {
                            return Some((i, end, is_not));
                        }
                    }
                }
            }
        }
        i += 1;
    }
    None
}

/// 把 `is None` / `is not None` 改坏为 `== None` / `!= None`（模拟 AI 改写引入的缺陷）
fn mutate_is_none_line(line: &str) -> Option<String> {
    let (s, e, is_not) = find_is_none(line)?;
    let rep = if is_not { "!= None" } else { "== None" };
    Some(format!("{}{}{}", &line[..s], rep, &line[e..]))
}

/// 把特定异常类型的 `except SomeError:` 改坏为裸 `except:`；跳过带 `as e`、非单行等情况
fn mutate_bare_except_line(line: &str) -> Option<String> {
    let indent_len = line.len() - line.trim_start().len();
    let (indent, t) = line.split_at(indent_len);
    if !t.starts_with("except ") {
        return None;
    }
    let rest = &t[7..];
    let mut depth = 0i32;
    let mut colon: Option<usize> = None;
    for (i, ch) in rest.char_indices() {
        match ch {
            '(' | '[' => depth += 1,
            ')' | ']' => depth -= 1,
            ':' if depth == 0 => {
                colon = Some(i);
                break;
            }
            _ => {}
        }
    }
    let colon = colon?;
    let head = rest[..colon].trim();
    let tail = rest[colon + 1..].trim();
    if !(tail.is_empty() || tail.starts_with('#')) {
        return None;
    }
    if head.is_empty() || head.contains(" as ") {
        return None;
    }
    // 合法形式只能是 `SomeError` / `pkg.SomeError` 或带括号的元组 `(A, B)`；
    // 像 `except A, B:` 这种 Python 2 遗留写法（Python 3 语法错误）不参与出题。
    let valid_expr = if head.starts_with('(') && head.ends_with(')') {
        head[1..head.len() - 1]
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | ',' | ' '))
            && head[1..head.len() - 1].chars().any(|c| c.is_ascii_alphabetic())
    } else {
        head.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.'))
            && head.chars().next().map(|c| c.is_ascii_alphabetic() || c == '_').unwrap_or(false)
            && head.chars().any(|c| c.is_ascii_alphabetic())
    };
    if !valid_expr {
        return None;
    }
    Some(format!("{indent}except:"))
}

/// 检测某一行能否作为「注入缺陷」的锚点
fn anchor_rule_for_line(line: &str) -> Option<ReviewRule> {
    if mutate_bare_except_line(line).is_some() {
        Some(ReviewRule::BareExcept)
    } else if mutate_is_none_line(line).is_some() {
        Some(ReviewRule::NoneCompare)
    } else {
        None
    }
}

fn detect_review_anchors(lines: &[&str]) -> Vec<(usize, ReviewRule)> {
    let mut hits = Vec::new();
    for (i, line) in lines.iter().enumerate() {
        if let Some(rule) = anchor_rule_for_line(line) {
            hits.push((i + 1, rule));
        }
    }
    hits
}

fn review_checks_for(rule: ReviewRule) -> (Vec<(String, String)>, Vec<(String, String)>) {
    match rule {
        ReviewRule::NoneCompare => (
            vec![(
                "\\bis\\s+(?:not\\s+)?None\\b".into(),
                "用 is None / is not None 与 None 比较".into(),
            )],
            vec![(
                "(?:==|!=)\\s*None\\b".into(),
                "不要用 == / != 与 None 比较".into(),
            )],
        ),
        ReviewRule::BareExcept => (
            vec![(
                "^[ \\t]*except[ \\t]+[A-Za-z_(]".into(),
                "在 except 后写明具体异常类型（如 except ValueError: 或 except (A, B):）".into(),
            )],
            vec![(
                "^[ \\t]*except\\s*:".into(),
                "不要使用裸 except:，它会吞掉所有异常".into(),
            )],
        ),
    }
}

/// 确定出题片段的行范围（0-based 半开区间）：
/// 若锚点位于某个函数内（`def` 行在 20 行内且整个函数不超过 34 行），返回完整函数；
/// 否则取锚点 ±4 行。保证片段在语法块边界上、可读且完整。
fn excerpt_bounds(all_lines: &[&str], anchor_idx: usize) -> (usize, usize) {
    let anchor_indent = all_lines[anchor_idx].len() - all_lines[anchor_idx].trim_start().len();
    let lo = anchor_idx.saturating_sub(20);
    let mut enclosing: Option<(usize, usize)> = None;
    for i in (lo..anchor_idx).rev() {
        let t = all_lines[i].trim_start();
        if t.starts_with("def ") || t.starts_with("async def ") || t.starts_with("class ") {
            let ind = all_lines[i].len() - t.len();
            if ind <= anchor_indent {
                enclosing = Some((i, ind));
                break;
            }
        }
    }
    if let Some((def_idx, def_indent)) = enclosing {
        let mut fend = all_lines.len();
        for (j, line) in all_lines.iter().enumerate().skip(anchor_idx + 1) {
            let t = line.trim();
            if t.is_empty() || t.starts_with('#') {
                continue;
            }
            let ind = line.len() - line.trim_start().len();
            if ind <= def_indent {
                fend = j;
                break;
            }
        }
        if fend - def_idx <= 34 {
            return (def_idx, fend);
        }
    }
    let mut start0 = anchor_idx.saturating_sub(4);
    let mut end0 = (anchor_idx + 5).min(all_lines.len());
    while end0 > anchor_idx + 1 && all_lines[end0 - 1].trim().is_empty() {
        end0 -= 1;
    }
    while start0 < anchor_idx && all_lines[start0].trim().is_empty() {
        start0 += 1;
    }
    (start0, end0)
}

/// 以锚点所在函数（或 ±4 行）真实代码为片段，仅把锚点行改坏，生成一道审查题草稿
fn build_review_draft(rel: &str, all_lines: &[&str], anchor_idx: usize) -> Option<ReviewStepDraft> {
    let (start0, end0) = excerpt_bounds(all_lines, anchor_idx);
    if end0 <= start0 || anchor_idx < start0 || anchor_idx >= end0 {
        return None;
    }
    let excerpt_lines = &all_lines[start0..end0];
    let rel_line = anchor_idx - start0;
    let line = excerpt_lines[rel_line];
    let rule = anchor_rule_for_line(line)?;

    let mut mutated: Vec<String> = excerpt_lines.iter().map(|s| s.to_string()).collect();
    mutated[rel_line] = match rule {
        ReviewRule::BareExcept => mutate_bare_except_line(line)?,
        ReviewRule::NoneCompare => mutate_is_none_line(line)?,
    };
    let mut code = mutated.join("\n");
    code.push('\n');
    let reference_fix = excerpt_lines.join("\n");
    if reference_fix.trim() == code.trim() {
        return None;
    }

    let (required, forbidden) = review_checks_for(rule);
    Some(ReviewStepDraft {
        rel: rel.to_string(),
        start: start0 + 1,
        end: end0,
        code,
        reference_fix,
        defect_lines: vec![rel_line + 1],
        defect_types: vec![rule.type_label().to_string()],
        required,
        forbidden,
        rules: vec![rule],
    })
}

fn mine_review_drafts(
    repo_dir: &Path,
    files: &[String],
    selected_modules: &[String],
    limit: usize,
) -> Vec<ReviewStepDraft> {
    let mut drafts: Vec<ReviewStepDraft> = Vec::new();
    if limit == 0 {
        return drafts;
    }
    let mut candidates: Vec<String> = files
        .iter()
        .filter(|rel| {
            if !selected_modules.is_empty() && !selected_modules.contains(&module_of(rel)) {
                return false;
            }
            if should_skip_file(rel) {
                return false;
            }
            classify_lang(rel) == Some("python")
        })
        .cloned()
        .collect();
    candidates.sort();

    let max_per_rule = ((limit + 1) / 2).max(1);
    let mut per_rule: BTreeMap<String, usize> = BTreeMap::new();

    'outer: for rel in &candidates {
        if drafts.len() >= limit {
            break;
        }
        let Ok(meta) = fs::metadata(repo_dir.join(rel)) else { continue };
        if meta.len() < 120 || meta.len() > 120_000 {
            continue;
        }
        let Ok(content) = fs::read_to_string(repo_dir.join(rel)) else { continue };
        if content.contains('\0') {
            continue;
        }
        let lines: Vec<&str> = content.lines().collect();
        if lines.len() < 2 {
            continue;
        }
        let hits = detect_review_anchors(&lines);
        for (line_no, rule) in hits {
            if drafts.len() >= limit {
                break 'outer;
            }
            let idx = line_no - 1;
            // 同一文件里已抽取片段覆盖的行不再重复出题
            let overlapping = drafts
                .iter()
                .any(|d| d.rel == *rel && line_no >= d.start && line_no <= d.end);
            if overlapping {
                continue;
            }
            let key = format!("{:?}", rule);
            let used = per_rule.get(&key).copied().unwrap_or(0);
            if used >= max_per_rule {
                continue;
            }
            if let Some(draft) = build_review_draft(rel, &lines, idx) {
                *per_rule.entry(key).or_insert(0) += 1;
                drafts.push(draft);
            }
        }
    }
    drafts
}

fn write_review_pack(
    imported_coding_root: &Path,
    repo_slug: &str,
    repo_folder: &str,
    source: &str,
    pack_index: usize,
    drafts: &[ReviewStepDraft],
) -> Result<GeneratedCourse, String> {
    let course_id = format!("imp-{}-review", repo_slug);
    let course_dir = imported_coding_root.join("python").join(&course_id);
    let steps_dir = course_dir.join("steps");
    let _ = fs::remove_dir_all(&course_dir);
    fs::create_dir_all(&steps_dir).map_err(|e| format!("创建审查课程目录失败: {e}"))?;

    let mut step_paths: Vec<String> = Vec::new();
    for (i, d) in drafts.iter().enumerate() {
        let n = i + 1;
        let file = d.rel.rsplit('/').next().unwrap_or(&d.rel);
        let title = format!("{} · 第 {}-{} 行", file, d.start, d.end);
        let rule = d.rules[0];
        let instruction = format!(
            "**导入项目审查 · {repo_folder}**\n源文件：`{}` 第 {}–{} 行（来自 {}）\n\n下面这段代码截取自你导入的真实项目，但 AI 助手在复述 / 改写时把其中 **1 处**改坏了，引入了一个缺陷（缺陷类型：{}）。行号已按片段重新编号。\n\n**你的任务：**\n1. 判断结论（可直接合并 / 需修改 / 必须重写）；\n2. 点选被改坏的代码行；\n3. 选择缺陷类型；\n4. 在右侧把代码修回正确写法，提交后按静态规则校验（不需要运行依赖）。",
            d.rel,
            d.start,
            d.end,
            source.trim(),
            rule.type_label()
        );
        let lesson = rule.fix_summary().to_string();
        let static_checks: Vec<serde_json::Value> = d
            .required
            .iter()
            .map(|(p, m)| serde_json::json!({ "pattern": p, "message": m }))
            .collect();
        let forbidden_checks: Vec<serde_json::Value> = d
            .forbidden
            .iter()
            .map(|(p, m)| serde_json::json!({ "pattern": p, "message": m }))
            .collect();
        let step = serde_json::json!({
            "type": "review",
            "title": title,
            "concept": "真实项目代码审查",
            "difficulty": "intermediate",
            "instruction": instruction,
            "hint": rule.hint(),
            "review": {
                "source": format!("{} · {} 行", d.rel, d.end - d.start + 1),
                "code": d.code,
                "verdict": "revise",
                "defectLines": d.defect_lines,
                "defectTypes": d.defect_types,
                "typeOptions": REVIEW_TYPE_OPTIONS,
                "fixStarter": d.code,
                "referenceFix": d.reference_fix,
                "cases": [],
                "staticChecks": static_checks,
                "forbiddenChecks": forbidden_checks,
                "lesson": lesson,
                "explanation": lesson
            },
            "encouragement": "在真实项目代码里抓出 AI 改坏的 bug，才算真的会审查！"
        });
        let rel = format!("steps/step-{:02}.json", n);
        fs::write(
            course_dir.join(&rel),
            serde_json::to_string_pretty(&step).map_err(|e| e.to_string())?,
        )
        .map_err(|e| format!("写入审查步骤失败: {e}"))?;
        step_paths.push(rel);
    }

    let title = format!("导入项目 · {repo_folder} / 代码审查实战");
    let description = format!(
        "从开源项目 {} 的真实 Python 代码截取片段，由 AI 改写注入典型缺陷（{}），让你找出缺陷行与类型并把代码修回正确写法。共 {} 步，全部用静态规则判定，不依赖仓库依赖环境。",
        source.trim(),
        drafts
            .iter()
            .map(|d| d.rules[0].problem_name())
            .collect::<std::collections::BTreeSet<_>>()
            .into_iter()
            .collect::<Vec<_>>()
            .join(" / "),
        drafts.len()
    );
    let manifest = serde_json::json!({
        "id": course_id,
        "title": title,
        "description": description,
        "language": "python",
        "category": "devtools",
        "difficulty": "intermediate",
        "group": "我的导入项目",
        "groupIndex": pack_index,
        "concepts": ["真实项目切片", "代码审查", "缺陷定位", "静态规则"],
        "estimatedMinutes": ((drafts.len() as u32) * 4).max(10),
        "steps": step_paths
    });
    fs::write(
        course_dir.join("course.json"),
        serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?,
    )
    .map_err(|e| format!("写入审查课程清单失败: {e}"))?;

    Ok(GeneratedCourse {
        id: course_id,
        title,
        lang: "python".into(),
        module: "代码审查".into(),
        steps: drafts.len() as u32,
        mode: "coding".into(),
    })
}

fn write_course_pack(
    imported_root: &Path,
    course: &CourseDraft,
    repo_folder: &str,
    pack_index: usize,
    llm_model: Option<&str>,
) -> Result<GeneratedCourse, String> {
    let lang_dir = sanitize_id(&course.lang);
    let course_dir = imported_root.join(lang_dir).join(&course.id);
    let steps_dir = course_dir.join("steps");
    fs::create_dir_all(&steps_dir).map_err(|e| format!("创建课程目录失败: {e}"))?;

    let mut step_paths: Vec<String> = Vec::new();
    for (i, sd) in course.steps.iter().enumerate() {
        let n = i + 1;
        let title = if sd.title.trim().is_empty() {
            let file = sd.rel.rsplit('/').next().unwrap_or(&sd.rel);
            format!("{} · 第 {}-{} 行", file, sd.start, sd.end)
        } else {
            sd.title.clone()
        };
        let mut instruction = format!(
            "**导入项目跟敲 · {repo_folder}**\n源文件：`{}` 第 {}–{} 行（{} 行）\n\n这是一段来自你导入项目的真实源码。先读懂它在项目里负责什么，再原样敲一遍。",
            sd.rel,
            sd.start,
            sd.end,
            sd.code.lines().count()
        );
        if let Some(explain) = &sd.explain {
            instruction.push_str(&format!(
                "\n\n**AI 讲解（{}）**\n{}",
                llm_model.unwrap_or("LLM"),
                explain
            ));
        }
        let mut step = serde_json::json!({
            "type": "typing",
            "title": title,
            "concept": sd.concept,
            "difficulty": "basic",
            "instruction": instruction,
            "targetCode": sd.code,
            "encouragement": "把真实项目的手感敲进手指！"
        });
        if let Some(h) = &sd.hint {
            if !h.trim().is_empty() {
                step["hint"] = serde_json::json!(h);
            }
        }
        let rel = format!("steps/step-{:02}.json", n);
        fs::write(
            course_dir.join(&rel),
            serde_json::to_string_pretty(&step).map_err(|e| e.to_string())?,
        )
        .map_err(|e| format!("写入步骤失败: {e}"))?;
        step_paths.push(rel);
    }

    let mut concepts: Vec<String> = Vec::new();
    for sd in &course.steps {
        let c = lang_label(&sd.lang).to_string();
        if !concepts.contains(&c) {
            concepts.push(c);
        }
    }
    concepts.push("真实项目切片".into());
    concepts.push("跟敲".into());

    let manifest = serde_json::json!({
        "id": course.id,
        "title": course.title,
        "description": course.description,
        "language": course.lang,
        "category": "devtools",
        "difficulty": "basic",
        "group": "我的导入项目",
        "groupIndex": pack_index,
        "concepts": concepts,
        "estimatedMinutes": ((course.steps.len() as u32) * 2).max(10),
        "steps": step_paths
    });
    fs::write(
        course_dir.join("course.json"),
        serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?,
    )
    .map_err(|e| format!("写入课程清单失败: {e}"))?;

    Ok(GeneratedCourse {
        id: course.id.clone(),
        title: course.title.clone(),
        lang: course.lang.clone(),
        module: course.module.clone(),
        steps: course.steps.len() as u32,
        mode: "typing".into(),
    })
}

fn generate_pack_blocking(app: &tauri::AppHandle, req: GenerateRequest) -> Result<GenerateResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|e| format!("无法定位应用数据目录: {e}"))?;
    generate_pack_core(&data_dir, req)
}

fn generate_pack_core(data_dir: &Path, req: GenerateRequest) -> Result<GenerateResult, String> {
    let repo_dir = PathBuf::from(req.repo_dir.trim());
    if !repo_dir.is_dir() {
        return Err("项目目录不存在，请重新拉取".into());
    }
    let max_steps = req.max_steps.unwrap_or(24).clamp(4, 60) as usize;
    let mut notes: Vec<String> = Vec::new();

    // 1) 选候选文件
    let files = collect_files(&repo_dir, MAX_FILES_SCAN);
    let selected_modules: Vec<String> = req.modules.iter().map(|m| m.trim().to_string()).filter(|m| !m.is_empty()).collect();
    let mut candidates: Vec<(i32, String, String, u64)> = Vec::new();
    for rel in &files {
        if !selected_modules.is_empty() && !selected_modules.contains(&module_of(rel)) {
            continue;
        }
        let Some(lang) = classify_lang(rel) else { continue };
        if should_skip_file(rel) {
            continue;
        }
        let Ok(meta) = fs::metadata(repo_dir.join(rel)) else { continue };
        if !(60..=80_000).contains(&meta.len()) {
            continue;
        }
        candidates.push((file_score(rel, meta.len()), rel.clone(), lang.to_string(), meta.len()));
    }
    candidates.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));

    // 2) 提取切片（按分数从高到低，凑够 max_steps）
    let mut steps: Vec<StepDraft> = Vec::new();
    let mut seen_modules: BTreeMap<String, usize> = BTreeMap::new();
    for (_score, rel, lang, _size) in &candidates {
        if steps.len() >= max_steps {
            break;
        }
        // 每个模块最多贡献 max_steps 的 60%，避免单个大目录吃满配额
        if selected_modules.len() > 1 || seen_modules.len() > 1 {
            let cnt = seen_modules.get(&module_of(rel)).copied().unwrap_or(0);
            let quota = ((max_steps as f64) * 0.6).ceil() as usize;
            if cnt >= quota.max(2) {
                continue;
            }
        }
        let Ok(content) = fs::read_to_string(repo_dir.join(rel)) else { continue };
        if content.contains('\0') || content.len() > 120_000 {
            continue;
        }
        let Some(snippet) = extract_snippet(&content) else { continue };
        let file = rel.rsplit('/').next().unwrap_or(rel);
        let module = module_of(rel);
        *seen_modules.entry(module).or_insert(0) += 1;
        steps.push(StepDraft {
            rel: rel.clone(),
            start: snippet.start,
            end: snippet.end,
            code: snippet.code.clone(),
            lang: lang.clone(),
            title: format!("{} · 第 {}-{} 行", file, snippet.start, snippet.end),
            concept: format!("{} 片段", lang_label(lang)),
            explain: None,
            hint: None,
        });
    }

    if steps.is_empty() {
        return Err("没有找到可切片的纯 ASCII 代码片段：换一个模块，或试试代码文件更多的仓库".into());
    }

    // 3) 按模块分组，每组 ≤8 步切成一门课
    let mut by_module: BTreeMap<String, Vec<StepDraft>> = BTreeMap::new();
    for st in steps {
        by_module.entry(module_of(&st.rel)).or_default().push(st);
    }
    let repo_slug = sanitize_id(&req.repo_name);
    let repo_folder = format!("{}", req.repo_name.trim());
    let mut drafts: Vec<CourseDraft> = Vec::new();
    let mut seq = 0usize;
    // 模块顺序：步数多的在前
    let mut module_groups: Vec<(String, Vec<StepDraft>)> = by_module.into_iter().collect();
    module_groups.sort_by(|a, b| b.1.len().cmp(&a.1.len()).then(a.0.cmp(&b.0)));
    for (module, module_steps) in module_groups {
        for (chunk_idx, chunk) in module_steps.chunks(8).enumerate() {
            seq += 1;
            let id = format!("imp-{}-{}", repo_slug, seq);
            // 课程语言：按 chunk 内出现最多的 lang 决定
            let mut lang_count: BTreeMap<&str, usize> = BTreeMap::new();
            for st in chunk {
                *lang_count.entry(st.lang.as_str()).or_insert(0) += 1;
            }
            let lang = lang_count.into_iter().max_by_key(|(_, n)| *n).map(|(l, _)| l.to_string()).unwrap_or_else(|| "python".into());
            let title = if chunk_idx == 0 {
                format!("导入项目 · {} / {}", repo_folder, module)
            } else {
                format!("导入项目 · {} / {}（{}）", repo_folder, module, chunk_idx + 1)
            };
            let description = format!(
                "从开源项目 {} 导入拆解的学习包：模块 {}，共 {} 段真实代码切片。跟随源码理解项目结构，靠跟敲把真实代码的手感练进手指。",
                req.source.trim(),
                module,
                chunk.len()
            );
            drafts.push(CourseDraft {
                id,
                title,
                description,
                lang,
                module: module.clone(),
                steps: chunk.to_vec(),
            });
        }
    }

    // 4) 可选的 LLM 讲解增强（用户自填 Key）
    let mut llm_used = false;
    let mut llm_model: Option<String> = None;
    if req.use_llm.unwrap_or(false) {
        if let Some(cfg) = req.llm.as_ref() {
            if !cfg.api_key.trim().is_empty() {
                llm_used = llm_enhance(&mut drafts, cfg, &mut notes);
                if llm_used {
                    llm_model = Some(cfg.model.trim().to_string());
                }
            } else {
                notes.push("未填写 API Key：已生成离线版学习包（不含 AI 讲解）".into());
            }
        }
    }

    // 5) 清掉同一仓库上一次生成的课程，再写入新学习包
    let imported_root = data_dir.join("imported_courses").join("typing");
    fs::create_dir_all(&imported_root).map_err(|e| format!("创建导入课程目录失败: {e}"))?;
    if let Ok(lang_dirs) = fs::read_dir(&imported_root) {
        for ld in lang_dirs.flatten() {
            if let Ok(course_dirs) = fs::read_dir(ld.path()) {
                for cd in course_dirs.flatten() {
                    let name = cd.file_name().to_string_lossy().to_string();
                    if name.starts_with(&format!("imp-{}-", repo_slug)) {
                        let _ = fs::remove_dir_all(cd.path());
                    }
                }
            }
        }
    }

    let mut out_courses = Vec::new();
    for (i, draft) in drafts.iter().enumerate() {
        let written = write_course_pack(&imported_root, draft, &repo_folder, i, llm_model.as_deref())?;
        out_courses.push(written);
    }

    // 6) 从所选模块的 Python 源码里自动挖掘代码审查实战题（静态规则判定）
    let imported_coding_root = data_dir.join("imported_courses").join("coding");
    let old_review_dir = imported_coding_root
        .join("python")
        .join(format!("imp-{}-review", repo_slug));
    if old_review_dir.exists() {
        let _ = fs::remove_dir_all(&old_review_dir);
    }
    let review_limit = (max_steps / 6).clamp(2, 4);
    let review_drafts = mine_review_drafts(&repo_dir, &files, &selected_modules, review_limit);
    if !review_drafts.is_empty() {
        fs::create_dir_all(&imported_coding_root).map_err(|e| format!("创建审查课程根目录失败: {e}"))?;
        match write_review_pack(
            &imported_coding_root,
            &repo_slug,
            &repo_folder,
            &req.source,
            drafts.len(),
            &review_drafts,
        ) {
            Ok(course) => {
                notes.push(format!(
                    "已从源码自动挖掘 {} 道代码审查实战题（静态规则判定，覆盖 {}）",
                    course.steps,
                    review_drafts
                        .iter()
                        .flat_map(|d| d.rules.iter().map(|r| r.type_label()))
                        .collect::<std::collections::BTreeSet<_>>()
                        .into_iter()
                        .collect::<Vec<_>>()
                        .join(" / ")
                ));
                out_courses.push(course);
            }
            Err(e) => notes.push(format!("代码审查实战题生成失败：{e}")),
        }
    } else {
        notes.push("未在所选模块的 Python 代码中发现可自动审查的缺陷模式（可变默认参数 / == None / 裸 except）".into());
    }

    Ok(GenerateResult {
        pack_id: format!("imp-{}", repo_slug),
        courses: out_courses,
        llm_used,
        notes,
    })
}

#[tauri::command]
pub async fn generate_import_pack(
    app: tauri::AppHandle,
    req: GenerateRequest,
) -> Result<GenerateResult, String> {
    tauri::async_runtime::spawn_blocking(move || generate_pack_blocking(&app, req))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("weishoushuer_{}_{}", tag, uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parse_github_sources_variants() {
        for s in [
            "https://github.com/fastapi/fastapi",
            "https://github.com/fastapi/fastapi.git",
            "http://www.github.com/fastapi/fastapi/",
            "fastapi/fastapi",
        ] {
            let gh = parse_github_source(s).unwrap_or_else(|| panic!("parse {s}"));
            assert_eq!(gh.owner, "fastapi");
            assert_eq!(gh.repo, "fastapi");
        }
        assert!(parse_github_source("https://gitlab.com/a/b").is_none());
        assert!(parse_github_source("not a repo").is_none());
        assert!(parse_github_source("D:\\projects\\my-app").is_none());
    }

    #[test]
    fn snippet_extraction_only_ascii_and_bounded() {
        let content = "import os\n\n# non-ascii line: \u{4e2d}\u{6587}\n\ndef first():\n    return 1\n\n\ndef second():\n    return 2\n\n\ndef third():\n    return 3\n\n\nprint(first())\n";
        let sn = extract_snippet(content).expect("snippet");
        assert!(sn.code.lines().all(|l| l.is_ascii()));
        assert!(sn.code.lines().count() >= SNIPPET_MIN_LINES);
        assert!(sn.code.lines().count() <= SNIPPET_MAX_LINES);
        assert_eq!(sn.start, 5);
    }

    #[test]
    fn profile_on_real_snapshot() {
        let repo = PathBuf::from(r"G:\Code-step\.tools\repos\full-stack-fastapi-template");
        if !repo.is_dir() {
            return;
        }
        let profile = analyze_repo(
            &repo,
            "full-stack-fastapi-template",
            Some("tiangolo"),
            "tiangolo/full-stack-fastapi-template",
            false,
        )
        .unwrap();
        assert_eq!(profile.license.as_deref(), Some("MIT"));
        assert!(profile.learnable_files > 20, "learnable={}", profile.learnable_files);
        assert!(profile.modules.iter().any(|m| m.path == "backend" && m.learnable > 5));
        assert!(profile.languages.iter().any(|l| l.lang == "python"));
    }

    fn count_generated_steps(data_dir: &Path) -> (u32, u32) {
        let root = data_dir.join("imported_courses").join("typing");
        let mut courses = 0u32;
        let mut steps = 0u32;
        let Ok(lang_dirs) = fs::read_dir(&root) else { return (0, 0) };
        for lang_dir in lang_dirs.flatten() {
            let Ok(course_dirs) = fs::read_dir(lang_dir.path()) else { continue };
            for course_dir in course_dirs.flatten() {
                let manifest: serde_json::Value = serde_json::from_str(
                    &fs::read_to_string(course_dir.path().join("course.json")).unwrap(),
                )
                .unwrap();
                assert_eq!(manifest["group"], "\u{6211}\u{7684}\u{5bfc}\u{5165}\u{9879}\u{76ee}");
                courses += 1;
                for step_rel in manifest["steps"].as_array().unwrap() {
                    let step: serde_json::Value = serde_json::from_str(
                        &fs::read_to_string(course_dir.path().join(step_rel.as_str().unwrap())).unwrap(),
                    )
                    .unwrap();
                    assert_eq!(step["type"], "typing");
                    let code = step["targetCode"].as_str().unwrap();
                    assert!(!code.trim().is_empty());
                    assert!(code.chars().all(|c| (c as u32) < 0x80));
                    steps += 1;
                }
            }
        }
        (courses, steps)
    }

    fn count_review_steps(data_dir: &Path, slug: &str) -> u32 {
        let dir = data_dir
            .join("imported_courses")
            .join("coding")
            .join("python")
            .join(format!("imp-{}-review", slug));
        let manifest: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(dir.join("course.json")).unwrap()).unwrap();
        assert_eq!(manifest["group"], "\u{6211}\u{7684}\u{5bfc}\u{5165}\u{9879}\u{76ee}");
        assert_eq!(manifest["language"], "python");
        let mut count = 0u32;
        for step_rel in manifest["steps"].as_array().unwrap() {
            let step: serde_json::Value = serde_json::from_str(
                &fs::read_to_string(dir.join(step_rel.as_str().unwrap())).unwrap(),
            )
            .unwrap();
            assert_eq!(step["type"], "review");
            let rev = &step["review"];
            let code = rev["code"].as_str().unwrap();
            assert!(!code.trim().is_empty());
            assert_eq!(rev["verdict"], "revise");
            let defect_lines = rev["defectLines"].as_array().unwrap();
            assert!(!defect_lines.is_empty());
            let line_count = code.lines().count() as u64;
            for l in defect_lines {
                let n = l.as_u64().unwrap();
                assert!(n >= 1 && n <= line_count, "缺陷行越界: {n}/{line_count}");
            }
            let type_options: Vec<&str> = rev["typeOptions"].as_array().unwrap().iter().filter_map(|v| v.as_str()).collect();
            let defect_types = rev["defectTypes"].as_array().unwrap();
            assert!(!defect_types.is_empty());
            for t in defect_types {
                assert!(type_options.contains(&t.as_str().unwrap()));
            }
            assert!(!rev["staticChecks"].as_array().unwrap().is_empty());
            assert!(!rev["forbiddenChecks"].as_array().unwrap().is_empty());
            assert!(rev["cases"].as_array().unwrap().is_empty());
            let reference = rev["referenceFix"].as_str().unwrap();
            assert!(!reference.trim().is_empty());
            assert_ne!(reference.trim(), code.trim());
            assert_eq!(rev["fixStarter"].as_str().unwrap(), code);
            count += 1;
        }
        assert!(count >= 2);
        count
    }

    #[test]
    fn review_mutation_rules_roundtrip() {
        // is None / is not None -> == None / != None
        assert_eq!(mutate_is_none_line("    if user is None:").unwrap(), "    if user == None:");
        assert_eq!(
            mutate_is_none_line("    assert x is not None, 'x'").unwrap(),
            "    assert x != None, 'x'"
        );
        let (s, e, is_not) = find_is_none("if a is None:").unwrap();
        assert_eq!(&"if a is None:"[s..e], "is None");
        assert!(!is_not);
        // 字符串、注释、标识符内部不误改
        assert!(mutate_is_none_line("msg = \"x is None\"").is_none());
        assert!(mutate_is_none_line("    # is None").is_none());
        assert!(mutate_is_none_line("    is_none = True").is_none());

        // except X -> 裸 except
        assert_eq!(mutate_bare_except_line("    except ValueError:").unwrap(), "    except:");
        assert_eq!(
            mutate_bare_except_line("    except yaml.YAMLError:  # bad yaml").unwrap(),
            "    except:"
        );
        assert_eq!(
            mutate_bare_except_line("    except (KeyError, ValueError):").unwrap(),
            "    except:"
        );
        assert!(mutate_bare_except_line("    except ValueError as e:").is_none());
        assert!(mutate_bare_except_line("    except InvalidTokenError, ValidationError:").is_none());
        assert!(mutate_bare_except_line("    except: something").is_none());
        assert!(mutate_bare_except_line("    except:").is_none());
        assert!(mutate_bare_except_line("    else:").is_none());

        // 草稿：待审代码 = 改坏版，referenceFix = 原代码，缺陷行指向被改坏的行（相对片段行号）
        let lines: Vec<&str> = "def f(x):\n    if x is None:\n        return 0\n    return x\n\ndef run(fn):\n    try:\n        return fn()\n    except ValueError:\n        return -1\n"
            .lines()
            .collect();
        let d1 = build_review_draft("a.py", &lines, 1).unwrap();
        assert_eq!(d1.rules, vec![ReviewRule::NoneCompare]);
        assert_eq!(d1.defect_lines, vec![2]);
        assert!(d1.code.contains("if x == None:"));
        assert!(d1.reference_fix.contains("if x is None:"));
        assert!(!d1.required.is_empty() && !d1.forbidden.is_empty());
        // 函数内锚点：片段从 def 行开始
        let d2 = build_review_draft("a.py", &lines, 8).unwrap();
        assert_eq!(d2.rules, vec![ReviewRule::BareExcept]);
        assert_eq!(d2.start, 6);
        assert_eq!(d2.end, 10);
        assert_eq!(d2.defect_lines, vec![4]);
        assert!(d2.code.starts_with("def run(fn):\n"), "{}", d2.code);
        assert!(d2.code.contains("    except:\n"));
        assert!(d2.reference_fix.contains("    except ValueError:"));
        assert!(!d2.required.is_empty() && !d2.forbidden.is_empty());
    }

    #[test]
    fn generate_pack_writes_valid_courses_and_replaces_previous() {
        let repo = PathBuf::from(r"G:\Code-step\.tools\repos\full-stack-fastapi-template");
        if !repo.is_dir() {
            return;
        }
        let data_dir = temp_dir("import_pack");
        let make_req = || GenerateRequest {
            repo_dir: repo.to_string_lossy().to_string(),
            repo_name: "full-stack-fastapi-template".into(),
            source: "tiangolo/full-stack-fastapi-template".into(),
            modules: vec!["backend".into()],
            max_steps: Some(12),
            use_llm: Some(false),
            llm: None,
        };
        let res = generate_pack_core(&data_dir, make_req()).unwrap();
        assert!(!res.courses.is_empty());
        let typing_total: u32 = res
            .courses
            .iter()
            .filter(|c| c.mode == "typing")
            .map(|c| c.steps)
            .sum();
        assert_eq!(typing_total, 12);
        let review_courses: Vec<&GeneratedCourse> = res.courses.iter().filter(|c| c.mode == "coding").collect();
        assert!(!review_courses.is_empty(), "真实仓库应能挖出至少 1 道审查题，notes={:?}", res.notes);
        for rc in &review_courses {
            assert!(rc.id.starts_with("imp-full-stack-fastapi-template-"));
            assert!(rc.id.ends_with("-review"));
            assert!((2..=4).contains(&rc.steps));
        }
        let (courses, steps) = count_generated_steps(&data_dir);
        assert!(courses >= 1);
        assert_eq!(steps, 12);
        let review_steps = count_review_steps(&data_dir, "full-stack-fastapi-template");
        assert_eq!(review_steps, review_courses[0].steps);

        // 同一仓库重新生成：旧课程被清理，数量不翻倍
        let res_again = generate_pack_core(&data_dir, make_req()).unwrap();
        let (_, steps_again) = count_generated_steps(&data_dir);
        assert_eq!(steps_again, 12);
        let review_again = res_again.courses.iter().find(|c| c.mode == "coding").map(|c| c.steps).unwrap_or(0);
        assert_eq!(count_review_steps(&data_dir, "full-stack-fastapi-template"), review_again);

        let _ = fs::remove_dir_all(&data_dir);
    }
}
