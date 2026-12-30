use crate::executor::toolchain::ToolchainState;
use crate::executor::Executor;
use crate::models::executor::ExecutionResult;
use tauri::State;

#[tauri::command]
pub async fn execute_code(
    state: State<'_, ToolchainState>,
    language: String,
    code: String,
    stdin: Option<String>,
) -> Result<ExecutionResult, String> {
    let executor = Executor::with_toolchain(state.snapshot());
    executor
        .execute(&language, &code, stdin.as_deref())
        .await
        .map_err(|e| e.to_string())
}

/// 批量执行：同一份代码编译/类型检查一次，在每条输入上依次运行（隐藏用例判题用）
#[tauri::command]
pub async fn execute_code_batch(
    state: State<'_, ToolchainState>,
    language: String,
    code: String,
    cases: Vec<Option<String>>,
) -> Result<Vec<ExecutionResult>, String> {
    let executor = Executor::with_toolchain(state.snapshot());
    executor
        .execute_batch(&language, &code, cases)
        .await
        .map_err(|e| e.to_string())
}
