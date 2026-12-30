use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum ExecutionErrorType {
    None,
    CompileError,
    RuntimeError,
    Timeout,
    Unsupported,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExecutionResult {
    pub success: bool,
    pub output: String,
    pub error: Option<String>,
    pub execution_time_ms: u64,
    pub error_type: ExecutionErrorType,
    /// 非致命提示（例如未找到 tsc 时只运行不做类型检查）
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}
