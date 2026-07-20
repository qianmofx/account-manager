use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use uuid::Uuid;

const SEPARATOR: &str = "----";
const LEGACY_GROUP_NAME: &str = "GitHub";

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountGroup {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountRecord {
    pub id: String,
    pub account: String,
    pub password: String,
    #[serde(default)]
    pub group_id: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountStore {
    #[serde(default)]
    pub groups: Vec<AccountGroup>,
    #[serde(default)]
    pub records: Vec<AccountRecord>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    pub store: AccountStore,
    pub imported: usize,
    pub updated: usize,
    pub skipped: usize,
}

pub fn parse_records_text(input: &str) -> (Vec<(String, String)>, usize) {
    let mut records = Vec::new();
    let mut skipped = 0;

    for line in input.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        let Some((account, password)) = trimmed.split_once(SEPARATOR) else {
            skipped += 1;
            continue;
        };

        let account = account.trim();
        let password = password.trim();
        if account.is_empty() || password.is_empty() {
            skipped += 1;
            continue;
        }

        records.push((account.to_string(), password.to_string()));
    }

    (records, skipped)
}

pub fn create_group(store: &mut AccountStore, name: String) -> Result<AccountGroup, String> {
    let name = normalized_group_name(&name)?;
    if store
        .groups
        .iter()
        .any(|group| group.name.eq_ignore_ascii_case(&name))
    {
        return Err("平台分组已存在".to_string());
    }

    let group = AccountGroup {
        id: Uuid::new_v4().to_string(),
        name,
    };
    store.groups.push(group.clone());
    Ok(group)
}

pub fn rename_group(store: &mut AccountStore, group_id: &str, name: String) -> Result<(), String> {
    let name = normalized_group_name(&name)?;
    if store
        .groups
        .iter()
        .any(|group| group.id != group_id && group.name.eq_ignore_ascii_case(&name))
    {
        return Err("平台分组已存在".to_string());
    }

    let group = store
        .groups
        .iter_mut()
        .find(|group| group.id == group_id)
        .ok_or_else(|| "平台分组不存在".to_string())?;
    group.name = name;
    Ok(())
}

pub fn delete_group(store: &mut AccountStore, group_id: &str) -> Result<(), String> {
    let before = store.groups.len();
    store.groups.retain(|group| group.id != group_id);
    if store.groups.len() == before {
        return Err("平台分组不存在".to_string());
    }

    store.records.retain(|record| record.group_id != group_id);
    Ok(())
}

pub fn merge_imported_records(
    mut store: AccountStore,
    group_id: &str,
    imported: Vec<(String, String)>,
) -> Result<ImportSummary, String> {
    ensure_group_exists(&store, group_id)?;
    let mut imported_count = 0;
    let mut updated_count = 0;

    for (account, password) in imported {
        let now = Utc::now().to_rfc3339();
        if let Some(record) = store
            .records
            .iter_mut()
            .find(|record| record.group_id == group_id && record.account == account)
        {
            record.password = password;
            record.updated_at = now;
            updated_count += 1;
        } else {
            store.records.push(AccountRecord {
                id: Uuid::new_v4().to_string(),
                account,
                password,
                group_id: group_id.to_string(),
                updated_at: now,
            });
            imported_count += 1;
        }
    }

    Ok(ImportSummary {
        store,
        imported: imported_count,
        updated: updated_count,
        skipped: 0,
    })
}

pub fn serialize_records(records: &[AccountRecord]) -> String {
    records
        .iter()
        .map(|record| format!("{}{}{}", record.account, SEPARATOR, record.password))
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn load_store_from_path(path: &Path) -> Result<AccountStore, String> {
    if !path.exists() {
        return Ok(AccountStore::default());
    }

    let contents = fs::read_to_string(path).map_err(|error| {
        format!("读取账号数据失败：{} ({error})", path.display())
    })?;
    let store: AccountStore = serde_json::from_str(&contents)
        .map_err(|error| format!("账号数据格式损坏：{} ({error})", path.display()))?;

    Ok(migrate_legacy_store(store))
}

pub fn save_store_to_path(path: &Path, store: &AccountStore) -> Result<(), String> {
    validate_store(store)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("创建数据目录失败：{} ({error})", parent.display()))?;
    }

    let contents = serde_json::to_string_pretty(store)
        .map_err(|error| format!("序列化账号数据失败：{error}"))?;
    let temp_path = path.with_extension("json.tmp");
    fs::write(&temp_path, contents)
        .map_err(|error| format!("保存账号数据失败：{} ({error})", temp_path.display()))?;
    fs::rename(&temp_path, path).map_err(|error| {
        let _ = fs::remove_file(&temp_path);
        format!("更新账号数据失败：{} ({error})", path.display())
    })
}

pub fn records_for_group<'a>(store: &'a AccountStore, group_id: &str) -> Vec<&'a AccountRecord> {
    store
        .records
        .iter()
        .filter(|record| record.group_id == group_id)
        .collect()
}

fn migrate_legacy_store(mut store: AccountStore) -> AccountStore {
    let missing_group_ids = store.records.iter().any(|record| record.group_id.is_empty());
    if !missing_group_ids {
        return store;
    }

    let group_id = if let Some(group) = store.groups.first() {
        group.id.clone()
    } else {
        let group = AccountGroup {
            id: Uuid::new_v4().to_string(),
            name: LEGACY_GROUP_NAME.to_string(),
        };
        let id = group.id.clone();
        store.groups.push(group);
        id
    };

    for record in &mut store.records {
        if record.group_id.is_empty() {
            record.group_id = group_id.clone();
        }
    }
    store
}

fn normalized_group_name(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("平台名称不能为空".to_string());
    }
    Ok(name.to_string())
}

fn ensure_group_exists(store: &AccountStore, group_id: &str) -> Result<(), String> {
    if store.groups.iter().any(|group| group.id == group_id) {
        Ok(())
    } else {
        Err("请选择有效的平台分组".to_string())
    }
}

fn validate_store(store: &AccountStore) -> Result<(), String> {
    for (index, group) in store.groups.iter().enumerate() {
        normalized_group_name(&group.name)?;
        if group.id.is_empty() {
            return Err("平台分组 ID 不能为空".to_string());
        }
        if store.groups[..index]
            .iter()
            .any(|other| other.name.eq_ignore_ascii_case(&group.name))
        {
            return Err("平台分组名称不能重复".to_string());
        }
    }

    for (index, record) in store.records.iter().enumerate() {
        ensure_group_exists(store, &record.group_id)?;
        if record.account.trim().is_empty() || record.password.trim().is_empty() {
            return Err("账号和密码不能为空".to_string());
        }
        if store.records[..index].iter().any(|other| {
            other.group_id == record.group_id && other.account == record.account
        }) {
            return Err("同一平台内账号不能重复".to_string());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn group(id: &str, name: &str) -> AccountGroup {
        AccountGroup {
            id: id.to_string(),
            name: name.to_string(),
        }
    }

    fn record(id: &str, group_id: &str, account: &str, password: &str) -> AccountRecord {
        AccountRecord {
            id: id.to_string(),
            account: account.to_string(),
            password: password.to_string(),
            group_id: group_id.to_string(),
            updated_at: "2026-07-18T00:00:00Z".to_string(),
        }
    }

    #[test]
    fn parses_valid_account_password_lines() {
        let (records, skipped) = parse_records_text("alice----pass1\nbob----pass2");
        assert_eq!(skipped, 0);
        assert_eq!(records.len(), 2);
    }

    #[test]
    fn preserves_separator_text_inside_password_after_first_separator() {
        let (records, skipped) = parse_records_text("alice----token----with----dashes");
        assert_eq!(skipped, 0);
        assert_eq!(records[0].1, "token----with----dashes");
    }

    #[test]
    fn loading_legacy_records_migrates_them_to_github() {
        let dir = tempfile::tempdir().expect("temp dir");
        let path = dir.path().join("accounts.json");
        fs::write(&path, r#"{"records":[{"id":"a","account":"alice","password":"pass","updatedAt":"2026-07-18T00:00:00Z"}]}"#)
            .expect("write legacy store");

        let store = load_store_from_path(&path).expect("load store");
        assert_eq!(store.groups.len(), 1);
        assert_eq!(store.groups[0].name, "GitHub");
        assert_eq!(store.records[0].group_id, store.groups[0].id);
    }

    #[test]
    fn missing_store_starts_without_groups() {
        let dir = tempfile::tempdir().expect("temp dir");
        let store = load_store_from_path(&dir.path().join("missing.json")).expect("load store");
        assert!(store.groups.is_empty());
        assert!(store.records.is_empty());
    }

    #[test]
    fn imported_duplicates_are_scoped_to_the_group() {
        let store = AccountStore {
            groups: vec![group("github", "GitHub"), group("google", "Google")],
            records: vec![record("a", "github", "alice", "old")],
        };

        let summary = merge_imported_records(
            store,
            "google",
            vec![("alice".to_string(), "new".to_string())],
        )
        .expect("merge records");

        assert_eq!(summary.imported, 1);
        assert_eq!(summary.updated, 0);
        assert_eq!(summary.store.records.len(), 2);
    }

    #[test]
    fn import_updates_a_duplicate_in_the_same_group() {
        let store = AccountStore {
            groups: vec![group("github", "GitHub")],
            records: vec![record("a", "github", "alice", "old")],
        };
        let summary = merge_imported_records(
            store,
            "github",
            vec![("alice".to_string(), "new".to_string())],
        )
        .expect("merge records");
        assert_eq!(summary.imported, 0);
        assert_eq!(summary.updated, 1);
        assert_eq!(summary.store.records[0].password, "new");
    }

    #[test]
    fn deleting_group_deletes_its_records() {
        let mut store = AccountStore {
            groups: vec![group("github", "GitHub"), group("google", "Google")],
            records: vec![record("a", "github", "alice", "pass"), record("b", "google", "bob", "pass")],
        };
        delete_group(&mut store, "github").expect("delete group");
        assert_eq!(store.groups.len(), 1);
        assert_eq!(store.records.len(), 1);
        assert_eq!(store.records[0].group_id, "google");
    }

    #[test]
    fn renaming_group_keeps_record_relationships() {
        let mut store = AccountStore {
            groups: vec![group("github", "GitHub")],
            records: vec![record("a", "github", "alice", "pass")],
        };
        rename_group(&mut store, "github", "GitHub Work".to_string()).expect("rename group");
        assert_eq!(store.groups[0].name, "GitHub Work");
        assert_eq!(store.records[0].group_id, "github");
    }

    #[test]
    fn group_names_are_trimmed_and_case_insensitively_unique() {
        let mut store = AccountStore::default();
        create_group(&mut store, " GitHub ".to_string()).expect("create group");
        assert_eq!(store.groups[0].name, "GitHub");
        assert!(create_group(&mut store, "github".to_string()).is_err());
    }

    #[test]
    fn saves_and_loads_grouped_store() {
        let dir = tempfile::tempdir().expect("temp dir");
        let path = dir.path().join("accounts.json");
        let store = AccountStore {
            groups: vec![group("github", "GitHub")],
            records: vec![record("a", "github", "alice", "pass")],
        };
        save_store_to_path(&path, &store).expect("save store");
        assert_eq!(load_store_from_path(&path).expect("load store"), store);
    }

    #[test]
    fn exports_only_requested_group_records() {
        let store = AccountStore {
            groups: vec![group("github", "GitHub"), group("google", "Google")],
            records: vec![record("a", "github", "alice", "pass"), record("b", "google", "bob", "pass")],
        };
        let records = records_for_group(&store, "google");
        assert_eq!(serialize_records(&records.into_iter().cloned().collect::<Vec<_>>()), "bob----pass");
    }
}
