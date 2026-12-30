use crate::db::AppState;
use serde::{Deserialize, Serialize};

const DEFAULT_USER_ID: &str = "local_user";

#[derive(Debug, Deserialize)]
pub struct SkillAttemptPayload {
    #[serde(rename = "courseId")]
    pub course_id: String,
    #[serde(rename = "stepIndex")]
    pub step_index: u32,
    #[serde(rename = "stepKind")]
    pub step_kind: String,
    #[serde(rename = "firstTry")]
    pub first_try: bool,
    pub attempts: u32,
    pub skipped: bool,
    #[serde(rename = "durationMs")]
    pub duration_ms: u32,
    #[serde(rename = "localDay")]
    pub local_day: String,
}

#[derive(Debug, Serialize)]
pub struct SkillKindSummary {
    pub kind: String,
    pub total: u32,
    #[serde(rename = "firstTry")]
    pub first_try: u32,
    pub skipped: u32,
}

/// 记录一次能力训练作答（预测 / 审查 / 调优 / 手写）
#[tauri::command]
pub async fn record_skill_attempt(
    state: tauri::State<'_, AppState>,
    payload: SkillAttemptPayload,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "INSERT INTO skill_attempts (user_id, course_id, step_index, step_kind, first_try, attempts, skipped, duration_ms, local_day)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        rusqlite::params![
            DEFAULT_USER_ID,
            payload.course_id,
            payload.step_index,
            payload.step_kind,
            if payload.first_try { 1 } else { 0 },
            payload.attempts,
            if payload.skipped { 1 } else { 0 },
            payload.duration_ms,
            payload.local_day,
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// 按能力类型汇总：总次数 / 首次通过次数 / 跳过次数
#[tauri::command]
pub async fn get_skill_summary(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<SkillKindSummary>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare(
            "SELECT step_kind,
                    COUNT(*),
                    COALESCE(SUM(CASE WHEN first_try = 1 THEN 1 ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN skipped = 1 THEN 1 ELSE 0 END), 0)
             FROM skill_attempts
             WHERE user_id = ?1
             GROUP BY step_kind
             ORDER BY step_kind",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(rusqlite::params![DEFAULT_USER_ID], |row| {
            Ok(SkillKindSummary {
                kind: row.get(0)?,
                total: row.get(1)?,
                first_try: row.get(2)?,
                skipped: row.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| e.to_string())?);
    }
    Ok(out)
}
