pub mod account_store;

use account_store::{
    load_store_from_path, merge_imported_records, records_for_group, save_store_to_path,
    parse_records_text, serialize_records, AccountStore, ImportSummary,
};
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager};

fn storage_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("获取应用数据目录失败：{error}"))?;

    Ok(dir.join("accounts.json"))
}

#[tauri::command]
fn load_store(app: AppHandle) -> Result<AccountStore, String> {
    load_store_from_path(&storage_path(&app)?)
}

#[tauri::command]
fn save_store(app: AppHandle, store: AccountStore) -> Result<(), String> {
    save_store_to_path(&storage_path(&app)?, &store)
}

#[tauri::command]
fn import_records_text(
    contents: String,
    group_id: String,
    store: AccountStore,
) -> Result<ImportSummary, String> {
    let (imported, skipped) = parse_records_text(&contents);
    let mut summary = merge_imported_records(store, &group_id, imported)?;
    summary.skipped = skipped;
    Ok(summary)
}

fn export_records_text(group_id: &str, store: &AccountStore) -> Result<String, String> {
    if !store.groups.iter().any(|group| group.id == group_id) {
        return Err("请选择有效的平台分组".to_string());
    }
    let records = records_for_group(store, group_id);
    Ok(serialize_records(
        &records.into_iter().cloned().collect::<Vec<_>>(),
    ))
}

fn export_filename(group_name: &str) -> String {
    let safe_name: String = group_name
        .trim()
        .chars()
        .map(|character| match character {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            _ => character,
        })
        .collect();
    format!(
        "{}-accounts.txt",
        if safe_name.is_empty() {
            "platform"
        } else {
            &safe_name
        }
    )
}

fn application_directory() -> Result<PathBuf, String> {
    let executable = std::env::current_exe()
        .map_err(|error| format!("failed to locate application executable: {error}"))?;
    executable
        .parent()
        .map(PathBuf::from)
        .ok_or_else(|| "failed to locate application directory".to_string())
}

#[tauri::command]
fn export_records_to_application_dir(
    group_id: String,
    store: AccountStore,
) -> Result<String, String> {
    let group = store
        .groups
        .iter()
        .find(|group| group.id == group_id)
        .ok_or_else(|| "请选择有效的平台分组".to_string())?;
    let contents = export_records_text(&group_id, &store)?;
    let directory = application_directory()?;
    fs::create_dir_all(&directory)
        .map_err(|error| format!("failed to create application directory: {error}"))?;
    let path = directory.join(export_filename(&group.name));
    fs::write(&path, contents)
        .map_err(|error| format!("导出失败：{} ({error})", path.display()))?;
    Ok(path.display().to_string())
}

#[cfg(test)]
mod tests {
    use super::application_directory;

    #[test]
    fn application_directory_resolves_the_running_executable_directory() {
        assert!(application_directory().expect("application directory").is_dir());
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            load_store,
            save_store,
            import_records_text,
            export_records_to_application_dir
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
