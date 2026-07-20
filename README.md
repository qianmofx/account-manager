# 账号管理

一个本地 Windows 账号管理工具，使用平台分组整理 GitHub、Google、Steam 等不同服务的账号与密码。

![应用图标](icons/icon.png)

## 功能

- 创建、重命名和删除平台分组。
- 在当前平台中新增、编辑、搜索、复制和删除账号。
- 同一账号名可存在于不同平台；同一平台内不允许重名。
- 编辑账号时可移动到其他平台。
- 以 `账号----密码` 格式导入当前平台；同名账号会更新密码。
- 导出当前平台的账号到软件 EXE 所在目录，文件名为 `<平台>-accounts.txt`。
- 原 GitHub 专用版本的数据会在首次启动时自动迁移到 `GitHub` 分组。

## 使用

1. 点击左侧 `+` 新建平台，例如 `GitHub`、`Google` 或 `Steam`。
2. 选择平台后，点击右上角“新增账号”。
3. 导入和导出只作用于当前选中的平台。
4. 删除平台会同时删除该平台的全部账号。

## 导入格式

每行一条记录，使用第一个 `----` 分隔账号与密码：

```txt
account----password
example@gmail.com----mypassword
github_user----token----with----dashes
```

空行和不符合格式的行会被跳过。密码中后续出现的 `----` 会保留。

## 数据与安全

账号数据保存于 Windows 的应用数据目录，文件名为 `accounts.json`。数据以明文保存，且应用内密码默认直接显示。请仅在可信任的个人设备上使用；高安全需求请使用专业密码管理器。

## 开发

环境要求：Rust、Microsoft C++ Build Tools、WebView2 Runtime 和 Tauri CLI。

```powershell
cargo test
cargo tauri dev
```

构建发布版本：

```powershell
cargo tauri build
```

绿色版 EXE 位于 `target\release\github-account-manager-lite.exe`，安装包位于 `target\release\bundle\nsis\`。
