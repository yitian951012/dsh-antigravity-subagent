# DSH 安装证据（desktop profile）

- 当前运行 Host 的 profile 是 **desktop**（`C:\Users\TBQ\.dsh\profiles\desktop`），不是 web/headless。
- `plugin_manager` 安装动作：
  - 首次安装：task `1a43941c-4ffe-4f67-98dc-8104bc58bb4c` → `application: applied`、`enabled: true`、`version: 0.1.0`；三条 loader（ACP provider / plugin / preset）`fiberPhase: active`。
  - 修复 preset 必填 config 后：task `984fd683-3b38-4103-ad3f-dd983814fb85` → `remove_bundle` applied + `install_bundle` applied、`version: 0.1.0`。
- 安装路径：`C:\Users\TBQ\.dsh\profiles\desktop\node_modules\dsh-antigravity-subagent\cordis.patch.yml`（存在）。
- 安装包关键行：
  - `args: ['--model','gemini-4-hydrogen-high','acp','--sandbox','--disable-telemetry']`
  - `permission: reject`
  - `sampleOverCapGlobResults: false`
  - `allowParallelInProgress: true`
- `dsh --profile desktop --dump-config` 被 Electron 独占管理拒绝（`profile "desktop" is managed exclusively by the Electron application`）；这是桌面 profile 的预期限制，不是安装失败。Host 侧以 `plugin_manager application=applied` 与 loader active 为准。
- 另：web/agy-p1 曾有测试安装/临时 profile；实际 Host 安装以 desktop 为准。

## 证据

- [desktop-dump.err](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/desktop-dump.err>)（Electron-managed 错误）
- [e2e-task-summary.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/e2e-task-summary.md>)
- 插件日志路径（plugin_manager 输出）：`C:\Users\TBQ\.dsh\profiles\desktop\.plugin-manager\logs\`
