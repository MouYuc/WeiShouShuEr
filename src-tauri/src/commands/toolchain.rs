use crate::executor::toolchain::{save_config, ToolchainConfig, ToolchainState};
use tauri::{AppHandle, Manager, State};

#[tauri::command]
pub fn get_toolchain_config(state: State<'_, ToolchainState>) -> Result<ToolchainConfig, String> {
    Ok(state.snapshot())
}

#[tauri::command]
pub fn save_toolchain_config(
    app: AppHandle,
    state: State<'_, ToolchainState>,
    config: ToolchainConfig,
) -> Result<ToolchainConfig, String> {
    // 去掉首尾空白；空串视为「未配置」，回退自动探测
    let cleaned = ToolchainConfig {
        python_path: clean(config.python_path),
        node_path: clean(config.node_path),
        javac_path: clean(config.javac_path),
        java_path: clean(config.java_path),
        gpp_path: clean(config.gpp_path),
        clang_path: clean(config.clang_path),
        tsc_path: clean(config.tsc_path),
    };
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法定位应用数据目录: {e}"))?;
    save_config(&data_dir, &cleaned)?;
    state.replace(cleaned.clone());
    Ok(cleaned)
}

fn clean(value: Option<String>) -> Option<String> {
    value
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}
