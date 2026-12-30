pub mod commands;
pub mod db;
pub mod executor;
pub mod models;
pub mod utils;

use commands::{challenge, course, env_checker, executor as exec_cmd, growth, ime, import, progress, settings, share, skill, toolchain, user_center};
use db::init_database;
use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let state = init_database(app)?;
            app.manage(state);
            let toolchain_cfg = app
                .path()
                .app_data_dir()
                .map(|dir| executor::toolchain::load_config(&dir))
                .unwrap_or_default();
            app.manage(executor::toolchain::ToolchainState::new(toolchain_cfg));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            course::get_courses,
            course::get_course,
            course::get_step,
            course::debug_courses,
            progress::save_progress,
            progress::get_user_progress,
            exec_cmd::execute_code,
            exec_cmd::execute_code_batch,
            settings::get_settings,
            settings::save_settings,
            ime::switch_to_english_ime,
            env_checker::check_env,
            toolchain::get_toolchain_config,
            toolchain::save_toolchain_config,
            user_center::get_user_learning_summary,
            growth::record_typing_attempt,
            growth::get_growth_summary,
            growth::get_training_pack_growth,
            growth::get_training_pack_pattern_mastery,
            growth::get_weak_token_stats,
            growth::import_legacy_growth_data,
            challenge::record_challenge_run,
            challenge::get_challenge_leaderboard,
            challenge::get_challenge_run,
            challenge::get_challenge_best,
            challenge::get_recent_challenge_runs,
            share::save_share_card_png,
            skill::record_skill_attempt,
            skill::get_skill_summary,
            import::import_repo,
            import::generate_import_pack,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
