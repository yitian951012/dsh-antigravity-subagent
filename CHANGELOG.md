# Changelog

## 1.0.0 — 2026-12-12

第一个完整版本：把官方 Google Antigravity（`agy`）作为 DSH 只读子智能体接入，并提供实时观测面板。

### 新增

- **ACP 只读通道**：`subagent_antigravity`（官方 `@deepseek-ai/dsh-subagent-acp` 装配）+ `permission: reject` 默认。
- **headless 写通道**：`scripts/agy-headless.mjs`（结构化输出、usage、`--conversation`、soft-deny 映射、超时清进程树）。
- **doctor**：`antigravity_doctor` 工具 + `scripts/doctor.mjs`（node/dsh/agy/ACP，只读、不耗额度）。
- **实时观测面**（DEC-006 签认）：
  - 自持 ACP 会话：`lib/live/runner.mjs`、`lib/runs/store.mjs`
  - 事件归一化 `lib/acp/normalize.mjs`、脱敏 `lib/redact.mjs`（帧级 + 事件级）
  - 宿主只读路由：`GET /antigravity/runs`、`GET /antigravity/runs/:id?after=`、`GET /antigravity/runs/:id/events`（SSE）、`GET /antigravity/quota`、`POST /antigravity/runs/:id/cancel`
  - 前端面板：左侧栏「反重力」+ 主面板（状态条 / 工具时间线 / 消息流 / 思考折叠 / 上下文用量 / 配额 / 取消 / 导出 / 双语），`conversation.input.left` 运行 chip
  - 落盘与重启恢复：未终态 run 标 `interrupted`；快照原子写，不落 prompt 全文
- **配额与登录态**：`agy usage --json` 解析（5h / weekly + 重置时间），TTL 300s、单飞、失败显示 `—`（不显示 0）。

### 安全

- 观测面只读：不批准权限、不改 ACP 参数、不回灌 agent；唯一控制为取消。
- 思考片段默认不下发；`write_file.Content` 与命令参数默认不展示；服务端裁剪后才下发。
- 已实测并写入决策：`permission: reject` 只在 `default` 模式有效；`--sandbox` 不阻止工作区外写；headless `auto` 下删除/网络会自动执行且无 soft-deny。

### 兼容

- 依赖精确 pin：`@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.4`，`engines.dsh >=0.2.3-alpha.4 <0.3.0-0`（DSH 自动升级需同步升级 provider）。

### 已知限制

- ACP 冷启动首事件 3.3–4.2s（已按 B 方案显示「启动中」）。
- 官方 provider 不透传事件，观测面需自持会话；`subagent_antigravity` 与 `antigravity_live` 双轨共存。
- 非 Windows 未做真实运行验证。
- GUI 面板的人工点击验证待用户完成。

### 测试

- `npm test`：253 用例全绿（契约、headless、归一化、环、脱敏、配额、store、runner、路由、SSE、持久化、前端）。
