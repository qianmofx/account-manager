const tauriInvoke = window.__TAURI__?.core?.invoke;
const storageKey = "github-account-manager-lite.store";
const legacyStorageKey = "github-account-manager-lite.records";

const elements = {
  addButton: document.querySelector("#addButton"),
  emptyAddButton: document.querySelector("#emptyAddButton"),
  importButton: document.querySelector("#importButton"),
  emptyImportButton: document.querySelector("#emptyImportButton"),
  exportButton: document.querySelector("#exportButton"),
  importInput: document.querySelector("#importInput"),
  searchInput: document.querySelector("#searchInput"),
  groupsList: document.querySelector("#groupsList"),
  groupsEmptyState: document.querySelector("#groupsEmptyState"),
  groupCount: document.querySelector("#groupCount"),
  addGroupButton: document.querySelector("#addGroupButton"),
  renameGroupButton: document.querySelector("#renameGroupButton"),
  deleteGroupButton: document.querySelector("#deleteGroupButton"),
  currentGroupLabel: document.querySelector("#currentGroupLabel"),
  currentGroupName: document.querySelector("#currentGroupName"),
  recordsBody: document.querySelector("#recordsBody"),
  tableWrap: document.querySelector("#tableWrap"),
  emptyState: document.querySelector("#emptyState"),
  emptyTitle: document.querySelector("#emptyTitle"),
  emptyDescription: document.querySelector("#emptyDescription"),
  emptyActions: document.querySelector("#emptyActions"),
  recordCount: document.querySelector("#recordCount"),
  storageStatus: document.querySelector("#storageStatus"),
  groupDialog: document.querySelector("#groupDialog"),
  groupForm: document.querySelector("#groupForm"),
  groupDialogTitle: document.querySelector("#groupDialogTitle"),
  groupNameField: document.querySelector("#groupNameField"),
  closeGroupDialogButton: document.querySelector("#closeGroupDialogButton"),
  cancelGroupDialogButton: document.querySelector("#cancelGroupDialogButton"),
  dialog: document.querySelector("#recordDialog"),
  dialogTitle: document.querySelector("#dialogTitle"),
  form: document.querySelector("#recordForm"),
  recordGroupField: document.querySelector("#recordGroupField"),
  accountField: document.querySelector("#accountField"),
  passwordField: document.querySelector("#passwordField"),
  closeDialogButton: document.querySelector("#closeDialogButton"),
  cancelDialogButton: document.querySelector("#cancelDialogButton"),
  toast: document.querySelector("#toast"),
};

let store = { groups: [], records: [] };
let selectedGroupId = null;
let editingId = null;
let editingGroupId = null;
let query = "";
let toastTimer = null;

function nowIso() {
  return new Date().toISOString();
}

function createId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function makeGitHubGroup() {
  return { id: createId(), name: "GitHub" };
}

function normalizeStore(value) {
  const source = Array.isArray(value) ? { records: value } : value || {};
  const groups = Array.isArray(source.groups) ? source.groups.filter((group) => group?.id && group?.name) : [];
  const records = Array.isArray(source.records) ? source.records : [];
  const hasUnassignedRecords = records.some((record) => !record.groupId);

  if (hasUnassignedRecords) {
    const group = groups[0] || makeGitHubGroup();
    if (!groups.length) groups.push(group);
    return {
      groups,
      records: records.map((record) => ({ ...record, groupId: record.groupId || group.id })),
    };
  }

  return { groups, records };
}

function currentGroup() {
  return store.groups.find((group) => group.id === selectedGroupId) || null;
}

function recordsForGroup(groupId = selectedGroupId) {
  return store.records.filter((record) => record.groupId === groupId);
}

function ensureSelection() {
  if (!store.groups.some((group) => group.id === selectedGroupId)) {
    selectedGroupId = store.groups[0]?.id || null;
  }
}

async function invoke(command, payload = {}) {
  if (tauriInvoke) return tauriInvoke(command, payload);

  if (command === "load_store") {
    const stored = localStorage.getItem(storageKey);
    const legacy = localStorage.getItem(legacyStorageKey);
    return normalizeStore(JSON.parse(stored || legacy || "{\"groups\":[],\"records\":[]}"));
  }

  if (command === "save_store") {
    localStorage.setItem(storageKey, JSON.stringify(payload.store));
    localStorage.removeItem(legacyStorageKey);
    return null;
  }

  if (command === "import_records_text") {
    return importRecordsLocally(payload.contents, payload.groupId, payload.store);
  }

  if (command === "export_records_text") {
    return recordsForGroupFromStore(payload.store, payload.groupId)
      .map((record) => `${record.account}----${record.password}`)
      .join("\n");
  }

  throw new Error(`Unsupported command: ${command}`);
}

function recordsForGroupFromStore(nextStore, groupId) {
  return (nextStore.records || []).filter((record) => record.groupId === groupId);
}

function importRecordsLocally(contents, groupId, currentStore) {
  const nextStore = normalizeStore(currentStore);
  if (!nextStore.groups.some((group) => group.id === groupId)) {
    throw new Error("请选择有效的平台分组");
  }

  let imported = 0;
  let updated = 0;
  let skipped = 0;
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const index = line.indexOf("----");
    if (index < 0) {
      skipped += 1;
      continue;
    }

    const account = line.slice(0, index).trim();
    const password = line.slice(index + 4).trim();
    if (!account || !password) {
      skipped += 1;
      continue;
    }

    const found = nextStore.records.find((record) => record.groupId === groupId && record.account === account);
    if (found) {
      found.password = password;
      found.updatedAt = nowIso();
      updated += 1;
    } else {
      nextStore.records.push({ id: createId(), account, password, groupId, updatedAt: nowIso() });
      imported += 1;
    }
  }

  return { store: nextStore, imported, updated, skipped };
}

function showToast(message) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  toastTimer = setTimeout(() => {
    elements.toast.hidden = true;
  }, 2200);
}

function visibleRecords() {
  const needle = query.trim().toLowerCase();
  const records = recordsForGroup();
  return needle ? records.filter((record) => record.account.toLowerCase().includes(needle)) : records;
}

function renderGroups() {
  elements.groupsList.innerHTML = "";
  elements.groupCount.textContent = `${store.groups.length} 个分组`;
  elements.groupsEmptyState.hidden = store.groups.length > 0;

  for (const group of store.groups) {
    const button = document.createElement("button");
    button.className = "group-item";
    button.type = "button";
    button.dataset.groupId = group.id;
    button.setAttribute("aria-current", String(group.id === selectedGroupId));
    const count = recordsForGroup(group.id).length;
    button.innerHTML = `<span class="group-name"></span><span class="group-record-count">${count}</span>`;
    button.querySelector(".group-name").textContent = group.name;
    button.addEventListener("click", () => {
      selectedGroupId = group.id;
      query = "";
      elements.searchInput.value = "";
      render();
    });
    elements.groupsList.appendChild(button);
  }
}

function renderRecords() {
  const group = currentGroup();
  const allGroupRecords = recordsForGroup();
  const rows = visibleRecords();
  elements.recordsBody.innerHTML = "";
  elements.recordCount.textContent = `${allGroupRecords.length} 个账号`;
  elements.currentGroupLabel.textContent = group ? "当前平台" : "未选择平台";
  elements.currentGroupName.textContent = group ? group.name : "创建一个平台开始管理";
  elements.renameGroupButton.disabled = !group;
  elements.deleteGroupButton.disabled = !group;
  elements.searchInput.disabled = !group;
  elements.addButton.disabled = !group;
  elements.importButton.disabled = !group;
  elements.exportButton.disabled = !group;

  const noGroup = !group;
  const noRecords = group && allGroupRecords.length === 0;
  const noSearchResults = group && allGroupRecords.length > 0 && rows.length === 0;
  elements.tableWrap.hidden = noGroup || noRecords || noSearchResults;
  elements.emptyState.hidden = !(noGroup || noRecords || noSearchResults);
  elements.emptyActions.hidden = noGroup || noSearchResults;

  if (noGroup) {
    elements.emptyTitle.textContent = "先创建一个平台";
    elements.emptyDescription.textContent = "平台用于区分不同网站或服务的账号。";
  } else if (noSearchResults) {
    elements.emptyTitle.textContent = "没有匹配的账号";
    elements.emptyDescription.textContent = "换个关键词，或清空搜索后继续查看。";
  } else {
    elements.emptyTitle.textContent = `${group.name} 还没有账号`;
    elements.emptyDescription.textContent = "新增一条，或导入 txt 文件。";
  }

  for (const record of rows) {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td class="account-cell"></td>
      <td class="password-cell"></td>
      <td>
        <div class="row-actions">
          <button class="button secondary" data-action="copy-account" type="button">复制账号</button>
          <button class="button secondary" data-action="copy-password" type="button">复制密码</button>
          <button class="button secondary" data-action="edit" type="button">编辑</button>
          <button class="button secondary danger" data-action="delete" type="button">删除</button>
        </div>
      </td>
    `;
    row.children[0].textContent = record.account;
    row.children[1].textContent = record.password;
    row.querySelectorAll("button").forEach((button) => {
      button.addEventListener("click", () => handleRowAction(button.dataset.action, record.id));
    });
    elements.recordsBody.appendChild(row);
  }
}

function render() {
  ensureSelection();
  renderGroups();
  renderRecords();
}

async function persist(nextStore, message) {
  await invoke("save_store", { store: nextStore });
  store = normalizeStore(nextStore);
  ensureSelection();
  elements.storageStatus.textContent = "已保存";
  render();
  if (message) showToast(message);
}

function openGroupDialog(group = null) {
  editingGroupId = group?.id || null;
  elements.groupDialogTitle.textContent = group ? "重命名平台" : "新增平台";
  elements.groupNameField.value = group?.name || "";
  elements.groupDialog.showModal();
  elements.groupNameField.focus();
}

function closeGroupDialog() {
  editingGroupId = null;
  elements.groupForm.reset();
  elements.groupDialog.close();
}

async function handleGroupSubmit(event) {
  event.preventDefault();
  const name = elements.groupNameField.value.trim();
  if (!name) {
    showToast("平台名称不能为空");
    return;
  }
  const duplicate = store.groups.find(
    (group) => group.name.toLowerCase() === name.toLowerCase() && group.id !== editingGroupId
  );
  if (duplicate) {
    showToast("平台分组已存在");
    return;
  }

  const wasEditing = Boolean(editingGroupId);
  const nextStore = {
    ...store,
    groups: wasEditing
      ? store.groups.map((group) => (group.id === editingGroupId ? { ...group, name } : group))
      : [...store.groups, { id: createId(), name }],
  };
  if (!wasEditing) selectedGroupId = nextStore.groups.at(-1).id;
  await persist(nextStore, wasEditing ? "平台已重命名" : "平台已新增");
  closeGroupDialog();
}

function openRecordDialog(record = null) {
  const group = currentGroup();
  if (!group) {
    showToast("请先创建并选择一个平台");
    return;
  }

  editingId = record?.id || null;
  elements.dialogTitle.textContent = record ? "编辑账号" : "新增账号";
  elements.recordGroupField.innerHTML = "";
  for (const optionGroup of store.groups) {
    const option = document.createElement("option");
    option.value = optionGroup.id;
    option.textContent = optionGroup.name;
    option.selected = optionGroup.id === (record?.groupId || group.id);
    elements.recordGroupField.appendChild(option);
  }
  elements.accountField.value = record?.account || "";
  elements.passwordField.value = record?.password || "";
  elements.dialog.showModal();
  elements.accountField.focus();
}

function closeRecordDialog() {
  editingId = null;
  elements.form.reset();
  elements.dialog.close();
}

async function handleRecordSubmit(event) {
  event.preventDefault();
  const groupId = elements.recordGroupField.value;
  const account = elements.accountField.value.trim();
  const password = elements.passwordField.value.trim();

  if (!groupId || !account || !password) {
    showToast("平台、账号和密码不能为空");
    return;
  }
  const duplicate = store.records.find(
    (record) => record.groupId === groupId && record.account === account && record.id !== editingId
  );
  if (duplicate) {
    showToast("该平台内账号已存在");
    return;
  }

  const wasEditing = Boolean(editingId);
  const nextStore = {
    ...store,
    records: wasEditing
      ? store.records.map((record) =>
          record.id === editingId ? { ...record, groupId, account, password, updatedAt: nowIso() } : record
        )
      : [...store.records, { id: createId(), groupId, account, password, updatedAt: nowIso() }],
  };
  selectedGroupId = groupId;
  await persist(nextStore, wasEditing ? "账号已更新" : "账号已新增");
  closeRecordDialog();
}

async function copyText(text, message) {
  await navigator.clipboard.writeText(text);
  showToast(message);
}

async function handleRowAction(action, id) {
  const record = store.records.find((item) => item.id === id);
  if (!record) return;

  if (action === "copy-account") await copyText(record.account, "账号已复制");
  if (action === "copy-password") await copyText(record.password, "密码已复制");
  if (action === "edit") openRecordDialog(record);
  if (action === "delete") {
    if (!confirm(`删除账号 ${record.account}？`)) return;
    await persist({ ...store, records: store.records.filter((item) => item.id !== id) }, "账号已删除");
  }
}

async function deleteCurrentGroup() {
  const group = currentGroup();
  if (!group) return;
  const accountCount = recordsForGroup(group.id).length;
  if (!confirm(`删除平台 ${group.name}？这会同时删除其中的 ${accountCount} 个账号。`)) return;

  const index = store.groups.findIndex((item) => item.id === group.id);
  const groups = store.groups.filter((item) => item.id !== group.id);
  const records = store.records.filter((record) => record.groupId !== group.id);
  selectedGroupId = groups[index]?.id || groups[index - 1]?.id || null;
  await persist({ groups, records }, `已删除 ${group.name}`);
}

async function importSelectedFile(file) {
  const group = currentGroup();
  if (!group) return;
  const contents = await file.text();
  const summary = await invoke("import_records_text", { contents, groupId: group.id, store });
  await persist(summary.store, `导入 ${summary.imported} 条，更新 ${summary.updated} 条，跳过 ${summary.skipped} 条`);
}

function exportFilename(group) {
  const safeName = group.name.replace(/[\\/:*?"<>|]/g, "-").trim() || "platform";
  return `${safeName}-accounts.txt`;
}

async function exportRecords() {
  const group = currentGroup();
  if (!group) return;
  elements.exportButton.disabled = true;

  try {
    if (tauriInvoke) {
      const outputPath = await invoke("export_records_to_application_dir", { groupId: group.id, store });
      showToast(`${group.name} 已导出到 ${outputPath}`);
      return;
    }

    const contents = await invoke("export_records_text", { groupId: group.id, store });
    const blob = new Blob([contents], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = exportFilename(group);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast(`${group.name} 导出文件已生成`);
  } catch (error) {
    console.error(error);
    showToast(`导出失败：${String(error)}`);
  } finally {
    elements.exportButton.disabled = false;
  }
}

async function bootstrap() {
  try {
    store = normalizeStore(await invoke("load_store"));
    ensureSelection();
    elements.storageStatus.textContent = tauriInvoke ? "本地保存" : "浏览器预览";
  } catch (error) {
    console.error(error);
    showToast(String(error));
  }
  render();
}

elements.addGroupButton.addEventListener("click", () => openGroupDialog());
elements.renameGroupButton.addEventListener("click", () => openGroupDialog(currentGroup()));
elements.deleteGroupButton.addEventListener("click", deleteCurrentGroup);
elements.groupForm.addEventListener("submit", handleGroupSubmit);
elements.closeGroupDialogButton.addEventListener("click", closeGroupDialog);
elements.cancelGroupDialogButton.addEventListener("click", closeGroupDialog);
elements.addButton.addEventListener("click", () => openRecordDialog());
elements.emptyAddButton.addEventListener("click", () => openRecordDialog());
elements.importButton.addEventListener("click", () => elements.importInput.click());
elements.emptyImportButton.addEventListener("click", () => elements.importInput.click());
elements.exportButton.addEventListener("click", exportRecords);
elements.searchInput.addEventListener("input", (event) => {
  query = event.target.value;
  renderRecords();
});
elements.importInput.addEventListener("change", async (event) => {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file) return;
  try {
    await importSelectedFile(file);
  } catch (error) {
    console.error(error);
    showToast(String(error));
  }
});
elements.form.addEventListener("submit", handleRecordSubmit);
elements.closeDialogButton.addEventListener("click", closeRecordDialog);
elements.cancelDialogButton.addEventListener("click", closeRecordDialog);

bootstrap();
